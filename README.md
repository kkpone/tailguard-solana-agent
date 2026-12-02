# TailGuard — Autonomous Solana Risk, Swap Price-Guard & Treasury Agent

> **Long Tail Solana Hackathon · AI Agents Track**  
> Market, DEX pool, and OHLCV data powered by **[CoinGecko API](https://www.coingecko.com/en/api)** · Live onchain verification via **Solana Mainnet RPC** & **Jupiter Swap API**.

**TailGuard** is an autonomous, zero-hallucination AI agent and execution safety layer for Solana's long-tail markets. Every risk score, swap decision, pool alert, and treasury check is backed by live CoinGecko API endpoints and live Solana Mainnet RPC calls — with an auditable provenance trail on every response.

- **Live Web App:** [https://kkpone.github.io/tailguard-solana-agent/](https://kkpone.github.io/tailguard-solana-agent/)
- **Interfaces:** Interactive Web Dashboard · CLI + 24/7 Watchdog · **MCP Server** (Claude Code / Codex / Cursor / Solana Agent Kit) · **Solana Actions (Blinks)**
- **Zero-Key Quickstart:** Runs end-to-end immediately with no API keys required, and upgrades seamlessly when you provide a CoinGecko Analyst/Pro/Demo key or an OpenAI-compatible LLM key.

---

## Why TailGuard?

Autonomous Solana agents face four concrete failure modes on long-tail tokens:

1. **Unverified token risk** — LLM agents hallucinate market caps or miss active Solana `mintAuthority`, `freezeAuthority`, or Token-2022 `permanentDelegate` extensions.
2. **Bad swap execution** — Trading agents blindly execute Jupiter quotes without checking whether execution price drifted from CoinGecko benchmarks or whether pool reserves can absorb the order.
3. **Noisy new-pool feeds** — Hundreds of Solana pools launch every hour; most have thin liquidity or live rug authorities.
4. **Unmonitored DAO / agent treasuries** — Multi-token Solana wallets drift outside stablecoin runway or single-asset concentration limits.

TailGuard solves all four in one cohesive, grounded agent runtime.

---

## Screenshots

### 1. Grounded Token Due-Diligence Agent
Live CoinGecko price, 24h volume, FDV, CoinGecko Onchain 15m OHLCV trajectory, top Solana DEX pools, live Solana RPC `mintAuthority` / `freezeAuthority` verification, and a clickable provenance trail.

![TailGuard Token Due-Diligence](docs/screenshots/01_token_audit.png)

### 2. Autonomous Swap Price-Guard (Pre-Trade Execution Gate)
Compares live Jupiter swap quotes against CoinGecko benchmark prices (in bps), DEX price impact, pool reserve depth, and Solana authorities — returning a deterministic `ALLOW`, `WARN`, or `BLOCK` verdict.

![TailGuard Swap Price-Guard](docs/screenshots/02_swap_guard.png)

### 3. Autonomous 24/7 Solana Pool Scout
Screens live Solana trending or brand-new pools from CoinGecko Onchain, batch-verifies SPL / Token-2022 authorities via Solana `getMultipleAccounts`, and classifies each pool as `PASS`, `WATCH`, or `REJECT`.

![TailGuard Autonomous Pool Scout](docs/screenshots/03_pool_scout.png)

### 4. Solana Wallet & Treasury Policy Agent
Connects to Phantom / Solflare (or inspects any public Solana address), fetches live SOL + SPL + Token-2022 balances from Solana Mainnet RPC, prices every holding via CoinGecko Onchain, and evaluates runway & concentration policies.

![TailGuard Wallet Treasury Agent](docs/screenshots/04_treasury_agent.png)

---

## How CoinGecko API Is Used

TailGuard supports **CoinGecko Pro / Analyst** (`pro-api.coingecko.com/api/v3` + `/onchain`), **Demo** (`api.coingecko.com/api/v3`), and **public CoinGecko Onchain** endpoints automatically (configured via `COINGECKO_API_KEY` and `COINGECKO_API_TIER`):

| Agent Capability | CoinGecko Endpoints Used | Purpose |
| --- | --- | --- |
| Token Due-Diligence | `/networks/solana/tokens/{mint}?include=top_pools` · `/tokens/{mint}/info` · `/api/v3/coins/{id}` · `/pools/{pool}/ohlcv/minute` | Price, 24h volume, FDV, market cap rank, categories, GT score, multi-pool liquidity reserves, and 15m OHLCV chart |
| Swap Price-Guard | `/networks/solana/tokens/multi/{mints}` · `/simple/networks/solana/token_price/{mints}` | Independent USD benchmark prices & total onchain reserve depth to detect stale or manipulated swap quotes |
| Autonomous Pool Scout | `/networks/solana/trending_pools` · `/networks/solana/new_pools` | Continuous discovery of trending and newly created long-tail Solana pools with DEX & volume telemetry |
| Treasury Policy Agent | `/networks/solana/tokens/multi/{mints}` | Batch USD valuation across all SPL / Token-2022 mints held by a Solana wallet or DAO multisig |
| Token Resolver | `/search/pools?query={q}&network=solana` | Resolves arbitrary long-tail tickers to Solana mint addresses |

All CoinGecko market and onchain data is attributed prominently in the UI header, API payloads, CLI output, and footer per the [CoinGecko Attribution Guide](https://brand.coingecko.com/resources/attribution-guide).

---

## How Solana Is Used

1. **Live Solana Mainnet RPC Verification (`src/solana.mjs`):**
   - `getAccountInfo` (`jsonParsed`) inspects SPL Token and Token-2022 mint accounts directly on mainnet to verify `mintAuthority`, `freezeAuthority`, decimals, total supply, and sensitive Token-2022 extensions (`permanentDelegate`, `transferHook`, `transferFeeConfig`, `nonTransferable`).
   - `getMultipleAccounts` batch-audits all candidate pool mints during autonomous pool scouting in a single RPC call.
   - `getTokenLargestAccounts` measures top-1 / top-5 / top-10 supply concentration directly from Solana mainnet.
   - `getBalance` + `getTokenAccountsByOwner` (both SPL Token and Token-2022 programs) inspects live wallet and DAO treasury holdings.
2. **Jupiter Swap Routing Integration:**
   - Queries live Solana swap routes via Jupiter Quote API (`/swap/v1/quote`) and compares implied execution price and price impact against CoinGecko benchmarks before allowing an agent trade.
3. **Solana Wallet Connection:**
   - One-click Phantom / Solflare browser wallet connection in the web dashboard to inspect the connected wallet's live treasury policy compliance.
4. **Solana Actions (Blinks):**
   - Exposes `GET /actions.json` and `GET /api/actions/audit/:token` with standard `X-Action-Version` and `X-Blockchain-Ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` headers so Solana Blink clients can query grounded TailGuard audits directly.

---

## Quickstart (Zero Dependencies, Node 20+)

```bash
git clone https://github.com/kkpone/tailguard-solana-agent.git
cd tailguard-solana-agent

# Optional: copy .env.example to .env and add your CoinGecko Analyst / Demo key
cp .env.example .env

# Run unit tests
npm test

# Start the full-stack dashboard + REST API + Solana Actions (Blinks) server
npm start
# Open http://127.0.0.1:3789
```

### CLI & Autonomous 24/7 Watchdog

```bash
# 1. Grounded token due-diligence memo (symbol or any Solana mint)
npm run cli -- audit JUP
npm run cli -- audit 9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump

# 2. Pre-trade swap price-guard (exits with code 2 if BLOCKED)
npm run cli -- guard SOL JUP 1 --maxDeviationBps 150 --minLiquidityUsd 25000

# 3. Autonomous pool scout (one-shot or continuous watchdog with optional Discord/Telegram webhook)
npm run cli -- scout --mode trending --limit 6
npm run cli -- scout --mode new --limit 6 --watch 60

# 4. Solana wallet / treasury policy audit
npm run cli -- wallet vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg

# 5. Natural-language grounded agent query
npm run cli -- ask "Should my agent swap 2 SOL into JUP right now?"
```

### Model Context Protocol (MCP) Server

Plug TailGuard directly into **Claude Code**, **Codex**, **Cursor**, or any MCP-compatible Solana agent:

```json
{
  "mcpServers": {
    "tailguard": {
      "command": "node",
      "args": ["/path/to/tailguard-solana-agent/mcp/server.mjs"],
      "env": {
        "COINGECKO_API_KEY": "optional-your-coingecko-key"
      }
    }
  }
}
```

Exposed MCP tools:
- `tailguard_audit_token`
- `tailguard_swap_guard`
- `tailguard_scout_pools`
- `tailguard_wallet_treasury`

---

## Architecture

```
tailguard-solana-agent/
├── src/
│   ├── coingecko.mjs   # CoinGecko Pro/Demo/Onchain client with rate-limit pacer, caching & citation trace
│   ├── solana.mjs      # Live Solana Mainnet RPC (SPL + Token-2022 + batch accounts) & Jupiter Quote API
│   ├── agent.mjs       # Grounded risk engine, swap price-guard, pool scout, treasury policy & NL router
│   ├── server.mjs      # Zero-dependency HTTP server: REST API + static UI + Solana Actions (Blinks)
│   └── cli.mjs         # CLI + 24/7 autonomous pool watchdog (with optional webhook alerts)
├── mcp/
│   └── server.mjs      # Stdio JSON-RPC 2.0 MCP server for AI coding/trading agents
├── public/             # Live Web Dashboard (runs against local API or directly in browser on GitHub Pages)
├── docs/               # GitHub Pages deployment mirror + verified screenshots
├── test/
│   └── agent.test.mjs  # Unit tests for token resolution & deterministic risk scoring
├── .env.example        # Safe configuration template (no real keys)
└── package.json
```

---

## Built During Long Tail Hackathon (Dec 2026)

Created from scratch for the **CoinGecko × Superteam Long Tail Solana Hackathon** (AI Agents Track).  
License: MIT.
