/**
 * Fills src/data/screens.json from threads already stored in OpenUI Cloud: for each saved product,
 * the most recent first-turn verdict screen the model wrote. No model calls.
 *   npx tsx scripts/harvest-screens.ts
 */
import { writeFile } from "node:fs/promises";
import { openui } from "../src/lib/openui";
import { snapshotKey } from "../src/lib/snapshots";

const PRODUCTS = ["Sony WH-1000XM6", "AirPods Pro 3", "Steam Deck OLED", "Nintendo Switch 2", "Dyson V15 Detect", "Kindle Paperwhite"];

async function main() {
  const out: Record<string, { product: string; text: string; capturedAt: string }> = {};
  const list = await openui.conversations.list({ limit: 100 } as never);
  const convs = ((list as { data?: unknown[]; items?: unknown[] }).data ?? (list as { items?: unknown[] }).items ?? []) as {
    id: string;
    createdAt?: string;
    created_at?: string;
  }[];
  console.log("conversations", convs.length);
  for (const c of convs) {
    const items = (await openui.chat.conversations.items.list(c.id)) as { role: string; content?: unknown }[];
    const user = items.find((m) => m.role === "user");
    const q = snapshotKey(String(user?.content ?? ""));
    const product = PRODUCTS.find((p) => q.includes(snapshotKey(p)));
    if (!product || /\bvs\b|compare/i.test(String(user?.content))) continue;
    const firstUser = items.indexOf(user!);
    const nextUser = items.findIndex((m, i) => i > firstUser && m.role === "user");
    const turn = items.slice(firstUser + 1, nextUser === -1 ? undefined : nextUser);
    const text = turn
      .filter((m) => m.role === "assistant" && typeof m.content === "string")
      .map((m) => m.content as string)
      .join("")
      .trim();
    if (text.length < 500 || !/Argue|Still not sure/.test(text)) continue;
    const raw = c.createdAt ?? c.created_at ?? "";
    const when = typeof raw === "number" ? new Date(raw).toISOString() : String(raw);
    const key = snapshotKey(product);
    if (!out[key] || out[key].capturedAt < when) out[key] = { product, text, capturedAt: when };
  }
  console.log(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, `${v.capturedAt} ${v.text.length} chars`])));
  await writeFile("src/data/screens.json", JSON.stringify(out, null, 2) + "\n");
}
main();
