"use client";

import { ToolCallTimeline, type ToolActivity, type ToolCallTimelineComponent } from "@openuidev/react-ui";
import { Check, ChevronDown, Loader2, Play, ShoppingCart, Store, X, Youtube, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";

interface TraceCall {
  source: string;
  endpoint: string;
  status: "running" | "done" | "failed";
  items: number;
  seconds: number;
  costUsd: number | null;
  cached?: boolean;
  error?: string;
  sample?: string[];
}

interface TraceResult {
  product?: string;
  done?: boolean;
  replayedFrom?: string;
  replay?: boolean;
  paused?: boolean;
  savedProducts?: string[];
  pricesReplayedFrom?: string;
  error?: string;
  monid?: { calls?: TraceCall[]; totalSeconds?: number; totalCostUsd?: number; newCostUsd?: number; fromCache?: boolean };
}

// The calls research_product always starts with, shown as queued before the first update lands.
const PLANNED: TraceCall[] = [
  { source: "Reddit posts", endpoint: "crawl4ai /reddit/search", status: "running", items: 0, seconds: 0, costUsd: null },
  { source: "YouTube reviews", endpoint: "crawl4ai /youtube/search", status: "running", items: 0, seconds: 0, costUsd: null },
  { source: "Store prices", endpoint: "serpapi /bing/shopping", status: "running", items: 0, seconds: 0, costUsd: null },
  { source: "Amazon listings", endpoint: "serpapi /amazon/search", status: "running", items: 0, seconds: 0, costUsd: null },
];

function parse(activity: ToolActivity): TraceResult | null {
  if (typeof activity.result !== "string") return null;
  try {
    return JSON.parse(activity.result) as TraceResult;
  } catch {
    return null;
  }
}

function sourceIcon(source: string): ReactNode {
  if (source.startsWith("Reddit")) return <span className="monid-trace__reddit">r/</span>;
  if (source.startsWith("YouTube")) return <Youtube size={14} />;
  if (source.startsWith("Amazon")) return <ShoppingCart size={14} />;
  if (source.startsWith("Store")) return <Store size={14} />;
  return <Play size={14} />;
}

const unitOf = (source: string) =>
  source.startsWith("Reddit comments") ? "comments" : source.startsWith("Reddit") ? "threads" : source.startsWith("YouTube") ? "videos" : source.startsWith("Amazon") ? "listings" : "offers";

const money = (usd: number) => `$${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(3)}`;

function MonidTrace({ activity }: { activity: ToolActivity }) {
  const result = parse(activity);
  const input = activity.input as { product?: string } | undefined;
  const product = result?.product ?? input?.product ?? "product";
  const calls = result?.monid?.calls?.length ? result.monid.calls : PLANNED;
  const running = !result?.done && !result?.error && activity.status !== "error";
  const total = calls.reduce((sum, c) => sum + (c.cached ? 0 : (c.costUsd ?? 0)), 0);
  const reused = calls.filter((c) => c.cached).length;
  const finished = calls.filter((c) => c.status !== "running").length;
  // Live: every call ticks in. Done: fold into one line so the verdict leads; tap to see the calls again.
  const [open, setOpen] = useState(false);
  const expanded = running || open;

  if (result?.paused) {
    return (
      <div className="monid-trace">
        <div className="monid-trace__head">
          <Zap size={14} className="monid-trace__zap" />
          <span className="monid-trace__title">
            No saved receipts for <b>{product}</b>
          </span>
          <span className="monid-trace__via">via Monid</span>
        </div>
        <div className="monid-trace__note">
          Live Monid calls are paused in this demo. Saved receipts are ready for {result.savedProducts?.join(", ")}.
        </div>
      </div>
    );
  }

  return (
    <div className="monid-trace" data-running={running || undefined} data-collapsed={!expanded || undefined}>
      <div className="monid-trace__head">
        <Zap size={14} className="monid-trace__zap" />
        <span className="monid-trace__title">
          {result?.replay ? (running ? "Replaying saved receipts for" : "Saved receipts for") : running ? "Checking the receipts for" : "Receipts for"}{" "}
          <b>{product}</b>
        </span>
        <span className="monid-trace__via">via Monid</span>
        <span className="monid-trace__spacer" />
        <span className="monid-trace__meta">
          {finished}/{calls.length} calls
          {result?.replay
            ? " · saved run, no new cost"
            : `${result?.monid?.totalSeconds ? ` · ${result.monid.totalSeconds}s` : ""}${total > 0 ? ` · ${money(total)}${running ? " so far" : ""}` : ""}${
                reused > 0 && !running ? ` · ${reused === calls.length ? "all" : reused} reused, no new cost` : ""
              }`}
        </span>
      </div>
      {!running && (
        <button type="button" className="monid-trace__toggle" onClick={() => setOpen(!open)} aria-expanded={expanded}>
          <span className="monid-trace__chips">
            {calls.map((call) => (
              <span key={call.source} className="monid-trace__chip" data-status={call.status} title={call.endpoint}>
                {sourceIcon(call.source)} {call.status === "failed" ? (call.error?.includes("out of credit") ? "no credit" : "failed") : `${call.items} ${unitOf(call.source)}`}
              </span>
            ))}
          </span>
          <span className="monid-trace__more">
            {expanded ? "Hide calls" : `See the ${calls.length} calls`} <ChevronDown size={13} />
          </span>
        </button>
      )}
      {expanded && (
      <ul className="monid-trace__rows">
        {calls.map((call) => (
          <li key={call.source} className="monid-trace__row" data-status={call.status}>
            <span className="monid-trace__icon">{sourceIcon(call.source)}</span>
            <span className="monid-trace__source">{call.source}</span>
            <code className="monid-trace__endpoint">{call.endpoint}</code>
            <span className="monid-trace__status">
              {call.status === "running" && <Loader2 size={13} className="monid-trace__spin" />}
              {call.status === "done" && (
                <>
                  <Check size={13} /> {call.items} results · {call.cached ? "reused" : `${call.seconds}s`}
                </>
              )}
              {call.status === "failed" && (
                <span title={call.error}>
                  <X size={13} /> {call.error?.includes("out of credit") ? "no credit" : "failed"}
                </span>
              )}
            </span>
            {!running && call.sample?.length ? (
              <span className="monid-trace__sample">
                {call.sample.map((line, i) => (
                  <span key={i}>{line}</span>
                ))}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      )}
      {result?.replayedFrom && (
        <div className="monid-trace__note">
          {result.replay
            ? "Demo mode: these are real Monid results saved on "
            : "Live sources came back empty, so this replays data fetched through Monid on "}
          {new Date(result.replayedFrom).toLocaleDateString()}.
        </div>
      )}
      {result?.pricesReplayedFrom && (
        <div className="monid-trace__note">
          Live prices were unavailable, so prices come from a Monid snapshot taken{" "}
          {new Date(result.pricesReplayedFrom).toLocaleDateString()}.
        </div>
      )}
      {!running && calls.some((c) => c.error?.includes("out of credit")) && (
        <div className="monid-trace__note">The Monid wallet ran out of credit, so some sources were skipped.</div>
      )}
      {result?.error && <div className="monid-trace__note">Research failed: {result.error}</div>}
    </div>
  );
}

/** Shows research_product as a live Monid trace; every other tool keeps the stock timeline. */
export const MonidAwareTimeline: ToolCallTimelineComponent = ({ activities, steps, isLast, awaitingResponse }) => {
  const research = activities.filter((a) => a.toolName === "research_product");
  const others = activities.filter((a) => a.toolName !== "research_product");
  const otherSteps = steps.filter((s) => s.type === "text" || s.activity.toolName !== "research_product");
  return (
    <>
      {research.length > 0 && (
        <div className="monid-trace__stack">
          {research.map((activity) => (
            <MonidTrace key={activity.id} activity={activity} />
          ))}
        </div>
      )}
      {others.length > 0 && (
        <ToolCallTimeline activities={others} steps={otherSteps} isLast={isLast} awaitingResponse={awaitingResponse} />
      )}
    </>
  );
};
