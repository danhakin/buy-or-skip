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
  if (!liveIsEmpty || !snapshot) return live;
  const { capturedAt, ...data } = snapshot;
  return {
    ...data,
    replayedFrom: capturedAt,
    monid: { ...data.monid, liveAttempt: live.monid.calls },
  } as Research & { replayedFrom?: string };
}
