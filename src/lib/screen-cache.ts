/**
 * Safety net for when the model is unavailable (e.g. the Gateway's free-model daily quota is used up):
 * for the products with saved Monid runs, replay a verdict screen the model generated earlier from
 * that same data, clearly marked as saved, instead of showing an error.
 *
 * Screens are captured in development with CAPTURE_SCREENS=1 (see route.ts) into src/data/screens.json.
 */
import { createUIMessageStream, type ModelMessage } from "ai";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import screens from "@/data/screens.json";
import { findSnapshot, snapshotKey } from "./snapshots";

type SavedScreen = { product: string; text: string; capturedAt: string };
const byKey = screens as Record<string, SavedScreen>;

let blockedUntil = 0;

/** Remember a free-model quota refusal until the next 00:00 UTC, when it resets. */
export function noteGatewayRefusal(message: string) {
  if (!/free-model requests|promotion_blocked/i.test(message)) return;
  const next = new Date();
  next.setUTCHours(24, 0, 0, 0);
  blockedUntil = next.getTime();
}

export const modelBlocked = () => Date.now() < blockedUntil || process.env.SCREEN_CACHE === "always";

/** The saved screen for a first-turn product question, if there is one. */
export function savedScreenFor(question: string): (SavedScreen & { key: string }) | null {
  const q = snapshotKey(question);
  const key = Object.keys(byKey).find((k) => q.includes(k));
  return key ? { ...byKey[key], key } : null;
}

/** Streams the saved Monid run (as the research_product tool result) and the saved screen. */
export function replayScreenStream(saved: SavedScreen) {
  const snap = findSnapshot(saved.product);
  return createUIMessageStream({
    execute: ({ writer }) => {
      const toolCallId = `saved-${Date.now()}`;
      writer.write({ type: "start" });
      if (snap) {
        const { capturedAt, ...data } = snap;
        writer.write({ type: "start-step" });
        writer.write({ type: "tool-input-available", toolCallId, toolName: "research_product", input: { product: saved.product } });
        writer.write({
          type: "tool-output-available",
          toolCallId,
          output: JSON.stringify({ done: true, ...data, replayedFrom: capturedAt, replay: true }),
        });
        writer.write({ type: "finish-step" });
      }
      writer.write({ type: "start-step" });
      writer.write({ type: "text-start", id: "saved" });
      writer.write({ type: "text-delta", id: "saved", delta: saved.text });
      writer.write({ type: "text-end", id: "saved" });
      writer.write({ type: "finish-step" });
      writer.write({ type: "finish" });
    },
  });
}

/** Dev only: keep the screen the model just wrote for a saved product, to replay when the model is down. */
export async function captureScreen(question: string, responseMessages: ModelMessage[]) {
  if (process.env.CAPTURE_SCREENS !== "1") return;
  const q = snapshotKey(question);
  const product = ["Sony WH-1000XM6", "AirPods Pro 3", "Steam Deck OLED", "Nintendo Switch 2", "Dyson V15 Detect", "Kindle Paperwhite"].find(
    (p) => q.includes(snapshotKey(p)),
  );
  if (!product || /\bvs\b|compare/i.test(question)) return;
  const text = responseMessages
    .filter((m) => m.role === "assistant")
    .map((m) => (typeof m.content === "string" ? m.content : m.content.map((p) => (p.type === "text" ? p.text : "")).join("")))
    .join("")
    .trim();
  if (text.length < 200) return;
  byKey[snapshotKey(product)] = { product, text, capturedAt: new Date().toISOString() };
  await writeFile(path.join(process.cwd(), "src/data/screens.json"), JSON.stringify(byKey, null, 2) + "\n");
}
