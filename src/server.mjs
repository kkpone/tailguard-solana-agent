import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditToken, evaluateSwapGuard, runPoolScout, analyzeWalletTreasury, askAgent } from "./agent.mjs";
import { KNOWN_SOLANA_MINTS } from "./coingecko.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../public");

const PORT = Number(process.env.PORT || 3789);
const HOST = process.env.HOST || "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Action-Version, X-Blockchain-Ids, X-CoinGecko-Api-Key",
    "X-Action-Version": "2.1.3",
    "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
    ...extraHeaders
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new Error("Request body too large.");
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function getHeaderOverrides(req) {
  const cgKey = req.headers["x-coingecko-api-key"];
  return cgKey ? { coingeckoApiKey: String(cgKey) } : {};
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const pathname = url.pathname;

      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Action-Version, X-Blockchain-Ids, X-CoinGecko-Api-Key",
          "X-Action-Version": "2.1.3",
          "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"
        });
        res.end();
        return;
      }

      // Health & metadata
      if (pathname === "/api/health" && req.method === "GET") {
        return sendJson(res, 200, {
          ok: true,
          service: "TailGuard Solana AI Agent",
          version: "1.0.0",
          timestamp: new Date().toISOString(),
          coingeckoConfigured: Boolean(process.env.COINGECKO_API_KEY),
          solanaRpc: process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
          knownTokens: Object.keys(KNOWN_SOLANA_MINTS),
          attribution: "Data powered by CoinGecko API (https://www.coingecko.com/en/api)"
        });
      }

      // 1. Token Due-Diligence Audit
      if (pathname === "/api/audit" && req.method === "GET") {
        const token = url.searchParams.get("token") || "JUP";
        const report = await auditToken(token, getHeaderOverrides(req));
        return sendJson(res, 200, report);
      }

      // 2. Swap Execution Price-Guard
      if (pathname === "/api/guard" && (req.method === "GET" || req.method === "POST")) {
        const input =
          req.method === "POST"
            ? await readJsonBody(req)
            : {
                inputToken: url.searchParams.get("inputToken") || "SOL",
                outputToken: url.searchParams.get("outputToken") || "JUP",
                amountUi: Number(url.searchParams.get("amountUi") || 1),
                maxDeviationBps: Number(url.searchParams.get("maxDeviationBps") || 150),
                maxPriceImpactPct: Number(url.searchParams.get("maxPriceImpactPct") || 2.0),
                minLiquidityUsd: Number(url.searchParams.get("minLiquidityUsd") || 25000),
                slippageBps: Number(url.searchParams.get("slippageBps") || 50)
              };
        const result = await evaluateSwapGuard(input, getHeaderOverrides(req));
        return sendJson(res, 200, result);
      }

      // 3. Autonomous Solana Pool Scout
      if (pathname === "/api/scout" && req.method === "GET") {
        const mode = url.searchParams.get("mode") === "new" ? "new" : "trending";
        const limit = Math.min(12, Math.max(1, Number(url.searchParams.get("limit") || 8)));
        const minLiquidityUsd = Number(url.searchParams.get("minLiquidityUsd") || 20000);
        const verifyOnchain = url.searchParams.get("verifyOnchain") !== "false";
        const result = await runPoolScout({ mode, limit, minLiquidityUsd, verifyOnchain }, getHeaderOverrides(req));
        return sendJson(res, 200, result);
      }

      // 4. Solana Wallet / Treasury Policy Agent
      if (pathname === "/api/wallet" && req.method === "GET") {
        const walletAddress = url.searchParams.get("address");
        if (!walletAddress) return sendJson(res, 400, { error: "Missing ?address=<SOLANA_WALLET>" });
        const minStablePct = Number(url.searchParams.get("minStablePct") || 20);
        const maxSingleAssetPct = Number(url.searchParams.get("maxSingleAssetPct") || 55);
        const result = await analyzeWalletTreasury(
          { walletAddress, minStablePct, maxSingleAssetPct },
          getHeaderOverrides(req)
        );
        return sendJson(res, 200, result);
      }

      // 5. Natural-Language Agent Endpoint
      if (pathname === "/api/ask" && req.method === "POST") {
        const body = await readJsonBody(req);
        const result = await askAgent(body, getHeaderOverrides(req));
        return sendJson(res, 200, result);
      }

      // 6. Solana Actions (Blinks) Discovery & Token Audit Blink
      if (pathname === "/actions.json" && req.method === "GET") {
        return sendJson(res, 200, {
          rules: [
            { pathPattern: "/audit/*", apiPath: "/api/actions/audit/*" },
            { pathPattern: "/api/actions/audit/*", apiPath: "/api/actions/audit/*" }
          ]
        });
      }

      if (pathname.startsWith("/api/actions/audit/") && req.method === "GET") {
        const target = decodeURIComponent(pathname.replace("/api/actions/audit/", "")) || "JUP";
        const report = await auditToken(target, getHeaderOverrides(req));
        const origin = `http://${req.headers.host || `${HOST}:${PORT}`}`;
        return sendJson(res, 200, {
          type: "action",
          icon: report.token.imageUrl || `${origin}/icon.svg`,
          title: `TailGuard Audit · ${report.token.symbol} (${report.risk.score}/100 ${report.risk.rating})`,
          description: `Price $${report.metrics.priceUsd ?? "N/A"} · Liquidity $${Math.round(report.metrics.liquidityUsd || 0).toLocaleString()} · Mint Authority: ${report.solanaSecurity.mintAuthorityRevoked ? "Revoked" : "ACTIVE"} · Freeze Authority: ${report.solanaSecurity.freezeAuthorityRevoked ? "Revoked" : "ACTIVE"}. Powered by CoinGecko API + Solana RPC.`,
          label: `Guard 1 SOL → ${report.token.symbol}`,
          links: {
            actions: [
              {
                label: `Run Swap Guard (1 SOL → ${report.token.symbol})`,
                href: `${origin}/api/guard?inputToken=SOL&outputToken=${encodeURIComponent(report.token.mint)}&amountUi=1`
              }
            ]
          }
        });
      }

      // Static frontend assets
      const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const filePath = path.resolve(PUBLIC_DIR, rel);
      if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        return sendJson(res, 404, { error: "Not found" });
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      sendJson(res, 500, { error: err?.message || String(err) });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`[TailGuard] Live on http://${HOST}:${PORT}`);
    console.log(`[TailGuard] Solana Actions Blink manifest: http://${HOST}:${PORT}/actions.json`);
    console.log(`[TailGuard] Data powered by CoinGecko API + Live Solana Mainnet RPC`);
  });
}

