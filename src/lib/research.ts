/**
 * One-shot product research over Monid: Reddit owners, YouTube reviews and live prices,
 * fetched in parallel from endpoints pinned after testing them live (fast, cheap, inline JSON).
 * Every call is logged so the screen can show which Monid endpoints answered and what they cost.
 */
import { run } from "./monid";

type Json = Record<string, unknown>;

export interface SourceLog {
  source: string;
  provider: string;
  endpoint: string;
  ok: boolean;
  items: number;
  ms: number;
  cached: boolean;
  costUsd: number | null;
  error?: string;
}

const CALL_TIMEOUT_MS = 35_000;

async function logged<T>(
  log: SourceLog[],
  source: string,
  provider: string,
  endpoint: string,
  input: { body?: Json; queryParams?: Json },
  pick: (output: Json) => T[],
  signal?: AbortSignal,
): Promise<T[]> {
  const started = Date.now();
  const entry: SourceLog = { source, provider, endpoint, ok: false, items: 0, ms: 0, cached: false, costUsd: null };
  log.push(entry);
  try {
    const result = await run(provider, endpoint, input, { signal, timeoutMs: CALL_TIMEOUT_MS, maxCost: 0.05 });
    entry.costUsd = result.cost;
    entry.ms = result.ms;
    entry.cached = result.fetchedAt < started;
    if (result.status !== "COMPLETED" || !result.output) {
      const http = (result.providerResponse as { httpStatus?: number } | undefined)?.httpStatus;
      throw new Error(`run ${String(result.status ?? "unknown").toLowerCase()}${http ? ` (provider HTTP ${http})` : ""}`);
    }
    const items = pick(result.output as Json);
    entry.ok = true;
    entry.items = items.length;
    return items;
  } catch (error) {
    entry.error = error instanceof Error ? error.message.slice(0, 160) : String(error);
    return [];
  } finally {
    if (!entry.ms) entry.ms = Date.now() - started;
  }
}

const clip = (v: unknown, n: number) => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
};
const rows = (o: Json, key = "rows") => (Array.isArray(o[key]) ? (o[key] as Json[]) : []);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Words that must appear in a listing's title for it to count as this product. */
function keyTokens(product: string): string[] {
  return product
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !["the", "and", "for", "with", "gen", "new"].includes(t));
}
function matches(title: string, tokens: string[]): boolean {
  const t = title.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  const compact = t.replace(/ /g, "");
  const hits = tokens.filter((k) => t.includes(k) || compact.includes(k)).length;
  return hits >= Math.max(1, Math.ceil(tokens.length * 0.6));
}

export async function researchProduct(product: string, signal?: AbortSignal) {
  const t0 = Date.now();
  const log: SourceLog[] = [];
  const tokens = keyTokens(product);

  const redditTask = (async () => {
    const posts = await logged(
      log,
      "Reddit posts",
      "crawl4ai",
      "/reddit/search",
      { body: { query: product, limit: 12, details: true, sort: "relevance", t: "year", timeout: 25 } },
      (o) =>
        rows(o).map((p) => ({
          title: clip(p.title, 140),
          subreddit: String(p.subreddit ?? ""),
          score: num(p.score),
          comments: num(p.comments),
          url: String(p.url ?? ""),
          text: clip(p.text, 240),
        })),
      signal,
    );
    // Read the comments of the two busiest threads: that is where owners actually report.
    const busiest = [...posts]
      .filter((p) => p.url.includes("/comments/"))
      .sort((a, b) => (b.comments ?? 0) - (a.comments ?? 0))
      .slice(0, 2);
    const threads = await Promise.all(
      busiest.map((post, i) =>
        logged(
          log,
          `Reddit comments ${i + 1}`,
          "crawl4ai",
          "/reddit/post-comments",
          { body: { url: post.url, limit: 30, sort: "top", timeout: 25 } },
          (o) =>
            rows(o)
              .filter((c) => typeof c.text === "string" && (c.text as string).length > 25)
              .map((c) => ({
                text: clip(c.text, 280),
                score: num(c.score) ?? 0,
                subreddit: post.subreddit,
                thread: post.title,
                url: String(c.url ?? post.url),
              })),
          signal,
        ),
      ),
    );
    const comments = threads
      .flat()
      .sort((a, b) => b.score - a.score)
      .slice(0, 16);
    return { posts: posts.slice(0, 8), comments };
  })();

  const youtubeTask = logged(
    log,
    "YouTube reviews",
    "crawl4ai",
    "/youtube/search",
    { body: { query: `${product} review` } },
    (o) =>
      rows(o)
        .filter((v) => typeof v.video_id === "string")
        .slice(0, 6)
        .map((v) => ({
          videoId: String(v.video_id),
          title: clip(v.title, 120),
          channel: String(v.channel ?? ""),
          views: num(v.views),
          published: String(v.published ?? ""),
          length: String(v.length ?? ""),
        })),
    signal,
  );

  const shoppingTask = logged(
    log,
    "Store prices",
    "serpapi",
    "/bing/shopping",
    { queryParams: { q: product } },
    (o) =>
      rows(o, "shopping_results")
        .filter((r) => num(r.extracted_price) !== null && matches(String(r.title ?? ""), tokens))
        .slice(0, 10)
        .map((r) => ({
          title: clip(r.title, 110),
          seller: String(r.seller ?? ""),
          price: num(r.extracted_price),
          oldPrice: num(r.extracted_old_price),
          rating: num(r.rating),
          reviews: r.reviews ?? null,
          link: String(r.external_link ?? r.link ?? ""),
          image: Array.isArray(r.thumbnails) ? String(r.thumbnails[0] ?? "") : "",
        })),
    signal,
  );

  const amazonTask = logged(
    log,
    "Amazon listings",
    "serpapi",
    "/amazon/search",
    { queryParams: { k: product } },
    (o) =>
      rows(o, "organic_results")
        .filter((r) => !r.sponsored && matches(String(r.title ?? ""), tokens))
        .slice(0, 5)
        .map((r) => ({
          title: clip(r.title, 110),
          price: num(r.extracted_price),
          oldPrice: num(r.extracted_old_price),
          rating: num(r.rating),
          reviews: num(r.reviews),
          link: String(r.link_clean ?? r.link ?? ""),
          image: String(r.thumbnail ?? ""),
          badges: Array.isArray(r.badges) ? r.badges.slice(0, 2) : [],
        })),
    signal,
  );

  const [reddit, youtube, prices, amazon] = await Promise.all([redditTask, youtubeTask, shoppingTask, amazonTask]);

  const offers = [
    ...prices.map((p) => ({ seller: p.seller, price: p.price, oldPrice: p.oldPrice, link: p.link, title: p.title })),
    ...amazon.map((a) => ({ seller: "Amazon", price: a.price, oldPrice: a.oldPrice, link: a.link, title: a.title })),
  ]
    .filter((o) => o.price !== null)
    .sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
  const productImage = amazon.find((a) => a.image)?.image || prices.find((p) => p.image)?.image || null;
  const totalCost = log.reduce((sum, l) => sum + (l.costUsd ?? 0), 0);

  return {
    product,
    productImage,
    reddit,
    youtube,
    offers: offers.slice(0, 8),
    amazon: amazon.slice(0, 3).map(({ image: _image, ...rest }) => rest),
    monid: {
      calls: log.map((l) => ({
        source: l.source,
        endpoint: `${l.provider} ${l.endpoint}`,
        ok: l.ok,
        items: l.items,
        seconds: Math.round(l.ms / 100) / 10,
        ...(l.cached ? { cached: true } : {}),
        costUsd: l.costUsd,
        ...(l.error ? { error: l.error } : {}),
      })),
      // Wall time of the parallel fetch (the slowest chain), as first fetched when served from cache.
      totalSeconds: Math.round(Math.max(Date.now() - t0, ...log.filter((l) => l.cached).map((l) => l.ms)) / 100) / 10,
      fromCache: log.length > 0 && log.every((l) => l.cached),
      totalCostUsd: Math.round(totalCost * 10000) / 10000,
    },
  };
}
