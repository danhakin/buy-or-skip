"use client";

import { useThread, useThreadList } from "@openuidev/react-ui";
import { Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { BRAND_LOGO } from "@/lib/starters";
import { PRODUCT_ASK, textOf } from "./screen-header";

type Step = { label: string; title: string };

/** One step per screen: a product question opens a verdict, anything after it is a round. */
function stepsOf(messages: { role: string; content?: unknown }[]): Step[] {
  let round = 0;
  return messages
    .filter((m) => m.role === "user")
    .map((m) => {
      const text = textOf(m.content);
      if (PRODUCT_ASK.test(text)) {
        round = 0;
        return { label: /\bvs\.?\b|^compare/i.test(text) ? "Compare" : "Verdict", title: text };
      }
      round += 1;
      return { label: `Round ${round}`, title: text };
    });
}

/** Shows screen `index` (its header and everything up to the next header); hides the rest. */
function showScreen(index: number | null) {
  const list = document.querySelector<HTMLElement>(".openui-agent-thread-messages");
  if (!list) return;
  list.classList.toggle("viewing-past", index !== null);
  let screen = -1;
  for (const el of Array.from(list.children)) {
    if (el.classList.contains("screen-head")) screen += 1;
    el.classList.toggle("screen-off", index !== null && screen !== index);
  }
  document.querySelector(".openui-agent-thread-scroll-area")?.scrollTo({ top: 0 });
}

/**
 * Burn the chat: no transcript. The app shows one screen at a time (the latest by default);
 * this bar names each screen (Verdict, Round 1, …), lets you step back, and starts a new verdict.
 */
export function ScreenNav({ compact = false }: { compact?: boolean }) {
  const messages = useThread((s) => s.messages);
  const switchToNewThread = useThreadList((s) => s.switchToNewThread);
  const steps = useMemo(() => stepsOf(messages as { role: string; content?: unknown }[]), [messages]);
  // Which past screen is open, remembered with the screen count it was picked at:
  // a new screen always brings you back to the latest one.
  const [picked, setPicked] = useState<{ index: number; of: number } | null>(null);
  const viewing = picked && picked.of === steps.length ? picked.index : null;
  const setViewing = (index: number | null) => setPicked(index === null ? null : { index, of: steps.length });
  useEffect(() => {
    showScreen(viewing);
  }, [viewing, messages]);

  return (
    <nav className="screen-nav" data-compact={compact || undefined} aria-label="Screens">
      <img src={BRAND_LOGO} alt="" className="screen-nav__logo" />
      {(!compact || steps.length === 0) && <span className="screen-nav__brand">Buy or Skip</span>}
      {steps.length > 0 && (
        <ol className="screen-nav__steps">
          {steps.map((step, i) => {
            const current = viewing === null ? i === steps.length - 1 : i === viewing;
            return (
              <li key={i}>
                <button
                  type="button"
                  className="screen-nav__step"
                  aria-current={current ? "step" : undefined}
                  title={step.title}
                  onClick={() => setViewing(i === steps.length - 1 ? null : i)}
                >
                  {step.label}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      <span className="screen-nav__spacer" />
      {steps.length > 0 && !compact && (
        <button type="button" className="screen-nav__new" onClick={() => switchToNewThread()}>
          <Plus size={14} /> New verdict
        </button>
      )}
    </nav>
  );
}
