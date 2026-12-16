import { openui } from "@/lib/openui";
import { compact, discover, inspect, MonidError, run } from "@/lib/monid";
import { researchProduct, traceOf } from "@/lib/research";
import { findSnapshot, replayOnly, savedProducts, withReplayFallback } from "@/lib/snapshots";
import { tool } from "ai";
import { z } from "zod";

function fail(error: unknown) {
  const message = error instanceof MonidError || error instanceof Error ? error.message : String(error);
  return JSON.stringify({ error: message });
}

const researchTool = (live: boolean) =>
  tool({
    description:
      "Research one product through Monid in a single call: Reddit owner posts and top comments, YouTube review videos, " +
      "store prices (Bing Shopping) and Amazon listings with ratings, all fetched in parallel. " +
      "Call it once per product, first, with the product's plain model name (e.g. 'Sony WH-1000XM6', 'Steam Deck OLED'). " +
      "For a comparison, call it for both products in the same step. " +
      "The result's monid.calls lists every live Monid call (source, endpoint, items, seconds, cost) for the 'Live data' panel.",
    inputSchema: z.object({
      product: z.string().min(2).max(80).describe("Plain product model name, no extra words."),
    }),
    // Streams a live trace of the Monid calls (preliminary results the UI renders), then the full result.
    execute: async function* ({ product }, { abortSignal }) {
      const name = product.trim();
      if (!live) {
        yield* replaySaved(name, abortSignal);
        return;
      }
      const updates: string[] = [];
      let wake: (() => void) | null = null;
      const push = (calls: ReturnType<typeof traceOf>) => {
        updates.push(JSON.stringify({ product: name, done: false, monid: { calls } }));
        wake?.();
      };
      let final: string | null = null;
      const work = researchProduct(name, abortSignal, push)
        .then((result) => withReplayFallback(name, result))
        .then((result) => JSON.stringify({ done: true, ...result }))
        .catch((e) => fail(e))
        .then((out) => {
          final = out;
          wake?.();
        });
      while (final === null) {
        if (updates.length === 0) await new Promise<void>((resolve) => (wake = resolve));
        wake = null;
        // Only the newest snapshot matters; skip ones that piled up.
        if (updates.length > 0 && final === null) yield updates.splice(0).at(-1)!;
      }
      await work;
      yield final;
    },
  });

/** Live-only Monid follow-up tools; they spend credit, so replay mode leaves them out. */
const liveMonidTools = {
  monid_discover: tool({
    description:
      "For follow-ups that research_product does not cover (used/refurbished listings, deals, news of a successor model, specs): find live data endpoints on Monid (Reddit, YouTube, Amazon, Google Shopping, web search and 2,000+ more). " +
      "Pass a short natural-language need, e.g. 'reddit search posts', 'youtube search videos', 'google shopping product prices', 'amazon product reviews'. " +
      "Returns ranked endpoints with provider, endpoint path, description and price. With inspect=true, the top result also includes its full input schema.",
    inputSchema: z.object({
      need: z.string().min(2).describe("What data you need, in a few words."),
      inspect: z.boolean().default(true).describe("Also return the input schema of the best match."),
    }),
    execute: async ({ need, inspect: doInspect }, { abortSignal }) => {
      try {
        const cards = await discover(need, 4, abortSignal);
        const top = cards[0];
        const schema = doInspect && top ? await inspect(top.provider, top.endpoint, abortSignal) : undefined;
        return compact({
          endpoints: cards.map((c) => ({
            provider: c.provider,
            endpoint: c.endpoint,
            name: c.displayName,
            description: c.displayDescription,
            price: c.price,
          })),
          bestMatchDetails: schema,
        });
      } catch (e) {
        return fail(e);
      }
    },
  }),

  monid_inspect: tool({
    description: "Get the full input schema and docs of one Monid endpoint before running it.",
    inputSchema: z.object({ provider: z.string(), endpoint: z.string() }),
    execute: async ({ provider, endpoint }, { abortSignal }) => {
      try {
        return compact(await inspect(provider, endpoint, abortSignal));
      } catch (e) {
        return fail(e);
      }
    },
  }),

  monid_run: tool({
    description:
      "Run a Monid endpoint and get live data. input holds body / queryParams / pathParams exactly as the endpoint's schema says. " +
      "Keep result counts small (5-15 items). Run independent endpoints in parallel in the same step.",
    inputSchema: z.object({
      provider: z.string(),
      endpoint: z.string(),
      input: z
        .object({
          body: z.record(z.string(), z.unknown()).optional(),
          queryParams: z.record(z.string(), z.unknown()).optional(),
          pathParams: z.record(z.string(), z.unknown()).optional(),
        })
        .default({}),
    }),
    execute: async ({ provider, endpoint, input }, { abortSignal }) => {
      try {
        return compact(await run(provider, endpoint, input, { signal: abortSignal }));
      } catch (e) {
        return fail(e);
      }
    },
  }),
} as const;

/**
 * Tools for one request. Live mode calls Monid for real; replay mode (the default, to spend
 * nothing) plays back saved real runs and drops the follow-up tools that would spend credit.
 */
export function toolsFor(live: boolean) {
  return {
    research_product: researchTool(live),
    ...(live ? liveMonidTools : {}),
    // OpenUI Gateway web + image search (free monthly allowance): product photos and spec pages.
    ...openui.search.tools(),
  };
}

/** Live Monid calls when the server is set to live (MONID_LIVE=1), or for a request from a page opened with ?live=1 (for demo recording; MONID_LIVE_PARAM=0 turns that off). */
export const liveAllowed = (requested: unknown) =>
  !replayOnly || (requested === true && process.env.MONID_LIVE_PARAM !== "0");

/**
 * No-spend mode: plays back a saved real Monid run for this product, ticking each call in at its
 * recorded time (capped), and says so. Products without a saved run get a "paused" result.
 */
async function* replaySaved(name: string, signal?: AbortSignal) {
  const snap = findSnapshot(name);
  if (!snap) {
    yield JSON.stringify({
      done: true,
      product: name,
      paused: true,
      error: "Live Monid research is paused for this demo, and there is no saved run for this product.",
      savedProducts: savedProducts(),
    });
    return;
  }
  const { capturedAt, ...data } = snap;
  const calls = data.monid.calls;
  const order = calls.map((c, i) => ({ i, at: Math.min(c.seconds, 4) * 1000 })).sort((a, b) => a.at - b.at);
  const shown = calls.map((c) => ({ ...c, status: "running" as const }));
  const started = Date.now();
  yield JSON.stringify({ product: data.product, done: false, replay: true, monid: { calls: shown } });
  for (const { i, at } of order) {
    const wait = started + at - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (signal?.aborted) return;
    shown[i] = { ...calls[i] } as (typeof shown)[number];
    yield JSON.stringify({ product: data.product, done: false, replay: true, monid: { calls: shown } });
  }
  yield JSON.stringify({ done: true, ...data, replayedFrom: capturedAt, replay: true });
}
