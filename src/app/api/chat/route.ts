import librarySpec from "@/generated/spec.json";
import { createOpenAI } from "@ai-sdk/openai";
import { generateSystemPrompt } from "@openuidev/lang-core";
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  stepCountIs,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";

import { requiredEnv } from "@/lib/env";
import { storeTurn } from "@/lib/history";
import { resolveRequestedModel } from "@/lib/models";
import { ownsThread } from "@/lib/openui";
import { captureScreen, modelBlocked, noteGatewayRefusal, replayScreenStream, savedScreenFor } from "@/lib/screen-cache";
import { liveAllowed, toolsFor } from "@/lib/tools";

// The generated spec carries the library and its prompt options; generateSystemPrompt takes them separately.
const { promptOptions, ...library } = librarySpec;

export const runtime = "nodejs";
// Research (~10-15s) plus a streamed screen (~20-30s); leave headroom on serverless hosts.
export const maxDuration = 120;

const apiKey = requiredEnv("THESYS_API_KEY");
const openai = createOpenAI({ baseURL: "https://api.thesys.dev/v1", apiKey });

/**
 * Optional fallback when the Gateway refuses (e.g. its free-model daily quota is used up):
 * Nebius Token Factory's OpenAI-compatible API, with NEBIUS_API_KEY (and optionally NEBIUS_MODEL).
 */
const fallback = process.env.NEBIUS_API_KEY
  ? {
      provider: createOpenAI({ baseURL: "https://api.tokenfactory.nebius.com/v1", apiKey: process.env.NEBIUS_API_KEY, name: "nebius" }),
      model: process.env.NEBIUS_MODEL || "moonshotai/Kimi-K2.5",
    }
  : null;

export async function POST(req: Request) {
  const {
    messages,
    threadId,
    model: requestedModel,
    live,
  } = (await req.json()) as {
    messages?: UIMessage[];
    threadId?: string;
    model?: unknown;
    live?: unknown;
  };

  if (!Array.isArray(messages) || messages.length === 0) {
    return badRequest("messages must be a non-empty UIMessage[]");
  }

  if (typeof threadId !== "string" || !threadId.trim()) {
    return badRequest("threadId is required");
  }

  if (!(await ownsThread(threadId, req.signal))) {
    return Response.json({ error: { message: "Thread not found" } }, { status: 404 });
  }

  // CHAT_MODEL pins the model server-side (the UI no longer offers a picker).
  const model = process.env.CHAT_MODEL || resolveRequestedModel(requestedModel);
  if (!model) {
    return badRequest("model is not available in this agent");
  }

  const modelMessages = await convertToModelMessages(messages);
  const question = modelMessages.at(-1);
  if (question?.role !== "user") {
    return badRequest("messages must end with a user message");
  }

  // When the model is down for the day, a first question about a saved product gets its saved screen.
  const textOf = (m: (typeof modelMessages)[number]) =>
    typeof m.content === "string" ? m.content : m.content.map((p) => ("text" in p ? p.text : "")).join(" ");
  const userTexts = modelMessages.filter((m) => m.role === "user").map(textOf);
  const saved = savedScreenFor(userTexts);
  const replaySaved = async () => {
    await storeTurn(threadId, [question!, { role: "assistant", content: saved!.text }]).catch(() => {});
    return replayScreenStream(saved!);
  };

  const run = (useFallback: boolean) => {
    const result = streamText({
      model: useFallback && fallback ? fallback.provider.chat(fallback.model) : openai.chat(model),
      system: generateSystemPrompt({ cloud: true, library, promptOptions }),
      messages: modelMessages,
      tools: toolsFor(liveAllowed(live)),
      stopWhen: stepCountIs(14),
      // Gateway already retries and falls back between providers; a refusal such as
      // "needs credits" should show at once, not after three slow retries.
      maxRetries: useFallback ? 1 : 0,
      ...(useFallback ? {} : { reasoning: "low" as const }),
      abortSignal: req.signal,
      // Save the completed turn so OpenUI Cloud storage can reload the thread.
      // Only the new user message and this turn's replies; never the replayed history.
      onEnd: async ({ responseMessages }) => {
        try {
          await storeTurn(threadId, [question, ...responseMessages]);
          if (!useFallback) await captureScreen(userTexts, responseMessages);
        } catch (error) {
          console.error("Failed to save the turn to OpenUI Cloud:", error);
        }
      },
    });
    return toUIMessageStream({ stream: result.stream, onError: gatewayMessage });
  };

  // Gateway's free model is out for the day: go straight to the fallback model, or the saved screen.
  if (modelBlocked()) {
    if (fallback) return createUIMessageStreamResponse({ stream: run(true) });
    if (saved) return createUIMessageStreamResponse({ stream: await replaySaved() });
  }

  const uiStream = run(false);
  if (!fallback && !saved) return createUIMessageStreamResponse({ stream: uiStream });

  // A quota refusal before anything was shown switches to the fallback model, or the saved screen.
  return createUIMessageStreamResponse({
    stream: createUIMessageStream({
      execute: async ({ writer }) => {
        const held: Parameters<typeof writer.write>[0][] = [];
        let passing = false;
        const reader = uiStream.getReader();
        for (;;) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          if (passing) {
            writer.write(chunk);
            continue;
          }
          if (chunk.type === "start" || chunk.type === "start-step") {
            held.push(chunk);
            continue;
          }
          if (chunk.type === "error" && modelBlocked()) {
            writer.merge(fallback ? run(true) : await replaySaved());
            return;
          }
          passing = true;
          held.forEach((c) => writer.write(c));
          writer.write(chunk);
        }
        if (!passing) held.forEach((c) => writer.write(c));
      },
    }),
  });
}

/** Gateway's own refusal text (it says which limit was hit and when it resets), else the error message. */
function gatewayMessage(error: unknown): string {
  const message = rawGatewayMessage(error);
  noteGatewayRefusal(message);
  // Visitors get a short product-voiced line; the Gateway's full text goes to the server log.
  if (/free-model requests/i.test(message)) {
    console.warn("[gateway]", message);
    return "Live research is busy right now. Try one of the products on the home screen.";
  }
  return message;
}

function rawGatewayMessage(error: unknown): string {
  const e = error as { data?: { message?: unknown }; responseBody?: unknown; message?: unknown; lastError?: unknown };
  if (e?.lastError) return rawGatewayMessage(e.lastError);
  if (typeof e?.data?.message === "string") return e.data.message;
  if (typeof e?.responseBody === "string") {
    try {
      const body = JSON.parse(e.responseBody) as { message?: unknown; error?: { message?: unknown } };
      const msg = body.message ?? body.error?.message;
      if (typeof msg === "string") return msg;
    } catch {
      // not JSON; fall through
    }
  }
  return error instanceof Error ? error.message : String(error);
}

function badRequest(message: string): Response {
  return Response.json({ error: { message } }, { status: 400 });
}
