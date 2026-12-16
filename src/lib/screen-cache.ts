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

type SavedScreen = { product: string; text: string; capturedAt: string; rounds?: Record<string, string> };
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

/** What the person said, without the OpenUI context a button click carries. */
export const saidText = (text: string) => (text.match(/openui:content\s*([\s\S]*?)\s*\]\]>openui:context/)?.[1] ?? text).trim();

const savedFor = (question: string) => {
  const q = snapshotKey(saidText(question));
  const key = Object.keys(byKey).find((k) => q.includes(k));
  return key ? { ...byKey[key], key } : null;
};

// The Argue form sends this with whatever the person typed, so its answer can't be reused.
const FREE_TEXT = /^here's my case/i;

/**
 * The saved screen for this turn, if there is one: the verdict for a first question about a saved
 * product, or a saved argument round for a pushback button on that verdict.
 */
export function savedScreenFor(userTexts: string[]): (SavedScreen & { key: string; round?: boolean }) | null {
  const first = userTexts[0] && savedFor(userTexts[0]);
  if (!first) return null;
  if (userTexts.length === 1) return first;
  if (/\bvs\b|compare/i.test(userTexts[0]) || FREE_TEXT.test(saidText(userTexts.at(-1)!))) return null;
  const round = first.rounds?.[snapshotKey(saidText(userTexts.at(-1)!))];
  // A saved round was written as Round 1; number it by where the person is in the argument.
  const text = round?.replace(/Title\("Round 1:/, `Title("Round ${userTexts.length - 1}:`);
  return { ...first, text: text ?? pausedRound(first), round: true };
}

/** A short screen for an argument with no saved round: offer the pushbacks that have one. */
function pausedRound(saved: SavedScreen) {
  const ready = [...saved.text.matchAll(/Button\("([^"]+)", @ToAssistant\("([^"]+)"\)/g)]
    .map((m) => m[2])
    .filter((said) => saved.rounds?.[snapshotKey(said)]);
  const quote = (t: string) => JSON.stringify(t);
  const buttons = ready.map((said) => `Button(${quote(said)}, @ToAssistant(${quote(said)}), "outline", null, "sm")`);
  const tail = buttons.length
    ? `Text("Live arguing is busy right now, so I can't weigh a new point. These ones I can answer:", "sm", "muted"), Row([${buttons.join(", ")}], 2, null, null, true)`
    : `Text("Live arguing is busy right now, so I can't weigh a new point. Your verdict still stands.", "sm", "muted")`;
  return ["```openui-lang", `root = Card([Title("Round paused", "lg"), ${tail}])`, "```"].join("\n");
}

/** Streams the saved Monid run (as the research_product tool result) and the saved screen. */
export function replayScreenStream(saved: SavedScreen & { round?: boolean }) {
  const snap = saved.round ? null : findSnapshot(saved.product);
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
export async function captureScreen(userTexts: string[], responseMessages: ModelMessage[]) {
  if (process.env.CAPTURE_SCREENS !== "1") return;
  const q = snapshotKey(saidText(userTexts[0] ?? ""));
  const product = ["Sony WH-1000XM6", "AirPods Pro 3", "Steam Deck OLED", "Nintendo Switch 2", "Dyson V15 Detect", "Kindle Paperwhite"].find(
    (p) => q.includes(snapshotKey(p)),
  );
  if (!product || /\bvs\b|compare/i.test(userTexts[0])) return;
  const text = responseMessages
    .filter((m) => m.role === "assistant")
    .map((m) => (typeof m.content === "string" ? m.content : m.content.map((p) => (p.type === "text" ? p.text : "")).join("")))
    .join("")
    .trim();
  if (text.length < 200) return;
  const key = snapshotKey(product);
  if (userTexts.length === 1) byKey[key] = { product, text, capturedAt: new Date().toISOString() };
  else if (byKey[key] && userTexts.length === 2 && !FREE_TEXT.test(saidText(userTexts[1]))) {
    byKey[key].rounds = { ...byKey[key].rounds, [snapshotKey(saidText(userTexts[1]))]: text };
  } else return;
  await writeFile(path.join(process.cwd(), "src/data/screens.json"), JSON.stringify(byKey, null, 2) + "\n");
}
