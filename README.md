# Buy or Skip

**The AI that tries to talk you out of buying. With receipts.**

Name a product you're about to buy. Buy or Skip pulls what real owners say on Reddit, the top YouTube
reviews and live prices through [Monid](https://monid.ai), shows every call as it lands, and answers
with one decision screen: a **BUY / WAIT / SKIP** verdict and a score, the case against with verbatim owner
quotes, where to buy, and alternatives. Think it's wrong? **Argue back.** Each pushback is a new screen
where the verdict moves, or doesn't: restating the price is "already priced in", new facts about how
you'll use it can flip it to BUY.

Built for the [OpenUI Buildathon "Burn The Chat"](https://www.burnthechat.com) (Application track + Best Use of Monid).
Live: https://buy-or-skip-hazel.vercel.app

## How it works

- **Monid, live and visible.** One `research_product` tool runs six Monid calls in parallel
  (`crawl4ai /reddit/search` → `/reddit/post-comments` for the two busiest on-topic threads,
  `crawl4ai /youtube/search`, `serpapi /bing/shopping`, `serpapi /amazon/search`) for about $0.03 a
  product. It streams a trace of each call (endpoint, results, time, cost) that the app renders above the
  answer. Follow-ups can use `monid_discover` / `monid_run` to reach any other Monid endpoint.
- **OpenUI renders every answer as a screen.** The model writes OpenUI Lang: a verdict hero whose score
  re-weights live when you tap what matters to you, stat cards, owner quotes, YouTube embeds, a price table,
  alternatives, and an "Argue with me" card. Argument rounds are their own screens (old score struck through,
  new verdict, the quotes that decided it, confetti if you win).
- **Burn the chat: one screen at a time.** No transcript, no bubbles, no chat composer on results. A
  step bar (Verdict › Round 1 › Round 2) replaces the history: each argument slides in a new screen that
  replaces the last, and you can step back. Home is a search box plus product tiles.
- **Honest by construction.** Quotes must be word-for-word from fetched comments; prices, ratings and
  video ids come only from tool results; reused (cached) calls are labelled and cost nothing new.
- **Demo-safe, no surprise spend.** Real Monid runs for six products are saved (`scripts/snapshot.ts`).
  By default the app replays them, labelled "Saved receipts · demo mode", and offers them for any other
  product. Live Monid calls run when the server sets `MONID_LIVE=1`, or for a page opened with `?live=1`
  (set `MONID_LIVE_PARAM=0` to disable that). Live runs fall back to the saved data, labelled, if sources fail. If the model itself is unavailable
  (e.g. the Gateway's free daily quota is used up), saved products replay a saved verdict screen
  (`src/data/screens.json`, harvested from stored threads with `scripts/harvest-screens.ts`).

```
user ─▶ Next.js /api/chat ─▶ OpenUI Gateway (free Gemini, streams OpenUI Lang)
                │                      ▲
                └── research_product ─▶ Monid ─▶ Reddit · YouTube · Bing Shopping · Amazon
                         └─ live trace ─▶ custom ToolCallTimeline (src/components/monid-trace.tsx)
```

Key files: `src/lib/library.ts` (screen and argument rules), `src/lib/research.ts` (parallel Monid
research), `src/lib/monid.ts` (Monid client), `src/components/monid-trace.tsx` (live receipts).

## Run it

```bash
npm install
cp .env.example .env   # add THESYS_API_KEY and MONID_API_KEY
npm run dev
```

- `THESYS_API_KEY`: from [console.thesys.dev/keys](https://console.thesys.dev/keys) (free models included).
- `MONID_API_KEY`: from the [Monid dashboard](https://monid.ai).

## License

MIT
