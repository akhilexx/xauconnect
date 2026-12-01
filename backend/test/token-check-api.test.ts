import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import { SOLANA_NATIVE_MINT, SOLANA_USDC_MINT } from "@xauconnect/utils";

const target = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const pool = "DvDDoFZiC5RqhuVcPgJsj865ykaNW4hhhhb62gPjRTwU";
const tokenProgram = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const SPL_MINT_BYTES = 82;

test("serves a guest report, verifies the mint, quotes exact base units, and preserves upstream failures", async (t) => {
  process.env.TOKEN_CHECK_ENABLED = "1";
  process.env.TOKEN_CHECK_COINGECKO_PLAN = "pro";
  process.env.TOKEN_CHECK_COINGECKO_KEY = "fixture-only";
  process.env.JUPITER_API_KEY = "fixture-only";
  process.env.RPC_SOLANA = "https://solana.example.test";
  delete process.env.REDIS_URL;
  const actualFetch = globalThis.fetch;
  const orders: Array<[string | null, string | null, string | null]> = [];
  t.mock.method(globalThis, "fetch", async (uri: string, init?: RequestInit) => {
    const url = new URL(uri);
    if (url.hostname === "solana.example.test") {
      const { params } = JSON.parse(String(init?.body));
      assert.equal(params[1].commitment, "confirmed");
      const data = Buffer.alloc(SPL_MINT_BYTES);
      data[44] = 5;
      data[45] = 1;
      const value = params[0] === target
        ? { owner: tokenProgram, executable: false, data: [data.toString("base64"), "base64"] } : null;
      return Response.json({ result: { value } });
    }
    if (url.hostname === "api.jup.ag") {
      assert(!url.searchParams.has("taker"));
      const input = url.searchParams.get("inputMint");
      const output = url.searchParams.get("outputMint");
      const amount = url.searchParams.get("amount");
      orders.push([input, output, amount]);
      if (amount === "90000000") return Response.json({ outAmount: "0" });
      return Response.json({
        inputMint: input, outputMint: output, inAmount: amount, outAmount: input === target ? "24000000" : "7512345",
        routePlan: [{ swapInfo: {} }], swapMode: "ExactIn",
      });
    }
    assert.equal(url.hostname, "pro-api.coingecko.com");
    assert.equal(new Headers(init?.headers).get("x-cg-pro-api-key"), "fixture-only");
    if (url.pathname.endsWith("/pools")) return Response.json({ data: [{
      attributes: { address: pool, reserve_in_usd: "10000" },
      relationships: { base_token: { data: { id: `solana_${target}` } }, quote_token: { data: { id: `solana_${SOLANA_USDC_MINT}` } } },
    }] });
    if (url.pathname.endsWith("/info")) return Response.json({ data: { attributes: { address: target, name: "Fixture", symbol: "QA" } } });
    if (url.pathname.endsWith("/price")) return Response.json({ "usd-coin": { usd: 1, last_updated_at: Math.floor(Date.now() / 1000) } });
    if (url.pathname.endsWith("/trades")) return Response.json({ data: [] });
    if (url.pathname.endsWith("/top_holders")) return new Response(null, { status: 429, headers: { "Retry-After": "2" } });
    throw new Error("Unexpected upstream");
  });
  const { tokenCheckRouter } = await import("../src/routes/token-check.js");
  const { errorHandler } = await import("../src/middleware/error.js");
  const app = express().use(express.json()).use("/token-check", tokenCheckRouter).use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  assert(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}/token-check/solana`;
  const report = (mint: string, amountUsdc: string) => actualFetch(`${base}/report`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mint, amountUsdc }),
  });
  const result = await report(target, "025.000001");
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "no-store");
  const body = await result.json();
  assert.equal(body.decision, "review");
  assert.equal(body.input.amountUsdc, "25.000001");
  assert.equal(body.evidence.mint.value.decimals, 5);
  assert.equal(body.evidence.holders.reason, "rate_limited");
  assert.deepEqual(orders, [[SOLANA_USDC_MINT, target, "25000001"], [target, SOLANA_USDC_MINT, "7512345"]]);
  const noRoute = await (await report(target, "90")).json();
  assert.equal(noRoute.decision, "limited");
  assert.equal(noRoute.evidence.buy.reason, "no_route");
  const large = await (await report(target, "100")).json();
  assert.equal(large.decision, "pause");
  assert.equal(large.reasons[0], "LARGE_ORDER");
  assert.equal((await report(SOLANA_USDC_MINT, "25")).status, 400);
  assert.equal((await report(SOLANA_NATIVE_MINT, "25")).status, 404);
  const mintData = await (await actualFetch(`${base}/mints/${target}`)).json();
  assert.equal(mintData.decimals, 5);
});
