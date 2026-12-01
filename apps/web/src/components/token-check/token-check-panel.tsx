"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Clipboard, Fingerprint, ListChecks, ScanSearch, ShieldCheck } from "lucide-react";
import { GlassButton, GlassCard, cn } from "@xauconnect/ui";
import { XauApiError } from "@xauconnect/sdk";
import {
  DEFAULT_TOKEN_CHECK_AMOUNT, SOLANA_NATIVE_MINT, TokenCheckAddressSchema, TokenCheckAmountSchema,
  TokenCheckRequestSchema, type TokenCheckReport, type TokenCheckRequest,
} from "@xauconnect/utils";
import { api } from "@/lib/api";
import { TokenCheckResult } from "./token-check-result";

const presets = ["10", "25", "100"];
const examples = [
  { label: "SOL", mint: SOLANA_NATIVE_MINT },
  { label: "WOJAK", mint: "8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump" },
] as const;

const fieldClass = "min-h-12 w-full min-w-0 rounded-2xl bg-white/75 px-4 py-3 text-sm text-ink ring-1 ring-ink/[0.12] placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-gold-deep/70";
const chipClass = "inline-flex min-h-11 items-center rounded-xl border border-ink/[0.10] bg-white/55 px-3 text-sm font-semibold text-ink-soft transition hover:border-gold/50 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-deep sm:min-h-9";
const cacheKey = (input: TokenCheckRequest) => ["token-check-report", input.mint, input.amountUsdc];

function requestError(error: unknown): string {
  if (error instanceof XauApiError) {
    const messages: Record<string, string> = {
      INVALID_SOLANA_MINT: "Enter a valid Solana token address.",
      NOT_A_SOLANA_MINT: "This address isn’t a Solana token mint. Check where you copied it from.",
      MINT_VERIFICATION_UNAVAILABLE: "Solana couldn’t verify the token right now. Try again in a moment.",
      TOKEN_CHECK_DISABLED: "Token Check is currently unavailable. Try again later.",
      RATE_LIMITED: "You’ve sent several checks. Wait a minute and try again.",
    };
    if (messages[error.code]) return messages[error.code]!;
  }
  return "We couldn’t finish this check. Try again.";
}

export function TokenCheckPanel() {
  const params = useSearchParams();
  const queryClient = useQueryClient();
  const initialMint = TokenCheckAddressSchema.safeParse(params.get("mint"));
  const initialAmount = TokenCheckAmountSchema.safeParse(params.get("amount"));
  const [mint, setMint] = useState(initialMint.data ?? "");
  const [amount, setAmount] = useState(initialAmount.data ?? DEFAULT_TOKEN_CHECK_AMOUNT);
  const [report, setReport] = useState<TokenCheckReport | null>(() => {
    if (!initialMint.success || !initialAmount.success) return null;
    const previous = queryClient.getQueryData<TokenCheckReport>(cacheKey({ mint: initialMint.data, amountUsdc: initialAmount.data }));
    if (previous && Date.now() < (previous.handoffExpiresAt ?? previous.generatedAt + 30_000)) return previous;
    return null;
  });
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<"mint" | "amountUsdc" | null>(null);
  const [notice, setNotice] = useState("");
  const [checking, setChecking] = useState(false);
  const active = useRef<AbortController | null>(null);
  const mintField = useRef<HTMLInputElement>(null);
  const amountField = useRef<HTMLInputElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (report && moveFocus.current) {
      moveFocus.current = false;
      resultHeading.current?.focus();
    }
  }, [report]);

  function resetResult() {
    active.current?.abort();
    setChecking(false);
    setError(null);
    setFieldError(null);
    setNotice("");
    setReport(null);
  }

  async function run(nextMint = mint, nextAmount = amount) {
    resetResult();
    const parsed = TokenCheckRequestSchema.safeParse({ mint: nextMint, amountUsdc: nextAmount });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const isAmount = issue?.path[0] === "amountUsdc";
      setFieldError(isAmount ? "amountUsdc" : "mint");
      setError(issue?.message ?? "Check the highlighted input.");
      (isAmount ? amountField : mintField).current?.focus();
      return;
    }
    setMint(parsed.data.mint);
    setAmount(parsed.data.amountUsdc);
    const controller = new AbortController();
    active.current = controller;
    setChecking(true);
    try {
      const result = await api.tokenCheck(parsed.data, controller.signal);
      if (controller.signal.aborted) return;
      queryClient.setQueryData(cacheKey(result.input), result);
      const nextParams = new URLSearchParams({ mint: result.input.mint, amount: result.input.amountUsdc });
      window.history.replaceState(null, "", `/check?${nextParams}`);
      moveFocus.current = true;
      setReport(result);
    } catch (failure) {
      if (!controller.signal.aborted) setError(requestError(failure));
    } finally {
      if (!controller.signal.aborted) setChecking(false);
    }
  }

  async function paste() {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) {
        resetResult();
        setMint(text.slice(0, 64));
      }
    } catch {
      setNotice("Use your device’s paste shortcut in the address field.");
    }
    mintField.current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run();
  }

  return (
    <div className="relative flex min-w-0 flex-col gap-5 pb-6 sm:gap-7 sm:pt-3">
      <div className="grid items-start gap-3 lg:grid-cols-[1fr_1.12fr] lg:gap-8">
        <header className="relative px-1 py-2 sm:px-3 sm:py-3 lg:py-12">
          <div className="inline-flex items-center gap-2 rounded-full border border-gold/25 bg-white/60 px-3 py-1.5 text-xs font-semibold text-gold-dark">
            <Fingerprint className="h-4 w-4" aria-hidden /> Solana Token Check
          </div>
          <h1 className="mt-3 max-w-md font-display text-[2.1rem] font-extrabold leading-[1.08] tracking-tight sm:mt-4 sm:text-5xl lg:text-[3.45rem]">
            Check before <span className="gold-text whitespace-nowrap">you swap</span>
          </h1>
          <p className="mt-2 max-w-sm text-[15px] leading-relaxed text-ink-muted sm:mt-4 sm:text-base">
            Paste a Solana token address to see what to watch for before you spend USDC.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold text-ink-soft sm:mt-6">
            <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-gold-deep" aria-hidden /> No wallet needed</span>
            <span className="inline-flex items-center gap-1.5"><ListChecks className="h-4 w-4 text-gold-deep" aria-hidden /> Check your exact amount</span>
          </div>
        </header>

        <GlassCard variant="strong" padding="lg" className="min-w-0">
          <form onSubmit={submit} noValidate className="flex flex-col gap-3 sm:gap-5">
            <div className="space-y-2">
              <label htmlFor="check-mint" className="block text-sm font-bold text-ink">Solana token address</label>
              <p id="check-mint-help" className="text-xs leading-relaxed text-ink-muted">Copy the token address from an explorer or token page. A name alone can be copied.</p>
              <div className="relative">
                <input ref={mintField} id="check-mint" className={cn(fieldClass, "pr-[4.6rem] font-mono")}
                  aria-describedby={fieldError === "mint" ? "check-mint-help check-error" : "check-mint-help"}
                  aria-invalid={fieldError === "mint"} spellCheck={false} autoCapitalize="none" autoComplete="off"
                  placeholder="Paste a Solana address" maxLength={64} value={mint}
                  onChange={(event) => { resetResult(); setMint(event.target.value); }} />
                <button type="button" onClick={() => void paste()}
                  className="absolute inset-y-0 right-1 inline-flex items-center gap-1 rounded-xl px-2 text-xs font-bold text-gold-dark hover:bg-gold/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-deep">
                  <Clipboard className="h-3.5 w-3.5" aria-hidden /> Paste
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="check-amount" className="block text-sm font-bold text-ink">Amount to spend</label>
              <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                <div className="relative min-w-[8rem] flex-1">
                  <input ref={amountField} id="check-amount" className={cn(fieldClass, "pr-16 font-semibold tabular-nums")}
                    inputMode="decimal" autoComplete="off" maxLength={12} value={amount}
                    aria-invalid={fieldError === "amountUsdc"} aria-describedby={fieldError === "amountUsdc" ? "check-error" : undefined}
                    onChange={(event) => { resetResult(); setAmount(event.target.value); }} />
                  <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-ink-muted">USDC</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5" aria-label="Suggested amounts">
                  {presets.map((preset) => (
                    <button type="button" key={preset} aria-pressed={amount === preset}
                      onClick={() => { resetResult(); setAmount(preset); }}
                      className={cn(chipClass, amount === preset && "border-gold/45 bg-gold/10 text-ink")}>{preset}</button>
                  ))}
                </div>
              </div>
            </div>

            {error && <p id="check-error" role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-ink">{error}</p>}
            <p role="status" className={cn("text-xs text-ink-muted", !notice && "sr-only")}>{notice}</p>
            <GlassButton type="submit" loading={checking} className="w-full min-h-12">
              {!checking && <ScanSearch className="h-4 w-4" aria-hidden />}
              {checking ? "Checking token…" : "Check this token"}
              {!checking && <ArrowRight className="ml-auto h-4 w-4" aria-hidden />}
            </GlassButton>
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              Try a real token:
              {examples.map((example) => (
                <button type="button" key={example.mint} disabled={checking} onClick={() => void run(example.mint, amount)}
                  className={cn(chipClass, "min-h-9 py-1 text-xs disabled:opacity-50")}>{example.label}</button>
              ))}
            </div>
          </form>
        </GlassCard>
      </div>

      {checking && (
        <div role="status" className="glass rounded-glass p-4 text-sm text-ink-muted">
          Verifying the mint and checking the pool and quotes.
        </div>
      )}
      {report && (
        <TokenCheckResult report={report} headingRef={resultHeading}
          onRetry={() => void run()} onEditAmount={() => { resetResult(); amountField.current?.focus(); }}
          onReset={() => { resetResult(); setMint(""); mintField.current?.focus(); }} />
      )}
      {!report && !checking && (
        <div className="flex flex-wrap justify-between gap-2 border-t border-ink/[0.08] px-1 pt-4 text-xs text-ink-muted">
          <span>A check uses current data. It cannot tell you what a token will do next.</span>
          <Link href="/discover" className="font-semibold text-gold-dark underline-offset-4 hover:underline">Explore Solana tokens</Link>
        </div>
      )}
    </div>
  );
}
