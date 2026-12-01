"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode, type Ref } from "react";
import { formatUnits } from "viem";
import { ArrowRight, ArrowUpRight, CircleAlert, Clock3, Copy, Database, Droplets, Fingerprint, Link2, RefreshCw, Repeat2, Users } from "lucide-react";
import { GlassButton, GlassCard, buttonVariants, cn } from "@xauconnect/ui";
import {
  SOLANA_USDC_MINT,
  type TokenCheckEvidence, type TokenCheckMissing, type TokenCheckReason, type TokenCheckReport,
} from "@xauconnect/utils";

const coinGecko = "https://www.coingecko.com/en/api";
const missingText: Record<TokenCheckMissing, string> = {
  not_indexed: "CoinGecko does not have usable data for this check.",
  not_configured: "This data source is currently unavailable.",
  not_supported: "Detailed coverage is unavailable.",
  no_route: "Jupiter did not find a route for this amount.",
  rate_limited: "The provider is busy. Try again shortly.",
  timeout: "The provider took too long to respond.",
  unavailable: "No usable data was returned.",
};
const reasonText: Record<TokenCheckReason, string> = {
  MINT_AUTHORITY: "An account can create more of this token.",
  FREEZE_AUTHORITY: "An account can freeze transfers from token accounts.",
  SELL_RESTRICTION: "CoinGecko flags a possible restriction on selling.",
  THIN_POOL: "The pool we checked holds less than $10,000 in liquidity.",
  LARGE_ORDER: "Your amount is at least 1% of the liquidity in the pool we checked.",
  TOKEN_2022: "This token uses Token-2022 rules that this check does not cover.",
  POOL_MISSING: "We couldn’t confirm an eligible SOL or USDC pool with current liquidity.",
  USDC_PRICE_MISSING: "We couldn’t confirm a current USD value for your USDC amount.",
  BUY_MISSING: "A current buy quote is unavailable for this amount.",
  SELL_MISSING: "A current sell-back quote is unavailable for this amount.",
  YOUNG_POOL: "This pool is less than a day old.",
  HOLDER_CONCENTRATION: "The ten largest holders account for at least half the supply.",
  SELL_PRESSURE: "Sells made up at least 70% of the sampled trade volume.",
};

const decisionDetails = {
  pause: { title: "Pause and review", icon: CircleAlert, style: "bg-danger/10 text-danger", sub: "This check found something to look at before swapping." },
  limited: { title: "Not enough information", icon: Clock3, style: "bg-gold/15 text-gold-dark", sub: "Some of the checks for this token or amount could not be completed." },
  review: { title: "Review a fresh swap quote", icon: ArrowRight, style: "bg-gold/15 text-gold-dark", sub: "You can continue to review a new quote. This check cannot guarantee what happens after a swap." },
} as const;

function credit(text = "Powered by Coingecko API") {
  return <a href={coinGecko} target="_blank" rel="noreferrer" className="font-semibold text-gold-dark underline decoration-gold/55 underline-offset-4 hover:decoration-current">{text}</a>;
}

function dollars(value: number): string {
  if (value > 0 && value < 0.01) return "<$0.01";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(value);
}

function percent(value: number): string {
  if (value > 0 && value < 0.0001) return "<0.0001%";
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(value)}%`;
}

function time(value: number): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(value);
}

function quoteAmount(value: string, decimals: number): string {
  const raw = formatUnits(BigInt(value), decimals);
  const [whole, fraction] = raw.split(".");
  const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (!fraction) return grouped;
  if (fraction.length <= 8) return `${grouped}.${fraction}`;
  return grouped === "0" && /^0{8}/.test(fraction) ? "<0.00000001" : `${grouped}.${fraction.slice(0, 8)}…`;
}

function itemValue<T>(item: TokenCheckEvidence<T>): T | undefined {
  return item.status === "unavailable" ? undefined : item.value;
}

function Stamp({ item, children }: { item: TokenCheckEvidence<unknown>; children?: ReactNode }) {
  return (
    <div className="space-y-1 text-xs leading-relaxed text-ink-muted">
      {item.status === "unavailable"
        ? <p>{missingText[item.reason]}</p>
        : <p>{item.status === "stale" ? "Older data · " : "Checked "}<time dateTime={new Date(item.fetchedAt).toISOString()}>{time(item.fetchedAt)}</time>
            {item.sourceUpdatedAt !== undefined && <> · Source updated <time dateTime={new Date(item.sourceUpdatedAt).toISOString()}>{time(item.sourceUpdatedAt)}</time></>}</p>}
      {children}
    </div>
  );
}

function EvidenceCard({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <GlassCard className="min-w-0 space-y-3">
      <h3 className="flex items-center gap-2 font-display text-[15px] font-bold text-ink">
        <span aria-hidden className="rounded-xl bg-gold/10 p-2 text-gold-dark [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
        {title}
      </h3>
      {children}
    </GlassCard>
  );
}

function Details({ children }: { children: ReactNode }) {
  return (
    <details className="rounded-xl border border-ink/[0.08] bg-white/45 px-3 text-sm">
      <summary className="cursor-pointer rounded-md py-2.5 text-xs font-semibold text-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-deep">
        Sources and details
      </summary>
      <div className="space-y-2 pb-3">{children}</div>
    </details>
  );
}

export function TokenCheckResult({ report, headingRef, onRetry, onEditAmount, onReset }: {
  report: TokenCheckReport; headingRef: Ref<HTMLHeadingElement>;
  onRetry: () => void; onEditAmount: () => void; onReset: () => void;
}) {
  const [expired, setExpired] = useState(false);
  const [clipboard, setClipboard] = useState("");
  const expiry = report.handoffExpiresAt;
  useEffect(() => {
    if (!expiry) return;
    const refresh = () => setExpired(Date.now() >= expiry);
    refresh();
    const timeout = window.setTimeout(refresh, Math.max(0, expiry - Date.now()));
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [expiry]);

  const { mint, identity, pool, holders, trades, usdc, buy, sell } = report.evidence;
  const verified = itemValue(mint);
  const token = itemValue(identity);
  const chosenPool = itemValue(pool);
  const ownership = itemValue(holders);
  const activity = itemValue(trades);
  const buyQuote = itemValue(buy);
  const sellQuote = itemValue(sell);
  const who = token?.symbol ?? "tokens";
  const status = decisionDetails[report.decision];
  const StatusIcon = status.icon;
  const isExpired = report.decision === "review" && (expired || expiry === null || Date.now() >= expiry);
  const swapPath = `/swap?${new URLSearchParams({
    chainKey: "solana", tokenIn: SOLANA_USDC_MINT, tokenOut: report.input.mint,
    amount: report.input.amountUsdc, source: "token-check",
  })}`;
  const mismatch = (token?.mintAuthority !== undefined && token.mintAuthority !== verified?.mintAuthority) ||
    (token?.freezeAuthority !== undefined && token.freezeAuthority !== verified?.freezeAuthority);
  const ageHours = chosenPool?.createdAt != null ? Math.floor((report.generatedAt - chosenPool.createdAt) / 3_600_000) : null;
  const ageDays = ageHours === null ? null : Math.floor(ageHours / 24);
  const hasMarketData = [identity, pool, holders, trades, usdc].some((item) => item.status !== "unavailable");
  const contexts = report.reasons.filter((reason) => ["YOUNG_POOL", "HOLDER_CONCENTRATION", "SELL_PRESSURE"].includes(reason));

  async function copy(text: string, success: string) {
    try {
      await navigator.clipboard.writeText(text);
      setClipboard(success);
    } catch { setClipboard("Couldn’t copy. You can copy it from the address bar or the token address below."); }
  }

  function share() {
    const url = new URL("/check", window.location.origin);
    url.search = new URLSearchParams({ mint: report.input.mint, amount: report.input.amountUsdc }).toString();
    void copy(url.href, "Check link copied.");
  }

  return (
    <section aria-label="Token Check result" className="min-w-0 space-y-4">
      <GlassCard variant="strong" padding="lg" className="relative min-w-0 space-y-4 overflow-hidden">
        <div className="pointer-events-none absolute -right-16 -top-24 h-56 w-56 rounded-full bg-gold/10 blur-3xl" aria-hidden />
        <div className="relative flex min-w-0 flex-col justify-between gap-4 md:flex-row">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink-muted">
              <span>{report.input.amountUsdc} USDC check</span>
              <span aria-hidden>·</span>
              <time dateTime={new Date(report.generatedAt).toISOString()}>{time(report.generatedAt)}</time>
            </div>
            <div className="mt-2 flex items-center gap-3">
              <span className={cn("shrink-0 rounded-2xl p-2.5", status.style)}><StatusIcon className="h-5 w-5" aria-hidden /></span>
              <h2 ref={headingRef} tabIndex={-1} className="scroll-mt-28 rounded-md font-display text-2xl font-extrabold leading-tight tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-deep">
                {isExpired ? "Refresh your quote preview" : status.title}
              </h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">{isExpired ? "Quotes change quickly. Run the check again before continuing." : status.sub}</p>
            {report.reasons.length > 0 && (
              <ul className="mt-3 space-y-1 text-sm text-ink-soft">
                {report.reasons.slice(0, 2).map((reason) => <li key={reason} className="flex gap-2"><span aria-hidden className="mt-[0.55rem] h-1.5 w-1.5 shrink-0 rounded-full bg-gold-deep" />{reasonText[reason]}</li>)}
              </ul>
            )}
          </div>
          <div className="max-w-full rounded-2xl border border-white/80 bg-white/50 px-3 py-2 md:w-60">
            <p className="break-words text-sm font-bold text-ink">{token?.name ?? "Verified Solana mint"}{token?.symbol && token.symbol !== token.name ? ` (${token.symbol})` : ""}</p>
            <button type="button" onClick={() => void copy(report.input.mint, "Token address copied.")}
              className="mt-1 flex w-full items-start gap-2 rounded-md text-left text-xs text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-deep">
              <span className="min-w-0 break-all font-mono">{report.input.mint}</span>
              <Copy className="h-4 w-4 shrink-0" aria-label="Copy token address" />
            </button>
          </div>
        </div>
        <div className="relative flex flex-wrap items-center gap-2 border-t border-ink/[0.08] pt-3">
          {report.decision === "review" && !isExpired && (
            <Link href={swapPath} prefetch={false} onClick={(event) => {
              if (expiry === null || Date.now() >= expiry) { event.preventDefault(); setExpired(true); }
            }} className={buttonVariants()}>Review in Swap <ArrowRight className="h-4 w-4" aria-hidden /></Link>
          )}
          {(report.decision === "limited" || isExpired) && (
            <GlassButton type="button" onClick={onRetry}><RefreshCw className="h-4 w-4" aria-hidden /> Try again</GlassButton>
          )}
          {report.decision === "pause" && (
            <>
              <GlassButton type="button" onClick={onEditAmount}>Change amount</GlassButton>
              <GlassButton type="button" variant="glass" onClick={onReset}>Check another token</GlassButton>
            </>
          )}
          <GlassButton type="button" variant="ghost" onClick={share}><Link2 className="h-4 w-4" aria-hidden /> Copy check link</GlassButton>
          {hasMarketData && <div className="basis-full text-xs md:ml-auto md:basis-auto">{credit()}</div>}
          <p role="status" className={cn("basis-full text-xs text-ink-muted", !clipboard && "sr-only")}>{clipboard}</p>
        </div>
      </GlassCard>

      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <EvidenceCard title="Can this token change?" icon={<Fingerprint />}>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-ink-muted">Create more tokens</dt><dd className="font-bold">{verified ? (verified.mintAuthority ? "Possible" : "No active authority") : "Unavailable"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-muted">Freeze token accounts</dt><dd className="font-bold">{verified ? (verified.freezeAuthority ? "Possible" : "No active authority") : "Unavailable"}</dd></div>
            {token?.honeypot === true && <div className="text-danger"><dt>Possible sell restriction</dt><dd className="text-xs">Flagged by CoinGecko</dd></div>}
          </dl>
          <Details>
            <Stamp item={mint}><p>Solana mainnet · {verified?.program === "token-2022" ? "Token-2022" : "SPL Token"} · {verified?.decimals} decimals</p></Stamp>
            <a className="inline-flex items-center gap-1 text-xs font-semibold text-gold-dark hover:underline" href={`https://solscan.io/token/${report.input.mint}`} target="_blank" rel="noreferrer">
              View mint on Solscan <ArrowUpRight className="h-3 w-3" aria-hidden />
            </a>
            {mismatch && <p className="text-xs text-ink-muted">CoinGecko and Solana disagree on a permission. The displayed authority comes from Solana.</p>}
            <Stamp item={identity}>{credit()}</Stamp>
          </Details>
        </EvidenceCard>

        <EvidenceCard title="How much money is in the pool?" icon={<Droplets />}>
          {chosenPool ? (
            <>
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-ink-muted">{who} / {chosenPool.pair} liquidity</dt><dd className="font-bold tabular-nums">{dollars(chosenPool.reserveUsd)}{pool.status === "stale" ? " (older)" : ""}</dd></div>
                {report.sizing && <div className="flex justify-between gap-3"><dt className="text-ink-muted">Your amount as a share</dt><dd className="font-bold tabular-nums">{percent(report.sizing.poolSharePercent)}</dd></div>}
                {ageHours !== null && <div className="flex justify-between gap-3"><dt className="text-ink-muted">Pool age</dt><dd className="font-bold">{ageHours < 1 ? "Under an hour" : ageHours < 24 ? `${ageHours} ${ageHours === 1 ? "hour" : "hours"}` : `${ageDays} ${ageDays === 1 ? "day" : "days"}`}</dd></div>}
              </dl>
              {report.sizing && <p className="text-xs leading-relaxed text-ink-muted">About {dollars(report.sizing.amountUsd)} at the USDC reference price. {credit("Price data by Coingecko")}</p>}
            </>
          ) : <p className="text-sm text-ink-muted">{pool.status === "unavailable" && pool.reason === "not_indexed" ? "No eligible SOL or USDC pool was found in the indexed results." : "Pool liquidity is unavailable."}</p>}
          <Details>
            <Stamp item={pool}>{credit()}</Stamp>
            {chosenPool && (
              <p className="text-xs text-ink-muted">
                {chosenPool.venue && <span className="mr-2">{chosenPool.venue.replace(/[-_]/g, " ")}</span>}
                <a className="font-semibold text-gold-dark hover:underline" href={`https://www.geckoterminal.com/solana/pools/${chosenPool.address}`} target="_blank" rel="noreferrer">Open reference pool ↗</a>
              </p>
            )}
            <p className="text-xs text-ink-muted">Reserve size gives context for this one pool. It does not measure the depth of a Jupiter route.</p>
          </Details>
        </EvidenceCard>

        <EvidenceCard title="What are people doing?" icon={<Users />}>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-ink-muted">Top ten holders</dt><dd className="font-bold">{ownership?.topTenPercent !== undefined ? `${percent(ownership.topTenPercent)} of supply${holders.status === "stale" ? " (older)" : ""}` : "Unavailable"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-muted">Sell share · 15 min</dt><dd className="font-bold">{!activity ? "Unavailable" : activity.sellVolumePercent === null ? "Insufficient sample" : `${percent(activity.sellVolumePercent)}${trades.status === "stale" ? " (older)" : ""}`}</dd></div>
            {activity && <div className="flex justify-between gap-3"><dt className="text-ink-muted">{activity.capped ? "Capped trade sample" : "Sampled trades"}</dt><dd className="font-bold">{activity.buyCount} buys · {activity.sellCount} sells</dd></div>}
          </dl>
          <Details>
            <Stamp item={holders}><p>Holders may include exchanges, pools and treasuries.</p></Stamp>
            {!!ownership?.ranked.length && (
              <ol className="grid gap-1 text-xs">
                {ownership.ranked.map((holder) => (
                  <li key={holder.address} className="flex justify-between gap-2 text-ink-muted">
                    <a href={`https://solscan.io/account/${holder.address}`} target="_blank" rel="noreferrer" className="font-mono hover:underline" aria-label={`Holder rank ${holder.rank} on Solscan`}>
                      #{holder.rank} {holder.address.slice(0, 5)}…{holder.address.slice(-4)}
                    </a><span>{percent(holder.sharePercent)}</span>
                  </li>
                ))}
              </ol>
            )}
            <Stamp item={trades}><p>This is a limited sample from one pool, not a prediction.</p>{credit()}</Stamp>
          </Details>
        </EvidenceCard>

        <EvidenceCard title="What would I get?" icon={<Repeat2 />}>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-ink-muted">Buy preview</dt><dd className="break-words text-right font-bold tabular-nums">{buyQuote && verified ? `${quoteAmount(buyQuote.outAmount, verified.decimals)} ${who}${buy.status === "stale" || isExpired ? " (older)" : ""}` : "Unavailable"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink-muted">Sell-back preview</dt><dd className="font-bold tabular-nums">{sellQuote ? `${quoteAmount(sellQuote.outAmount, 6)} USDC${sell.status === "stale" || isExpired ? " (older)" : ""}` : "Unavailable"}</dd></div>
          </dl>
          <Details>
            <p className="text-xs font-bold text-ink-soft">Indicative Jupiter quotes</p>
            <Stamp item={buy}><p>Buy side</p></Stamp>
            <Stamp item={sell}><p>Sell-back side</p></Stamp>
            <p className="text-xs text-ink-muted">These are separate quotes from current markets. The second does not simulate the effect of the first or guarantee a future exit. Review XAUConnect fees and wallet costs in Swap.</p>
          </Details>
        </EvidenceCard>
      </div>
      {contexts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
          <Database aria-hidden className="h-4 w-4 text-gold-dark" />
          {contexts.map((reason) => <span key={reason} className="rounded-full border border-ink/[0.08] bg-white/55 px-3 py-1.5">{reasonText[reason]}</span>)}
        </div>
      )}
    </section>
  );
}
