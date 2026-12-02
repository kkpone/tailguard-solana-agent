#!/usr/bin/env node
import { auditToken, evaluateSwapGuard, runPoolScout, analyzeWalletTreasury, askAgent } from "./agent.mjs";

const [, , cmd = "help", ...args] = process.argv;

function parseFlags(list) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < list.length; i++) {
    const cur = list[i];
    if (cur.startsWith("--")) {
      const key = cur.slice(2);
      const next = list[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(cur);
    }
  }
  return { flags, positional };
}

async function sendWebhook(webhookUrl, text) {
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: text, text })
    });
  } catch (e) {
    console.error("[Webhook error]", e.message);
  }
}

async function main() {
  const { flags, positional } = parseFlags(args);
  const asJson = Boolean(flags.json);

  if (cmd === "audit") {
    const token = positional[0] || "JUP";
    const report = await auditToken(token);
    if (asJson) return console.log(JSON.stringify(report, null, 2));
    console.log(report.memo);
    console.log(`\nSources (${report.citations.length} live calls): ${report.attribution}`);
    return;
  }

  if (cmd === "guard") {
    const inputToken = positional[0] || "SOL";
    const outputToken = positional[1] || "JUP";
    const amountUi = Number(positional[2] || 1);
    const result = await evaluateSwapGuard({
      inputToken,
      outputToken,
      amountUi,
      maxDeviationBps: Number(flags.maxDeviationBps || 150),
      minLiquidityUsd: Number(flags.minLiquidityUsd || 25000)
    });
    if (asJson) return console.log(JSON.stringify(result, null, 2));
    console.log(`[${result.verdict}] ${result.summary}`);
    for (const c of result.checks) {
      console.log(`  - [${c.status}] ${c.name}: ${c.detail} (${c.source})`);
    }
    if (result.verdict === "BLOCK") process.exitCode = 2;
    return;
  }

  if (cmd === "scout") {
    const mode = flags.mode === "new" ? "new" : "trending";
    const limit = Number(flags.limit || 6);
    const intervalSec = Number(flags.watch || 0);

    const runOnce = async () => {
      const report = await runPoolScout({ mode, limit, verifyOnchain: true });
      if (asJson) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(`\n[TailGuard Scout · ${mode.toUpperCase()} · ${report.generatedAt}]`);
        console.log(`Scanned: ${report.summary.scanned} | PASS: ${report.summary.passed} | WATCH: ${report.summary.watch} | REJECT: ${report.summary.rejected}`);
        for (const p of report.pools) {
          console.log(
            `  [${p.decision.padEnd(6)} ${String(p.scoutScore).padStart(3)}/100] ${p.name.padEnd(20)} | Liqd $${Math.round(p.reserveUsd || 0).toLocaleString().padStart(10)} | 24h Vol $${Math.round(p.volume24hUsd || 0).toLocaleString().padStart(10)} | MintRevoked=${p.onchain?.mintAuthorityRevoked} | ${p.reasons.join("; ")}`
          );
        }
      }
      if (process.env.ALERT_WEBHOOK_URL && report.summary.passed > 0) {
        const top = report.pools.filter((p) => p.decision === "PASS").slice(0, 3);
        const msg =
          `TailGuard Solana ${mode} Scout (${report.summary.passed} passed):\n` +
          top.map((p) => `• ${p.name} (${p.scoutScore}/100) — Liqd $${Math.round(p.reserveUsd || 0).toLocaleString()}`).join("\n");
        await sendWebhook(process.env.ALERT_WEBHOOK_URL, msg);
      }
    };

    await runOnce();
    if (intervalSec > 0) {
      console.log(`\n[TailGuard] Watchdog running every ${intervalSec}s (Ctrl+C to stop)...`);
      setInterval(runOnce, intervalSec * 1000);
    }
    return;
  }

  if (cmd === "wallet") {
    const walletAddress = positional[0];
    if (!walletAddress) {
      console.error("Usage: npm run cli -- wallet <SOLANA_WALLET_ADDRESS>");
      process.exit(1);
    }
    const report = await analyzeWalletTreasury({ walletAddress });
    if (asJson) return console.log(JSON.stringify(report, null, 2));
    console.log(`Wallet ${report.walletAddress} | Total $${report.totals.totalUsd.toFixed(2)} | Stables ${report.totals.stablePct}% | Status: ${report.policyStatus}`);
    for (const a of report.policyAlerts) console.log(`  [ALERT] ${a.rule}: ${a.detail}`);
    for (const h of report.holdings.slice(0, 10)) {
      console.log(`  - ${h.symbol.padEnd(10)} ${h.balance.toFixed(4).padStart(14)}  $${h.valueUsd.toFixed(2).padStart(10)} (${h.weightPct}%)`);
    }
    return;
  }

  if (cmd === "ask") {
    const question = positional.join(" ");
    const res = await askAgent({ question });
    if (asJson) return console.log(JSON.stringify(res, null, 2));
    console.log(res.answer);
    return;
  }

  console.log(`TailGuard — Autonomous Solana Long-Tail Risk, Swap Price-Guard & Treasury Agent
Data powered by CoinGecko API + Live Solana Mainnet RPC

Commands:
  npm run cli -- audit <SYMBOL_OR_MINT> [--json]
  npm run cli -- guard <IN_TOKEN> <OUT_TOKEN> <AMOUNT> [--maxDeviationBps 150] [--json]
  npm run cli -- scout [--mode trending|new] [--limit 6] [--watch 60] [--json]
  npm run cli -- wallet <SOLANA_ADDRESS> [--json]
  npm run cli -- ask "Should my agent swap 2 SOL into JUP right now?"
`);
}

main().catch((err) => {
  console.error("TailGuard CLI Error:", err.message);
  process.exit(1);
});

