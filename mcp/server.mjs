#!/usr/bin/env node
/**
 * TailGuard MCP (Model Context Protocol) Stdio Server
 * Lets Claude Code, Codex, Cursor, and Solana Agent frameworks call TailGuard's
 * CoinGecko + Solana RPC risk & swap price-guard tools natively over JSON-RPC 2.0.
 */
import readline from "node:readline";
import { auditToken, evaluateSwapGuard, runPoolScout, analyzeWalletTreasury } from "../src/agent.mjs";

const TOOLS = [
  {
    name: "tailguard_audit_token",
    description:
      "Run a grounded due-diligence audit on any Solana token symbol or mint address using live CoinGecko API market/pool data plus Solana Mainnet RPC mint/freeze authority and top-holder concentration checks.",
    inputSchema: {
      type: "object",
      properties: {
        token: { type: "string", description: "Solana token symbol (e.g. JUP, BONK, WIF) or mint address" }
      },
      required: ["token"]
    }
  },
  {
    name: "tailguard_swap_guard",
    description:
      "Pre-trade safety gate for autonomous Solana trading agents. Compares a live Jupiter swap quote against CoinGecko benchmark price, pool reserve depth, and Solana mint/freeze authorities, returning ALLOW, WARN, or BLOCK.",
    inputSchema: {
      type: "object",
      properties: {
        inputToken: { type: "string", description: "Input token symbol or mint (default SOL)" },
        outputToken: { type: "string", description: "Output token symbol or mint (default JUP)" },
        amountUi: { type: "number", description: "Amount of input token in UI units (e.g. 1.5)" },
        maxDeviationBps: { type: "number", description: "Max allowed deviation vs CoinGecko price in bps (default 150)" },
        minLiquidityUsd: { type: "number", description: "Minimum output pool liquidity in USD (default 25000)" }
      },
      required: ["inputToken", "outputToken", "amountUi"]
    }
  },
  {
    name: "tailguard_scout_pools",
    description:
      "Autonomously scan live Solana trending or brand-new pools from CoinGecko Onchain, verify Mint/Freeze authorities on Solana mainnet, and classify each pool as PASS, WATCH, or REJECT.",
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["trending", "new"], description: "Scan trending_pools or new_pools" },
        limit: { type: "number", description: "Number of pools to inspect (1-10, default 6)" },
        minLiquidityUsd: { type: "number", description: "Liquidity floor in USD (default 20000)" }
      }
    }
  },
  {
    name: "tailguard_wallet_treasury",
    description:
      "Inspect a Solana wallet or Squads DAO treasury live via Solana Mainnet RPC, price all SPL holdings via CoinGecko Onchain, and check stablecoin runway & single-asset concentration policies.",
    inputSchema: {
      type: "object",
      properties: {
        walletAddress: { type: "string", description: "Solana base58 wallet address" },
        minStablePct: { type: "number", description: "Minimum stablecoin allocation % (default 20)" },
        maxSingleAssetPct: { type: "number", description: "Maximum single non-stable token % (default 55)" }
      },
      required: ["walletAddress"]
    }
  }
];

function respond(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}

function respondError(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n");
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }

  const { id, method, params = {} } = req;
  if (method === "notifications/initialized") return;

  try {
    if (method === "initialize") {
      return respond(id, {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "tailguard-solana-mcp", version: "1.0.0" }
      });
    }

    if (method === "tools/list") {
      return respond(id, { tools: TOOLS });
    }

    if (method === "tools/call") {
      const { name, arguments: toolArgs = {} } = params;
      let output;
      if (name === "tailguard_audit_token") output = await auditToken(toolArgs.token);
      else if (name === "tailguard_swap_guard") output = await evaluateSwapGuard(toolArgs);
      else if (name === "tailguard_scout_pools") output = await runPoolScout(toolArgs);
      else if (name === "tailguard_wallet_treasury") output = await analyzeWalletTreasury(toolArgs);
      else return respondError(id, -32601, `Unknown tool: ${name}`);

      return respond(id, {
        content: [{ type: "text", text: JSON.stringify(output, null, 2) }]
      });
    }

    respondError(id, -32601, `Method not found: ${method}`);
  } catch (err) {
    respondError(id, -32000, err?.message || String(err));
  }
});

