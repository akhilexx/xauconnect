import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, unpackMint } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import {
  SOLANA_USDC_MINT, parseUnits,
  type TokenCheckEvidence, type TokenCheckHolders, type TokenCheckMint,
  type TokenCheckMissing, type TokenCheckQuote, type TokenCheckReport, type TokenCheckRequest,
  type TokenCheckSource, type TokenCheckTrades,
} from "@xauconnect/utils";
import { cache } from "../../cache.js";
import { env } from "../../config.js";
import { logger } from "../../logger.js";
import { ApiError } from "../../middleware/error.js";
import { fetchJupiterOrderResponse } from "../routing/jupiter-v2.js";
import { solanaRpcUrls } from "../solana-rpc.js";
import { decideTokenCheck, fresh, number, parseHolders, parseInfo, parseQuote, record, selectPool, summarizeTrades } from "./model.js";

class Missing extends Error {
  constructor(readonly reason: TokenCheckMissing) { super(reason); }
}

class NotMint extends Error {}
type Sample<T> = { value: T; fetchedAt: number; sourceUpdatedAt?: number };
type Read<T> = { value: T; sourceUpdatedAt?: number };

const pro = env.TOKEN_CHECK_COINGECKO_PLAN === "pro";
const cgPrefix = `token-check:cg:${env.TOKEN_CHECK_COINGECKO_PLAN}`;
const pending = new Map<string, Promise<Sample<unknown>>>();

function unavailable<T>(source: TokenCheckSource, reason: TokenCheckMissing): TokenCheckEvidence<T> {
  return { source, status: "unavailable", reason };
}

function aborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new Missing("timeout"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort)).catch(() => {});
    if (signal.aborted) onAbort();
  });
}

async function observe<T>(
  source: TokenCheckSource, id: string, freshFor: number, staleFor: number,
  signal: AbortSignal, load: () => Promise<Read<T>>,
): Promise<TokenCheckEvidence<T>> {
  const key = `token-check:v1:${id}`;
  let saved: Sample<T> | undefined;
  try {
    const raw = await aborted(cache.get(key), signal);
    if (raw) saved = JSON.parse(raw) as Sample<T>;
    if (saved && Date.now() - saved.fetchedAt < freshFor * 1_000) return { ...saved, source, status: "fresh" };
  } catch {
    if (signal.aborted) return unavailable(source, "timeout");
  }
  try {
    if (signal.aborted) throw new Missing("timeout");
    let work = pending.get(key) as Promise<Sample<T>> | undefined;
    if (!work) {
      work = (async () => {
        const next = { ...await load(), fetchedAt: Date.now() };
        await aborted(cache.set(key, JSON.stringify(next), Math.max(freshFor, staleFor)), signal).catch(() => {});
        return next;
      })().finally(() => pending.delete(key));
      pending.set(key, work);
    }
    const next = await aborted(work, signal);
    return { ...next, source, status: "fresh" };
  } catch (error) {
    if (error instanceof NotMint) throw error;
    const reason = error instanceof Missing ? error.reason : signal.aborted ? "timeout" : "unavailable";
    logger.debug({ source, reason }, "token check evidence unavailable");
    if (saved && reason !== "not_indexed" && reason !== "no_route" && Date.now() - saved.fetchedAt < staleFor * 1_000) {
      return { ...saved, source, status: "stale" };
    }
    return unavailable(source, reason);
  }
}

async function allowUpstream(prefix: string, minute: number, day: number | undefined, signal: AbortSignal): Promise<void> {
  const now = Date.now();
  const blocked = await aborted(cache.get(`${prefix}:retry-after`), signal);
  if (blocked) throw new Missing("rate_limited");
  const perMinute = await aborted(cache.incr(`${prefix}:min:${Math.floor(now / 60_000)}`, 60), signal);
  if (perMinute > minute) throw new Missing("rate_limited");
  if (day !== undefined) {
    const perDay = await aborted(cache.incr(`${prefix}:day:${Math.floor(now / 86_400_000)}`, 86_400), signal);
    if (perDay > day) throw new Missing("rate_limited");
  }
  if (signal.aborted) throw new Missing("timeout");
}

async function responseJson(response: Response, prefix: string, signal: AbortSignal): Promise<unknown> {
  if (response.status === 429) {
    const header = response.headers.get("retry-after");
    const seconds = header && /^\d+$/.test(header) ? Number(header)
      : header ? Math.ceil((Date.parse(header) - Date.now()) / 1000) : 30;
    const retrySeconds = Number.isFinite(seconds) ? Math.min(86_400, Math.max(1, seconds)) : 30;
    await aborted(cache.set(`${prefix}:retry-after`, "1", retrySeconds), signal).catch(() => {});
    throw new Missing("rate_limited");
  }
  if (!response.ok) throw new Missing(response.status === 404 ? "not_indexed" : "unavailable");
  return response.json();
}

async function coinGecko(path: string, signal: AbortSignal): Promise<unknown> {
  const key = env.TOKEN_CHECK_COINGECKO_KEY?.trim();
  if (!key) throw new Missing("not_configured");
  await allowUpstream(cgPrefix, pro ? 100 : 10, pro ? 10_000 : 250, signal);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(3_000)]);
  const host = pro ? "pro-api.coingecko.com" : "api.coingecko.com";
  try {
    const response = await fetch(`https://${host}/api/v3${path}`, {
      signal: deadline, headers: { accept: "application/json", [pro ? "x-cg-pro-api-key" : "x-cg-demo-api-key"]: key },
    });
    return await responseJson(response, cgPrefix, deadline);
  } catch (error) {
    if (deadline.aborted) throw new Missing("timeout");
    throw error;
  }
}

async function loadMint(address: string, signal: AbortSignal): Promise<Read<TokenCheckMint>> {
  const pubkey = parseMintAddress(address);
  const urls = [...new Set([env.RPC_SOLANA, ...solanaRpcUrls()].filter((url): url is string => Boolean(url)))];
  for (const url of urls.slice(0, 3)) {
    if (signal.aborted) break;
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(1_350)]);
    try {
      const res = await fetch(url, {
        method: "POST", signal: deadline, headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0", id: 1, method: "getAccountInfo",
          params: [address, { commitment: "confirmed", encoding: "base64" }],
        }),
      });
      if (!res.ok) continue;
      const result = record(record(await res.json())?.result);
      if (result?.value === null) throw new NotMint();
      const account = record(result?.value);
      if (!account || typeof account.owner !== "string" || !Array.isArray(account.data) ||
          typeof account.data[0] !== "string" || account.data[1] !== "base64") continue;
      const program = account.owner === TOKEN_PROGRAM_ID.toBase58() ? TOKEN_PROGRAM_ID
        : account.owner === TOKEN_2022_PROGRAM_ID.toBase58() ? TOKEN_2022_PROGRAM_ID : null;
      if (!program || account.executable === true) throw new NotMint();
      try {
        const mint = unpackMint(pubkey, {
          data: Buffer.from(account.data[0], "base64"), owner: program,
          executable: false, lamports: 0,
        }, program);
        if (!mint.isInitialized) throw new NotMint();
        return { value: {
          mint: address, decimals: mint.decimals, program: program.equals(TOKEN_PROGRAM_ID) ? "spl-token" : "token-2022",
          mintAuthority: mint.mintAuthority !== null, freezeAuthority: mint.freezeAuthority !== null,
        } };
      } catch {
        throw new NotMint();
      }
    } catch (error) {
      if (error instanceof NotMint) throw error;
    }
  }
  throw new Missing(signal.aborted ? "timeout" : "unavailable");
}

function parseMintAddress(address: string): PublicKey {
  try {
    const key = new PublicKey(address);
    if (key.toBase58() === address) return key;
  } catch { /* Report a clear error below. */ }
  throw new ApiError(400, "Enter a valid Solana token address.", "INVALID_SOLANA_MINT");
}

async function verifyMint(address: string, signal: AbortSignal): Promise<TokenCheckEvidence<TokenCheckMint>> {
  parseMintAddress(address);
  try {
    const mint = await observe("solana-rpc", `mint:${address}`, 120, 120, signal, () => loadMint(address, signal));
    if (!fresh(mint)) throw new ApiError(503, "Could not verify the mint on Solana right now. Try again.", "MINT_VERIFICATION_UNAVAILABLE");
    return mint;
  } catch (error) {
    if (error instanceof NotMint) throw new ApiError(404, "This address is not an initialized Solana token mint.", "NOT_A_SOLANA_MINT");
    throw error;
  }
}

export async function tokenCheckMint(address: string): Promise<TokenCheckMint> {
  return fresh(await verifyMint(address, AbortSignal.timeout(4_200)))!;
}

function getQuote(input: string, output: string, amount: string, signal: AbortSignal) {
  return observe("jupiter", `quote:${input}:${output}:${amount}`, 10, 30, signal, async () => {
    if (!env.JUPITER_API_KEY?.trim()) throw new Missing("not_configured");
    const prefix = "token-check:jupiter";
    await allowUpstream(prefix, 45, undefined, signal);
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(2_500)]);
    try {
      const response = await fetchJupiterOrderResponse(new URLSearchParams({
        inputMint: input, outputMint: output, amount, swapMode: "ExactIn",
      }), deadline);
      const body = await response.json().catch(() => undefined);
      const data = record(body);
      const errorCode = data?.errorCode ?? data?.code;
      if (response.status !== 429 && (data?.outAmount === "0" ||
          errorCode === "NO_ROUTES_FOUND" || errorCode === "COULD_NOT_FIND_ANY_ROUTE")) throw new Missing("no_route");
      if (!response.ok) await responseJson(response, prefix, deadline);
      const value = parseQuote(body, input, output, amount, Date.now());
      if (!value) throw new Missing("unavailable");
      return { value };
    } catch (error) {
      if (deadline.aborted) throw new Missing("timeout");
      throw error;
    }
  });
}

function combineHolders(
  info: TokenCheckEvidence<NonNullable<ReturnType<typeof parseInfo>>>,
  detail: TokenCheckEvidence<TokenCheckHolders>,
  now: number,
): TokenCheckEvidence<TokenCheckHolders> {
  const infoTime = info.status !== "unavailable" ? info.value.holdersUpdatedAt : undefined;
  if (info.status === "fresh" && info.value.topTenPercent !== undefined &&
      (infoTime === undefined || (infoTime <= now && now - infoTime <= 86_400_000))) {
    return {
      status: "fresh", source: "coingecko", fetchedAt: info.fetchedAt, sourceUpdatedAt: infoTime,
      value: { topTenPercent: info.value.topTenPercent, ranked: detail.status === "fresh" ? detail.value.ranked : [] },
    };
  }
  if (detail.status === "fresh" && detail.sourceUpdatedAt !== undefined &&
      (detail.sourceUpdatedAt > now || now - detail.sourceUpdatedAt > 86_400_000)) {
    return { ...detail, status: "stale" };
  }
  if (detail.status !== "unavailable") return detail;
  if (info.status !== "unavailable" && info.value.topTenPercent !== undefined) {
    return {
      source: "coingecko", status: "stale", fetchedAt: info.fetchedAt, sourceUpdatedAt: infoTime,
      value: { topTenPercent: info.value.topTenPercent, ranked: [] },
    };
  }
  return detail;
}

export async function runTokenCheck(input: TokenCheckRequest): Promise<TokenCheckReport> {
  const startedAt = Date.now();
  const signal = AbortSignal.timeout(8_000);
  const mint = await verifyMint(input.mint, AbortSignal.any([signal, AbortSignal.timeout(2_800)]));
  const { mint: address, amountUsdc } = input;
  const tokenPath = `/onchain/networks/solana/tokens/${address}`;
  const infoPromise = observe("coingecko", `${cgPrefix}:info:${address}`, 300, 900, signal, async () => {
    const body = await coinGecko(`${tokenPath}/info`, signal);
    const value = parseInfo(body, address);
    if (!value) throw new Missing("not_indexed");
    return { value };
  });
  const detailPromise = pro
    ? observe("coingecko", `${cgPrefix}:holders:${address}`, 900, 1800, signal, async () => {
        const value = parseHolders(await coinGecko(`${tokenPath}/top_holders?holders=10`, signal));
        if (!value) throw new Missing("not_indexed");
        return value;
      })
    : Promise.resolve(unavailable<TokenCheckHolders>("coingecko", "not_supported"));
  const poolPromise = observe("coingecko", `${cgPrefix}:pool:${address}`, 30, 600, signal, async () => {
    const body = await coinGecko(`${tokenPath}/pools`, signal);
    if (!Array.isArray(record(body)?.data)) throw new Missing("unavailable");
    const value = selectPool(body, address, Date.now());
    if (!value) throw new Missing("not_indexed");
    return { value };
  });
  const usdcPromise = observe("coingecko", `${cgPrefix}:usdc`, 30, 600, signal, async () => {
    const body = await coinGecko("/simple/price?ids=usd-coin&vs_currencies=usd&include_last_updated_at=true", signal);
    const row = record(record(body)?.["usd-coin"]);
    const priceUsd = number(row?.usd);
    const seconds = number(row?.last_updated_at);
    if (!priceUsd || !seconds || priceUsd > 10) throw new Missing("unavailable");
    return { value: { priceUsd }, sourceUpdatedAt: seconds * 1_000 };
  });
  const buyPromise = getQuote(SOLANA_USDC_MINT, address, parseUnits(amountUsdc, 6).toString(), signal);
  const sellPromise = buyPromise.then((buy) => {
    const quote = fresh(buy);
    return quote ? getQuote(address, SOLANA_USDC_MINT, quote.outAmount, signal)
      : unavailable<TokenCheckQuote>("jupiter", buy.status === "unavailable" ? buy.reason : "unavailable");
  });
  const tradesPromise = poolPromise.then((pool) => {
    const selected = fresh(pool);
    if (!selected) return unavailable<TokenCheckTrades>("coingecko", pool.status === "unavailable" ? pool.reason : "unavailable");
    return observe("coingecko", `${cgPrefix}:trades:${selected.address}:${address}`, 30, 150, signal, async () => {
      const body = await coinGecko(`/onchain/networks/solana/pools/${selected.address}/trades`, signal);
      const value = summarizeTrades(body, address, selected.otherMint, Date.now());
      if (!value) throw new Missing("unavailable");
      return { value };
    });
  });
  const [info, detail, pool, usd, buy, sell, trades] = await Promise.all([
    infoPromise, detailPromise, poolPromise, usdcPromise, buyPromise, sellPromise, tradesPromise,
  ]);
  const now = Date.now();
  const usdc = usd.status === "fresh" && (usd.sourceUpdatedAt === undefined ||
      usd.sourceUpdatedAt > now || now - usd.sourceUpdatedAt > 300_000) ? { ...usd, status: "stale" as const } : usd;
  const report = decideTokenCheck(input, {
    mint, pool, trades, usdc, buy, sell,
    identity: info.status === "unavailable" ? info : { ...info, value: info.value.identity },
    holders: combineHolders(info, detail, now),
  }, now);
  logger.info({
    decision: report.decision, elapsedMs: now - startedAt,
    evidence: Object.fromEntries(Object.entries(report.evidence).map(([key, item]) => [
      key, item.status === "unavailable" ? item.reason : item.status,
    ])),
  }, "token check completed");
  return report;
}
