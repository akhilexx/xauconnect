import {
  SOLANA_NATIVE_MINT, SOLANA_USDC_MINT, TOKEN_CHECK_RULES_VERSION, TokenCheckAddressSchema,
  type TokenCheckEvidence, type TokenCheckHolders, type TokenCheckIdentity, type TokenCheckPool,
  type TokenCheckQuote, type TokenCheckReason, type TokenCheckReport, type TokenCheckRequest,
  type TokenCheckTrades,
} from "@xauconnect/utils";

export function record(value: unknown): Record<string, unknown> | undefined {
  return value != null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

export function attributes(body: unknown): Record<string, unknown> | undefined {
  return record(record(record(body)?.data)?.attributes);
}

export function number(value: unknown): number | undefined {
  if (typeof value !== "number" &&
      !(typeof value === "string" && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value))) return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export function timestamp(value: unknown): number | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT/.test(value)) return undefined;
  const result = Date.parse(value);
  return Number.isFinite(result) ? result : undefined;
}

function label(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, max) || undefined;
}

function yesNo(value: unknown): boolean | undefined {
  if (value === true || value === "yes" || value === "true") return true;
  if (value === false || value === "no" || value === "false") return false;
  return undefined;
}

function relation(relationships: unknown, key: string): string | undefined {
  const id = record(record(record(relationships)?.[key])?.data)?.id;
  if (typeof id !== "string" || !id.startsWith("solana_")) return undefined;
  const address = id.slice("solana_".length);
  return TokenCheckAddressSchema.safeParse(address).success ? address : undefined;
}

export function selectPool(body: unknown, mint: string, now: number): TokenCheckPool | undefined {
  const rows = record(body)?.data;
  if (!Array.isArray(rows)) return undefined;
  const pools: TokenCheckPool[] = [];
  for (const row of rows.slice(0, 20)) {
    const { attributes: rawAttrs, relationships } = record(row) ?? {};
    const attrs = record(rawAttrs);
    const base = relation(relationships, "base_token");
    const quote = relation(relationships, "quote_token");
    const otherMint = base === mint ? quote : quote === mint ? base : undefined;
    const pair = otherMint === SOLANA_NATIVE_MINT ? "SOL" : otherMint === SOLANA_USDC_MINT ? "USDC" : undefined;
    const address = attrs?.address;
    const reserveUsd = number(attrs?.reserve_in_usd);
    if (!otherMint || !pair || typeof address !== "string" ||
        !TokenCheckAddressSchema.safeParse(address).success || !reserveUsd) continue;
    const venue = label(record(record(record(relationships)?.dex)?.data)?.id, 48);
    const created = timestamp(attrs?.pool_created_at);
    pools.push({ address, pair, otherMint, reserveUsd, venue, createdAt: created && created <= now ? created : undefined });
  }
  return pools.sort((a, b) => b.reserveUsd - a.reserveUsd || (a.address < b.address ? -1 : a.address > b.address ? 1 : 0))[0];
}

function percent(value: unknown): number | undefined {
  const p = number(value);
  return p !== undefined && p <= 100 ? p : undefined;
}

export function parseInfo(body: unknown, mint: string): {
  identity: TokenCheckIdentity; topTenPercent?: number; holdersUpdatedAt?: number;
} | undefined {
  const attrs = attributes(body);
  if (!attrs || attrs.address !== mint) return undefined;
  const holders = record(attrs.holders);
  return {
    identity: {
      name: label(attrs.name, 70), symbol: label(attrs.symbol, 20),
      mintAuthority: yesNo(attrs.mint_authority), freezeAuthority: yesNo(attrs.freeze_authority),
      honeypot: yesNo(attrs.is_honeypot),
    },
    topTenPercent: percent(record(holders?.distribution_percentage)?.top_10),
    holdersUpdatedAt: timestamp(holders?.last_updated),
  };
}

export function parseHolders(body: unknown): { value: TokenCheckHolders; sourceUpdatedAt?: number } | undefined {
  const attrs = attributes(body);
  if (!Array.isArray(attrs?.holders) || !attrs.holders.length) return undefined;
  const seenRanks = new Set<number>();
  const seenAddresses = new Set<string>();
  const ranked: TokenCheckHolders["ranked"] = [];
  for (const row of attrs.holders.slice(0, 10)) {
    const { rank, address, percentage } = record(row) ?? {};
    const sharePercent = percent(percentage);
    if (typeof rank !== "number" || !Number.isInteger(rank) || rank < 1 || rank > 10 ||
        typeof address !== "string" || !TokenCheckAddressSchema.safeParse(address).success || sharePercent === undefined ||
        seenRanks.has(rank) || seenAddresses.has(address)) continue;
    seenRanks.add(rank);
    seenAddresses.add(address);
    ranked.push({ address, rank, sharePercent });
  }
  if (!ranked.length) return undefined;
  const sum = ranked.reduce((total, holder) => total + holder.sharePercent, 0);
  const topTenPercent = ranked.length === 10 && sum <= 100 ? sum : undefined;
  return { value: { ranked: ranked.sort((a, b) => a.rank - b.rank), topTenPercent }, sourceUpdatedAt: timestamp(attrs.last_updated_at) };
}

export function summarizeTrades(body: unknown, mint: string, otherMint: string, now: number): TokenCheckTrades | undefined {
  const rows = record(body)?.data;
  if (!Array.isArray(rows)) return undefined;
  const seen = new Set<string>();
  let buyCount = 0, sellCount = 0, buyUsd = 0, sellUsd = 0;
  for (const row of rows.slice(0, 300)) {
    const id = record(row)?.id;
    const attrs = record(record(row)?.attributes);
    if (typeof id !== "string" || seen.has(id) || !attrs || attrs.is_anomalous === true) continue;
    const time = timestamp(attrs.block_timestamp);
    const volume = number(attrs.volume_in_usd);
    if (!time || time > now || now - time > 15 * 60_000 || !volume) continue;
    if (attrs.from_token_address === mint && attrs.to_token_address === otherMint) {
      sellCount++; sellUsd += volume;
    } else if (attrs.to_token_address === mint && attrs.from_token_address === otherMint) {
      buyCount++; buyUsd += volume;
    } else continue;
    seen.add(id);
  }
  const count = buyCount + sellCount;
  return {
    windowMinutes: 15, count, buyCount, sellCount, capped: rows.length >= 300,
    sellVolumePercent: count >= 10 && Number.isFinite(buyUsd + sellUsd) ? 100 * (sellUsd / (buyUsd + sellUsd)) : null,
  };
}

export function parseQuote(body: unknown, input: string, output: string, amount: string, now: number): TokenCheckQuote | undefined {
  const quote = record(body);
  if (!quote || quote.inputMint !== input || quote.outputMint !== output || quote.inAmount !== amount ||
      (quote.swapMode !== undefined && quote.swapMode !== "ExactIn") ||
      typeof quote.outAmount !== "string" || !/^[1-9]\d{0,19}$/.test(quote.outAmount) ||
      BigInt(quote.outAmount) > 18_446_744_073_709_551_615n ||
      !Array.isArray(quote.routePlan) || !quote.routePlan.length) return undefined;
  const expiresAt = timestamp(quote.expireAt);
  if (expiresAt !== undefined && expiresAt <= now) return undefined;
  return { inAmount: amount, outAmount: quote.outAmount, expiresAt };
}

export function fresh<T>(item: TokenCheckEvidence<T>): T | undefined {
  return item.status === "fresh" ? item.value : undefined;
}

export function decideTokenCheck(input: TokenCheckRequest, evidence: TokenCheckReport["evidence"], now: number): TokenCheckReport {
  const mint = fresh(evidence.mint);
  const identity = fresh(evidence.identity);
  const pool = fresh(evidence.pool);
  const usdc = fresh(evidence.usdc);
  const buy = fresh(evidence.buy);
  const sell = fresh(evidence.sell);
  const holds = fresh(evidence.holders);
  const trades = fresh(evidence.trades);
  const pause: TokenCheckReason[] = [];
  const limits: TokenCheckReason[] = [];
  const context: TokenCheckReason[] = [];
  const amountUsd = usdc ? Number(input.amountUsdc) * usdc.priceUsd : null;
  const sizing = amountUsd !== null && pool && Number.isFinite(amountUsd / pool.reserveUsd * 100)
    ? { amountUsd, poolSharePercent: amountUsd / pool.reserveUsd * 100 } : null;
  if (mint?.mintAuthority) pause.push("MINT_AUTHORITY");
  if (mint?.freezeAuthority) pause.push("FREEZE_AUTHORITY");
  if (identity?.honeypot === true) pause.push("SELL_RESTRICTION");
  if (pool && pool.reserveUsd < 10_000) pause.push("THIN_POOL");
  if (sizing && sizing.amountUsd >= pool!.reserveUsd / 100) pause.push("LARGE_ORDER");

  const expiresAt = buy && sell && evidence.buy.status === "fresh" && evidence.sell.status === "fresh"
    ? Math.min(evidence.buy.fetchedAt + 30_000, evidence.sell.fetchedAt + 30_000,
        buy.expiresAt ?? Infinity, sell.expiresAt ?? Infinity)
    : null;
  if (mint?.program === "token-2022") limits.push("TOKEN_2022");
  if (!pool) limits.push("POOL_MISSING");
  if (!usdc) limits.push("USDC_PRICE_MISSING");
  if (!buy || (expiresAt !== null && expiresAt <= now)) limits.push("BUY_MISSING");
  if (!sell) limits.push("SELL_MISSING");
  if (pool?.createdAt !== undefined && now - pool.createdAt < 86_400_000) context.push("YOUNG_POOL");
  if ((holds?.topTenPercent ?? -1) >= 50) context.push("HOLDER_CONCENTRATION");
  if ((trades?.sellVolumePercent ?? -1) >= 70) context.push("SELL_PRESSURE");

  const decision = pause.length ? "pause" : limits.length || !mint || expiresAt === null ? "limited" : "review";
  return {
    rulesVersion: TOKEN_CHECK_RULES_VERSION, input, generatedAt: now, decision, sizing,
    handoffExpiresAt: decision === "review" ? expiresAt : null,
    reasons: [...pause, ...limits, ...context], evidence,
  };
}
