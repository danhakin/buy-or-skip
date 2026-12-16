"use client";

import { parseMessage } from "@openuidev/react-lang";
import type { UserMessageComponent } from "@openuidev/react-ui";
import { ScanSearch, Swords } from "lucide-react";

/** The text the person typed or tapped, without the form values OpenUI appends. */
export function textOf(content: unknown): string {
  if (typeof content === "string") {
    const parsed = parseMessage(content, { streaming: false }) as { content?: string };
    const text = (parsed.content ?? content).replace(/<context>[\s\S]*<\/context>\s*$/, "");
    return text.replace(/^<content[^>]*>([\s\S]*)<\/content>\s*$/, "$1").trim();
  }
  if (Array.isArray(content)) {
    return content
      .map((p) => (p && typeof p === "object" && "text" in p ? String((p as { text: unknown }).text ?? "") : ""))
      .join(" ")
      .trim();
  }
  return "";
}

/** For a submitted form, the longest text the person typed (their argument), from the attached values. */
function typedValue(content: unknown): string | null {
  if (typeof content !== "string") return null;
  let best: string | null = null;
  for (const m of content.matchAll(/"([^"\\]{8,400})"/g)) {
    const v = m[1];
    if (/^[\w$.-]+$/.test(v)) continue; // keys and ids, not prose
    if (!best || v.length > best.length) best = v;
  }
  return best;
}

export const PRODUCT_ASK = /^(should i (buy|get)|is (the|it)|compare|.+\bvs\.?\b|.+ worth (it|the money))/i;

/**
 * Burn the chat: the person's message is not a chat bubble but the header of the screen it opens.
 * A product question opens a verdict screen; anything else is a move in the argument.
 * Keeps the stock class names so the thread still pins each new screen to the top.
 */
export const ScreenHeader: UserMessageComponent = ({ message }) => {
  const text = textOf(message.content);
  const isAsk = PRODUCT_ASK.test(text);
  return (
    <div className="openui-agent-thread-message-user screen-head" data-kind={isAsk ? "ask" : "move"}>
      <div className="openui-agent-thread-message-user__content screen-head__content">
        <span className="screen-head__label">
          {isAsk ? <ScanSearch size={13} /> : <Swords size={13} />}
          {isAsk ? "Verdict" : "Your move"}
        </span>
        <span className="screen-head__text">{text === "Here's my case" ? (typedValue(message.content) ?? text) : text}</span>
      </div>
    </div>
  );
};
