// Isolated UI fixtures. Never use these reports for hackathon media.
const assert = require("node:assert/strict");
const { chromium, webkit, devices } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const base = process.env.TOKEN_CHECK_WEB_URL || "http://localhost:3000";
const mint = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const pool = "DvDDoFZiC5RqhuVcPgJsj865ykaNW4hhhhb62gPjRTwU";
const verified = { mint, program: "spl-token", decimals: 5, mintAuthority: false, freezeAuthority: false };
const checkParams = new URLSearchParams({ mint, amount: "25.000001" });
const swapParams = new URLSearchParams({ chainKey: "solana", tokenIn: usdc, tokenOut: mint, amount: "25.000001", source: "token-check" });

function fixture(input, state, now = Date.now()) {
  const fresh = (value, source = "coingecko") => ({ status: "fresh", source, value, fetchedAt: now });
  return {
    rulesVersion: "v1", generatedAt: now, input, decision: state,
    reasons: state === "pause" ? ["LARGE_ORDER"] : [],
    handoffExpiresAt: state === "review" ? now + (input.amountUsdc === "50" ? 2_000 : 30_000) : null,
    sizing: { amountUsd: Number(input.amountUsdc), poolSharePercent: 100 * Number(input.amountUsdc) / 10_000 },
    evidence: {
      mint: fresh(verified, "solana-rpc"),
      identity: fresh({ name: "Browser QA fixture", symbol: "QA" }),
      pool: fresh({ address: pool, otherMint: usdc, pair: "USDC", reserveUsd: 10000, createdAt: now - 140_000_000 }),
      holders: { status: "unavailable", source: "coingecko", reason: "not_supported" },
      trades: fresh({ windowMinutes: 15, count: 1, buyCount: 1, sellCount: 0, sellVolumePercent: null, capped: false }),
      usdc: fresh({ priceUsd: 1 }),
      buy: fresh({ inAmount: "25000001", outAmount: "87501" }, "jupiter"),
      sell: fresh({ inAmount: "87501", outAmount: "24500000" }, "jupiter"),
    },
  };
}

async function run(browser, mobile) {
  const context = await browser.newContext(mobile ? devices["iPhone 13"] : { viewport: { width: 1360, height: 950 } });
  if (!mobile) await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage();
  const checks = [];
  const quotes = [];
  let rejectMint = false;
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/token-check/solana/report") {
      const input = req.postDataJSON();
      checks.push(input);
      return route.fulfill({ json: fixture(input, Number(input.amountUsdc) >= 100 ? "pause" : "review") });
    }
    if (path.startsWith("/api/token-check/solana/mints/")) return route.fulfill(rejectMint ? { status: 503, json: {} } : { json: verified });
    if (path === "/api/swap/settings") return route.fulfill({ json: { defaultSlippageBps: 50 } });
    if (path === "/api/swap/quote") {
      const request = req.postDataJSON();
      quotes.push(request);
      const best = { dexId: "jupiter-solana", dexName: "Jupiter", protocol: "meta", amountOut: "12500", amountOutAfterFee: "12500", protocolFee: "0", priceImpactBps: 0, path: [], simulated: false, executable: true };
      return route.fulfill({ json: { request, best, quotes: [best], protocolFeeBps: 0, minAmountOut: "12438", quotedAt: Date.now() } });
    }
    if (path === "/api/swap/build" || path === "/api/swap/solana/submit") throw new Error("Handoff tried to execute");
    return route.fulfill({ status: 404, json: {} });
  });

  if (mobile) {
    await page.goto(`${base}/discover`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("link", { name: "Token Check" }).click();
  } else {
    await page.goto(`${base}/discover`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.getByRole("link", { name: "Check before you swap" }).click();
  }
  await page.waitForURL(/\/check$/, { timeout: 60_000 });
  await page.getByRole("heading", { name: "Check before you swap" }).waitFor();
  if (process.env.TOKEN_CHECK_QA_IMAGE) {
    await page.screenshot({ path: `${process.env.TOKEN_CHECK_QA_IMAGE}-${mobile ? "mobile" : "desktop"}.png` });
  }
  await page.getByRole("button", { name: "Check this token" }).click();
  await page.getByRole("alert").getByText("Enter a Solana token address.").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), "check-mint");
  await page.getByLabel("Solana token address").fill(mint);
  await page.getByLabel("Amount to spend").fill("100");
  await page.getByRole("button", { name: "Check this token" }).click();
  await page.getByRole("heading", { name: "Pause and review" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Review in Swap" }).count(), 0);
  await page.getByText("Insufficient sample").waitFor();
  await page.getByText("Sources and details", { exact: true }).nth(1).click();
  await page.getByRole("link", { name: "Open reference pool" }).waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.getByRole("button", { name: "Change amount" }).click();
  assert.equal(await page.evaluate(() => document.activeElement?.id), "check-amount");
  await page.getByLabel("Amount to spend").fill("25.000001");
  await page.getByRole("button", { name: "Check this token" }).click();
  await page.getByRole("heading", { name: "Review a fresh swap quote" }).waitFor();
  assert.deepEqual(checks.at(-1), { mint, amountUsdc: "25.000001" });
  if (!mobile) {
    await page.getByRole("button", { name: "Copy check link" }).click();
    await page.getByRole("status").getByText("Check link copied.").waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `${base}/check?${checkParams}`);
  }
  await page.getByRole("link", { name: "Review in Swap" }).click();
  await page.getByText("Pair and amount from Token Check. Swap gets a fresh quote.").waitFor({ timeout: 60_000 });
  await page.getByText("0.125", { exact: true }).first().waitFor();
  assert(quotes.some((q) => q.chainKey === "solana" && q.tokenIn === usdc && q.tokenOut === mint && q.amountIn === "25000001"));
  await page.goBack();
  await page.getByLabel("Solana token address").waitFor();
  assert.equal(await page.getByLabel("Amount to spend").inputValue(), "25.000001");
  await page.goto(`${base}/check?${checkParams}`);
  assert.equal(await page.getByLabel("Solana token address").inputValue(), mint);
  await page.getByLabel("Amount to spend").fill("50");
  await page.getByRole("button", { name: "Check this token" }).click();
  await page.getByRole("heading", { name: "Refresh your quote preview" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Review in Swap" }).count(), 0);
  rejectMint = true;
  await page.goto(`${base}/swap?${swapParams}`);
  await page.getByRole("link", { name: "Return to Token Check" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Return to Token Check" }).getAttribute("href"), `/check?${checkParams}`);
  await context.close();
  console.log(`${mobile ? "Mobile WebKit" : "Desktop Chromium"}: navigation, form, evidence, handoff, and expiry passed`);
}

(async () => {
  const launch = process.env.TOKEN_CHECK_CHROMIUM ? { executablePath: process.env.TOKEN_CHECK_CHROMIUM } : {};
  const browserStarts = await Promise.allSettled([chromium.launch(launch), webkit.launch()]);
  try {
    const browsers = browserStarts.map((result) => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    });
    await Promise.all([run(browsers[0], false), run(browsers[1], true)]);
  } finally {
    await Promise.all(browserStarts.map((result) => result.status === "fulfilled" && result.value.close()));
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
