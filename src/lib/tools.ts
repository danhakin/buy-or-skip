import { openui } from "@/lib/openui";
import { compact, discover, inspect, MonidError, run } from "@/lib/monid";
import { tool } from "ai";
import { z } from "zod";

function fail(error: unknown) {
  const message = error instanceof MonidError || error instanceof Error ? error.message : String(error);
  return JSON.stringify({ error: message });
}

export const appTools = {
  monid_discover: tool({
    description:
      "Find live data endpoints on Monid (Reddit, YouTube, Amazon, Google Shopping, web search and 2,000+ more). " +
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
