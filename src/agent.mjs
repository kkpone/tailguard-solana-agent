import {
  KNOWN_SOLANA_MINTS,
  resolveTokenInput,
  searchSolanaToken,
  fetchSolanaTokenOnchain,
  fetchMultiSolanaTokensOnchain,
  fetchTokenInfoOnchain,
  fetchCoinGeckoMarketData,
  fetchSimpleTokenPrices,
  fetchSolanaPools,
  fetchPoolOhlcv
} from "./coingecko.mjs";
import { inspectMintOnchain, inspectMintsBatchOnchain, fetchSolanaWalletHoldings, fetchJupiterQuote } from "./solana.mjs";

const STABLE_MINTS = new Set([
  KNOWN_SOLANA_MINTS.USDC.mint,
  KNOWN_SOLANA_MINTS.USDT.mint,
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA"   // USDS
]);

/**
 * Pure deterministic risk scoring engine (100% testable & grounded in live CoinGecko + Solana RPC data).
 */
export function computeTokenRiskScore({ onchainToken, tokenInfo, marketData, solanaMint }) {
  let score = 100;
  const flags = [];
  const strengths = [];

  const liquidityUsd = onchainToken?.totalReserveUsd ?? onchainToken?.topPools?.[0]?.reserveUsd ?? 0;
  const volume24hUsd = marketData?.volume24hUsd ?? onchainToken?.volume24hUsd ?? onchainToken?.topPools?.[0]?.volume24hUsd ?? 0;
  const fdvUsd = marketData?.fdvUsd ?? onchainToken?.fdvUsd ?? 0;

  // 1. Solana Mint & Freeze Authority checks (live Solana Mainnet RPC)
  if (solanaMint) {
    if (solanaMint.mintAuthority) {
      score -= 30;
      flags.push({
        severity: "CRITICAL",
        code: "MINT_AUTHORITY_ACTIVE",
        title: "Active Mint Authority",
        detail: `Authority ${shorten(solanaMint.mintAuthority)} can mint unlimited supply on Solana.`,
        source: "Solana Mainnet RPC (getAccountInfo)"
      });
    } else {
      strengths.push({
        title: "Mint Authority Revoked",
        detail: "Supply cannot be arbitrarily inflated.",
        source: "Solana Mainnet RPC (getAccountInfo)"
      });
    }

    if (solanaMint.freezeAuthority) {
      score -= 22;
      flags.push({
        severity: "HIGH",
        code: "FREEZE_AUTHORITY_ACTIVE",
        title: "Active Freeze Authority",
        detail: `Authority ${shorten(solanaMint.freezeAuthority)} can freeze token holder accounts.`,
        source: "Solana Mainnet RPC (getAccountInfo)"
      });
    } else {
      strengths.push({
        title: "Freeze Authority Revoked",
        detail: "Token accounts cannot be unilaterally frozen.",
        source: "Solana Mainnet RPC (getAccountInfo)"
      });
    }

    if (solanaMint.dangerousExtensions?.length) {
      score -= 18;
      flags.push({
        severity: "HIGH",
        code: "TOKEN_2022_EXTENSIONS",
        title: `Sensitive Token-2022 Extensions (${solanaMint.dangerousExtensions.join(", ")})`,
        detail: "Token-2022 extensions can alter transfer fees or allow permanent delegation.",
        source: "Solana Mainnet RPC (getAccountInfo)"
      });
    }

    if (solanaMint.top1Pct != null && solanaMint.top1Pct > 35) {
      score -= 16;
      flags.push({
        severity: "HIGH",
        code: "TOP1_CONCENTRATION",
        title: `Single Holder Owns ${solanaMint.top1Pct}% of Supply`,
        detail: "Check whether the largest token account is a protocol vault, LP pool, or unvested wallet.",
        source: "Solana Mainnet RPC (getTokenLargestAccounts)"
      });
    } else if (solanaMint.top5Pct != null && solanaMint.top5Pct > 65) {
      score -= 12;
      flags.push({
        severity: "MEDIUM",
        code: "TOP5_CONCENTRATION",
        title: `Top-5 Accounts Hold ${solanaMint.top5Pct}% of Supply`,
        detail: "Elevated supply concentration among top 5 Solana token accounts.",
        source: "Solana Mainnet RPC (getTokenLargestAccounts)"
      });
    } else if (solanaMint.top10Pct != null) {
      strengths.push({
        title: `Top-10 Holder Share: ${solanaMint.top10Pct}%`,
        detail: "Supply distribution measured directly from Solana mainnet largest accounts.",
        source: "Solana Mainnet RPC (getTokenLargestAccounts)"
      });
    }
  }

  // 2. CoinGecko Onchain Liquidity & Depth Checks
  if (liquidityUsd < 10_000) {
    score -= 32;
    flags.push({
      severity: "CRITICAL",
      code: "ULTRA_THIN_LIQUIDITY",
      title: `Ultra-Thin Onchain Liquidity (${fmtUsd(liquidityUsd)})`,
      detail: "Pools below $10k reserve suffer severe slippage and easy price manipulation.",
      source: "CoinGecko Onchain API (token pools)"
    });
  } else if (liquidityUsd < 50_000) {
    score -= 18;
    flags.push({
      severity: "HIGH",
      code: "LOW_LIQUIDITY",
      title: `Low Onchain Liquidity (${fmtUsd(liquidityUsd)})`,
      detail: "Reserve depth under $50k limits safe trade sizing.",
      source: "CoinGecko Onchain API (token pools)"
    });
  } else if (liquidityUsd < 250_000) {
    score -= 6;
    flags.push({
      severity: "MEDIUM",
      code: "MODERATE_LIQUIDITY",
      title: `Moderate Liquidity (${fmtUsd(liquidityUsd)})`,
      detail: "Adequate for small swaps; verify slippage before orders over $2,500.",
      source: "CoinGecko Onchain API (token pools)"
    });
  } else {
    strengths.push({
      title: `Deep Solana Liquidity (${fmtUsd(liquidityUsd)})`,
      detail: "Multi-pool onchain reserves indexed by CoinGecko Onchain.",
      source: "CoinGecko Onchain API (token pools)"
    });
  }

  // 3. Volume / Liquidity & FDV Sanity
  if (fdvUsd > 0 && liquidityUsd > 0 && fdvUsd / liquidityUsd > 500) {
    score -= 10;
    flags.push({
      severity: "MEDIUM",
      code: "HIGH_FDV_TO_LIQUIDITY",
      title: `High FDV/Liquidity Ratio (${Math.round(fdvUsd / liquidityUsd)}x)`,
      detail: `FDV ${fmtUsd(fdvUsd)} vs ${fmtUsd(liquidityUsd)} onchain reserve indicates thin float or exit-liquidity risk.`,
      source: "CoinGecko Onchain API"
    });
  }

  if (liquidityUsd > 0 && volume24hUsd / liquidityUsd > 40) {
    score -= 8;
    flags.push({
      severity: "MEDIUM",
      code: "EXTREME_TURNOVER",
      title: `Extreme 24h Turnover (${(volume24hUsd / liquidityUsd).toFixed(1)}x Liquidity)`,
      detail: "Unusually high volume relative to pool reserves — verify organic traders vs wash bots.",
      source: "CoinGecko Onchain API"
    });
  }

  const newestPool = onchainToken?.topPools?.[0];
  if (newestPool?.ageHours != null && newestPool.ageHours < 6) {
    score -= 12;
    flags.push({
      severity: "MEDIUM",
      code: "VERY_NEW_POOL",
      title: `Fresh Pool (${newestPool.ageHours}h old)`,
      detail: "Newly created long-tail pools have elevated rug and volatility risk.",
      source: "CoinGecko Onchain API (top_pools)"
    });
  }

  // 4. CoinGecko Main Listing Verification
  if (marketData?.id || onchainToken?.coingeckoCoinId) {
    strengths.push({
      title: `Indexed on CoinGecko (${marketData?.id || onchainToken.coingeckoCoinId})`,
      detail: marketData?.marketCapRank
        ? `CoinGecko Market Cap Rank #${marketData.marketCapRank}.`
        : "Verified CoinGecko asset mapping.",
      source: "CoinGecko API"
    });
  } else {
    score -= 6;
    flags.push({
      severity: "INFO",
      code: "LONG_TAIL_UNLISTED",
      title: "Pure Long-Tail Onchain Asset",
      detail: "Tracked via CoinGecko Onchain DEX pools; not yet listed on CoinGecko main coin index.",
      source: "CoinGecko Onchain API"
    });
  }

  if (tokenInfo?.gtScore != null) {
    strengths.push({
      title: `CoinGecko Onchain GT Score: ${tokenInfo.gtScore.toFixed(1)}/100`,
      detail: "Composite pool, info, and transaction health score from CoinGecko Onchain.",
      source: "CoinGecko Onchain API (/info)"
    });
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const rating = score >= 80 ? "LOW RISK" : score >= 55 ? "MODERATE RISK" : score >= 35 ? "HIGH RISK" : "CRITICAL RISK";

  return { score, rating, flags, strengths };
}

/**
 * 1. Grounded Token Due-Diligence Agent
 */
export async function auditToken(tokenInput, overrides = {}) {
  const trace = [];
  const resolved = resolveTokenInput(tokenInput);
  let mint = resolved.mint;

  if (!mint) {
    const found = await searchSolanaToken(resolved.query || tokenInput, trace, overrides);
    if (!found?.mint) {
      throw new Error(`Could not resolve "${tokenInput}" to a Solana token mint via CoinGecko Onchain search.`);
    }
    mint = found.mint;
  }

  const [onchainToken, solanaMint] = await Promise.all([
    fetchSolanaTokenOnchain(mint, trace, overrides),
    inspectMintOnchain(mint, trace, overrides)
  ]);
  const tokenInfo = await fetchTokenInfoOnchain(mint, trace, overrides);

  if (solanaMint.top10Pct == null && tokenInfo?.holderDistribution?.top_10 != null) {
    solanaMint.top10Pct = Number(tokenInfo.holderDistribution.top_10);
  }

  const cgId = onchainToken.coingeckoCoinId || resolved.coingeckoId;
  const topPoolAddr = onchainToken.topPools?.[0]?.poolAddress;

  const [marketData, ohlcv] = await Promise.all([
    cgId ? fetchCoinGeckoMarketData(cgId, trace, overrides) : Promise.resolve(null),
    topPoolAddr ? fetchPoolOhlcv(topPoolAddr, "minute", 15, 24, trace, overrides) : Promise.resolve([])
  ]);

  const risk = computeTokenRiskScore({ onchainToken, tokenInfo, marketData, solanaMint });

  const symbol = onchainToken.symbol || marketData?.symbol || resolved.symbol || shorten(mint);
  const name = onchainToken.name || marketData?.name || resolved.name || symbol;
  const priceUsd = onchainToken.priceUsd ?? marketData?.priceUsd ?? null;
  const priceChange24hPct =
    marketData?.priceChange24hPct ?? onchainToken.topPools?.[0]?.priceChange24hPct ?? null;
  const volume24hUsd = marketData?.volume24hUsd ?? onchainToken.volume24hUsd ?? null;
  const liquidityUsd = onchainToken.totalReserveUsd ?? onchainToken.topPools?.[0]?.reserveUsd ?? null;
  const fdvUsd = marketData?.fdvUsd ?? onchainToken.fdvUsd ?? null;
  const marketCapUsd = marketData?.marketCapUsd ?? onchainToken.marketCapUsd ?? null;

  const memo = buildGroundedMemo({
    symbol,
    name,
    mint,
    priceUsd,
    priceChange24hPct,
    volume24hUsd,
    liquidityUsd,
    fdvUsd,
    marketCapUsd,
    solanaMint,
    marketData,
    risk
  });

  return {
    agent: "TailGuard Due-Diligence Agent",
    generatedAt: new Date().toISOString(),
    attribution: "Market & onchain DEX data powered by CoinGecko API (https://www.coingecko.com/en/api) + Live Solana Mainnet RPC",
    token: {
      mint,
      symbol,
      name,
      decimals: solanaMint.decimals ?? onchainToken.decimals ?? resolved.decimals,
      imageUrl: onchainToken.imageUrl,
      coingeckoCoinId: cgId,
      coingeckoUrl: marketData?.coingeckoUrl || `https://www.geckoterminal.com/solana/tokens/${mint}`,
      solscanUrl: `https://solscan.io/token/${mint}`
    },
    metrics: {
      priceUsd,
      priceChange24hPct,
      volume24hUsd,
      liquidityUsd,
      fdvUsd,
      marketCapUsd,
      marketCapRank: marketData?.marketCapRank ?? null,
      categories: marketData?.categories?.slice(0, 5) || [],
      gtScore: tokenInfo?.gtScore ?? null
    },
    solanaSecurity: solanaMint,
    topPools: onchainToken.topPools.slice(0, 5),
    ohlcv,
    risk,
    memo,
    citations: trace
  };
}

/**
 * 2. Autonomous Swap Price-Guard (Jupiter Quote vs. CoinGecko Benchmark + Solana Authority Guard)
 */
export async function evaluateSwapGuard(
  {
    inputToken = "SOL",
    outputToken = "JUP",
    amountUi = 1,
    maxDeviationBps = 150,
    maxPriceImpactPct = 2.0,
    minLiquidityUsd = 25_000,
    slippageBps = 50
  },
  overrides = {}
) {
  const trace = [];
  const inResolved = resolveTokenInput(inputToken);
  const outResolved = resolveTokenInput(outputToken);

  let inMint = inResolved.mint;
  let outMint = outResolved.mint;
  if (!inMint) {
    const f = await searchSolanaToken(inputToken, trace, overrides);
    inMint = f?.mint;
  }
  if (!outMint) {
    const f = await searchSolanaToken(outputToken, trace, overrides);
    outMint = f?.mint;
  }
  if (!inMint || !outMint) {
    throw new Error("Could not resolve input or output Solana token mint.");
  }
  if (inMint === outMint) {
    throw new Error("Input and output tokens must be different.");
  }

  const [multiTokens, inMintInfo, outMintInfo] = await Promise.all([
    fetchMultiSolanaTokensOnchain([inMint, outMint], trace, overrides),
    inspectMintOnchain(inMint, trace, overrides, { includeLargest: false }),
    inspectMintOnchain(outMint, trace, overrides, { includeLargest: false })
  ]);
  const inOnchain = multiTokens[inMint] || (await fetchSolanaTokenOnchain(inMint, trace, overrides));
  const outOnchain = multiTokens[outMint] || (await fetchSolanaTokenOnchain(outMint, trace, overrides));

  const inDecimals = inMintInfo.decimals ?? inOnchain.decimals ?? inResolved.decimals ?? 9;
  const outDecimals = outMintInfo.decimals ?? outOnchain.decimals ?? outResolved.decimals ?? 6;
  const amountNum = Number(amountUi);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    throw new Error("amountUi must be a positive number.");
  }
  const amountRaw = Math.max(1, Math.round(amountNum * Math.pow(10, inDecimals)));

  const quote = await fetchJupiterQuote(
    { inputMint: inMint, outputMint: outMint, amountRaw, slippageBps },
    trace,
    overrides
  );

  const outAmountUi = Number(quote.outAmount) / Math.pow(10, outDecimals);
  const cgInPrice = inOnchain.priceUsd;
  const cgOutPrice = outOnchain.priceUsd;

  const expectedOutUsd = cgInPrice ? amountNum * cgInPrice : quote.swapUsdValue;
  const quotedOutUsd = cgOutPrice ? outAmountUi * cgOutPrice : null;

  // Implied execution price of 1 unit of outputToken in USD
  const impliedOutPriceUsd = expectedOutUsd && outAmountUi > 0 ? expectedOutUsd / outAmountUi : null;
  const deviationPct =
    impliedOutPriceUsd && cgOutPrice ? ((impliedOutPriceUsd - cgOutPrice) / cgOutPrice) * 100 : null;
  const deviationBps = deviationPct != null ? Math.round(deviationPct * 100) : null;

  const outLiquidityUsd = outOnchain.totalReserveUsd ?? outOnchain.topPools?.[0]?.reserveUsd ?? 0;
  const tradeToLiquidityPct = outLiquidityUsd > 0 && expectedOutUsd ? (expectedOutUsd / outLiquidityUsd) * 100 : null;

  const checks = [];
  let verdict = "ALLOW";

  const addCheck = (name, status, detail, source) => {
    checks.push({ name, status, detail, source });
    if (status === "BLOCK") verdict = "BLOCK";
    else if (status === "WARN" && verdict === "ALLOW") verdict = "WARN";
  };

  // Check 1: Price deviation vs CoinGecko benchmark
  if (deviationBps != null) {
    const absBps = Math.abs(deviationBps);
    if (absBps > maxDeviationBps * 2) {
      addCheck(
        "CoinGecko Price Benchmark Gap",
        "BLOCK",
        `Jupiter execution implies ${fmtPrice(impliedOutPriceUsd)} vs CoinGecko ${fmtPrice(cgOutPrice)} (${deviationBps > 0 ? "+" : ""}${deviationBps} bps, limit ±${maxDeviationBps} bps).`,
        "CoinGecko Onchain API vs Jupiter Quote API"
      );
    } else if (absBps > maxDeviationBps) {
      addCheck(
        "CoinGecko Price Benchmark Gap",
        "WARN",
        `Execution deviates ${deviationBps > 0 ? "+" : ""}${deviationBps} bps from CoinGecko benchmark (limit ±${maxDeviationBps} bps).`,
        "CoinGecko Onchain API vs Jupiter Quote API"
      );
    } else {
      addCheck(
        "CoinGecko Price Benchmark Gap",
        "PASS",
        `Jupiter implied price (${fmtPrice(impliedOutPriceUsd)}) is within ${absBps} bps of CoinGecko (${fmtPrice(cgOutPrice)}).`,
        "CoinGecko Onchain API vs Jupiter Quote API"
      );
    }
  }

  // Check 2: Price impact
  if (quote.priceImpactPct > maxPriceImpactPct * 2) {
    addCheck(
      "DEX Price Impact",
      "BLOCK",
      `Quoted price impact is ${quote.priceImpactPct.toFixed(3)}% (hard limit ${(maxPriceImpactPct * 2).toFixed(1)}%).`,
      "Jupiter Swap API"
    );
  } else if (quote.priceImpactPct > maxPriceImpactPct) {
    addCheck(
      "DEX Price Impact",
      "WARN",
      `Quoted price impact is ${quote.priceImpactPct.toFixed(3)}% (warn threshold ${maxPriceImpactPct}%).`,
      "Jupiter Swap API"
    );
  } else {
    addCheck(
      "DEX Price Impact",
      "PASS",
      `Low quoted price impact: ${quote.priceImpactPct.toFixed(4)}% across [${quote.routeLabels.join(" → ") || "Solana DEX"}].`,
      "Jupiter Swap API"
    );
  }

  // Check 3: Output token liquidity depth
  if (outLiquidityUsd < minLiquidityUsd) {
    addCheck(
      "Onchain Liquidity Depth",
      "BLOCK",
      `Output token reserve is ${fmtUsd(outLiquidityUsd)}, below safety floor ${fmtUsd(minLiquidityUsd)}.`,
      "CoinGecko Onchain API"
    );
  } else if (tradeToLiquidityPct != null && tradeToLiquidityPct > 2) {
    addCheck(
      "Trade Size vs Pool Reserve",
      "WARN",
      `Trade size (${fmtUsd(expectedOutUsd)}) is ${tradeToLiquidityPct.toFixed(2)}% of total onchain reserve.`,
      "CoinGecko Onchain API"
    );
  } else {
    addCheck(
      "Onchain Liquidity Depth",
      "PASS",
      `Healthy Solana onchain reserve of ${fmtUsd(outLiquidityUsd)}.`,
      "CoinGecko Onchain API"
    );
  }

  // Check 4: Output token Solana authorities
  if (outMintInfo.mintAuthority || outMintInfo.freezeAuthority) {
    addCheck(
      "Solana Mint/Freeze Authority",
      outMintInfo.freezeAuthority ? "BLOCK" : "WARN",
      `MintAuthority: ${outMintInfo.mintAuthority ? "ACTIVE" : "Revoked"} | FreezeAuthority: ${outMintInfo.freezeAuthority ? "ACTIVE" : "Revoked"}.`,
      "Solana Mainnet RPC (getAccountInfo)"
    );
  } else {
    addCheck(
      "Solana Mint/Freeze Authority",
      "PASS",
      "Both Mint Authority and Freeze Authority are revoked on Solana mainnet.",
      "Solana Mainnet RPC (getAccountInfo)"
    );
  }

  return {
    agent: "TailGuard Execution Price-Guard",
    generatedAt: new Date().toISOString(),
    attribution: "Benchmark prices & liquidity powered by CoinGecko API + Jupiter Swap API + Solana Mainnet RPC",
    verdict,
    summary:
      verdict === "ALLOW"
        ? `SAFE TO EXECUTE: ${amountNum} ${inOnchain.symbol || inputToken} → ${outAmountUi.toFixed(4)} ${outOnchain.symbol || outputToken} passes all CoinGecko & Solana guardrails.`
        : verdict === "WARN"
          ? `CAUTION: Review flagged guardrail warnings before executing swap.`
          : `BLOCKED: Swap violated mandatory TailGuard safety limits and was halted.`,
    trade: {
      input: { mint: inMint, symbol: inOnchain.symbol || inResolved.symbol, amountUi: amountNum, coingeckoPriceUsd: cgInPrice },
      output: { mint: outMint, symbol: outOnchain.symbol || outResolved.symbol, quotedAmountUi: outAmountUi, coingeckoPriceUsd: cgOutPrice, impliedExecutionPriceUsd: impliedOutPriceUsd },
      inputUsdValue: expectedOutUsd,
      quotedOutputUsdValue: quotedOutUsd,
      deviationBps,
      priceImpactPct: quote.priceImpactPct,
      routeLabels: quote.routeLabels,
      slippageBps,
      contextSlot: quote.contextSlot,
      outputLiquidityUsd: outLiquidityUsd
    },
    policy: { maxDeviationBps, maxPriceImpactPct, minLiquidityUsd },
    checks,
    citations: trace
  };
}

/**
 * 3. Autonomous New-Pool & Trending Pool Scout
 */
export async function runPoolScout(
  { mode = "trending", limit = 8, minLiquidityUsd = 20_000, verifyOnchain = true } = {},
  overrides = {}
) {
  const trace = [];
  const pools = await fetchSolanaPools(mode, 1, trace, overrides);
  const candidates = pools.slice(0, Math.min(limit, 12));

  const batchMints = verifyOnchain
    ? await inspectMintsBatchOnchain(candidates.map((p) => p.baseMint).filter(Boolean), trace, overrides)
    : new Map();

  const inspected = [];
  for (const pool of candidates) {
    const solanaMint = pool.baseMint ? batchMints.get(pool.baseMint) || null : null;

    let score = 100;
    const reasons = [];

    if ((pool.reserveUsd ?? 0) < minLiquidityUsd) {
      score -= 35;
      reasons.push(`Thin liquidity (${fmtUsd(pool.reserveUsd)} < ${fmtUsd(minLiquidityUsd)})`);
    } else if ((pool.reserveUsd ?? 0) >= 250_000) {
      reasons.push(`Strong reserve (${fmtUsd(pool.reserveUsd)})`);
    }

    if (solanaMint?.mintAuthority) {
      score -= 35;
      reasons.push("Active Mint Authority");
    }
    if (solanaMint?.freezeAuthority) {
      score -= 25;
      reasons.push("Active Freeze Authority");
    }
    if (solanaMint?.top1Pct != null && solanaMint.top1Pct > 40) {
      score -= 15;
      reasons.push(`Top-1 wallet owns ${solanaMint.top1Pct}%`);
    }
    if (pool.ageHours != null && pool.ageHours < 2) {
      score -= 10;
      reasons.push(`Brand-new pool (${pool.ageHours}h old)`);
    }
    if (pool.buys24h > 0 && pool.sells24h === 0 && pool.buys24h > 10) {
      score -= 25;
      reasons.push("Zero sells detected (possible honeypot)");
    }

    score = Math.max(0, Math.min(100, Math.round(score)));
    const decision = score >= 75 ? "PASS" : score >= 45 ? "WATCH" : "REJECT";

    inspected.push({
      ...pool,
      onchain: solanaMint
        ? {
            mintAuthorityRevoked: solanaMint.mintAuthorityRevoked,
            freezeAuthorityRevoked: solanaMint.freezeAuthorityRevoked,
            top1Pct: solanaMint.top1Pct,
            top5Pct: solanaMint.top5Pct,
            isToken2022: solanaMint.isToken2022
          }
        : null,
      scoutScore: score,
      decision,
      reasons
    });
  }

  inspected.sort((a, b) => b.scoutScore - a.scoutScore);

  const summary = {
    scanned: inspected.length,
    passed: inspected.filter((p) => p.decision === "PASS").length,
    watch: inspected.filter((p) => p.decision === "WATCH").length,
    rejected: inspected.filter((p) => p.decision === "REJECT").length
  };

  return {
    agent: "TailGuard Autonomous Pool Scout",
    mode,
    generatedAt: new Date().toISOString(),
    attribution: "Solana pool telemetry powered by CoinGecko Onchain API + Live Solana Mainnet RPC",
    summary,
    pools: inspected,
    citations: trace
  };
}

/**
 * 4. Solana Wallet / Treasury Policy Agent
 */
export async function analyzeWalletTreasury(
  { walletAddress, minStablePct = 20, maxSingleAssetPct = 55 },
  overrides = {}
) {
  const trace = [];
  const holdings = await fetchSolanaWalletHoldings(walletAddress, trace, overrides);
  const mints = holdings.map((h) => h.mint);
  const priceMap = await fetchSimpleTokenPrices(mints, trace, overrides);

  const symbolByMint = new Map(Object.values(KNOWN_SOLANA_MINTS).map((t) => [t.mint, t]));

  const valued = holdings
    .map((h) => {
      const known = symbolByMint.get(h.mint);
      const priceUsd = priceMap[h.mint] ?? (STABLE_MINTS.has(h.mint) ? 1 : 0);
      const valueUsd = h.balance * priceUsd;
      return {
        mint: h.mint,
        symbol: h.symbol || known?.symbol || shorten(h.mint),
        name: known?.name || h.symbol || shorten(h.mint),
        balance: h.balance,
        priceUsd,
        valueUsd,
        isStable: STABLE_MINTS.has(h.mint),
        program: h.program
      };
    })
    .sort((a, b) => b.valueUsd - a.valueUsd);

  const totalUsd = valued.reduce((s, x) => s + x.valueUsd, 0);
  const stableUsd = valued.filter((x) => x.isStable).reduce((s, x) => s + x.valueUsd, 0);
  const stablePct = totalUsd > 0 ? (stableUsd / totalUsd) * 100 : 0;

  const enriched = valued.map((x) => ({
    ...x,
    weightPct: totalUsd > 0 ? Math.round((x.valueUsd / totalUsd) * 10000) / 100 : 0
  }));

  const policyAlerts = [];
  if (totalUsd > 0 && stablePct < minStablePct) {
    policyAlerts.push({
      severity: "WARN",
      rule: "MIN_STABLECOIN_RUNWAY",
      detail: `Stablecoin allocation is ${stablePct.toFixed(1)}%, below treasury policy floor of ${minStablePct}%. Suggested action: rebalance ${fmtUsd(((minStablePct - stablePct) / 100) * totalUsd)} into USDC.`
    });
  }

  for (const asset of enriched) {
    if (!asset.isStable && asset.weightPct > maxSingleAssetPct) {
      policyAlerts.push({
        severity: "WARN",
        rule: "MAX_SINGLE_ASSET_EXPOSURE",
        detail: `${asset.symbol} accounts for ${asset.weightPct.toFixed(1)}% of portfolio (policy cap ${maxSingleAssetPct}%).`
      });
    }
  }

  return {
    agent: "TailGuard Treasury Policy Agent",
    walletAddress,
    generatedAt: new Date().toISOString(),
    attribution: "Token valuations powered by CoinGecko Onchain API + Live Solana Mainnet RPC",
    totals: {
      totalUsd,
      stableUsd,
      stablePct: Math.round(stablePct * 100) / 100,
      assetCount: enriched.length,
      pricedAssetCount: enriched.filter((x) => x.priceUsd > 0).length
    },
    policy: { minStablePct, maxSingleAssetPct },
    policyStatus: policyAlerts.length ? "REBALANCE_RECOMMENDED" : "COMPLIANT",
    policyAlerts,
    holdings: enriched.slice(0, 25),
    citations: trace
  };
}

/**
 * 5. Natural-Language Agent Router (Deterministic Grounded Mode + Optional LLM Tool-Calling Mode)
 */
export async function askAgent({ question, llmApiKey, llmBaseUrl, llmModel }, overrides = {}) {
  const q = String(question || "").trim();
  if (!q) throw new Error("Question is required.");

  const apiKey = (llmApiKey || process.env.LLM_API_KEY || "").trim();
  const baseUrl = (llmBaseUrl || process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = llmModel || process.env.LLM_MODEL || "gpt-4o-mini";

  // Extract intent & execute live grounded tools first so every answer is backed by real CoinGecko + Solana data
  const mintMatch = q.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/);
  const lower = q.toLowerCase();

  let toolName = "audit_token";
  let toolData = null;

  if (lower.includes("swap") || lower.includes("guard") || lower.includes("quote") || lower.includes("buy") || lower.includes("trade")) {
    const amtMatch = q.match(/(\d+(?:\.\d+)?)\s*(sol|usdc|jup|bonk|wif|ray|pyth|jto|fartcoin|pnut|moodeng|pengu)/i);
    const tokensFound = [...q.matchAll(/\b(SOL|USDC|USDT|JUP|BONK|WIF|RAY|PYTH|JTO|FARTCOIN|PNUT|MOODENG|PENGU)\b/gi)].map((m) =>
      m[1].toUpperCase()
    );
    const inputToken = amtMatch ? amtMatch[2].toUpperCase() : tokensFound[0] || "SOL";
    const outputToken = tokensFound.find((t) => t !== inputToken) || (mintMatch ? mintMatch[0] : "JUP");
    const amountUi = amtMatch ? Number(amtMatch[1]) : 1;
    toolName = "evaluate_swap_guard";
    toolData = await evaluateSwapGuard({ inputToken, outputToken, amountUi }, overrides);
  } else if (lower.includes("wallet") || lower.includes("treasury") || lower.includes("portfolio") || lower.includes("holdings")) {
    const walletAddress = mintMatch ? mintMatch[0] : "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
    toolName = "analyze_wallet_treasury";
    toolData = await analyzeWalletTreasury({ walletAddress }, overrides);
  } else if (lower.includes("new pool") || lower.includes("new pools") || lower.includes("scout") || lower.includes("trending")) {
    const mode = lower.includes("new") ? "new" : "trending";
    toolName = "run_pool_scout";
    toolData = await runPoolScout({ mode, limit: 6, verifyOnchain: true }, overrides);
  } else {
    const symbolMatch = q.match(/\b(SOL|USDC|USDT|JUP|BONK|WIF|RAY|PYTH|JTO|FARTCOIN|PNUT|MOODENG|PENGU)\b/i);
    const target = mintMatch ? mintMatch[0] : symbolMatch ? symbolMatch[1].toUpperCase() : "JUP";
    toolName = "audit_token";
    toolData = await auditToken(target, overrides);
  }

  let answer = summarizeDeterministic(toolName, toolData);
  let llmUsed = false;

  if (apiKey) {
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          messages: [
            {
              role: "system",
              content:
                "You are TailGuard, a grounded Solana DeFi & risk AI agent powered by CoinGecko API and Solana Mainnet RPC. Answer concisely in clear markdown using ONLY the numbers present in the supplied live tool output. Never invent figures. Always cite CoinGecko API and Solana RPC."
            },
            {
              role: "user",
              content: `Question: ${q}\n\nLive Tool Executed: ${toolName}\n\nGrounded JSON Evidence:\n${JSON.stringify(toolData).slice(0, 12000)}`
            }
          ]
        })
      });
      if (res.ok) {
        const j = await res.json();
        const txt = j?.choices?.[0]?.message?.content;
        if (txt) {
          answer = txt;
          llmUsed = true;
        }
      }
    } catch {
      // Fallback to deterministic grounded answer
    }
  }

  return {
    question: q,
    toolExecuted: toolName,
    llmUsed,
    answer,
    data: toolData,
    citations: toolData?.citations || []
  };
}

function summarizeDeterministic(toolName, data) {
  if (toolName === "audit_token") return data.memo;
  if (toolName === "evaluate_swap_guard") {
    const lines = [
      `### Swap Price-Guard Verdict: **${data.verdict}**`,
      data.summary,
      `- **Route:** ${data.trade.input.amountUi} ${data.trade.input.symbol} → ${data.trade.output.quotedAmountUi.toFixed(4)} ${data.trade.output.symbol} via ${data.trade.routeLabels.join(" → ") || "Solana DEX"}`,
      `- **CoinGecko Benchmark:** ${fmtPrice(data.trade.output.coingeckoPriceUsd)} | **Jupiter Implied:** ${fmtPrice(data.trade.output.impliedExecutionPriceUsd)} (${data.trade.deviationBps ?? "n/a"} bps)`,
      `- **Price Impact:** ${data.trade.priceImpactPct.toFixed(4)}% | **Pool Reserve:** ${fmtUsd(data.trade.outputLiquidityUsd)}`,
      "",
      ...data.checks.map((c) => `- **[${c.status}] ${c.name}:** ${c.detail} _(${c.source})_`)
    ];
    return lines.join("\n");
  }
  if (toolName === "run_pool_scout") {
    const lines = [
      `### Autonomous Solana ${data.mode === "new" ? "New-Pool" : "Trending-Pool"} Scout`,
      `Scanned **${data.summary.scanned}** live Solana pools from CoinGecko Onchain and verified Mint/Freeze authorities on Solana mainnet: **${data.summary.passed} PASS**, **${data.summary.watch} WATCH**, **${data.summary.rejected} REJECT**.`,
      "",
      ...data.pools.slice(0, 6).map(
        (p) =>
          `- **[${p.decision} · ${p.scoutScore}/100] ${p.name}** (${p.dex}) — Price: ${fmtPrice(p.priceUsd)}, Reserve: ${fmtUsd(p.reserveUsd)}, 24h Vol: ${fmtUsd(p.volume24hUsd)}, 24h: ${fmtPct(p.priceChange24hPct)}${p.reasons.length ? ` — ${p.reasons.join("; ")}` : ""}`
      )
    ];
    return lines.join("\n");
  }
  if (toolName === "analyze_wallet_treasury") {
    const lines = [
      `### Solana Treasury Policy Report (${shorten(data.walletAddress)})`,
      `- **Total Valued Portfolio:** ${fmtUsd(data.totals.totalUsd)} across ${data.totals.assetCount} onchain balances`,
      `- **Stablecoin Runway:** ${fmtUsd(data.totals.stableUsd)} (${data.totals.stablePct}%) | **Policy Status:** **${data.policyStatus}**`,
      "",
      ...(data.policyAlerts.length
        ? data.policyAlerts.map((a) => `- **[ALERT · ${a.rule}]** ${a.detail}`)
        : ["- All treasury allocation and concentration rules are compliant."]),
      "",
      "**Top Priced Holdings (CoinGecko Onchain + Solana RPC):**",
      ...data.holdings.slice(0, 6).map((h) => `- **${h.symbol}**: ${h.balance.toFixed(4)} (${fmtUsd(h.valueUsd)}, ${h.weightPct}%)`)
    ];
    return lines.join("\n");
  }
  return JSON.stringify(data, null, 2);
}

function buildGroundedMemo({
  symbol,
  name,
  mint,
  priceUsd,
  priceChange24hPct,
  volume24hUsd,
  liquidityUsd,
  fdvUsd,
  marketCapUsd,
  solanaMint,
  marketData,
  risk
}) {
  const lines = [
    `### ${name} (${symbol}) — Grounded Risk Score: **${risk.score}/100 (${risk.rating})**`,
    `- **Solana Mint:** \`${mint}\``,
    `- **Price:** ${fmtPrice(priceUsd)} (24h: ${fmtPct(priceChange24hPct)}) | **24h Volume:** ${fmtUsd(volume24hUsd)} _[CoinGecko API]_`,
    `- **Onchain Liquidity:** ${fmtUsd(liquidityUsd)} | **FDV:** ${fmtUsd(fdvUsd)} | **Market Cap:** ${fmtUsd(marketCapUsd)} _[CoinGecko Onchain API]_`,
    `- **Solana Authorities:** Mint Authority **${solanaMint.mintAuthorityRevoked ? "REVOKED" : "ACTIVE"}** · Freeze Authority **${solanaMint.freezeAuthorityRevoked ? "REVOKED" : "ACTIVE"}** · Top-5 Supply Share: **${solanaMint.top5Pct != null ? solanaMint.top5Pct + "%" : "N/A"}** _[Solana Mainnet RPC]_`
  ];
  if (marketData?.categories?.length) {
    lines.push(`- **Categories:** ${marketData.categories.slice(0, 4).join(", ")} _[CoinGecko API]_`);
  }
  if (risk.flags.length) {
    lines.push("", "**Risk Flags Detected:**");
    for (const f of risk.flags) {
      lines.push(`- **[${f.severity}] ${f.title}:** ${f.detail} _[${f.source}]_`);
    }
  }
  if (risk.strengths.length) {
    lines.push("", "**Verified Strengths:**");
    for (const s of risk.strengths) {
      lines.push(`- **${s.title}:** ${s.detail} _[${s.source}]_`);
    }
  }
  return lines.join("\n");
}

function shorten(s) {
  if (!s || s.length <= 12) return s || "unknown";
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

function fmtPct(v) {
  if (v == null || !Number.isFinite(v)) return "N/A";
  return `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
}

