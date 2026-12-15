# Buy or Skip

**Name a product. Get a decision screen, not a chat reply.**

Buy or Skip turns "should I buy this?" into one interactive screen built from live data:
what real owners say on Reddit, the best YouTube reviews, and current prices, with a clear
**BUY / WAIT / SKIP** verdict and a score you can re-weight by what matters to you.
You tap to compare, find cheaper options or check if it's worth waiting, instead of typing.

Built for the [OpenUI Buildathon "Burn The Chat"](https://www.burnthechat.com) (Application track).

## How it works

- **OpenUI** renders every answer as a streamed screen (verdict hero, sentiment stats, owner quotes,
  embedded YouTube reviews, price table, alternatives, a fit-check control and follow-up buttons).
- **Monid** gives the agent one key for live data: it discovers the right Reddit, YouTube,
  Google Shopping and Amazon endpoints at runtime (`/v1/discover/endpoints`, `/v1/inspect`) and runs
  them (`/v1/run`), in parallel.
- **OpenUI Gateway** serves the model and checks the OpenUI Lang stream against the component library.

```
user ─▶ Next.js /api/chat ─▶ OpenUI Gateway (LLM, streams OpenUI Lang)
                │                      ▲
                └── tools ─▶ Monid ────┘  Reddit · YouTube · Google Shopping · Amazon
```

Key files: `src/lib/library.ts` (screen rules), `src/lib/tools.ts` (agent tools),
`src/lib/monid.ts` (Monid client with polling and caching).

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
