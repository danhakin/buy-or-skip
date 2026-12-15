/**
 * Minimal Monid client (https://monid.ai/docs/api/overview).
 * One API key reaches 2,000+ provider endpoints: Reddit, YouTube, Amazon, Google Shopping, web search…
 */
const BASE = "https://api.monid.ai/v1";

type Json = Record<string, unknown>;

export interface MonidEndpointCard {
  provider: string;
  providerDisplayName?: string;
  endpoint: string;
  displayName?: string;
  displayDescription?: string;
  price?: unknown;
  score?: number;
}

export class MonidError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function key(): string {
  const k = process.env.MONID_API_KEY;
  if (!k) throw new MonidError("MONID_API_KEY is not set on the server", 500);
  return k;
}

async function call<T>(method: "GET" | "POST", path: string, body?: Json, signal?: AbortSignal): Promise<{ status: number; data: T }> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    /* keep text */
  }
  if (!res.ok && res.status !== 202) {
    const msg = (data as { message?: string })?.message ?? String(text).slice(0, 300);
    throw new MonidError(`Monid ${path} failed (${res.status}): ${msg}`, res.status);
  }
  return { status: res.status, data: data as T };
}

// Small in-memory cache so repeated questions and follow-up taps are instant and cheap.
const cache = new Map<string, { at: number; value: unknown }>();
const TTL_MS = 30 * 60 * 1000;
async function cached<T>(k: string, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as T;
  const value = await fn();
  cache.set(k, { at: Date.now(), value });
  return value;
}

export function discover(q: string, limit = 5, signal?: AbortSignal) {
  return cached(`d:${q}:${limit}`, async () => {
    const { data } = await call<{ items: MonidEndpointCard[] }>("POST", "/discover/endpoints", { q, limit }, signal);
    return data.items ?? [];
  });
}

export function inspect(provider: string, endpoint: string, signal?: AbortSignal) {
  return cached(`i:${provider}:${endpoint}`, async () => {
    const { data } = await call<Json>("POST", "/inspect", { provider, endpoint }, signal);
    return data;
  });
}

const TERMINAL = new Set(["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"]);

export function run(
  provider: string,
  endpoint: string,
  input: { body?: Json; queryParams?: Json; pathParams?: Json },
  opts: { signal?: AbortSignal; maxCost?: number; timeoutMs?: number } = {},
) {
  return cached(`r:${provider}:${endpoint}:${JSON.stringify(input)}`, async () => {
    const { status, data } = await call<Json>(
      "POST",
      "/run",
      { provider, endpoint, input, maxCost: opts.maxCost ?? 0.25, tag: "buy-or-skip" },
      opts.signal,
    );
    let runData = data;
    if (status === 202) {
      const runId = String(data.runId);
      const deadline = Date.now() + (opts.timeoutMs ?? 60_000);
      let delay = 800;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, delay));
        delay = Math.min(delay * 1.5, 4000);
        const polled = await call<Json>("GET", `/runs/${runId}`, undefined, opts.signal);
        runData = polled.data;
        if (TERMINAL.has(String(runData.status))) break;
      }
    }
    return {
      status: runData.status,
      output: runData.output ?? null,
      providerResponse: runData.providerResponse,
      cost: runData.cost ?? runData.price,
    };
  });
}

/** Trim big provider payloads so they fit the model's context. */
export function compact(value: unknown, maxChars = 12_000): string {
  const s = JSON.stringify(value, (_k, v) => (typeof v === "string" && v.length > 600 ? v.slice(0, 600) + "…" : v));
  return s.length > maxChars ? s.slice(0, maxChars) + "…(truncated)" : s;
}
