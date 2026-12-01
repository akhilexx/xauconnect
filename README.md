# XAUConnect Gold Curve

A live launchpad for [Meteora](https://docs.meteora.ag/developer-guides/dbc) Dynamic Bonding Curve pools.

Open [xauconnect.com](https://xauconnect.com), pick one of six shared mainnet recipes, name the token, and sign once. The mint and the pool appear together. People can buy immediately. At exactly 10 SOL or 750 USDC the pool graduates into a locked DAMM v2 market.

Pitch deck: [xauconnect.com/pitch/xauconnect-gold-curve.pdf](https://xauconnect.com/pitch/xauconnect-gold-curve.pdf)

## CoinGecko Long Tail submission: XAUConnect Token Check

Before spending USDC on an unfamiliar Solana token, check the pool, token permissions, and a sell-back quote for your exact amount. No wallet is needed to run the check. A current preview can carry the checked pair and amount into XAUConnect Swap for a fresh quote.

**Live app:** [xauconnect.com/check](https://xauconnect.com/check) · **Demo:** [Watch the 2:12 walkthrough on YouTube](https://www.youtube.com/watch?v=xPGneGmvqrQ) · **Try locally:** [localhost:3000/check](http://localhost:3000/check)

The [release and video checklist](docs/hackathon/token-check-demo.md) documents the deployment and demo workflow. The demo's [timed English captions](docs/hackathon/token-check-en.srt) are also available here.

<details>
<summary>See three screenshots from the live app</summary>

1. [Mobile entry and amount selection](docs/hackathon/screenshots/01-mobile-check.png)
2. [Pause result with CoinGecko pool evidence](docs/hackathon/screenshots/02-live-pause.png)
3. [Exact 25 USDC handoff and fresh Swap quote](docs/hackathon/screenshots/03-swap-handoff.png)

</details>

### Run Token Check

Use Node.js 20+ and pnpm 10. From the repo root:

```sh
pnpm install --frozen-lockfile
pnpm db:generate
mkdir -p .local
umask 077
touch .local/token-check.env
```

Put these settings in the ignored `.local/token-check.env` file and fill in **your own** provider keys. No wallet key, database, or Redis is required for the guest check.

```dotenv
TOKEN_CHECK_ENABLED=1
TOKEN_CHECK_COINGECKO_PLAN=demo
TOKEN_CHECK_COINGECKO_KEY=
JUPITER_API_KEY=
# Optional: RPC_SOLANA=your configured mainnet RPC URL
```

Use `pro` with an Analyst key. Demo mode uses the same market and trading endpoints where available and does not request the Analyst-only ranked holder list. Compare to [the environment example](.env.example). Start the backend and web app in separate terminals:

```sh
DOTENV_CONFIG_PATH="$PWD/.local/token-check.env" pnpm --filter @xauconnect/backend dev
pnpm --filter @xauconnect/web dev
```

Open `/check` and select a real example: [SOL](http://localhost:3000/check?mint=So11111111111111111111111111111111111111112&amount=25) or [WOJAK](http://localhost:3000/check?mint=8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump&amount=25). Run the check, open a source, then change the amount and check again. Live data and available routes can change. Use **Review in Swap** when offered to verify the amount and pair; a transaction does not have to be signed. To run the report tests:

```sh
pnpm --filter @xauconnect/backend exec tsx --test test/token-check*.test.ts
```

### How CoinGecko API is used

CoinGecko’s Solana top pools and the USDC reference price determine whether the requested order is large compared with pool liquidity, and whether the deepest eligible pool is below the liquidity threshold. Token info and holder distribution explain concentration and cover optional provider security findings. Recent trades show the buy and sell breakdown for the selected pool, including sample gaps. The result credits CoinGecko next to its evidence. Jupiter supplies the separate indicative buy and sell-back quotes.

### How Solana is used

Token Check reads the mint on Solana mainnet at confirmed commitment, decodes its SPL program, reads mint and freeze permissions, and uses the actual decimals when formatting quote amounts. The handoff re-verifies the mint before the existing XAUConnect Swap flow requests a fresh Solana quote.

### Built for the hackathon from Dec 1, 2026

The [pre-event baseline](https://github.com/akhilexx/xauconnect/tree/e177c725859dbf4fdb80418e0db99d4eea2de5c0) already includes the XAUConnect shell and theme, discovery, token details, Gold Curve and wallet signing. The new work is `/check`, the direct CoinGecko report API, decision and coverage rules, two-way previews, sharing, and the exact mint and amount handoff to Swap. See the [baseline comparison](https://github.com/akhilexx/xauconnect/compare/e177c725859dbf4fdb80418e0db99d4eea2de5c0...codex/coingecko-token-check).

## The six recipes

These are partner configs. Every Gold Curve token reuses one of them. The rules are on the config account, not a promise in the interface.

| Recipe | Quote | Curve | Fee | Config |
| --- | --- | --- | --- | --- |
| Fair | SOL | 1 segment, liquidity spread evenly | Fixed 1% | `ExTrSGZBjzMrueBNHEALCCJmppB9zpoTSWJea4iR2gQu` |
| Fair | USDC | 1 segment, liquidity spread evenly | Fixed 1% | `Hrro7hmEAXyN9uGgMWwDwosJiuCjhXcVn6xGw5pChBn8` |
| Shield | SOL | 1 segment | 50% decaying to 1% over 10 minutes | `5Edj53kfFx2da3dJy9gcxKLZF6W45QYozog5S4hNfA25` |
| Shield | USDC | 1 segment | 50% decaying to 1% over 10 minutes | `4VyDGF5jS9JqUBQqbijzVDDrtq7T6dHMURNudmwzPKZB` |
| Distribute | SOL | 3 segments, liquidity weights 1, 4, 1 | Fixed 1% | `3sLsCEfr4aCdkczvqy3mM4nyWB4P3Ec6yd9rbQM2Xune` |
| Distribute | USDC | 3 segments, liquidity weights 1, 4, 1 | Fixed 1% | `DT4NYCPLJYjPN8TqHQZrHj1PovVa6xmzRKVKvruc5vWy` |

Shield uses an exponential fee scheduler: 5000 bps down to 100 bps, 10 periods of 60 seconds. The token page shows the countdown.

### Shared rules

- Supply is 1,000,000,000 tokens, 6 decimals.
- Metadata is immutable. There is no mint authority.
- Leftover supply is 1,000,000 whole tokens (0.1%), sent to the partner wallet.
- 20% of supply is placed for migration.
- Graduation is exactly 10 SOL or exactly 750 USDC.
- Migration is DAMM v2 only, using the 100 bps fee config `Hv8Lmzmnju6m7kcokVKvwqz7QPmdX9XfKjJsXz8RXcjp`.
- Migrated LP is 100% permanently locked, split 50% creator and 50% XAUConnect.
- The creator keeps 50% of bonding-phase trading fees and claims them from Profile. Claiming fees does not unlock the LP.
- Partner fee claimer: `ENobDuF4iGAmF1Y211aLj6gXCNpdHBfnNkUyLDdbUabb`
- DBC program: `dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN`

## A pool that is already live

We launched this one on mainnet, Fair curve, SOL quote.

| | |
| --- | --- |
| Name | XAU Gold Curve (XAUGC) |
| Mint | [`HXXMuNxDShXhK6QGd4CczTgSiXr1YqNbUdpg9rTbWj5r`](https://xauconnect.com/token/solana/HXXMuNxDShXhK6QGd4CczTgSiXr1YqNbUdpg9rTbWj5r) |
| Pool | `DvDDoFZiC5RqhuVcPgJsj865ykaNW4hhhhb62gPjRTwU` |
| Config | `ExTrSGZBjzMrueBNHEALCCJmppB9zpoTSWJea4iR2gQu` |
| Create tx | [`nKprP4Bi8CekQiLqpH1CaAVqxCCaiFL4bas6qhBsgYASvKYNCSdFET8B2XqCdQkQtXSDBHqstEfFgWuk6Q5MFoY`](https://solscan.io/tx/nKprP4Bi8CekQiLqpH1CaAVqxCCaiFL4bas6qhBsgYASvKYNCSdFET8B2XqCdQkQtXSDBHqstEfFgWuk6Q5MFoY) |

The token page shows the curve, the fee, the phase, progress toward 10 SOL, the creator fee share, and the locked LP terms.

While the pool is on the curve, buys and sells are built with the DBC program. After migration, quotes hand off to Jupiter and the DAMM v2 pool.

## Launch flow

1. **Network.** Meteora is selected.
2. **Token.** Name and symbol.
3. **Curve.** Fair, Shield, or Distribute, and SOL or USDC.
4. **Sign.** One transaction. The mint and the pool appear together.

The rest of the site is swap, liquidity, discover, and a wallet view across Ethereum, Solana, BNB Chain, Polygon, Arbitrum, Base, and Avalanche. Those are separate from the Gold Curve. The Solidity contracts in `packages/contracts` are the EVM swap and liquidity layer. They are not the Meteora launch path.

## Run it

Node 20 or newer, and pnpm 10 (`corepack enable`).

```bash
pnpm install
cp .env.example .env
pnpm db:generate
pnpm dev
```

Web is on port 3000. The API is on port 4000.

Gold Curve reads the six config addresses from the server environment (`DBC_CONFIG_*` in `.env.example`). Without those, the launch wizard cannot prepare a mainnet pool. Do not commit a filled `.env`.

```bash
pnpm contracts:test   # Hardhat suite for the EVM contracts
pnpm typecheck
```

## Layout

```
apps/web          Next.js site
apps/mobile       Expo app
backend           API, Gold Curve prepare/quote/swap, indexer
packages/contracts  EVM aggregator, fee collector, liquidity zap
packages/sdk      Typed API client and contract ABIs
packages/ui       Interface components
packages/utils    Chains, tokens, fee math
prisma            Database schema
```

## License

MIT
