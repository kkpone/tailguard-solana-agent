/**
 * CoinGecko Market + CoinGecko Onchain (GeckoTerminal) Client
 * - Supports Pro / Analyst keys (pro-api.coingecko.com/api/v3 + /onchain)
 * - Supports Demo keys (api.coingecko.com/api/v3)
 * - Works out-of-the-box with zero keys via public CoinGecko & CoinGecko Onchain APIs
 * - Tracks every live API call with endpoint URL + timestamp for full citation grounding
 */

const CACHE = new Map();

export const KNOWN_SOLANA_MINTS = {
  SOL: {
    mint: "So11111111111111111111111111111111111111112",
    symbol: "SOL",
    name: "Wrapped SOL",
    coingeckoId: "solana",
    decimals: 9
  },
  USDC: {
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    symbol: "USDC",
    name: "USD Coin",
    coingeckoId: "usd-coin",
    decimals: 6
  },
  USDT: {
    mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    symbol: "USDT",
    name: "Tether",
    coingeckoId: "tether",
    decimals: 6
  },
  JUP: {
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    symbol: "JUP",
    name: "Jupiter",
    coingeckoId: "jupiter-exchange-solana",
    decimals: 6
  },
  BONK: {
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    symbol: "BONK",
    name: "Bonk",
    coingeckoId: "bonk",
    decimals: 5
  },
  WIF: {
    mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    symbol: "WIF",
    name: "dogwifhat",
    coingeckoId: "dogwifcoin",
    decimals: 6
  },
  RAY: {
    mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
    symbol: "RAY",
    name: "Raydium",
    coingeckoId: "raydium",
    decimals: 6
  },
  PYTH: {
    mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3",
    symbol: "PYTH",
    name: "Pyth Network",
    coingeckoId: "pyth-network",
    decimals: 6
  },
  JTO: {
    mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",
    symbol: "JTO",
    name: "Jito",
    coingeckoId: "jito-governance-token",
    decimals: 9
  },
  FARTCOIN: {
    mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump",
    symbol: "FARTCOIN",
    name: "Fartcoin",
    coingeckoId: "fartcoin",
    decimals: 6
  },
  PNUT: {
    mint: "2qEHjDLDLbuBgRYvsxhc5D6uDWAivNFZGan56P1tpump",
    symbol: "PNUT",
    name: "Peanut the Squirrel",
    coingeckoId: "peanut-the-squirrel",
    decimals: 6
  },
  MOODENG: {
    mint: "ED5nyyWEzpPPiWimP8vYm7sD7TD3LAt3Q3gRTWHzPJBY",
    symbol: "MOODENG",
    name: "Moo Deng",
    coingeckoId: "moo-deng",
    decimals: 6
  },
  PENGU: {
    mint: "2zMMhcVQEXDtdEjfvsFS7S7D5oUodfJHE8vd1gnBouau",
    symbol: "PENGU",
    name: "Pudgy Penguins",
    coingeckoId: "pudgy-penguins",
    decimals: 6
  }
};

export function resolveTokenInput(input) {
  const cleaned = String(input || "").trim();
  if (!cleaned) throw new Error("Token symbol or Solana mint address is required.");
  const upper = cleaned.toUpperCase().replace(/^\$/, "");
  if (KNOWN_SOLANA_MINTS[upper]) {
    return { ...KNOWN_SOLANA_MINTS[upper], resolvedFrom: "registry" };
  }
  const byMint = Object.values(KNOWN_SOLANA_MINTS).find((t) => t.mint === cleaned);
  if (byMint) {
    return { ...byMint, resolvedFrom: "registry" };
  }
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(cleaned)) {
    return { mint: cleaned, symbol: null, name: null, coingeckoId: null, decimals: null, resolvedFrom: "mint" };
  }
  return { mint: null, query: cleaned, symbol: upper, resolvedFrom: "search" };
}

function getConfig(overrides = {}) {
  const apiKey = (overrides.coingeckoApiKey ?? process.env.COINGECKO_API_KEY ?? "").trim();
  const tierRaw = (overrides.coingeckoTier ?? process.env.COINGECKO_API_TIER ?? "auto").toLowerCase();
  let tier = tierRaw;
  if (tier === "auto") {
    if (!apiKey) tier = "public";
    else if (apiKey.startsWith("CG-") && apiKey.length <= 32) tier = "demo";
    else tier = "pro";
  }
  return { apiKey, tier };
}

let lastCgCallTs = 0;
let cgQueue = Promise.resolve();
async function throttleCg(url) {
  if (!url.includes("geckoterminal") && !url.includes("coingecko")) return;
  let release;
  const prev = cgQueue;
  cgQueue = new Promise((r) => (release = r));
  await prev;
  const gap = Date.now() - lastCgCallTs;
  if (gap < 950) {
    await new Promise((r) => setTimeout(r, 950 - gap));
  }
  lastCgCallTs = Date.now();
  release();
}

async function cachedFetchJson(url, headers = {}, ttlMs = 30_000, trace = []) {
  const now = Date.now();
  const cached = CACHE.get(url);
  if (cached && now - cached.ts < ttlMs) {
    trace.push({
      provider: url.includes("geckoterminal") ? "CoinGecko Onchain" : "CoinGecko API",
      endpoint: url,
      cached: true,
      status: 200,
      fetchedAt: new Date(cached.ts).toISOString()
    });
    return cached.data;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14_000);
  try {
    let res, text, json;
    for (let attempt = 0; attempt < 3; attempt++) {
      await throttleCg(url);
      res = await fetch(url, {
        headers: { Accept: "application/json", ...headers },
        signal: controller.signal
      });
      text = await res.text();
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw: text.slice(0, 400) };
      }
      if (res.status === 429 && attempt < 2) {
        await new Promise((r) => setTimeout(r, 1800 * (attempt + 1)));
        continue;
      }
      break;
    }
    trace.push({
      provider: url.includes("geckoterminal") ? "CoinGecko Onchain" : "CoinGecko API",
      endpoint: url,
      cached: false,
      status: res.status,
      fetchedAt: new Date().toISOString()
    });
    if (!res.ok) {
      const err = new Error(`CoinGecko request failed (${res.status}): ${json?.status?.error_message || text.slice(0, 180)}`);
      err.status = res.status;
      throw err;
    }
    CACHE.set(url, { ts: now, data: json });
    return json;
  } finally {
    clearTimeout(timer);
  }
}

function buildEndpoints(overrides = {}) {
  const { apiKey, tier } = getConfig(overrides);
  if (tier === "pro" && apiKey) {
    return {
      tier: "pro",
      v3Base: "https://pro-api.coingecko.com/api/v3",
      onchainBase: "https://pro-api.coingecko.com/api/v3/onchain",
      headers: { "x-cg-pro-api-key": apiKey }
    };
  }
  if (tier === "demo" && apiKey) {
    return {
      tier: "demo",
      v3Base: "https://api.coingecko.com/api/v3",
      onchainBase: "https://api.geckoterminal.com/api/v2",
      v3Headers: { "x-cg-demo-api-key": apiKey },
      headers: {}
    };
  }
  return {
    tier: "public",
    v3Base: "https://api.coingecko.com/api/v3",
    onchainBase: "https://api.geckoterminal.com/api/v2",
    v3Headers: {},
    headers: {}
  };
}

export async function searchSolanaToken(query, trace = [], overrides = {}) {
  const ep = buildEndpoints(overrides);
  const url = `${ep.onchainBase}/search/pools?query=${encodeURIComponent(query)}&network=solana&page=1`;
  const data = await cachedFetchJson(url, ep.headers, 30_000, trace);
  const pools = data?.data || [];
  if (!pools.length) return null;
  const top = pools[0];
  const baseId = top?.relationships?.base_token?.data?.id || "";
  const mint = baseId.replace(/^solana_/, "");
  return {
    mint,
    poolAddress: top?.attributes?.address,
    poolName: top?.attributes?.name,
    priceUsd: Number(top?.attributes?.base_token_price_usd || 0)
  };
}

export async function fetchSolanaTokenOnchain(mint, trace = [], overrides = {}) {
  const ep = buildEndpoints(overrides);
  const url = `${ep.onchainBase}/networks/solana/tokens/${encodeURIComponent(mint)}?include=top_pools`;
  const json = await cachedFetchJson(url, ep.headers, 25_000, trace);
  const attrs = json?.data?.attributes || {};
  const includedPools = (json?.included || [])
    .filter((item) => item.type === "pool")
    .map((p) => normalizePool(p));

  return {
    mint: attrs.address || mint,
    name: attrs.name || null,
    symbol: attrs.symbol || null,
    decimals: attrs.decimals ?? null,
    imageUrl: attrs.image_url || null,
    coingeckoCoinId: attrs.coingecko_coin_id || null,
    priceUsd: num(attrs.price_usd),
    fdvUsd: num(attrs.fdv_usd),
    marketCapUsd: num(attrs.market_cap_usd),
    totalReserveUsd: num(attrs.total_reserve_in_usd),
    volume24hUsd: num(attrs.volume_usd?.h24),
    normalizedTotalSupply: num(attrs.normalized_total_supply),
    topPools: includedPools
  };
}

export async function fetchTokenInfoOnchain(mint, trace = [], overrides = {}) {
  const ep = buildEndpoints(overrides);
  const url = `${ep.onchainBase}/networks/solana/tokens/${encodeURIComponent(mint)}/info`;
  try {
    const json = await cachedFetchJson(url, ep.headers, 120_000, trace);
    const a = json?.data?.attributes || {};
    return {
      gtScore: num(a.gt_score),
      gtScoreDetails: a.gt_score_details || null,
      description: a.description || null,
      websites: a.websites || [],
      twitterHandle: a.twitter_handle || null,
      telegramHandle: a.telegram_handle || null,
      holdersCount: a.holders?.count ?? null,
      holderDistribution: a.holders?.distribution_percentage || null,
      mintAuthority: a.mint_authority ?? null,
      freezeAuthority: a.freeze_authority ?? null
    };
  } catch {
    return null;
  }
}

export async function fetchCoinGeckoMarketData(coinId, trace = [], overrides = {}) {
  if (!coinId) return null;
  const ep = buildEndpoints(overrides);
  const url = `${ep.v3Base}/coins/${encodeURIComponent(coinId)}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`;
  try {
    const json = await cachedFetchJson(url, ep.v3Headers || ep.headers, 60_000, trace);
    const md = json?.market_data || {};
    return {
      id: json.id,
      symbol: json.symbol?.toUpperCase() || null,
      name: json.name || null,
      categories: json.categories || [],
      marketCapRank: json.market_cap_rank ?? null,
      priceUsd: num(md.current_price?.usd),
      marketCapUsd: num(md.market_cap?.usd),
      fdvUsd: num(md.fully_diluted_valuation?.usd),
      volume24hUsd: num(md.total_volume?.usd),
      priceChange1hPct: num(md.price_change_percentage_1h_in_currency?.usd),
      priceChange24hPct: num(md.price_change_percentage_24h),
      priceChange7dPct: num(md.price_change_percentage_7d),
      athUsd: num(md.ath?.usd),
      athChangePct: num(md.ath_change_percentage?.usd),
      circulatingSupply: num(md.circulating_supply),
      totalSupply: num(md.total_supply),
      coingeckoUrl: `https://www.coingecko.com/en/coins/${json.id}`
    };
  } catch {
    return null;
  }
}

export async function fetchMultiSolanaTokensOnchain(mints, trace = [], overrides = {}) {
  const unique = [...new Set(mints.filter(Boolean))];
  if (!unique.length) return {};
  const ep = buildEndpoints(overrides);
  const url = `${ep.onchainBase}/networks/solana/tokens/multi/${unique.join(",")}?include=top_pools`;
  const json = await cachedFetchJson(url, ep.headers, 45_000, trace);
  const poolMap = new Map();
  for (const item of json?.included || []) {
    if (item.type === "pool") poolMap.set(item.id, normalizePool(item));
  }
  const result = {};
  for (const tok of json?.data || []) {
    const attrs = tok?.attributes || {};
    const addr = attrs.address;
    if (!addr) continue;
    const topPools = (tok?.relationships?.top_pools?.data || [])
      .map((ref) => poolMap.get(ref.id))
      .filter(Boolean);
    result[addr] = {
      mint: addr,
      name: attrs.name || null,
      symbol: attrs.symbol || null,
      decimals: attrs.decimals ?? null,
      imageUrl: attrs.image_url || null,
      coingeckoCoinId: attrs.coingecko_coin_id || null,
      priceUsd: num(attrs.price_usd),
      fdvUsd: num(attrs.fdv_usd),
      marketCapUsd: num(attrs.market_cap_usd),
      totalReserveUsd: num(attrs.total_reserve_in_usd),
      volume24hUsd: num(attrs.volume_usd?.h24),
      normalizedTotalSupply: num(attrs.normalized_total_supply),
      topPools
    };
  }
  return result;
}

export async function fetchSimpleTokenPrices(mints, trace = [], overrides = {}) {
  const unique = [...new Set(mints.filter(Boolean))];
  if (!unique.length) return {};
  const ep = buildEndpoints(overrides);
  const result = {};

  // Use CoinGecko Onchain batch token price endpoint (supports up to 30 Solana mints in one call, even without a paid key!)
  const chunkSize = 25;
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const url = `${ep.onchainBase}/simple/networks/solana/token_price/${chunk.join(",")}`;
    try {
      const json = await cachedFetchJson(url, ep.headers, 25_000, trace);
      const prices = json?.data?.attributes?.token_prices || {};
      for (const [mint, val] of Object.entries(prices)) {
        if (val != null) result[mint] = Number(val);
      }
    } catch {
      try {
        const multi = await fetchMultiSolanaTokensOnchain(chunk, trace, overrides);
        for (const [mint, tok] of Object.entries(multi)) {
          if (tok?.priceUsd != null) result[mint] = tok.priceUsd;
        }
      } catch {}
    }
  }
  return result;
}

export async function fetchSolanaPools(mode = "trending", page = 1, trace = [], overrides = {}) {
  const ep = buildEndpoints(overrides);
  const path = mode === "new" ? "new_pools" : "trending_pools";
  const url = `${ep.onchainBase}/networks/solana/${path}?page=${page}&include=base_token,quote_token,dex`;
  const json = await cachedFetchJson(url, ep.headers, 25_000, trace);
  const includedMap = new Map();
  for (const item of json?.included || []) {
    includedMap.set(item.id, item);
  }
  return (json?.data || []).map((pool) => {
    const baseId = pool?.relationships?.base_token?.data?.id;
    const quoteId = pool?.relationships?.quote_token?.data?.id;
    const dexId = pool?.relationships?.dex?.data?.id;
    const baseToken = includedMap.get(baseId)?.attributes || {};
    const quoteToken = includedMap.get(quoteId)?.attributes || {};
    const dex = includedMap.get(dexId)?.attributes || {};
    return normalizePool(pool, { baseToken, quoteToken, dex, baseId, quoteId });
  });
}

export async function fetchPoolOhlcv(poolAddress, timeframe = "minute", aggregate = 5, limit = 24, trace = [], overrides = {}) {
  const ep = buildEndpoints(overrides);
  const url = `${ep.onchainBase}/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/${timeframe}?aggregate=${aggregate}&limit=${limit}`;
  try {
    const json = await cachedFetchJson(url, ep.headers, 30_000, trace);
    const list = json?.data?.attributes?.ohlcv_list || [];
    return list
      .map(([ts, o, h, l, c, v]) => ({
        timestamp: ts * 1000,
        open: Number(o),
        high: Number(h),
        low: Number(l),
        close: Number(c),
        volumeUsd: Number(v)
      }))
      .reverse();
  } catch {
    return [];
  }
}

export async function fetchSolPriceUsd(trace = [], overrides = {}) {
  const prices = await fetchSimpleTokenPrices([KNOWN_SOLANA_MINTS.SOL.mint], trace, overrides);
  return prices[KNOWN_SOLANA_MINTS.SOL.mint] || null;
}

function normalizePool(p, meta = {}) {
  const a = p?.attributes || {};
  const baseMint =
    meta.baseToken?.address ||
    (meta.baseId ? meta.baseId.replace(/^solana_/, "") : null) ||
    (p?.relationships?.base_token?.data?.id || "").replace(/^solana_/, "") ||
    null;
  const quoteMint =
    meta.quoteToken?.address ||
    (meta.quoteId ? meta.quoteId.replace(/^solana_/, "") : null) ||
    (p?.relationships?.quote_token?.data?.id || "").replace(/^solana_/, "") ||
    null;

  const tx24 = a.transactions?.h24 || {};
  const tx1h = a.transactions?.h1 || {};

  return {
    poolAddress: a.address,
    name: a.name,
    dex: meta.dex?.name || p?.relationships?.dex?.data?.id || "Solana DEX",
    createdAt: a.pool_created_at || null,
    ageHours: a.pool_created_at ? round2((Date.now() - Date.parse(a.pool_created_at)) / 3_600_000) : null,
    baseMint,
    baseSymbol: meta.baseToken?.symbol || (a.name ? a.name.split("/")[0].trim() : null),
    baseName: meta.baseToken?.name || null,
    baseImageUrl: meta.baseToken?.image_url || null,
    quoteMint,
    quoteSymbol: meta.quoteToken?.symbol || (a.name && a.name.includes("/") ? a.name.split("/")[1].trim() : null),
    priceUsd: num(a.base_token_price_usd),
    fdvUsd: num(a.fdv_usd),
    marketCapUsd: num(a.market_cap_usd),
    reserveUsd: num(a.reserve_in_usd),
    volume24hUsd: num(a.volume_usd?.h24),
    volume1hUsd: num(a.volume_usd?.h1),
    priceChange5mPct: num(a.price_change_percentage?.m5),
    priceChange1hPct: num(a.price_change_percentage?.h1),
    priceChange6hPct: num(a.price_change_percentage?.h6),
    priceChange24hPct: num(a.price_change_percentage?.h24),
    buys24h: tx24.buys ?? 0,
    sells24h: tx24.sells ?? 0,
    buyers24h: tx24.buyers ?? 0,
    sellers24h: tx24.sellers ?? 0,
    buys1h: tx1h.buys ?? 0,
    sells1h: tx1h.sells ?? 0
  };
}

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

