/**
 * Capture live Monid research for hero products into src/data/snapshots.json (the demo's replay fallback).
 * Usage: MONID_API_KEY=… npx tsx scripts/snapshot.ts "Sony WH-1000XM6" "AirPods Pro 3"
 */
import { readFileSync, writeFileSync } from "node:fs";
import { researchProduct } from "../src/lib/research";

const FILE = "src/data/snapshots.json";
const key = (p: string) => p.toLowerCase().replace(/[^a-z0-9]+/g, "");

const products = process.argv.slice(2);
const data = JSON.parse(readFileSync(FILE, "utf8")) as Record<string, unknown>;
async function main() {
for (const product of products) {
  const result = await researchProduct(product);
  const ok = result.monid.calls.filter((c) => c.status === "done").length;
  console.log(`${product}: ${ok}/${result.monid.calls.length} calls ok, ${result.reddit.comments.length} comments, ${result.offers.length} offers`);
  if (result.reddit.comments.length && result.offers.length) data[key(product)] = { ...result, capturedAt: new Date().toISOString() };
}
writeFileSync(FILE, JSON.stringify(data, null, 1) + "\n");
}

main();
