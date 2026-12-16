"use client";

import { useEffect } from "react";

const SCORE = /^(\d{1,3})\/100$/;
const DURATION_MS = 900;

/** The struck-through old score in the same verdict row, if this is a round screen. */
function previousScore(el: Element): number | null {
  let row: Element | null = el;
  for (let i = 0; i < 4 && row; i++) {
    row = row.parentElement;
    if (!row) break;
    for (const candidate of row.querySelectorAll("*")) {
      if (candidate === el || candidate.children.length) continue;
      const m = candidate.textContent?.trim().match(SCORE);
      if (m && getComputedStyle(candidate).textDecorationLine.includes("line-through")) return Number(m[1]);
    }
  }
  return null;
}

function animate(el: HTMLElement, to: number) {
  const text = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE) as Text | undefined;
  if (!text) return;
  const from = previousScore(el) ?? Math.max(0, to - 40);
  if (from === to) return;
  const start = performance.now();
  el.classList.add("score-counting");
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / DURATION_MS);
    const eased = 1 - Math.pow(1 - t, 3);
    // Only touch the node while it still shows our own frames; React's own text wins.
    if (!text.isConnected) return;
    text.nodeValue = `${Math.round(from + (to - from) * eased)}/100`;
    if (t < 1) requestAnimationFrame(step);
    else {
      text.nodeValue = `${to}/100`;
      el.classList.remove("score-counting");
      el.classList.add("score-landed");
    }
  };
  requestAnimationFrame(step);
}

/**
 * Scores on a freshly rendered screen count up (from 0-ish on a verdict, from the old score on a
 * round), so the moment the verdict moves is visible instead of scrolling past.
 */
export function useScoreCountUp() {
  useEffect(() => {
    const seen = new WeakSet<Element>();
    // Scores already on the page (an opened history thread) do not animate.
    let armed = false;
    const scan = () => {
      document
        .querySelectorAll<HTMLElement>(".openui-shell-thread-message-assistant:not(:has(~ .openui-shell-thread-message-assistant)) *")
        .forEach((el) => {
          if (seen.has(el) || el.children.length) return;
          const m = el.textContent?.trim().match(SCORE);
          if (!m) return;
          seen.add(el);
          if (!armed || getComputedStyle(el).textDecorationLine.includes("line-through")) return;
          animate(el, Number(m[1]));
        });
    };
    scan();
    armed = true;
    const observer = new MutationObserver(scan);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
}
