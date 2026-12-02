/**
 * TailGuard Web Client
 * Automatically detects whether the local Node server (/api/*) is running;
 * if deployed statically (e.g. GitHub Pages), seamlessly runs live browser-direct
 * calls against CoinGecko Onchain API, Solana Mainnet RPC, and Jupiter Swap API
 * (all CORS-enabled) so the hosted demo is 100% live with zero backend required.
 */

const KNOWN = {
  SOL: { mint: "So11111111111111111111111111111111111111112", symbol: "SOL", name: "Wrapped SOL", decimals: 9 },
  USDC: { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", symbol: "USDC", name: "USD Coin", decimals: 6 },
  USDT: { mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", symbol: "USDT", name: "Tether", decimals: 6 },
  JUP: { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", symbol: "JUP", name: "Jupiter", decimals: 6 },
  BONK: { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", symbol: "BONK", name: "Bonk", decimals: 5 },
  WIF: { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", symbol: "WIF", name: "dogwifhat", decimals: 6 },
  RAY: { mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", symbol: "RAY", name: "Raydium", decimals: 6 },
  PYTH: { mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", symbol: "PYTH", name: "Pyth Network", decimals: 6 },
  JTO: { mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", symbol: "JTO", name: "Jito", decimals: 9 },
  FARTCOIN: { mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", symbol: "FARTCOIN", name: "Fartcoin", decimals: 6 },
  PNUT: { mint: "2qEHjDLDLbuBgRYvsxhc5D6uDWAivNFZGan56P1tpump", symbol: "PNUT", name: "Peanut the Squirrel", decimals: 6 },
  MOODENG: { mint: "ED5nyyWEzpPPiWimP8vYm7sD7TD3LAt3Q3gRTWHzPJBY", symbol: "MOODENG", name: "Moo Deng", decimals: 6 },
  PENGU: { mint: "2zMMhcVQEXDtdEjfvsFS7S7D5oUodfJHE8vd1gnBouau", symbol: "PENGU", name: "Pudgy Penguins", decimals: 6 }
};

const STABLES = new Set([
  KNOWN.USDC.mint,
  KNOWN.USDT.mint,
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA"
]);

const state = {
  backendAvailable: false,
  walletAddress: null,
  watchTimer: null,
  keys: {
    coingeckoApiKey: "",
    llmApiKey: "",
    llmBaseUrl: "https://api.openai.com/v1",
    llmModel: "gpt-4o-mini"
  }
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

async function detectBackend() {
  try {
    const res = await fetch("./api/health", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (data?.ok) {
        state.backendAvailable = true;
        $("#modeIndicator").textContent = "Local Full-Stack Server";
        $("#modeSub").textContent = data.coingeckoConfigured
          ? "CoinGecko API Key active + Solana RPC + Blinks"
          : "Live CoinGecko Onchain + Solana RPC + Blinks";
        return;
      }
    }
  } catch {
    // static browser-direct mode
  }
  state.backendAvailable = false;
  $("#modeIndicator").textContent = "Live Browser-Direct";
  $("#modeSub").textContent = "Direct CoinGecko Onchain + Solana RPC + Jupiter";
}

function apiHeaders() {
  const h = { "Content-Type": "application/json" };
  if (state.keys.coingeckoApiKey) h["X-CoinGecko-Api-Key"] = state.keys.coingeckoApiKey;
  return h;
}

// ---------- Browser-direct fallback engine (for static GitHub Pages live demo) ----------
async function browserRpc(method, params, trace) {
  const url = "https://api.mainnet-beta.solana.com";
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
  });
  const json = await res.json();
  trace.push({ provider: "Solana Mainnet RPC", endpoint: `${url} (${method})`, status: res.status, fetchedAt: new Date().toISOString() });
  if (json.error) throw new Error(json.error.message || "Solana RPC error");
  return json.result;
}

async function browserCgGet(url, trace) {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  const json = await res.json();
  trace.push({ provider: "CoinGecko Onchain", endpoint: url, status: res.status, fetchedAt: new Date().toISOString() });
  if (!res.ok) throw new Error(`CoinGecko Onchain HTTP ${res.status}`);
  return json;
}

function resolveLocal(input) {
  const s = String(input || "").trim();
  const up = s.toUpperCase().replace(/^\$/, "");
  if (KNOWN[up]) return KNOWN[up];
  const byMint = Object.values(KNOWN).find((x) => x.mint === s);
  if (byMint) return byMint;
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return { mint: s, symbol: null, name: null, decimals: null };
  return { mint: null, query: s };
}

async function browserInspectMint(mint, trace) {
  if (mint === KNOWN.SOL.mint) {
    return { mint, decimals: 9, mintAuthority: null, freezeAuthority: null, mintAuthorityRevoked: true, freezeAuthorityRevoked: true, isToken2022: false, dangerousExtensions: [], topHolders: [], top1Pct: null, top5Pct: null, top10Pct: null };
  }
  const [acct, largest] = await Promise.allSettled([
    browserRpc("getAccountInfo", [mint, { encoding: "jsonParsed" }], trace),
    browserRpc("getTokenLargestAccounts", [mint], trace)
  ]);
  let decimals = null, supplyUi = null, mintAuthority = null, freezeAuthority = null, isToken2022 = false, dangerousExtensions = [];
  if (acct.status === "fulfilled" && acct.value?.value) {
    const v = acct.value.value;
    isToken2022 = v.owner === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
    const info = v.data?.parsed?.info || {};
    decimals = info.decimals ?? null;
    if (info.supply != null && decimals != null) supplyUi = Number(info.supply) / Math.pow(10, decimals);
    mintAuthority = info.mintAuthority ?? null;
    freezeAuthority = info.freezeAuthority ?? null;
    dangerousExtensions = (info.extensions || []).map((e) => e?.extension).filter((n) => ["permanentDelegate", "transferHook", "nonTransferable", "transferFeeConfig"].includes(n));
  }
  let topHolders = [], top1Pct = null, top5Pct = null, top10Pct = null;
  if (largest.status === "fulfilled" && Array.isArray(largest.value?.value)) {
    const list = largest.value.value;
    const total = supplyUi || list.reduce((s, a) => s + Number(a.uiAmount || 0), 0);
    topHolders = list.slice(0, 10).map((a, i) => ({
      rank: i + 1,
      address: a.address,
      uiAmount: Number(a.uiAmount || 0),
      pctOfSupply: total > 0 ? Math.round((Number(a.uiAmount || 0) / total) * 10000) / 100 : 0
    }));
    top1Pct = topHolders[0]?.pctOfSupply ?? null;
    top5Pct = Math.round(topHolders.slice(0, 5).reduce((s, h) => s + h.pctOfSupply, 0) * 100) / 100;
    top10Pct = Math.round(topHolders.slice(0, 10).reduce((s, h) => s + h.pctOfSupply, 0) * 100) / 100;
  }
  return { mint, decimals, supplyUi, mintAuthority, freezeAuthority, mintAuthorityRevoked: !mintAuthority, freezeAuthorityRevoked: !freezeAuthority, isToken2022, dangerousExtensions, topHolders, top1Pct, top5Pct, top10Pct };
}

function normPool(p, map = new Map()) {
  const a = p?.attributes || {};
  const bId = p?.relationships?.base_token?.data?.id;
  const dId = p?.relationships?.dex?.data?.id;
  const bTok = map.get(bId)?.attributes || {};
  const dex = map.get(dId)?.attributes || {};
  return {
    poolAddress: a.address,
    name: a.name,
    dex: dex.name || dId || "Solana DEX",
    ageHours: a.pool_created_at ? Math.round(((Date.now() - Date.parse(a.pool_created_at)) / 36e5) * 100) / 100 : null,
    baseMint: bTok.address || (bId || "").replace(/^solana_/, ""),
    priceUsd: a.base_token_price_usd ? Number(a.base_token_price_usd) : null,
    reserveUsd: a.reserve_in_usd ? Number(a.reserve_in_usd) : null,
    volume24hUsd: a.volume_usd?.h24 ? Number(a.volume_usd.h24) : null,
    priceChange24hPct: a.price_change_percentage?.h24 ? Number(a.price_change_percentage.h24) : null,
    buys24h: a.transactions?.h24?.buys ?? 0,
    sells24h: a.transactions?.h24?.sells ?? 0
  };
}

async function browserAudit(token) {
  const trace = [];
  const r = resolveLocal(token);
  let mint = r.mint;
  if (!mint) {
    const s = await browserCgGet(`https://api.geckoterminal.com/api/v2/search/pools?query=${encodeURIComponent(r.query)}&network=solana&page=1`, trace);
    mint = (s?.data?.[0]?.relationships?.base_token?.data?.id || "").replace(/^solana_/, "");
    if (!mint) throw new Error(`Token "${token}" not found on Solana.`);
  }
  const [tokJson, infoRes, solMint] = await Promise.all([
    browserCgGet(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}?include=top_pools`, trace),
    browserCgGet(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}/info`, trace).catch(() => null),
    browserInspectMint(mint, trace)
  ]);
  const a = tokJson?.data?.attributes || {};
  const topPools = (tokJson?.included || []).filter((x) => x.type === "pool").map((p) => normPool(p));
  let ohlcv = [];
  if (topPools[0]?.poolAddress) {
    try {
      const o = await browserCgGet(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${topPools[0].poolAddress}/ohlcv/minute?aggregate=15&limit=24`, trace);
      ohlcv = (o?.data?.attributes?.ohlcv_list || []).map(([ts, op, hi, lo, cl, vol]) => ({ timestamp: ts * 1000, open: +op, high: +hi, low: +lo, close: +cl, volumeUsd: +vol })).reverse();
    } catch {}
  }

  let score = 100;
  const flags = [];
  const strengths = [];
  const liq = Number(a.total_reserve_in_usd || topPools[0]?.reserveUsd || 0);
  const vol = Number(a.volume_usd?.h24 || topPools[0]?.volume24hUsd || 0);
  const fdv = Number(a.fdv_usd || 0);
  if (solMint.mintAuthority) { score -= 30; flags.push({ severity: "CRITICAL", title: "Active Mint Authority", detail: `Authority ${shorten(solMint.mintAuthority)} can mint new supply.`, source: "Solana Mainnet RPC" }); }
  else strengths.push({ title: "Mint Authority Revoked", detail: "Supply cannot be arbitrarily inflated.", source: "Solana Mainnet RPC" });
  if (solMint.freezeAuthority) { score -= 22; flags.push({ severity: "HIGH", title: "Active Freeze Authority", detail: `Authority ${shorten(solMint.freezeAuthority)} can freeze holder accounts.`, source: "Solana Mainnet RPC" }); }
  else strengths.push({ title: "Freeze Authority Revoked", detail: "Token accounts cannot be unilaterally frozen.", source: "Solana Mainnet RPC" });
  if (solMint.top1Pct > 35) { score -= 16; flags.push({ severity: "HIGH", title: `Top-1 Holder Owns ${solMint.top1Pct}%`, detail: "Verify whether the largest account is an LP pool or protocol vault.", source: "Solana Mainnet RPC" }); }
  else if (solMint.top10Pct != null) strengths.push({ title: `Top-10 Holder Share: ${solMint.top10Pct}%`, detail: "Computed live from getTokenLargestAccounts.", source: "Solana Mainnet RPC" });
  if (liq < 10000) { score -= 32; flags.push({ severity: "CRITICAL", title: `Ultra-Thin Liquidity (${fmtUsd(liq)})`, detail: "High slippage and manipulation risk.", source: "CoinGecko Onchain API" }); }
  else if (liq < 50000) { score -= 18; flags.push({ severity: "HIGH", title: `Low Liquidity (${fmtUsd(liq)})`, detail: "Limit order sizing carefully.", source: "CoinGecko Onchain API" }); }
  else strengths.push({ title: `Verified Onchain Liquidity (${fmtUsd(liq)})`, detail: "Indexed across live Solana DEX pools.", source: "CoinGecko Onchain API" });
  if (a.coingecko_coin_id) strengths.push({ title: `Indexed on CoinGecko (${a.coingecko_coin_id})`, detail: "Official CoinGecko asset mapping.", source: "CoinGecko API" });
  const gtScore = infoRes?.data?.attributes?.gt_score ? Number(infoRes.data.attributes.gt_score) : null;
  if (gtScore != null) strengths.push({ title: `CoinGecko Onchain GT Score: ${gtScore.toFixed(1)}/100`, detail: "Composite pool & info score.", source: "CoinGecko Onchain API" });

  score = Math.max(0, Math.min(100, Math.round(score)));
  const rating = score >= 80 ? "LOW RISK" : score >= 55 ? "MODERATE RISK" : score >= 35 ? "HIGH RISK" : "CRITICAL RISK";

  return {
    token: {
      mint,
      symbol: a.symbol || r.symbol || shorten(mint),
      name: a.name || r.name || shorten(mint),
      imageUrl: a.image_url,
      coingeckoCoinId: a.coingecko_coin_id,
      coingeckoUrl: a.coingecko_coin_id ? `https://www.coingecko.com/en/coins/${a.coingecko_coin_id}` : `https://www.geckoterminal.com/solana/tokens/${mint}`,
      solscanUrl: `https://solscan.io/token/${mint}`
    },
    metrics: {
      priceUsd: a.price_usd ? Number(a.price_usd) : null,
      priceChange24hPct: topPools[0]?.priceChange24hPct ?? null,
      volume24hUsd: vol,
      liquidityUsd: liq,
      fdvUsd: fdv || null,
      marketCapUsd: a.market_cap_usd ? Number(a.market_cap_usd) : null,
      gtScore
    },
    solanaSecurity: solMint,
    topPools: topPools.slice(0, 5),
    ohlcv,
    risk: { score, rating, flags, strengths },
    citations: trace
  };
}

async function browserGuard({ inputToken, outputToken, amountUi, maxDeviationBps, minLiquidityUsd }) {
  const trace = [];
  const inR = resolveLocal(inputToken);
  const outR = resolveLocal(outputToken);
  if (!inR.mint || !outR.mint) throw new Error("Enter a known symbol (SOL/USDC/JUP/BONK/WIF/FARTCOIN) or Solana mint.");
  const [inTok, outTok, outMint] = await Promise.all([
    browserCgGet(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${inR.mint}?include=top_pools`, trace),
    browserCgGet(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/${outR.mint}?include=top_pools`, trace),
    browserInspectMint(outR.mint, trace)
  ]);
  const inDec = inTok?.data?.attributes?.decimals ?? inR.decimals ?? 9;
  const outDec = outMint.decimals ?? outTok?.data?.attributes?.decimals ?? outR.decimals ?? 6;
  const amountRaw = Math.max(1, Math.round(Number(amountUi) * Math.pow(10, inDec)));
  const qUrl = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${inR.mint}&outputMint=${outR.mint}&amount=${amountRaw}&slippageBps=50`;
  const qRes = await fetch(qUrl);
  const q = await qRes.json();
  trace.push({ provider: "Jupiter Swap API", endpoint: qUrl, status: qRes.status, fetchedAt: new Date().toISOString() });
  if (!qRes.ok || q.error) throw new Error(q.error || "Jupiter quote failed");

  const outUi = Number(q.outAmount) / Math.pow(10, outDec);
  const cgIn = Number(inTok?.data?.attributes?.price_usd || 0);
  const cgOut = Number(outTok?.data?.attributes?.price_usd || 0);
  const inUsd = cgIn ? Number(amountUi) * cgIn : Number(q.swapUsdValue || 0);
  const impliedOut = inUsd && outUi ? inUsd / outUi : null;
  const devBps = impliedOut && cgOut ? Math.round(((impliedOut - cgOut) / cgOut) * 10000) : null;
  const impactPct = Number(q.priceImpactPct || 0) * 100;
  const outLiq = Number(outTok?.data?.attributes?.total_reserve_in_usd || 0);
  const routeLabels = (q.routePlan || []).map((r) => r?.swapInfo?.label).filter(Boolean);

  const checks = [];
  let verdict = "ALLOW";
  const add = (name, status, detail, source) => {
    checks.push({ name, status, detail, source });
    if (status === "BLOCK") verdict = "BLOCK";
    else if (status === "WARN" && verdict === "ALLOW") verdict = "WARN";
  };
  if (devBps != null) {
    const abs = Math.abs(devBps);
    const st = abs > maxDeviationBps * 2 ? "BLOCK" : abs > maxDeviationBps ? "WARN" : "PASS";
    add("CoinGecko Price Benchmark Gap", st, `Jupiter implies ${fmtPrice(impliedOut)} vs CoinGecko ${fmtPrice(cgOut)} (${devBps > 0 ? "+" : ""}${devBps} bps).`, "CoinGecko Onchain vs Jupiter");
  }
  add("DEX Price Impact", impactPct > 4 ? "BLOCK" : impactPct > 2 ? "WARN" : "PASS", `Quoted price impact: ${impactPct.toFixed(4)}% across [${routeLabels.join(" → ") || "Solana DEX"}].`, "Jupiter Swap API");
  add("Onchain Liquidity Depth", outLiq < minLiquidityUsd ? "BLOCK" : "PASS", `Total Solana pool liquidity: ${fmtUsd(outLiq)} (floor ${fmtUsd(minLiquidityUsd)}).`, "CoinGecko Onchain API");
  add("Solana Mint/Freeze Authority", outMint.freezeAuthority ? "BLOCK" : outMint.mintAuthority ? "WARN" : "PASS", `Mint: ${outMint.mintAuthority ? "ACTIVE" : "Revoked"} · Freeze: ${outMint.freezeAuthority ? "ACTIVE" : "Revoked"}.`, "Solana Mainnet RPC");

  return {
    verdict,
    summary: verdict === "ALLOW" ? `SAFE TO EXECUTE: ${amountUi} ${inTok?.data?.attributes?.symbol || inputToken} → ${outUi.toFixed(4)} ${outTok?.data?.attributes?.symbol || outputToken}.` : verdict === "WARN" ? "CAUTION: Review flagged guardrail warnings." : "BLOCKED: Trade violated TailGuard safety thresholds.",
    trade: {
      input: { symbol: inTok?.data?.attributes?.symbol || inputToken, amountUi: Number(amountUi), coingeckoPriceUsd: cgIn },
      output: { symbol: outTok?.data?.attributes?.symbol || outputToken, quotedAmountUi: outUi, coingeckoPriceUsd: cgOut, impliedExecutionPriceUsd: impliedOut },
      inputUsdValue: inUsd,
      deviationBps: devBps,
      priceImpactPct: impactPct,
      routeLabels,
      outputLiquidityUsd: outLiq
    },
    checks,
    citations: trace
  };
}

async function browserScout({ mode, limit, minLiquidityUsd }) {
  const trace = [];
  const path = mode === "new" ? "new_pools" : "trending_pools";
  const json = await browserCgGet(`https://api.geckoterminal.com/api/v2/networks/solana/${path}?page=1&include=base_token,quote_token,dex`, trace);
  const map = new Map((json?.included || []).map((x) => [x.id, x]));
  const pools = (json?.data || []).slice(0, limit).map((p) => normPool(p, map));
  const out = [];
  for (const p of pools) {
    let sol = null;
    if (p.baseMint) {
      try { sol = await browserInspectMint(p.baseMint, trace); } catch {}
    }
    let score = 100;
    const reasons = [];
    if ((p.reserveUsd || 0) < minLiquidityUsd) { score -= 35; reasons.push(`Thin liquidity (${fmtUsd(p.reserveUsd)})`); }
    if (sol?.mintAuthority) { score -= 35; reasons.push("Active Mint Authority"); }
    if (sol?.freezeAuthority) { score -= 25; reasons.push("Active Freeze Authority"); }
    if (sol?.top1Pct > 40) { score -= 15; reasons.push(`Top-1 owns ${sol.top1Pct}%`); }
    if (p.ageHours != null && p.ageHours < 2) { score -= 10; reasons.push(`Fresh pool (${p.ageHours}h)`); }
    score = Math.max(0, Math.min(100, score));
    const decision = score >= 75 ? "PASS" : score >= 45 ? "WATCH" : "REJECT";
    out.push({ ...p, onchain: sol ? { mintAuthorityRevoked: sol.mintAuthorityRevoked, freezeAuthorityRevoked: sol.freezeAuthorityRevoked, top1Pct: sol.top1Pct } : null, scoutScore: score, decision, reasons });
  }
  out.sort((a, b) => b.scoutScore - a.scoutScore);
  return {
    mode,
    summary: {
      scanned: out.length,
      passed: out.filter((x) => x.decision === "PASS").length,
      watch: out.filter((x) => x.decision === "WATCH").length,
      rejected: out.filter((x) => x.decision === "REJECT").length
    },
    pools: out,
    citations: trace
  };
}

async function browserWallet({ walletAddress, minStablePct, maxSingleAssetPct }) {
  const trace = [];
  const [bal, spl] = await Promise.all([
    browserRpc("getBalance", [walletAddress], trace),
    browserRpc("getTokenAccountsByOwner", [walletAddress, { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }, { encoding: "jsonParsed" }], trace)
  ]);
  const holdings = [];
  const solBal = Number(bal?.value || 0) / 1e9;
  if (solBal > 0) holdings.push({ mint: KNOWN.SOL.mint, symbol: "SOL", balance: solBal });
  for (const item of spl?.value || []) {
    const info = item?.account?.data?.parsed?.info;
    const ui = Number(info?.tokenAmount?.uiAmount || 0);
    if (info?.mint && ui > 0) holdings.push({ mint: info.mint, balance: ui });
  }
  const mints = [...new Set(holdings.map((h) => h.mint))].slice(0, 25);
  let prices = {};
  if (mints.length) {
    const pJson = await browserCgGet(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/multi/${mints.join(",")}`, trace);
    for (const t of pJson?.data || []) {
      const a = t?.attributes || {};
      if (a.address && a.price_usd) prices[a.address] = Number(a.price_usd);
    }
  }
  const byMint = new Map(Object.values(KNOWN).map((k) => [k.mint, k]));
  const valued = holdings.map((h) => {
    const k = byMint.get(h.mint);
    const priceUsd = Number(prices[h.mint] || (STABLES.has(h.mint) ? 1 : 0));
    return { mint: h.mint, symbol: h.symbol || k?.symbol || shorten(h.mint), balance: h.balance, priceUsd, valueUsd: h.balance * priceUsd, isStable: STABLES.has(h.mint) };
  }).sort((a, b) => b.valueUsd - a.valueUsd);
  const totalUsd = valued.reduce((s, x) => s + x.valueUsd, 0);
  const stableUsd = valued.filter((x) => x.isStable).reduce((s, x) => s + x.valueUsd, 0);
  const stablePct = totalUsd > 0 ? (stableUsd / totalUsd) * 100 : 0;
  const enriched = valued.map((x) => ({ ...x, weightPct: totalUsd > 0 ? Math.round((x.valueUsd / totalUsd) * 10000) / 100 : 0 }));
  const policyAlerts = [];
  if (totalUsd > 0 && stablePct < minStablePct) policyAlerts.push({ severity: "WARN", rule: "MIN_STABLECOIN_RUNWAY", detail: `Stablecoins at ${stablePct.toFixed(1)}% (policy floor ${minStablePct}%).` });
  for (const x of enriched) if (!x.isStable && x.weightPct > maxSingleAssetPct) policyAlerts.push({ severity: "WARN", rule: "MAX_SINGLE_ASSET_EXPOSURE", detail: `${x.symbol} is ${x.weightPct.toFixed(1)}% of portfolio (cap ${maxSingleAssetPct}%).` });
  return {
    walletAddress,
    totals: { totalUsd, stableUsd, stablePct: Math.round(stablePct * 100) / 100, assetCount: enriched.length },
    policyStatus: policyAlerts.length ? "REBALANCE_RECOMMENDED" : "COMPLIANT",
    policyAlerts,
    holdings: enriched.slice(0, 20),
    citations: trace
  };
}

// ---------- Unified API Callers ----------
async function fetchAudit(token) {
  if (state.backendAvailable) {
    const r = await fetch(`./api/audit?token=${encodeURIComponent(token)}`, { headers: apiHeaders() });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Audit failed");
    return j;
  }
  return browserAudit(token);
}

async function fetchGuard(payload) {
  if (state.backendAvailable) {
    const r = await fetch("./api/guard", { method: "POST", headers: apiHeaders(), body: JSON.stringify(payload) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Swap guard failed");
    return j;
  }
  return browserGuard(payload);
}

async function fetchScout(params) {
  if (state.backendAvailable) {
    const qs = new URLSearchParams(params).toString();
    const r = await fetch(`./api/scout?${qs}`, { headers: apiHeaders() });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Scout failed");
    return j;
  }
  return browserScout(params);
}

async function fetchWallet(params) {
  if (state.backendAvailable) {
    const qs = new URLSearchParams({
      address: params.walletAddress,
      minStablePct: params.minStablePct,
      maxSingleAssetPct: params.maxSingleAssetPct
    }).toString();
    const r = await fetch(`./api/wallet?${qs}`, { headers: apiHeaders() });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Wallet inspection failed");
    return j;
  }
  return browserWallet(params);
}

async function fetchAsk(question) {
  if (state.backendAvailable) {
    const r = await fetch("./api/ask", {
      method: "POST",
      headers: apiHeaders(),
      body: JSON.stringify({
        question,
        llmApiKey: state.keys.llmApiKey || undefined,
        llmBaseUrl: state.keys.llmBaseUrl || undefined,
        llmModel: state.keys.llmModel || undefined
      })
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Ask failed");
    return j;
  }
  // Static mode fallback: route locally
  const low = question.toLowerCase();
  if (low.includes("swap") || low.includes("guard")) {
    const data = await browserGuard({ inputToken: "SOL", outputToken: "JUP", amountUi: 2, maxDeviationBps: 150, minLiquidityUsd: 25000 });
    return { toolExecuted: "evaluate_swap_guard", llmUsed: false, answer: `[${data.verdict}] ${data.summary}`, data, citations: data.citations };
  }
  if (low.includes("scout") || low.includes("pool")) {
    const data = await browserScout({ mode: low.includes("new") ? "new" : "trending", limit: 6, minLiquidityUsd: 20000 });
    return { toolExecuted: "run_pool_scout", llmUsed: false, answer: `Scanned ${data.summary.scanned} Solana pools: ${data.summary.passed} PASS, ${data.summary.watch} WATCH, ${data.summary.rejected} REJECT.`, data, citations: data.citations };
  }
  const data = await browserAudit("FARTCOIN");
  return { toolExecuted: "audit_token", llmUsed: false, answer: `${data.token.name} (${data.token.symbol}) — Score ${data.risk.score}/100 (${data.risk.rating}) · Price ${fmtPrice(data.metrics.priceUsd)} · Liquidity ${fmtUsd(data.metrics.liquidityUsd)}.`, data, citations: data.citations };
}

// ---------- Renderers ----------
function renderSparkline(ohlcv) {
  if (!ohlcv || ohlcv.length < 2) return "";
  const closes = ohlcv.map((c) => c.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;
  const w = 600, h = 100, pad = 8;
  const pts = closes.map((v, i) => {
    const x = pad + (i / (closes.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / span) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const rising = closes[closes.length - 1] >= closes[0];
  const color = rising ? "#14f195" : "#ff5c6c";
  return `
    <div class="spark-wrap">
      <div class="item-top" style="margin-bottom:6px">
        <span class="metric-label">Top Solana Pool 15m Price Trajectory (CoinGecko Onchain OHLCV)</span>
        <span class="mono muted">${fmtPrice(min)} – ${fmtPrice(max)}</span>
      </div>
      <svg class="spark-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
        <polyline fill="none" stroke="${color}" stroke-width="2.5" points="${pts.join(" ")}" />
      </svg>
    </div>
  `;
}

function renderCitations(citations = []) {
  if (!citations.length) return "";
  return `
    <details class="citations">
      <summary>Grounded Provenance Trail (${citations.length} live API / RPC calls — zero invented numbers)</summary>
      <ul>
        ${citations.map((c) => `<li><strong>[${esc(c.provider)}]</strong> ${esc(c.endpoint)} · HTTP ${c.status} · ${esc(c.fetchedAt)}</li>`).join("")}
      </ul>
    </details>
  `;
}

function renderAudit(d) {
  const tier = d.risk.score >= 80 ? "low" : d.risk.score >= 55 ? "moderate" : "high";
  const pillCls = d.risk.score >= 80 ? "pill-good" : d.risk.score >= 55 ? "pill-warn" : "pill-bad";
  const chg = d.metrics.priceChange24hPct;
  const chgCls = chg != null && chg >= 0 ? "pos" : "neg";

  $("#auditOutput").innerHTML = `
    <div class="verdict-banner verdict-${tier}">
      <div class="token-header">
        ${d.token.imageUrl ? `<img class="token-logo" src="${esc(d.token.imageUrl)}" alt="${esc(d.token.symbol)}" />` : ""}
        <div>
          <div style="font-size:20px;font-weight:800">${esc(d.token.name)} <span class="mono muted">(${esc(d.token.symbol)})</span></div>
          <div class="mono muted" style="font-size:12px">${esc(d.token.mint)} · <a href="${esc(d.token.coingeckoUrl)}" target="_blank" rel="noopener">CoinGecko</a> · <a href="${esc(d.token.solscanUrl)}" target="_blank" rel="noopener">Solscan</a></div>
        </div>
      </div>
      <div style="text-align:right">
        <div style="font:800 28px/1 var(--mono)">${d.risk.score}<span class="muted" style="font-size:14px">/100</span></div>
        <span class="pill ${pillCls}" style="margin-top:6px">${esc(d.risk.rating)}</span>
      </div>
    </div>

    <div class="grid-4">
      <div class="metric-card">
        <div class="metric-label">Live Price (CoinGecko)</div>
        <div class="metric-val">${fmtPrice(d.metrics.priceUsd)}</div>
        <div class="metric-sub ${chgCls}">24h: ${chg != null ? (chg >= 0 ? "+" : "") + chg.toFixed(2) + "%" : "N/A"}</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">Onchain Liquidity</div>
        <div class="metric-val">${fmtUsd(d.metrics.liquidityUsd)}</div>
        <div class="metric-sub">24h Vol: ${fmtUsd(d.metrics.volume24hUsd)}</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">FDV / Market Cap</div>
        <div class="metric-val">${fmtUsd(d.metrics.fdvUsd)}</div>
        <div class="metric-sub">MCap: ${fmtUsd(d.metrics.marketCapUsd)}</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">Solana Authorities</div>
        <div class="metric-val" style="font-size:15px">
          Mint: <span class="${d.solanaSecurity.mintAuthorityRevoked ? "pos" : "neg"}">${d.solanaSecurity.mintAuthorityRevoked ? "REVOKED" : "ACTIVE"}</span><br/>
          Freeze: <span class="${d.solanaSecurity.freezeAuthorityRevoked ? "pos" : "neg"}">${d.solanaSecurity.freezeAuthorityRevoked ? "REVOKED" : "ACTIVE"}</span>
        </div>
        <div class="metric-sub">Top-5 share: ${d.solanaSecurity.top5Pct != null ? d.solanaSecurity.top5Pct + "%" : "N/A"}</div>
      </div>
    </div>

    ${renderSparkline(d.ohlcv)}

    <div class="grid-2">
      <div class="card">
        <div class="metric-label">Risk Flags &amp; Verified Strengths</div>
        <div class="list-stack">
          ${d.risk.flags.map((f) => `
            <div class="item-row">
              <div class="item-top">
                <strong>${esc(f.title)}</strong>
                <span class="pill ${f.severity === "CRITICAL" || f.severity === "HIGH" ? "pill-bad" : f.severity === "MEDIUM" ? "pill-warn" : "pill-info"}">${esc(f.severity)}</span>
              </div>
              <div class="item-detail">${esc(f.detail)}</div>
              <div class="item-src">Source: ${esc(f.source)}</div>
            </div>
          `).join("")}
          ${d.risk.strengths.map((s) => `
            <div class="item-row">
              <div class="item-top">
                <strong>${esc(s.title)}</strong>
                <span class="pill pill-good">VERIFIED</span>
              </div>
              <div class="item-detail">${esc(s.detail)}</div>
              <div class="item-src">Source: ${esc(s.source)}</div>
            </div>
          `).join("")}
        </div>
      </div>

      <div class="card">
        <div class="metric-label">Top Solana Holders (Live RPC) &amp; Top Pools</div>
        ${d.solanaSecurity.topHolders?.length ? `
          <table style="margin-top:8px">
            <thead><tr><th>#</th><th>Token Account</th><th>% Supply</th></tr></thead>
            <tbody>
              ${d.solanaSecurity.topHolders.slice(0, 6).map((h) => `
                <tr>
                  <td class="mono">${h.rank}</td>
                  <td class="mono"><a href="https://solscan.io/account/${esc(h.address)}" target="_blank" rel="noopener">${shorten(h.address)}</a></td>
                  <td class="mono">${h.pctOfSupply.toFixed(2)}%</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        ` : `<div class="muted" style="margin-top:8px">Native mint / holder table unavailable.</div>`}

        ${d.topPools?.length ? `
          <div class="metric-label" style="margin-top:16px">Active Solana DEX Pools (CoinGecko Onchain)</div>
          <table style="margin-top:8px">
            <thead><tr><th>Pair</th><th>Reserve</th><th>24h Vol</th></tr></thead>
            <tbody>
              ${d.topPools.slice(0, 4).map((p) => `
                <tr>
                  <td class="mono">${esc(p.name)}</td>
                  <td class="mono">${fmtUsd(p.reserveUsd)}</td>
                  <td class="mono">${fmtUsd(p.volume24hUsd)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        ` : ""}
      </div>
    </div>

    ${renderCitations(d.citations)}
  `;
}

function renderGuard(d) {
  const cls = d.verdict.toLowerCase();
  const pillCls = d.verdict === "ALLOW" ? "pill-good" : d.verdict === "WARN" ? "pill-warn" : "pill-bad";
  $("#guardOutput").innerHTML = `
    <div class="verdict-banner verdict-${cls}">
      <div>
        <span class="pill ${pillCls}">EXECUTION VERDICT: ${esc(d.verdict)}</span>
        <div style="font-size:17px;font-weight:700;margin-top:8px">${esc(d.summary)}</div>
        <div class="mono muted" style="font-size:12px;margin-top:4px">Route: ${esc((d.trade.routeLabels || []).join(" → ") || "Solana DEX")}</div>
      </div>
      <div style="text-align:right">
        <div class="metric-label">Deviation vs CoinGecko</div>
        <div class="mono" style="font-size:24px;font-weight:800">${d.trade.deviationBps != null ? (d.trade.deviationBps > 0 ? "+" : "") + d.trade.deviationBps + " bps" : "N/A"}</div>
      </div>
    </div>

    <div class="grid-4">
      <div class="metric-card">
        <div class="metric-label">Input Value</div>
        <div class="metric-val">${d.trade.input.amountUi} ${esc(d.trade.input.symbol)}</div>
        <div class="metric-sub">${fmtUsd(d.trade.inputUsdValue)} (@ ${fmtPrice(d.trade.input.coingeckoPriceUsd)})</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">Jupiter Quoted Out</div>
        <div class="metric-val">${d.trade.output.quotedAmountUi.toFixed(4)} ${esc(d.trade.output.symbol)}</div>
        <div class="metric-sub">Implied: ${fmtPrice(d.trade.output.impliedExecutionPriceUsd)}</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">CoinGecko Benchmark</div>
        <div class="metric-val">${fmtPrice(d.trade.output.coingeckoPriceUsd)}</div>
        <div class="metric-sub">Price Impact: ${d.trade.priceImpactPct.toFixed(4)}%</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">Output Pool Liquidity</div>
        <div class="metric-val">${fmtUsd(d.trade.outputLiquidityUsd)}</div>
        <div class="metric-sub">Verified via CoinGecko Onchain</div>
      </div>
    </div>

    <div class="card">
      <div class="metric-label">Guardrail Policy Checks</div>
      <div class="list-stack">
        ${d.checks.map((c) => `
          <div class="item-row">
            <div class="item-top">
              <strong>${esc(c.name)}</strong>
              <span class="pill ${c.status === "PASS" ? "pill-good" : c.status === "WARN" ? "pill-warn" : "pill-bad"}">${esc(c.status)}</span>
            </div>
            <div class="item-detail">${esc(c.detail)}</div>
            <div class="item-src">Source: ${esc(c.source)}</div>
          </div>
        `).join("")}
      </div>
    </div>

    ${renderCitations(d.citations)}
  `;
}

function renderScout(d) {
  $("#scoutOutput").innerHTML = `
    <div class="grid-4">
      <div class="metric-card"><div class="metric-label">Pools Scanned</div><div class="metric-val">${d.summary.scanned}</div><div class="metric-sub">Feed: ${esc(d.mode)}</div></div>
      <div class="metric-card"><div class="metric-label">PASS (Clean)</div><div class="metric-val pos">${d.summary.passed}</div><div class="metric-sub">Cleared liquidity &amp; authority checks</div></div>
      <div class="metric-card"><div class="metric-label">WATCH</div><div class="metric-val" style="color:var(--warn)">${d.summary.watch}</div><div class="metric-sub">Moderate flags — inspect manually</div></div>
      <div class="metric-card"><div class="metric-label">REJECT</div><div class="metric-val neg">${d.summary.rejected}</div><div class="metric-sub">Filtered out automatically</div></div>
    </div>

    <div class="card" style="overflow-x:auto">
      <table>
        <thead>
          <tr><th>Decision</th><th>Score</th><th>Pool / DEX</th><th>Price</th><th>Reserve</th><th>24h Vol</th><th>24h %</th><th>Solana Onchain Checks</th><th>Action</th></tr>
        </thead>
        <tbody>
          ${d.pools.map((p) => `
            <tr>
              <td><span class="pill ${p.decision === "PASS" ? "pill-good" : p.decision === "WATCH" ? "pill-warn" : "pill-bad"}">${p.decision}</span></td>
              <td class="mono"><strong>${p.scoutScore}</strong>/100</td>
              <td><strong>${esc(p.name)}</strong><div class="muted mono" style="font-size:11px">${esc(p.dex)}</div></td>
              <td class="mono">${fmtPrice(p.priceUsd)}</td>
              <td class="mono">${fmtUsd(p.reserveUsd)}</td>
              <td class="mono">${fmtUsd(p.volume24hUsd)}</td>
              <td class="mono ${(p.priceChange24hPct || 0) >= 0 ? "pos" : "neg"}">${p.priceChange24hPct != null ? (p.priceChange24hPct >= 0 ? "+" : "") + p.priceChange24hPct.toFixed(1) + "%" : "N/A"}</td>
              <td style="font-size:12px">
                ${p.onchain ? `Mint: ${p.onchain.mintAuthorityRevoked ? "✓" : "⚠"} · Freeze: ${p.onchain.freezeAuthorityRevoked ? "✓" : "⚠"} · ${p.onchain.isToken2022 ? "Token-2022" : "SPL"}` : "N/A"}
                ${p.reasons?.length ? `<div class="muted">${esc(p.reasons.join("; "))}</div>` : ""}
              </td>
              <td>${p.baseMint ? `<button class="chip inspect-mint-btn" data-mint="${esc(p.baseMint)}">Audit</button>` : ""}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>

    ${renderCitations(d.citations)}
  `;

  $$(".inspect-mint-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchTab("audit");
      $("#auditInput").value = btn.dataset.mint;
      runAudit();
    });
  });
}

function renderWallet(d) {
  const cls = d.policyStatus.toLowerCase();
  const pillCls = d.policyStatus === "COMPLIANT" ? "pill-good" : "pill-warn";
  $("#walletOutput").innerHTML = `
    <div class="verdict-banner verdict-${cls}">
      <div>
        <span class="pill ${pillCls}">POLICY STATUS: ${esc(d.policyStatus)}</span>
        <div class="mono" style="font-size:15px;font-weight:700;margin-top:8px">${esc(d.walletAddress)}</div>
      </div>
      <div style="text-align:right">
        <div class="metric-label">Valued Onchain Treasury</div>
        <div class="mono" style="font-size:26px;font-weight:800">${fmtUsd(d.totals.totalUsd)}</div>
        <div class="muted" style="font-size:12px">Stablecoins: ${fmtUsd(d.totals.stableUsd)} (${d.totals.stablePct}%)</div>
      </div>
    </div>

    ${d.policyAlerts.length ? `
      <div class="card">
        <div class="metric-label">Autonomous Treasury Policy Alerts</div>
        <div class="list-stack">
          ${d.policyAlerts.map((a) => `
            <div class="item-row">
              <div class="item-top"><strong>${esc(a.rule)}</strong><span class="pill pill-warn">${esc(a.severity)}</span></div>
              <div class="item-detail">${esc(a.detail)}</div>
            </div>
          `).join("")}
        </div>
      </div>
    ` : ""}

    <div class="card" style="overflow-x:auto">
      <div class="metric-label" style="margin-bottom:8px">Live SPL Holdings Priced via CoinGecko Onchain</div>
      <table>
        <thead><tr><th>Asset</th><th>Mint</th><th>Balance</th><th>CoinGecko Price</th><th>Value (USD)</th><th>Weight</th></tr></thead>
        <tbody>
          ${d.holdings.map((h) => `
            <tr>
              <td><strong>${esc(h.symbol)}</strong> ${h.isStable ? '<span class="pill pill-info">STABLE</span>' : ""}</td>
              <td class="mono muted">${shorten(h.mint)}</td>
              <td class="mono">${h.balance.toFixed(4)}</td>
              <td class="mono">${h.priceUsd ? fmtPrice(h.priceUsd) : "Unpriced"}</td>
              <td class="mono"><strong>${fmtUsd(h.valueUsd)}</strong></td>
              <td class="mono">${h.weightPct.toFixed(1)}%</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>

    ${renderCitations(d.citations)}
  `;
}

function renderAsk(d) {
  $("#askOutput").innerHTML = `
    <div class="card">
      <div class="item-top" style="margin-bottom:10px">
        <span class="pill pill-good">Tool Executed: ${esc(d.toolExecuted)}</span>
        <span class="mono muted">${d.llmUsed ? "LLM Synthesis + Live Grounding" : "Deterministic Grounded Engine"}</span>
      </div>
      <div class="memo-box">${esc(d.answer)}</div>
    </div>
    ${renderCitations(d.citations)}
  `;
}

// ---------- Actions ----------
function switchTab(tabName) {
  $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === tabName));
  $$(".panel").forEach((p) => p.classList.toggle("active", p.id === `panel-${tabName}`));
}

async function runAudit() {
  const token = $("#auditInput").value.trim() || "JUP";
  $("#auditOutput").innerHTML = `<div class="empty-state">Auditing <strong>${esc(token)}</strong> via live CoinGecko API + Solana Mainnet RPC…</div>`;
  try {
    const data = await fetchAudit(token);
    renderAudit(data);
  } catch (e) {
    $("#auditOutput").innerHTML = `<div class="empty-state neg">Error: ${esc(e.message)}</div>`;
  }
}

async function runGuard() {
  const payload = {
    inputToken: $("#guardIn").value.trim() || "SOL",
    outputToken: $("#guardOut").value.trim() || "JUP",
    amountUi: Number($("#guardAmt").value || 1),
    maxDeviationBps: Number($("#guardMaxBps").value || 150),
    minLiquidityUsd: Number($("#guardMinLiq").value || 25000)
  };
  $("#guardOutput").innerHTML = `<div class="empty-state">Fetching live Jupiter quote, CoinGecko benchmark &amp; Solana authorities…</div>`;
  try {
    const data = await fetchGuard(payload);
    renderGuard(data);
  } catch (e) {
    $("#guardOutput").innerHTML = `<div class="empty-state neg">Error: ${esc(e.message)}</div>`;
  }
}

async function runScout() {
  const params = {
    mode: $("#scoutMode").value,
    limit: Number($("#scoutLimit").value || 6),
    minLiquidityUsd: Number($("#scoutMinLiq").value || 20000),
    verifyOnchain: true
  };
  $("#scoutOutput").innerHTML = `<div class="empty-state">Scanning live Solana ${esc(params.mode)} pools from CoinGecko Onchain and verifying Solana authorities…</div>`;
  try {
    const data = await fetchScout(params);
    renderScout(data);
  } catch (e) {
    $("#scoutOutput").innerHTML = `<div class="empty-state neg">Error: ${esc(e.message)}</div>`;
  }
}

async function runWallet() {
  const params = {
    walletAddress: $("#walletAddr").value.trim(),
    minStablePct: Number($("#walletMinStable").value || 20),
    maxSingleAssetPct: Number($("#walletMaxSingle").value || 55)
  };
  $("#walletOutput").innerHTML = `<div class="empty-state">Reading live SPL balances from Solana Mainnet RPC &amp; pricing via CoinGecko…</div>`;
  try {
    const data = await fetchWallet(params);
    renderWallet(data);
  } catch (e) {
    $("#walletOutput").innerHTML = `<div class="empty-state neg">Error: ${esc(e.message)}</div>`;
  }
}

async function runAsk() {
  const q = $("#askInput").value.trim();
  if (!q) return;
  $("#askOutput").innerHTML = `<div class="empty-state">TailGuard agent is calling live CoinGecko + Solana tools…</div>`;
  try {
    const data = await fetchAsk(q);
    renderAsk(data);
  } catch (e) {
    $("#askOutput").innerHTML = `<div class="empty-state neg">Error: ${esc(e.message)}</div>`;
  }
}

async function connectSolanaWallet() {
  const provider = window.phantom?.solana || window.solana || window.solflare;
  if (!provider) {
    alert("No Solana browser wallet (Phantom / Solflare) detected in this browser. You can still paste any Solana address in the Wallet / Treasury Agent tab.");
    switchTab("wallet");
    return;
  }
  try {
    const resp = await provider.connect();
    const pubkey = resp?.publicKey?.toString?.() || provider.publicKey?.toString?.();
    if (pubkey) {
      state.walletAddress = pubkey;
      $("#connectWalletBtn").textContent = `Solana: ${shorten(pubkey)}`;
      $("#walletAddr").value = pubkey;
      switchTab("wallet");
      runWallet();
    }
  } catch (e) {
    console.warn("Wallet connect cancelled:", e);
  }
}

// ---------- Helpers ----------
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}
function shorten(s) {
  if (!s || s.length <= 12) return s || "";
  return `${s.slice(0, 5)}…${s.slice(-4)}`;
}
function fmtUsd(v) {
  if (v == null || !Number.isFinite(v)) return "N/A";
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${v.toFixed(2)}`;
}
function fmtPrice(v) {
  if (v == null || !Number.isFinite(v)) return "N/A";
  if (v >= 1) return `$${v.toFixed(4)}`;
  if (v >= 0.001) return `$${v.toFixed(6)}`;
  return `$${v.toExponential(3)}`;
}

// ---------- Wire UI ----------
$$(".tab").forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab)));
$("#runAuditBtn").addEventListener("click", runAudit);
$("#auditInput").addEventListener("keydown", (e) => e.key === "Enter" && runAudit());
$$("[data-audit]").forEach((b) => b.addEventListener("click", () => { $("#auditInput").value = b.dataset.audit; runAudit(); }));

$("#runGuardBtn").addEventListener("click", runGuard);
$$("[data-guard]").forEach((b) => b.addEventListener("click", () => {
  const [inT, outT, amt] = b.dataset.guard.split(",");
  $("#guardIn").value = inT;
  $("#guardOut").value = outT;
  $("#guardAmt").value = amt;
  runGuard();
}));

$("#runScoutBtn").addEventListener("click", runScout);
$("#toggleWatchBtn").addEventListener("click", () => {
  if (state.watchTimer) {
    clearInterval(state.watchTimer);
    state.watchTimer = null;
    $("#toggleWatchBtn").textContent = "Start 45s Auto-Watch";
  } else {
    runScout();
    state.watchTimer = setInterval(runScout, 45_000);
    $("#toggleWatchBtn").textContent = "Stop Auto-Watch (Running)";
  }
});

$("#runWalletBtn").addEventListener("click", runWallet);
$("#runAskBtn").addEventListener("click", runAsk);
$("#askInput").addEventListener("keydown", (e) => e.key === "Enter" && runAsk());
$$("[data-ask]").forEach((b) => b.addEventListener("click", () => { $("#askInput").value = b.dataset.ask; runAsk(); }));

$("#connectWalletBtn").addEventListener("click", connectSolanaWallet);
$("#openSettingsBtn").addEventListener("click", () => $("#settingsDialog").showModal());
$("#saveSettingsBtn").addEventListener("click", () => {
  state.keys.coingeckoApiKey = $("#cgKeyInput").value.trim();
  state.keys.llmApiKey = $("#llmKeyInput").value.trim();
  state.keys.llmBaseUrl = $("#llmBaseInput").value.trim() || "https://api.openai.com/v1";
  state.keys.llmModel = $("#llmModelInput").value.trim() || "gpt-4o-mini";
});

await detectBackend();
runAudit();

