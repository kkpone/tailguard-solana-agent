# TailGuard — Autonomous Solana Long-Tail Risk, Swap Price-Guard & Treasury Agent

[![Powered by CoinGecko API](https://img.shields.io/badge/Data%20Powered%20by-CoinGecko%20API-8DC63F?style=for-the-badge)](https://www.coingecko.com/en/api)
[![Built on Solana](https://img.shields.io/badge/Built%20on-Solana%20Mainnet-14F195?style=for-the-badge)](https://solana.com)
[![MCP Ready](https://img.shields.io/badge/Agent%20Protocol-MCP%20Stdio-9945FF?style=for-the-badge)](#mcp-server-claude-code--codex--cursor)
[![Zero Dependencies](https://img.shields.io/badge/Runtime-Node.js%2020%2B%20Zero--Dep-111820?style=for-the-badge)](#quick-start)

> **Every Solana agent decision, verified onchain and grounded in CoinGecko data.**

**Live Interactive Demo:** https://kkpone.github.io/tailguard-solana-agent/  
**Built for:** [Long Tail: A CoinGecko API Hackathon on Solana](https://superteam.fun/earn/hackathon/long-tail) — **AI Agents Track**

---

## Why TailGuard?

Autonomous AI agents trading and researching Solana's long tail face three real failure modes:

1. **Hallucinated market numbers** — agents guess liquidity, FDV, or token safety instead of grounding every claim in live market & DEX telemetry.
2. **Bad execution & rug traps** — an agent receives a swap quote on a thin pool or a token with an active Solana `mintAuthority` / `freezeAuthority` and executes blindly.
3. **Unmonitored treasuries & pools** — DAOs and builders need continuous screening of new Solana pools and automated alerts when stablecoin runway or single-asset exposure drifts out of policy.

**TailGuard** solves all three in a single zero-dependency Node.js toolkit exposing **four live agent surfaces**:
- **Interactive Web Console** (local full-stack server + live static GitHub Pages mode)
- **CLI & 24/7 Watchdog Daemon** (`audit`, `guard`, `scout --watch`, `wallet`, `ask`)
- **MCP (Model Context Protocol) Server** (`mcp/server.mjs`) so Claude Code, Codex, Cursor, or Solana Agent Kit can invoke TailGuard as a pre-trade safety gate
- **Solana Actions (Blinks) Endpoint** (`/actions.json` + `/api/actions/audit/:mint`)

Every single metric produced by TailGuard carries an explicit **Grounded Provenance Trail** listing the exact CoinGecko API, Solana RPC, and Jupiter endpoints queried with live HTTP status and UTC timestamps.

---

## Architecture

```mermaid
flowchart LR
  U[Human / AI Agent / Wallet] --> S1[Web Console + Phantom/Solflare]
  U --> S2[CLI & 24/7 Watchdog]
  U --> S3[MCP Stdio Server]
  U --> S4[Solana Actions / Blinks]

  S1 & S2 & S3 & S4 --> CORE[TailGuard Grounded Engine]

  CORE --> CG[CoinGecko API & CoinGecko Onchain]
  CORE --> SOL[Solana Mainnet JSON-RPC]
  CORE --> JUP[Jupiter Swap Quote API]
  CORE -. optional .-> LLM[OpenAI-Compatible LLM]

  CG -->|Prices, FDV, Pools, OHLCV, Trending/New Pools| CORE
  SOL -->|Mint/Freeze Authority, Token-2022, Largest Accounts, Wallet SPL| CORE
  JUP -->|Live DEX Route & Price Impact| CORE
```

---

## Live Screenshots

### 1. Grounded Token Due-Diligence Agent (`JUP`)
Live CoinGecko price, 24h volume, FDV, market cap, 15m CoinGecko Onchain OHLCV trajectory, Solana Mainnet RPC `mintAuthority` / `freezeAuthority` checks, active DEX pools, and a 6-call provenance trail.

![TailGuard Token Due-Diligence](docs/screenshots/01_token_audit.png)

### 2. Autonomous Swap Price-Guard (`1 SOL → JUP`)
Compares live Jupiter routing (`Phoenix → Meteora DLMM`) against CoinGecko benchmark prices (`-16 bps` deviation), DEX price impact (`0.0000%`), onchain liquidity depth (`$3.48M`), and Solana mint/freeze authorities before returning `ALLOW`, `WARN`, or `BLOCK`.

![TailGuard Swap Price-Guard](docs/screenshots/02_swap_guard.png)

### 3. Autonomous Solana Pool Scout
Screens live Solana trending and brand-new pools from CoinGecko Onchain, batches Solana Mainnet RPC `getMultipleAccounts` authority checks in one RPC call, and classifies pools into `PASS`, `WATCH`, or `REJECT`.

![TailGuard Autonomous Pool Scout](docs/screenshots/03_pool_scout.png)

### 4. Solana Wallet & Treasury Policy Agent
Connects Phantom / Solflare or inspects any public Solana wallet via `getBalance` + `getTokenAccountsByOwner`, prices every SPL holding live with CoinGecko Onchain, and evaluates stablecoin runway & single-asset concentration caps.

![TailGuard Wallet Treasury Agent](docs/screenshots/04_treasury_agent.png)

---

## How CoinGecko API is Used

All market data, DEX pool telemetry, and token valuations in TailGuard are powered by the **[CoinGecko API](https://www.coingecko.com/en/api)** (supporting **Pro / Hackathon Analyst keys** via `pro-api.coingecko.com/api/v3` and `/onchain`, **Demo keys**, and zero-key public fallback automatically):

| Capability | CoinGecko Endpoint(s) | How TailGuard Uses It |
| :--- | :--- | :--- |
| **Token Discovery** | `/onchain/search/pools?network=solana` | Resolves long-tail tickers or partial names to canonical Solana mint addresses |
| **Token Liquidity & Pools** | `/onchain/networks/solana/tokens/{mint}?include=top_pools` | Fetches live USD price, FDV, market cap, total onchain reserve, 24h volume, pool age, and top Solana DEX pools |
| **Token Metadata & Health** | `/onchain/networks/solana/tokens/{mint}/info` | Retrieves CoinGecko Onchain GT Score, holder distribution, and official metadata |
| **Main Market Index** | `/api/v3/coins/{id}` | Adds CoinGecko Market Cap Rank, categories, 24h/7d performance, and ATH context |
| **Batch Valuation** | `/onchain/networks/solana/tokens/multi/{mints}` & `/onchain/simple/networks/solana/token_price/{mints}` | Prices entire Solana wallet / DAO treasuries and swap pairs in a single batched call |
| **Price Trajectory (OHLCV)** | `/onchain/networks/solana/pools/{pool}/ohlcv/minute` | Renders live 15-minute DEX pool OHLCV price trajectories |
| **24/7 Pool Scout** | `/onchain/networks/solana/trending_pools` & `/new_pools` | Streams trending and newly created long-tail Solana pools for autonomous risk screening |

> **Attribution:** Every web screen, CLI report, JSON API response, and Solana Blink visibly credits **CoinGecko API** with a direct link to `https://www.coingecko.com/en/api` in accordance with the [CoinGecko Attribution Guide](https://brand.coingecko.com/resources/attribution-guide).

---

## How Solana is Used

TailGuard integrates directly with **Solana Mainnet** across four layers:

1. **Direct Solana Mainnet JSON-RPC Security Verification (`src/solana.mjs`):**
   - `getAccountInfo` & batched `getMultipleAccounts` (`jsonParsed`) on SPL Token & **Token-2022** mints to detect active `mintAuthority`, active `freezeAuthority`, and sensitive Token-2022 extensions (`permanentDelegate`, `transferHook`, `transferFeeConfig`, `nonTransferable`).
   - `getTokenLargestAccounts` to compute real Top-1 / Top-5 / Top-10 holder concentration percentages directly from mainnet state.
   - `getBalance` & `getTokenAccountsByOwner` (covering both SPL Token and Token-2022 programs) to read live wallet and DAO treasury holdings.
2. **Jupiter Swap Quote Execution Guard (`lite-api.jup.ag/swap/v1/quote`):**
   - Fetches real Solana DEX swap routes (Phoenix, Meteora, Raydium, Orca, Scorch, etc.) and checks implied execution price against CoinGecko's live benchmark before an agent commits funds.
3. **Browser Wallet Connection:**
   - Supports one-click **Phantom** and **Solflare** wallet connection in the web console to audit your own Solana holdings immediately.
4. **Solana Actions (Blinks):**
   - Exposes a spec-compliant `GET /actions.json` manifest and `GET /api/actions/audit/:mint` Action card returning live CoinGecko + Solana RPC risk metadata and a Swap Guard action link.

---

## Quick Start

**Requirements:** Node.js **20+** (zero `npm install` dependencies required!).

```bash
git clone https://github.com/kkpone/tailguard-solana-agent.git
cd tailguard-solana-agent
cp .env.example .env   # optional — works out of the box with zero keys!
npm start
```

Open **http://127.0.0.1:3789** in your browser.

> **Using a CoinGecko Hackathon Analyst / Pro Key:** Add `COINGECKO_API_KEY=your_key` and `COINGECKO_API_TIER=pro` to `.env` (never commit `.env`) to automatically route through `https://pro-api.coingecko.com/api/v3` at 500 RPM.

---

## CLI & Autonomous Watchdog

```bash
# 1. Grounded token due-diligence memo (symbol or any Solana mint address)
npm run cli -- audit JUP
npm run cli -- audit 9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump

# 2. Pre-trade swap price-guard (exits with code 2 when verdict is BLOCK)
npm run cli -- guard SOL JUP 1 --maxDeviationBps 150

# 3. Autonomous Solana new-pool scout (runs once or continuously with --watch <seconds>)
npm run cli -- scout --mode trending --limit 6
npm run cli -- scout --mode new --limit 6 --watch 60

# 4. Live Solana wallet / treasury policy audit
npm run cli -- wallet vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg

# 5. Natural-language grounded agent
npm run cli -- ask "Should my agent swap 2 SOL into JUP right now?"
```

---

## MCP Server (Claude Code / Codex / Cursor)

TailGuard ships a zero-dependency **Model Context Protocol (MCP)** stdio server exposing 4 tools:
- `tailguard_audit_token`
- `tailguard_swap_guard`
- `tailguard_scout_pools`
- `tailguard_wallet_treasury`

Add to your MCP client configuration:

```json
{
  "mcpServers": {
    "tailguard": {
      "command": "node",
      "args": ["/absolute/path/to/tailguard-solana-agent/mcp/server.mjs"],
      "env": {
        "COINGECKO_API_KEY": "",
        "SOLANA_RPC_URL": "https://api.mainnet-beta.solana.com"
      }
    }
  }
}
```

---

## Running Tests

```bash
npm test
```

---

## License

MIT — built for the Solana & CoinGecko developer community.

