import test from "node:test";
import assert from "node:assert/strict";
import { computeTokenRiskScore } from "../src/agent.mjs";
import { resolveTokenInput } from "../src/coingecko.mjs";

test("resolveTokenInput resolves known Solana symbols and base58 mints", () => {
  const jup = resolveTokenInput("jup");
  assert.equal(jup.mint, "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN");
  assert.equal(jup.resolvedFrom, "registry");

  const rawMint = resolveTokenInput("9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump");
  assert.equal(rawMint.symbol, "FARTCOIN");

  const customMint = resolveTokenInput("7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs");
  assert.equal(customMint.resolvedFrom, "mint");
  assert.equal(customMint.mint, "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs");
});

test("computeTokenRiskScore flags active mint/freeze authority and thin liquidity", () => {
  const risky = computeTokenRiskScore({
    onchainToken: { totalReserveUsd: 4500, volume24hUsd: 250000, fdvUsd: 10_000_000, topPools: [{ ageHours: 1.2 }] },
    tokenInfo: null,
    marketData: null,
    solanaMint: {
      mintAuthority: "DevWallet11111111111111111111111111111111111",
      freezeAuthority: "DevWallet11111111111111111111111111111111111",
      mintAuthorityRevoked: false,
      freezeAuthorityRevoked: false,
      dangerousExtensions: ["permanentDelegate"],
      top1Pct: 62,
      top5Pct: 88,
      top10Pct: 95
    }
  });

  assert.ok(risky.score < 35, `expected critical score, got ${risky.score}`);
  assert.equal(risky.rating, "CRITICAL RISK");
  assert.ok(risky.flags.some((f) => f.code === "MINT_AUTHORITY_ACTIVE"));
  assert.ok(risky.flags.some((f) => f.code === "FREEZE_AUTHORITY_ACTIVE"));
  assert.ok(risky.flags.some((f) => f.code === "ULTRA_THIN_LIQUIDITY"));
});

test("computeTokenRiskScore rewards revoked authorities, deep liquidity, and CoinGecko listing", () => {
  const clean = computeTokenRiskScore({
    onchainToken: { totalReserveUsd: 3_500_000, volume24hUsd: 4_000_000, fdvUsd: 1_500_000_000, coingeckoCoinId: "jupiter-exchange-solana", topPools: [{ ageHours: 8000 }] },
    tokenInfo: { gtScore: 89.5 },
    marketData: { id: "jupiter-exchange-solana", marketCapRank: 78, volume24hUsd: 25_000_000, fdvUsd: 1_500_000_000 },
    solanaMint: {
      mintAuthority: null,
      freezeAuthority: null,
      mintAuthorityRevoked: true,
      freezeAuthorityRevoked: true,
      dangerousExtensions: [],
      top1Pct: 12,
      top5Pct: 32,
      top10Pct: 45
    }
  });

  assert.ok(clean.score >= 85, `expected low risk score, got ${clean.score}`);
  assert.equal(clean.rating, "LOW RISK");
  assert.equal(clean.flags.length, 0);
});

