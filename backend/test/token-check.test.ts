import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SOLANA_NATIVE_MINT, SOLANA_USDC_MINT, TokenCheckRequestSchema,
  type TokenCheckEvidence, type TokenCheckReport, type TokenCheckSource,
} from "@xauconnect/utils";
import { decideTokenCheck, parseHolders, parseInfo, parseQuote, selectPool, summarizeTrades } from "../src/services/token-check/model.js";

const now = Date.parse("2026-12-11T10:00:00.000Z");
const checkedMint = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const distinctMint = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const request = { mint: checkedMint, amountUsdc: "100" };

function seen<T>(value: T, source: TokenCheckSource = "coingecko"): TokenCheckEvidence<T> {
  return { value, source, status: "fresh", fetchedAt: now - 400 };
}
function evidence(): TokenCheckReport["evidence"] {
  return {
    mint: seen({ mint: checkedMint, decimals: 5, freezeAuthority: false, mintAuthority: false, program: "spl-token" }, "solana-rpc"),
    identity: seen({ name: "Fixture token", honeypot: false }),
    pool: seen({ address: distinctMint, otherMint: SOLANA_USDC_MINT, pair: "USDC", reserveUsd: 10_000, createdAt: now - 86_400_000 }),
    holders: seen({ topTenPercent: 50, ranked: [] }),
    trades: seen({ windowMinutes: 15, count: 10, buyCount: 3, sellCount: 7, sellVolumePercent: 70, capped: false }),
    usdc: seen({ priceUsd: 1 }),
    buy: seen({ inAmount: "100000000", outAmount: "5000000" }, "jupiter"),
    sell: seen({ inAmount: "5000000", outAmount: "97000000" }, "jupiter"),
  };
}

test("validates canonical USDC amounts without losing precision or changing mint case", () => {
  assert.deepEqual(TokenCheckRequestSchema.parse({ mint: ` ${checkedMint} `, amountUsdc: "001.000001" }), {
    mint: checkedMint, amountUsdc: "1.000001",
  });
  assert.equal(TokenCheckRequestSchema.parse({ ...request, amountUsdc: "10000.000000" }).amountUsdc, "10000");
  for (const amountUsdc of ["0.999999", "10000.000001", "12.0000001", "-4", "3e2", "1,000"]) {
    assert.equal(TokenCheckRequestSchema.safeParse({ ...request, amountUsdc }).success, false, amountUsdc);
  }
  assert.equal(TokenCheckRequestSchema.safeParse({ ...request, mint: SOLANA_USDC_MINT }).success, false);
  assert.equal(TokenCheckRequestSchema.safeParse({ ...request, mint: "0x1234567890123456789012345678901234567890" }).success, false);
});

test("chooses the deepest eligible exact-mint pair when the target is on either side", () => {
  function pool(address: string, base: string, quote: string, reserve: string) {
    return {
      attributes: { address, reserve_in_usd: reserve },
      relationships: { base_token: { data: { id: `solana_${base}` } }, quote_token: { data: { id: `solana_${quote}` } } },
    };
  }
  const rows = [
    pool(distinctMint, checkedMint, SOLANA_USDC_MINT, "10000"),
    pool(SOLANA_USDC_MINT, SOLANA_NATIVE_MINT, checkedMint, "12000"),
    pool(checkedMint, distinctMint, SOLANA_USDC_MINT, "90000"),
    pool(SOLANA_NATIVE_MINT, checkedMint, distinctMint, "999999"),
  ];
  assert.equal(selectPool({ data: rows }, checkedMint, now)?.address, SOLANA_USDC_MINT);
  assert.equal(selectPool({ data: rows.slice(2) }, checkedMint, now), undefined);
});

test("keeps unknown security flags and partial holder coverage distinct from zero", () => {
  const info = parseInfo({ data: { attributes: { address: checkedMint, mint_authority: "unknown", freeze_authority: "no" } } }, checkedMint);
  assert.equal(info?.identity.mintAuthority, undefined);
  assert.equal(info?.identity.freezeAuthority, false);
  const holder = { rank: 1, address: distinctMint, percentage: "42.5" };
  const holders = parseHolders({ data: { attributes: { holders: [holder, holder] } } });
  assert.equal(holders?.value.ranked.length, 1);
  assert.equal(holders?.value.topTenPercent, undefined);
});

test("classifies trades by mint orientation, not pool kind, and deduplicates", () => {
  const trade = (id: number, sell: boolean, at = now - 1) => ({
    id: String(id), attributes: {
      kind: sell ? "buy" : "sell",
      from_token_address: sell ? checkedMint : SOLANA_USDC_MINT,
      to_token_address: sell ? SOLANA_USDC_MINT : checkedMint,
      volume_in_usd: "10", block_timestamp: new Date(at).toISOString(),
    },
  });
  const recent = Array.from({ length: 10 }, (_, i) => trade(i, i < 7));
  const rejected = Array.from({ length: 290 }, (_, i) => trade(20 + i, true, now - 16 * 60_000));
  const result = summarizeTrades({ data: [...recent, trade(0, true), ...rejected] }, checkedMint, SOLANA_USDC_MINT, now);
  assert.equal(result?.count, 10);
  assert.equal(result?.sellCount, 7);
  assert.equal(result?.sellVolumePercent, 70);
  assert.equal(result?.capped, true);
  assert.equal(summarizeTrades({ data: recent.slice(0, 9) }, checkedMint, SOLANA_USDC_MINT, now)?.sellVolumePercent, null);
});

test("validates pair, exact amount, route and provider expiry", () => {
  const body = {
    inputMint: SOLANA_USDC_MINT, outputMint: checkedMint, inAmount: "25000000",
    outAmount: "9876543210", routePlan: [{}], expireAt: new Date(now + 20_000).toISOString(),
  };
  assert.equal(parseQuote(body, SOLANA_USDC_MINT, checkedMint, body.inAmount, now)?.expiresAt, now + 20_000);
  assert.equal(parseQuote({ ...body, routePlan: [] }, SOLANA_USDC_MINT, checkedMint, body.inAmount, now), undefined);
  assert.equal(parseQuote(body, SOLANA_USDC_MINT, checkedMint, "25000001", now), undefined);
  assert.equal(parseQuote(body, checkedMint, SOLANA_USDC_MINT, body.inAmount, now), undefined);
  assert.equal(parseQuote(body, SOLANA_USDC_MINT, checkedMint, body.inAmount, now + 20_000), undefined);
});

test("applies exact rule boundaries and distinguishes independent context from a pause", () => {
  const at = decideTokenCheck(request, evidence(), now);
  assert.equal(at.decision, "pause");
  assert.deepEqual(at.reasons, ["LARGE_ORDER", "HOLDER_CONCENTRATION", "SELL_PRESSURE"]);
  assert.equal(at.sizing?.poolSharePercent, 1);
  const below = decideTokenCheck({ ...request, amountUsdc: "99.999999" }, evidence(), now);
  assert.equal(below.decision, "review");
  assert.equal(below.handoffExpiresAt, now - 400 + 30_000);
  const risky = evidence();
  risky.pool = seen({ address: distinctMint, otherMint: SOLANA_USDC_MINT, pair: "USDC", reserveUsd: 9_999.99, createdAt: now - 86_400_000 + 1 });
  const small = decideTokenCheck({ ...request, amountUsdc: "1" }, risky, now);
  assert.deepEqual(small.reasons, ["THIN_POOL", "YOUNG_POOL", "HOLDER_CONCENTRATION", "SELL_PRESSURE"]);
});

test("bars stale evidence, missing routes, and Token-2022 from a Swap handoff", () => {
  const partial = evidence();
  assert(partial.pool.status !== "unavailable");
  partial.pool = { ...partial.pool, status: "stale" };
  partial.sell = { status: "unavailable", source: "jupiter", reason: "no_route" };
  partial.mint = seen({ mint: checkedMint, decimals: 9, freezeAuthority: false, mintAuthority: false, program: "token-2022" }, "solana-rpc");
  const report = decideTokenCheck(request, partial, now);
  assert.equal(report.decision, "limited");
  assert.equal(report.handoffExpiresAt, null);
  assert.deepEqual(report.reasons.slice(0, 3), ["TOKEN_2022", "POOL_MISSING", "SELL_MISSING"]);
});

test("prioritizes Solana authority over provider flags and preserves explicit sell restrictions", () => {
  const existing = evidence();
  existing.mint = seen({ mint: checkedMint, decimals: 5, mintAuthority: true, freezeAuthority: false, program: "spl-token" }, "solana-rpc");
  existing.identity = seen({ mintAuthority: false, freezeAuthority: true, honeypot: true });
  const result = decideTokenCheck({ ...request, amountUsdc: "1" }, existing, now);
  assert.deepEqual(result.reasons.slice(0, 2), ["MINT_AUTHORITY", "SELL_RESTRICTION"]);
  assert(!result.reasons.includes("FREEZE_AUTHORITY"));
});
