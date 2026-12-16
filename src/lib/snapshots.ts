/**
 * Demo safety net: research results captured live through Monid for a few hero products.
 * Used only when the live calls come back empty (a provider outage, no credits), and the
 * screen says the data was replayed and when it was fetched.
 */
import snapshots from "@/data/snapshots.json";
import type { researchProduct } from "./research";

type Research = Awaited<ReturnType<typeof researchProduct>>;
type Snapshot = Research & { capturedAt: string };

const byKey = snapshots as unknown as Record<string, Snapshot>;

export const snapshotKey = (product: string) => product.toLowerCase().replace(/[^a-z0-9]+/g, "");

export function withReplayFallback(product: string, live: Research): Research & { replayedFrom?: string } {
  const liveIsEmpty = live.reddit.comments.length === 0 && live.offers.length === 0;
  const snapshot = byKey[snapshotKey(product)];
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
