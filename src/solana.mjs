/**
 * Live Solana Mainnet JSON-RPC + Jupiter Swap Quote Client
 * Zero external packages required (uses native fetch on Node 20+).
 */

const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

function getRpcUrl(overrides = {}) {
  return (overrides.solanaRpcUrl || process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com").trim();
}

function getJupiterUrl(overrides = {}) {
  return (overrides.jupiterApiUrl || process.env.JUPITER_API_URL || "https://lite-api.jup.ag/swap/v1").replace(/\/$/, "");
}

async function rpcCall(method, params, trace = [], overrides = {}) {
  const rpcUrl = getRpcUrl(overrides);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14_000);
  try {
    let res, json;
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: controller.signal
      });
      json = await res.json();
      if ((res.status === 429 || json?.error?.code === 429) && attempt < 2) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      break;
    }
    trace.push({
      provider: "Solana Mainnet RPC",
      endpoint: `${rpcUrl} (${method})`,
      cached: false,
      status: res.status,
      fetchedAt: new Date().toISOString()
    });
    if (json.error) {
      throw new Error(`Solana RPC ${method} error: ${json.error.message || JSON.stringify(json.error)}`);
    }
    return json.result;
  } finally {
    clearTimeout(timer);
  }
}

export async function inspectMintsBatchOnchain(mints, trace = [], overrides = {}) {
  const unique = [...new Set(mints.filter(Boolean))];
  const out = new Map();
  if (!unique.length) return out;
  try {
    const res = await rpcCall("getMultipleAccounts", [unique, { encoding: "jsonParsed" }], trace, overrides);
    const values = res?.value || [];
    unique.forEach((mint, idx) => {
      const val = values[idx];
      if (!val) return;
      const isToken2022 = val.owner === TOKEN_2022_PROGRAM_ID || val.data?.program === "spl-token-2022";
      const info = val.data?.parsed?.info || {};
      const mintAuthority = info.mintAuthority ?? null;
      const freezeAuthority = info.freezeAuthority ?? null;
      const extensions = Array.isArray(info.extensions) ? info.extensions : [];
      const dangerousExtensions = extensions
        .map((e) => e?.extension)
        .filter((name) => ["permanentDelegate", "transferHook", "nonTransferable", "defaultAccountState", "transferFeeConfig"].includes(name));
      out.set(mint, {
        mint,
        isToken2022,
        decimals: info.decimals ?? null,
        mintAuthority,
        freezeAuthority,
        mintAuthorityRevoked: mintAuthority === null,
        freezeAuthorityRevoked: freezeAuthority === null,
        dangerousExtensions,
        top1Pct: null,
        top5Pct: null
      });
    });
  } catch {
    // fall back gracefully
  }
  return out;
}

export async function inspectMintOnchain(mint, trace = [], overrides = {}, options = {}) {
  const includeLargest = options.includeLargest !== false;
  if (mint === "So11111111111111111111111111111111111111112") {
    return {
      mint,
      program: "spl-token",
      isToken2022: false,
      decimals: 9,
      supplyRaw: null,
      supplyUi: null,
      mintAuthority: null,
      freezeAuthority: null,
      mintAuthorityRevoked: true,
      freezeAuthorityRevoked: true,
      extensions: [],
      topHolders: [],
      top1Pct: null,
      top5Pct: null,
      top10Pct: null,
      note: "Native Wrapped SOL mint"
    };
  }

  const acctResult = await rpcCall("getAccountInfo", [mint, { encoding: "jsonParsed" }], trace, overrides)
    .then((value) => ({ status: "fulfilled", value }))
    .catch((reason) => ({ status: "rejected", reason }));
  const largestResult = includeLargest
    ? await rpcCall("getTokenLargestAccounts", [mint], trace, overrides)
        .then((value) => ({ status: "fulfilled", value }))
        .catch((reason) => ({ status: "rejected", reason }))
    : { status: "rejected", reason: "skipped" };

  let decimals = null;
  let supplyRaw = null;
  let supplyUi = null;
  let mintAuthority = null;
  let freezeAuthority = null;
  let program = "unknown";
  let isToken2022 = false;
  let extensions = [];
  let slot = null;

  if (acctResult.status === "fulfilled" && acctResult.value?.value) {
    slot = acctResult.value.context?.slot ?? null;
    const val = acctResult.value.value;
    program = val.data?.program || val.owner || "unknown";
    isToken2022 = val.owner === TOKEN_2022_PROGRAM_ID || program === "spl-token-2022";
    const info = val.data?.parsed?.info || {};
    decimals = info.decimals ?? null;
    supplyRaw = info.supply ?? null;
    if (supplyRaw != null && decimals != null) {
      supplyUi = Number(supplyRaw) / Math.pow(10, decimals);
    }
    mintAuthority = info.mintAuthority ?? null;
    freezeAuthority = info.freezeAuthority ?? null;
    extensions = Array.isArray(info.extensions) ? info.extensions : [];
  }

  let topHolders = [];
  let top1Pct = null;
  let top5Pct = null;
  let top10Pct = null;

  if (largestResult.status === "fulfilled" && Array.isArray(largestResult.value?.value)) {
    const accounts = largestResult.value.value;
    const total = supplyUi && supplyUi > 0 ? supplyUi : accounts.reduce((s, a) => s + Number(a.uiAmount || 0), 0);
    topHolders = accounts.slice(0, 10).map((a, idx) => {
      const uiAmount = Number(a.uiAmount || 0);
      const pct = total > 0 ? Math.round((uiAmount / total) * 10000) / 100 : 0;
      return {
        rank: idx + 1,
        address: a.address,
        uiAmount,
        pctOfSupply: pct
      };
    });
    top1Pct = topHolders[0]?.pctOfSupply ?? null;
    top5Pct = round2(topHolders.slice(0, 5).reduce((s, h) => s + h.pctOfSupply, 0));
    top10Pct = round2(topHolders.slice(0, 10).reduce((s, h) => s + h.pctOfSupply, 0));
  }

  const dangerousExtensions = extensions
    .map((e) => e?.extension)
    .filter((name) => ["permanentDelegate", "transferHook", "nonTransferable", "defaultAccountState", "transferFeeConfig"].includes(name));

  return {
    mint,
    slot,
    program,
    isToken2022,
    decimals,
    supplyRaw,
    supplyUi,
    mintAuthority,
    freezeAuthority,
    mintAuthorityRevoked: mintAuthority === null,
    freezeAuthorityRevoked: freezeAuthority === null,
    extensions: extensions.map((e) => e?.extension).filter(Boolean),
    dangerousExtensions,
    topHolders,
    top1Pct,
    top5Pct,
    top10Pct
  };
}

export async function fetchSolanaWalletHoldings(walletAddress, trace = [], overrides = {}) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(walletAddress || "").trim())) {
    throw new Error("Invalid Solana wallet address.");
  }
  const [balRes, splRes, t22Res] = await Promise.allSettled([
    rpcCall("getBalance", [walletAddress], trace, overrides),
    rpcCall("getTokenAccountsByOwner", [walletAddress, { programId: TOKEN_PROGRAM_ID }, { encoding: "jsonParsed" }], trace, overrides),
    rpcCall("getTokenAccountsByOwner", [walletAddress, { programId: TOKEN_2022_PROGRAM_ID }, { encoding: "jsonParsed" }], trace, overrides)
  ]);

  const lamports = balRes.status === "fulfilled" ? Number(balRes.value?.value || 0) : 0;
  const solBalance = lamports / 1e9;
  const holdings = [];

  if (solBalance > 0) {
    holdings.push({
      mint: "So11111111111111111111111111111111111111112",
      symbol: "SOL",
      balance: solBalance,
      decimals: 9,
      program: "native"
    });
  }

  const processAccounts = (res, progLabel) => {
    if (res.status !== "fulfilled" || !Array.isArray(res.value?.value)) return;
    for (const item of res.value.value) {
      const info = item?.account?.data?.parsed?.info;
      const amt = info?.tokenAmount;
      const uiAmount = Number(amt?.uiAmount || 0);
      if (!info?.mint || uiAmount <= 0) continue;
      holdings.push({
        mint: info.mint,
        balance: uiAmount,
        decimals: amt?.decimals ?? 0,
        program: progLabel
      });
    }
  };

  processAccounts(splRes, "spl-token");
  processAccounts(t22Res, "spl-token-2022");

  // Aggregate duplicate token accounts for same mint
  const merged = new Map();
  for (const h of holdings) {
    const prev = merged.get(h.mint);
    if (prev) prev.balance += h.balance;
    else merged.set(h.mint, { ...h });
  }
  return [...merged.values()];
}

export async function fetchJupiterQuote({ inputMint, outputMint, amountRaw, slippageBps = 50 }, trace = [], overrides = {}) {
  const base = getJupiterUrl(overrides);
  const url = `${base}/quote?inputMint=${encodeURIComponent(inputMint)}&outputMint=${encodeURIComponent(outputMint)}&amount=${encodeURIComponent(String(amountRaw))}&slippageBps=${slippageBps}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal: controller.signal });
    const json = await res.json();
    trace.push({
      provider: "Jupiter Swap API",
      endpoint: url,
      cached: false,
      status: res.status,
      fetchedAt: new Date().toISOString()
    });
    if (!res.ok || json.error) {
      throw new Error(`Jupiter quote failed (${res.status}): ${json.error || "Unknown error"}`);
    }
    return {
      inputMint: json.inputMint,
      outputMint: json.outputMint,
      inAmount: json.inAmount,
      outAmount: json.outAmount,
      otherAmountThreshold: json.otherAmountThreshold,
      priceImpactPct: Number(json.priceImpactPct || 0) * 100,
      priceImpactRawPct: Number(json.priceImpactPct || 0),
      swapUsdValue: json.swapUsdValue ? Number(json.swapUsdValue) : null,
      routeLabels: (json.routePlan || []).map((r) => r?.swapInfo?.label).filter(Boolean),
      contextSlot: json.contextSlot ?? null
    };
  } finally {
    clearTimeout(timer);
  }
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

