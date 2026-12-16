"use client";

import { useScoreCountUp } from "./score-count-up";
import { BrandWordmark } from "@/components/brand-wordmark";
import { MonidAwareTimeline } from "@/components/monid-trace";
import { ScreenHeader } from "@/components/screen-header";
import { DEFAULT_MODEL } from "@/lib/models";
import { BRAND_LOGO, PROMPT_TEMPLATES, STARTERS } from "@/lib/starters";
import { library, ThemeProvider } from "@openuidev/intelligent-ui-library";
import { useEffect } from "react";
import {
  AgentInterface,
  fetchLLM,
  useOpenuiCloudStorage,
  useThemeModePreference,
  vercelAIAdapter,
  vercelAIMessageFormat,
} from "@openuidev/react-ui";

export default function CloudChat() {
  // Follows the system theme until the footer toggle is first used, then
  // remembers the choice.
  const { setPreference, mode } = useThemeModePreference();
  useWelcomePlaceholder("What are you about to buy?");
  useScoreCountUp();
  // The route returns the AI SDK's native UIMessage stream, so the browser
  // decodes it with the SDK's own adapter and message format.
  const llm = fetchLLM({
    url: "/api/chat",
    streamAdapter: vercelAIAdapter(),
    messageFormat: vercelAIMessageFormat,
    // ?live=1 asks for live Monid calls (demo recording); otherwise saved runs are replayed.
    body: { model: DEFAULT_MODEL, live: typeof window !== "undefined" && new URLSearchParams(window.location.search).get("live") === "1" },
  });

  const storage = useOpenuiCloudStorage({
    token: "/api/frontend-token",
    apiBaseUrl: "https://api.thesys.dev",
    features: { artifact: false },
  });

  return (
    <ThemeProvider mode={mode}>
      <AgentInterface
        storage={storage}
        llm={llm}
        componentLibrary={library}
        components={{ ToolCallTimeline: MonidAwareTimeline, UserMessage: ScreenHeader }}
        logoUrl={BRAND_LOGO}
        theme={{ mode }}
        starters={STARTERS}
      >
        <AgentInterface.SidebarHeader agentName={<BrandWordmark mode={mode} />} />
        <AgentInterface.SidebarFooter>
          <AgentInterface.ThemeModeToggle mode={mode} onModeChange={setPreference} />
        </AgentInterface.SidebarFooter>
        <AgentInterface.MobileHeader agentName="Buy or Skip" />
        <AgentInterface.ThreadHeader
          showChatTitle={false}
          start={<span className="tagline">The AI that tries to talk you out of buying</span>}
        />
        <AgentInterface.Composer placeholder="Name a product, or argue back…" />
        <AgentInterface.Welcome
          image={{ url: BRAND_LOGO }}
          title="About to buy something?"
          description="I'll try to talk you out of it, with receipts from real owners and live prices via Monid. Argue back and win."
          promptTemplates={PROMPT_TEMPLATES}
          startersTabLabel="Try one"
          starterVariant="card"
          glowAnimation
        />
      </AgentInterface>
    </ThemeProvider>
  );
}

/** The welcome composer has no placeholder prop, so set it on the rendered textarea. */
function useWelcomePlaceholder(text: string) {
  useEffect(() => {
    const apply = () =>
      document.querySelectorAll<HTMLTextAreaElement>('textarea[placeholder="Ask anything..."]').forEach((el) => {
        el.placeholder = text;
      });
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [text]);
}
