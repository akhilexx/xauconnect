import assert from "node:assert/strict";
import { test } from "node:test";
import { SOLANA_USDC_MINT } from "@xauconnect/utils";
import { validateOutputInputRatio } from "../src/services/routing/quote-sanity.js";

test("a large number of low-priced Solana units requires live USD checks instead of a rejection", () => {
  const quote = {
    fromChainKey: "solana", toChainKey: "solana", tokenIn: SOLANA_USDC_MINT,
    tokenOut: "8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump",
    amountIn: "25000000", amountOut: "8072149168",
  };
  assert.deepEqual(validateOutputInputRatio(quote, 6, 6), { ok: true, requiresUsd: true });
  assert.equal(validateOutputInputRatio({ ...quote, amountOut: "0" }, 6, 6).ok, false);
  assert.equal(validateOutputInputRatio({ ...quote, fromChainKey: "base", toChainKey: "base" }, 6, 6).ok, false);
});
