# TeamSeal | Demo voiceover

DoraHacks Terminal 3 Build+Scale Agent Micro Grant

For Fafnir (edit) and Ilulu (animation). Read only the blockquotes. Keep `LIVE TESTNET` on the redacted deployment receipt (`demo/testnet-receipt.txt`) and `QA DEMO` on simulated interactions. Don't reuse the QA seal animation as live evidence. Say the letters in `QA`, `UTC`, and `CI`. Leave the social handles and full repo URL on screen rather than reading them aloud. Note: the recorded audio track (`voiceover.mp3`) matches the blockquotes verbatim; companion evidence files `demo/testnet-receipt.txt` (redacted testnet receipt, fictional QA profile, not production adoption) and `demo/test-summary.txt` (62 local test summary) accompany this script.

## 01 | 00:00–00:27 | Seal a profile on testnet

> Finding a teammate at a hackathon shouldn't mean handing an agent your contact info. With TeamSeal, builders seal a profile and let an agent check for fit. On the Terminal Three testnet, our Rust contract runs as WebAssembly. Version zero point one point zero is registered under contract I D thirteen oh three. Only that contract can read or write the private key-value map. The live profile seal succeeded.

Fafnir: Start on the match screen, then cut to the redacted live testnet receipt from `demo/testnet-receipt.txt` (`teamseal.wasm v0.1.0`, `contract_id: 1303`, redacted `did:t3n:dc43...93f0`, `privateMapAcl: only[1303]`, `sealed: true`, fictional QA input). Ilulu: Highlight the single allowed contract on the Private KV Map ACL.

## 02 | 00:27–00:47 | Batch Agent Match-Check

> In the Q A workbench, you can check one to twenty candidates in a single batch. You get match results without exposing personal information in the response. The check fails closed: if the agent doesn't have permission, it can't return a match. You can see that boundary in the mandate panel.

Fafnir: Show a short batch with fictional candidates. Ilulu: Show the `1–20 candidates` limit and animate results, followed by a blocked check rather than a fabricated score.

## 03 | 00:47–01:08 | Mandate and revoke

> The mandate grants exactly one action: check match. There are zero profile paths and zero outbound hosts in that grant. The agent can ask whether two builders are a fit, but it can't open their profiles or reveal contact details. Revoke the mandate and the next check is blocked.

Fafnir: Capture the panel before and after clicking Revoke. Ilulu: Spotlight `check-match only`, `0 profile paths`, and `0 egress hosts`, then show the blocked state. Keep `QA DEMO` visible.

## 04 | 01:08–01:27 | Share the builder card

> Builders can share a T Three Verified Builder preview on X or Telegram. The deep link carries a public code, not personal information. Opening it doesn't run a match check. The card is labeled as a Q A preview; it isn't an official Terminal Three attestation.

Fafnir: Show the preview label and X and Telegram share controls, not a published post. Distinguish the instant QA check deep link (`#check=<public-code>`, code-only, no PII) from the public card preview permalink (which carries the entered public team/role/skills fields). Ilulu: Highlight the code-only link and display X `@terminal3io` and Telegram `@terminal3developer`.

## 05 | 01:27–01:53 | Export proof for the jury

> Judges can export a proof file in one click. It's timestamped in U T C, and live testnet evidence is exported separately from Q A results. Sixty-two automated tests passed locally, and all three GitHub C I checks are green. The source is public on GitHub, so you can inspect how the demo handles data and permissions.

Fafnir: Show the separate Live and QA export controls (with Live explicitly shown as `LIVE UNAVAILABLE` in the local web recording since no public live snapshot endpoint is deployed yet) and their UTC timestamps, then end on `62 local tests passed` (verifiable in `demo/test-summary.txt`), `GitHub CI 3/3`, and `https://github.com/iksanpolo/teamseal-t3`. Ilulu: Use distinct Live and QA labels throughout without filling Live with QA data.
