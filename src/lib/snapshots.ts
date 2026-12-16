/**
 * Demo safety net: research results captured live through Monid for a few hero products.
 * Used only when the live calls come back empty (a provider outage, no credits), and the
 * screen says the data was replayed and when it was fetched.
 */
import snapshots from "@/data/snapshots.json";
import type { researchProduct } from "./research";

type Research = Awaited<ReturnType<typeof researchProduct>>;
export type Snapshot = Research & { capturedAt: string };

const byKey = snapshots as unknown as Record<string, Snapshot>;

export const snapshotKey = (product: string) => product.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * Live Monid calls cost money, so by default the app replays the saved real runs below.
 * Set MONID_LIVE=1 to call Monid live (the full live path is unchanged).
 */
export const replayOnly = process.env.MONID_LIVE !== "1";

/** Saved run for this product, tolerating small naming differences ("PS5" vs "PlayStation 5", brand dropped). */
export function findSnapshot(product: string): Snapshot | null {
  const key = snapshotKey(product.replace(/\bps\s?([1-5])\b/gi, "playstation $1"));
  if (byKey[key]) return byKey[key];
  const hit = Object.keys(byKey).find((k) => (k.length >= 6 && key.includes(k)) || (key.length >= 6 && k.includes(key)));
  return hit ? byKey[hit] : null;
}

export const savedProducts = () => Object.values(byKey).map((s) => s.product);

export function withReplayFallback(product: string, live: Research): Research & { replayedFrom?: string } {
  const liveIsEmpty = live.reddit.comments.length === 0 && live.offers.length === 0;
  const snapshot = findSnapshot(product);
  if (!snapshot) return live;
  if (!liveIsEmpty) {
    // Owners came back live but prices did not: fill only the prices, and say where they came from.
    if (live.offers.length > 0 || snapshot.offers.length === 0) return live;
    return {
      ...live,
      offers: snapshot.offers,
      amazon: live.amazon.length ? live.amazon : snapshot.amazon,
      productImage: live.productImage ?? snapshot.productImage,
      pricesReplayedFrom: snapshot.capturedAt,
    } as Research & { pricesReplayedFrom?: string };
  }
  const { capturedAt, ...data } = snapshot;
  return {
    ...data,
    replayedFrom: capturedAt,
    monid: { ...data.monid, liveAttempt: live.monid.calls },
  } as Research & { replayedFrom?: string };
}
