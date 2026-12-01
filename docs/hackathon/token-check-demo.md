# Token Check: live release and demo

Capture the real deployed feature. Test data is for QA and cannot be used in submission screenshots or in the video.

## Live release checklist

1. Set `TOKEN_CHECK_ENABLED=1` and add the correct CoinGecko and Jupiter keys to the deployment's existing server secret store. Use the [Analyst access form](https://tally.so/r/4arjxO) if needed. No CoinGecko secret belongs in a `NEXT_PUBLIC_*` variable or in a repository.
2. Test the provider responses locally first. Confirm that the public API has verified Solana mint data, fresh attributed CoinGecko pool and USDC signals, and both Jupiter quotes. Select one independent long-tail mint that genuinely produces a reason to pause and one that reaches Swap. Check a backup for each. Do not promise the same outcome on a different day.
3. Deploy using the repository's existing web and API procedure. Check `https://xauconnect.com/check` from a signed-out session. Validate the mobile layout, working links and a fresh Swap quote for the exact pair and amount. Review existing navigation and Swap. Roll back the web build or turn off `TOKEN_CHECK_ENABLED` if the feature fails after release.
4. Tag the tested release, add the GitHub comparison from the baseline, and keep three real screenshots: mobile entry, attributed live pause result, and the Swap handoff. Add them to the README. Leave the public link online through judging.

## Run of show

| Time | Picture | Voiceover |
| --- | --- | --- |
| 0:00 | Literal Solana address and USDC amount field; clean title appears once. | Someone sends you a Solana token address. Before spending 25 USDC, how do you know whether the pool can handle it or whether you can quote a way back out? |
| 0:12 | Real mobile flow: paste the mint, choose the amount, run the check. | Paste the address, enter what you might spend, and check it. You don't need a wallet to see the result. |
| 0:30 | Hold on the actual decision and strongest reason. Open the corresponding source. | [Write the main finding from the captured result.] CoinGecko supplies the market data and the report shows its source. Solana confirms the mint and whether an authority can create more tokens or freeze token accounts. |
| 1:15 | Change the amount and hold on the updated pool comparison. | The pool data gives the amount some context. [Describe the actual change and whether another warning still applies.] |
| 1:42 | Load the review case, reveal previews, then open Swap and hold on the fresh quote. | These buy and sell-back estimates are separate quotes from markets right now. They can change. If you continue, XAUConnect carries over the exact token and amount and gets a fresh quote for you to review. |
| 2:22 | Brief recap and final card with the product URL and GitHub. | CoinGecko supplies the market evidence. Solana verifies the mint. XAUConnect brings them together before you decide whether to swap. Try it at xauconnect.com/check. |

Draft a 280–320 word read including the actual observations; keep spoken values consistent with the capture. Record founder or teammate narration in English, or use a licensed stock voice if nobody can record by Dec 12 at 6 p.m. IST. Capture in a clean browser and hide notifications and wallet details. Keep the full mint and source text available, then use subtle zooms to highlight individual values without obscuring credit.

Use clean cuts for clicks and six-to-ten-frame transitions at major scene boundaries. Hold key results long enough to read on a phone. Keep the background quiet, target −16 LUFS integrated and ≤−1 dBTP, and correct the English SRT file manually. Render a fast-start 1440p, 30 fps H.264/AAC MP4. Aim for **2:42** and verify the export is no more than **3:00**. Watch the delivered file on desktop and phone.

For a reproducible final pass, compose the six scenes into `01-hook.mp4`, `02-entry.mp4`, `03-result.mp4`, `04-amount.mp4`, `05-handoff.mp4`, and `06-close.mp4`. Include the readable holds in the composed scenes and place the aligned voice track in `narration.wav`. Run `bash scripts/render-token-check-demo.sh .local/hackathon-video .local/hackathon-video/token-check-final.mp4` to assemble the eight-frame dissolves and normalized narration.

## YouTube release

- Title: **XAUConnect Token Check | CoinGecko Long Tail Hackathon**.
- Thumbnail: 1280×720, with “Check Before You Swap,” the XAUConnect mark, and one readable screen.
- Description: Start with the pitch. Link to `https://xauconnect.com/check`, the [public GitHub repository](https://github.com/akhilexx/xauconnect), and [CoinGecko API](https://www.coingecko.com/en/api). Add chapters at the final scene boundaries.
- Upload to the owner's selected channel as **Unlisted**, add the thumbnail and upload prepared English captions. Target Dec 14, 6 p.m. IST. Wait for HD processing. Test the exact share URL signed out on mobile and desktop.
- Put the verified URL and three screenshots in the README; paste the same video URL in the [Consumer Apps listing](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/). The internal submission target is Dec 15, 6 p.m. IST; the official close is Dec 15 at 23:59:59 UTC.
