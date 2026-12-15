import { openui } from "@/lib/openui";
import { compact, discover, inspect, MonidError, run } from "@/lib/monid";
import { researchProduct, traceOf } from "@/lib/research";
import { withReplayFallback } from "@/lib/snapshots";
import { tool } from "ai";
import { z } from "zod";

function fail(error: unknown) {
  const message = error instanceof MonidError || error instanceof Error ? error.message : String(error);
  return JSON.stringify({ error: message });
}

export const appTools = {
  research_product: tool({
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
  }),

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
  // OpenUI Gateway web + image search (free monthly allowance): product photos and spec pages.
  ...openui.search.tools(),
} as const;

export const appToolNames = new Set(Object.keys(appTools));
