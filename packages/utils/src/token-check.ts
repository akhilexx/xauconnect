import { z } from "zod";

/** Solana mainnet USDC; the only funding asset for Token Check v1. */
export const SOLANA_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const DEFAULT_TOKEN_CHECK_AMOUNT = "25";
export const TOKEN_CHECK_RULES_VERSION = "v1";

export const TokenCheckAddressSchema = z.string().trim().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, {
  message: "Enter a Solana token address.",
});

export const TokenCheckAmountSchema = z.string().trim()
  .regex(/^\d{1,5}(?:\.\d{1,6})?$/, "Enter a USDC amount with up to six decimal places.")
  .refine((amount) => Number(amount) >= 1 && Number(amount) <= 10_000, "Enter 1 to 10,000 USDC.")
  .transform((amount) => {
    const [whole, fraction] = amount.split(".");
    const significant = fraction?.replace(/0+$/, "");
    return significant ? `${BigInt(whole!)}.${significant}` : String(BigInt(whole!));
  });

export const TokenCheckRequestSchema = z.object({
  mint: TokenCheckAddressSchema.refine((mint) => mint !== SOLANA_USDC_MINT, "Choose a token other than USDC."),
  amountUsdc: TokenCheckAmountSchema,
}).strict();

export type TokenCheckRequest = z.input<typeof TokenCheckRequestSchema>;
export type TokenCheckDecision = "pause" | "limited" | "review";
export type TokenCheckSource = "coingecko" | "solana-rpc" | "jupiter";
export type TokenCheckMissing =
  | "not_indexed" | "not_configured" | "not_supported" | "no_route"
  | "rate_limited" | "timeout" | "unavailable";

export type TokenCheckEvidence<T> =
  | { status: "fresh" | "stale"; source: TokenCheckSource; fetchedAt: number; sourceUpdatedAt?: number; value: T }
  | { status: "unavailable"; source: TokenCheckSource; reason: TokenCheckMissing };

export type TokenCheckMint = {
  mint: string;
  decimals: number;
  program: "spl-token" | "token-2022";
  mintAuthority: boolean;
  freezeAuthority: boolean;
};

export type TokenCheckIdentity = {
  name?: string;
  symbol?: string;
  mintAuthority?: boolean;
  freezeAuthority?: boolean;
  honeypot?: boolean;
};

export type TokenCheckPool = {
  address: string;
  otherMint: string;
  pair: "SOL" | "USDC";
  venue?: string;
  reserveUsd: number;
  createdAt?: number;
};

export type TokenCheckHolders = {
  topTenPercent?: number;
  ranked: { address: string; rank: number; sharePercent: number }[];
};

export type TokenCheckTrades = {
  windowMinutes: 15;
  count: number;
  buyCount: number;
  sellCount: number;
  sellVolumePercent: number | null;
  capped: boolean;
};

export type TokenCheckQuote = {
  inAmount: string;
  outAmount: string;
  expiresAt?: number;
};

export type TokenCheckReason =
  | "MINT_AUTHORITY" | "FREEZE_AUTHORITY" | "SELL_RESTRICTION"
  | "THIN_POOL" | "LARGE_ORDER" | "TOKEN_2022"
  | "POOL_MISSING" | "USDC_PRICE_MISSING" | "BUY_MISSING" | "SELL_MISSING"
  | "YOUNG_POOL" | "HOLDER_CONCENTRATION" | "SELL_PRESSURE";

export type TokenCheckReport = {
  rulesVersion: typeof TOKEN_CHECK_RULES_VERSION;
  input: z.output<typeof TokenCheckRequestSchema>;
  generatedAt: number;
  decision: TokenCheckDecision;
  reasons: TokenCheckReason[];
  handoffExpiresAt: number | null;
  sizing: { amountUsd: number; poolSharePercent: number } | null;
  evidence: {
    mint: TokenCheckEvidence<TokenCheckMint>;
    identity: TokenCheckEvidence<TokenCheckIdentity>;
    pool: TokenCheckEvidence<TokenCheckPool>;
    holders: TokenCheckEvidence<TokenCheckHolders>;
    trades: TokenCheckEvidence<TokenCheckTrades>;
    usdc: TokenCheckEvidence<{ priceUsd: number }>;
    buy: TokenCheckEvidence<TokenCheckQuote>;
    sell: TokenCheckEvidence<TokenCheckQuote>;
  };
};
