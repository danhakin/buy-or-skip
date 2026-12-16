/**
 * One-shot product research over Monid: Reddit owners, YouTube reviews and live prices,
 * fetched in parallel from endpoints pinned after testing them live (fast, cheap, inline JSON).
 * Every call is logged so the screen can show which Monid endpoints answered and what they cost.
 */
import { run } from "./monid";

type Json = Record<string, unknown>;

export interface SourceLog {
  status: "running" | "done" | "failed";
  source: string;
  provider: string;
  endpoint: string;
  ok: boolean;
  items: number;
  sample?: string[];
  ms: number;
  cached: boolean;
  fetchedAt: number;
  costUsd: number | null;
  error?: string;
}

const CALL_TIMEOUT_MS = 35_000;

type Update = () => void;

async function logged<T>(
  log: SourceLog[],
  update: Update,
  source: string,
  provider: string,
  endpoint: string,
  input: { body?: Json; queryParams?: Json },
  pick: (output: Json) => T[],
  signal?: AbortSignal,
): Promise<T[]> {
  const started = Date.now();
  const entry: SourceLog = {
    status: "running",
    source,
    provider,
    endpoint,
    ok: false,
    items: 0,
    ms: 0,
    cached: false,
    fetchedAt: started,
    costUsd: null,
  };
  log.push(entry);
  update();
  try {
    const result = await run(provider, endpoint, input, { signal, timeoutMs: CALL_TIMEOUT_MS, maxCost: 0.05 });
    entry.costUsd = result.cost;
    entry.ms = result.ms;
    entry.cached = result.fetchedAt < started;
    entry.fetchedAt = result.fetchedAt;
    if (result.status !== "COMPLETED" || !result.output) {
      const http = (result.providerResponse as { httpStatus?: number } | undefined)?.httpStatus;
      if (result.status === "BLOCKED" && /wallet/i.test(result.reason ?? "")) throw new Error("source unavailable (out of credit)");
      throw new Error(`run ${String(result.status ?? "unknown").toLowerCase()}${http ? ` (provider HTTP ${http})` : ""}`);
    }
    const items = pick(result.output as Json);
    entry.ok = true;
    entry.status = "done";
    entry.items = items.length;
    entry.sample = samplesOf(items);
    return items;
  } catch (error) {
    entry.error = error instanceof Error ? error.message.slice(0, 160) : String(error);
    entry.status = "failed";
    return [];
  } finally {
    if (!entry.ms) entry.ms = Date.now() - started;
    update();
  }
}

/** One short line per result, so the trace can show what Monid actually returned. */
function preview(item: unknown): string {
  const o = (item ?? {}) as Record<string, unknown>;
  const label = typeof o.title === "string" && o.title ? o.title : typeof o.text === "string" ? o.text : "";
  const price = typeof o.price === "number" ? ` · $${o.price}` : "";
  const line = label.replace(/\s+/g, " ").trim();
  return line ? (line.length > 90 ? line.slice(0, 89) + "…" : line) + price : "";
}

/** Comment calls show which thread they read and its most substantial comment; others their top 2 results. */
function samplesOf(items: unknown[]): string[] {
  const first = (items[0] ?? {}) as Record<string, unknown>;
  if (typeof first.thread === "string") {
    const meaty = items.find((c) => String((c as Record<string, unknown>).text ?? "").length > 120);
    return [`Thread: “${first.thread.slice(0, 80)}”`, meaty ? preview(meaty) : ""].filter(Boolean);
  }
  return items.slice(0, 2).map(preview).filter(Boolean);
}

const clip = (v: unknown, n: number) => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
};
/** Cut long text at a sentence end so quotes never stop mid-sentence. */
const clipSentences = (v: unknown, n: number) => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > n * 0.4 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(" ")) + "…";
};
const rows = (o: Json, key = "rows") => (Array.isArray(o[key]) ? (o[key] as Json[]) : []);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Words that must appear in a listing's title for it to count as this product. */
const BOT_TEXT = /I am a bot|performed automatically|^\W*welcome to r\//i;
const STOP = new Set(["the", "and", "for", "with", "new", "a", "an", "of"]);
function keyTokens(product: string): string[] {
  return product
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !STOP.has(t) && (t.length >= 2 || /\d/.test(t)));
}
/** Text words must all appear (joined or apart); model numbers must match as whole words. */
function matchScore(title: string, tokens: string[]): number {
  const t = ` ${title.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const compact = t.replace(/ /g, "");
  let hits = 0;
  for (const k of tokens) {
    const isNumber = /^\d+$/.test(k);
    if (isNumber ? t.includes(` ${k} `) || new RegExp(`[a-z]${k}( |$)`).test(t) : t.includes(k) || compact.includes(k)) hits++;
    else if (isNumber) return 0; // "AirPods Pro 2" is not "AirPods Pro 3"
  }
  return tokens.length ? hits / tokens.length : 0;
}
const ACCESSORY = /\b(case|cover|stand|skin|skins|charger|charging|cable|adapter|controller|mount|protector|replacement|compatible|sleeve|ear ?pads?|cushions?)\b/i;
function matches(title: string, tokens: string[]): boolean {
  // Listings for add-ons name the product too ("Stand for PS5 Pro"); skip them unless asked for.
  if (ACCESSORY.test(title) && !tokens.some((t) => ACCESSORY.test(t))) return false;
  const score = matchScore(title, tokens) * tokens.length;
  if (score >= tokens.length) return true;
  // Allow only the first word (usually the brand) to be missing, on longer names:
  // "WH-1000XM6 Wireless" still counts as Sony's, "NBA 2K27 - PlayStation 5" is not a PS5 Pro.
  return tokens.length >= 3 && score >= tokens.length - 1 && matchScore(title, tokens.slice(1)) === 1;
}

/** Snapshot of the Monid calls so far, for the live trace in the UI. */
export function traceOf(log: SourceLog[], t0: number) {
  return log.map((l) => ({
    source: l.source,
    endpoint: `${l.provider} ${l.endpoint}`,
    status: l.status,
    items: l.items,
    seconds: l.status === "running" ? Math.round((Date.now() - t0) / 100) / 10 : Math.round(l.ms / 100) / 10,
    costUsd: l.costUsd,
    ...(l.cached ? { cached: true } : {}),
    ...(l.error ? { error: l.error } : {}),
    ...(l.sample?.length ? { sample: l.sample } : {}),
  }));
}

export async function researchProduct(
  product: string,
  signal?: AbortSignal,
  onUpdate?: (calls: ReturnType<typeof traceOf>) => void,
) {
  const t0 = Date.now();
  const log: SourceLog[] = [];
  const update: Update = () => onUpdate?.(traceOf(log, t0));
  // Stores and Reddit spell out short console names ("PS5 Pro" is listed as "PlayStation 5 Pro").
  const query = product.replace(/\bps\s?([1-5])\b/gi, "PlayStation $1").replace(/\s+/g, " ").trim();
  const tokens = keyTokens(query);

  const redditTask = (async () => {
    const posts = await logged(
      log,
      update,
      "Reddit posts",
      "crawl4ai",
      "/reddit/search",
      // "worth it" pulls the threads where owners argue about exactly this decision.
      { body: { query: `${query} worth it`, limit: 12, details: true, sort: "relevance", t: "year", timeout: 25 } },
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
    // Read the comments of the two busiest threads about this exact product: that is where owners report.
    const threadsAbout = posts.filter((p) => p.url.includes("/comments/"));
    const onTopic = threadsAbout.filter((p) => matches(`${p.title} ${p.text}`, tokens));
    const busiest = [...(onTopic.length >= 2 ? onTopic : threadsAbout)]
      .sort((a, b) => (b.comments ?? 0) - (a.comments ?? 0))
      .slice(0, 2);
    const threads = await Promise.all(
      busiest.map((post, i) =>
        logged(
          log,
          update,
          `Reddit comments ${i + 1}`,
          "crawl4ai",
          "/reddit/post-comments",
          { body: { url: post.url, limit: 30, sort: "top", timeout: 25 } },
          (o) =>
            rows(o)
              .filter((c) => typeof c.text === "string" && (c.text as string).length > 25)
              // Moderator bots post the top "comment" in many subs; it is never an owner.
              .filter((c) => !/automoderator/i.test(String(c.author ?? "")) && !BOT_TEXT.test(String(c.text)))
              .map((c) => ({
                text: clipSentences(c.text, 360),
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
    update,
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
    update,
    "Store prices",
    "serpapi",
    "/bing/shopping",
    { queryParams: { q: query } },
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
    update,
    "Amazon listings",
    "serpapi",
    "/amazon/search",
    { queryParams: { k: query } },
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
  const newCost = log.reduce((sum, l) => sum + (l.cached ? 0 : (l.costUsd ?? 0)), 0);
  const oldest = Math.min(...log.map((l) => l.fetchedAt));

  return {
    product,
    productImage,
    reddit,
    youtube,
    offers: offers.slice(0, 8),
    amazon: amazon.slice(0, 3).map(({ image: _image, ...rest }) => rest),
    monid: {
      calls: traceOf(log, t0),
      // Wall time of the parallel fetch (the slowest chain), as first fetched when served from cache.
      totalSeconds: Math.round(Math.max(Date.now() - t0, ...log.filter((l) => l.cached).map((l) => l.ms)) / 100) / 10,
      fromCache: log.length > 0 && log.every((l) => l.cached),
      // What the calls cost when they ran, and what this request added (reused results are free).
      totalCostUsd: Math.round(totalCost * 10000) / 10000,
      newCostUsd: Math.round(newCost * 10000) / 10000,
      ...(log.some((l) => l.cached) ? { reusedFromMinutesAgo: Math.round((Date.now() - oldest) / 60000) } : {}),
    },
  };
}
