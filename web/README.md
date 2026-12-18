# TeamSeal web — DoraHacks Terminal 3 Build+Scale

Run from `/home/ubuntu/teamseal-t3/web` with Node 22.12+ (22.x) or 24+:

```sh
npm ci
npm run dev
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

Deploy `dist/` to a GitHub Pages HTTPS project site. `npm run build` uses `--base ./` so JS and WASM load under the repo subpath; fragment routes do not require server rewrites. Vite replaces `VITE_*` at build time; copy `.env.example` to `.env.local` only if configuring public values. Do not put credentials, hashing keys or raw logs into frontend files or environment variables. Run `npm run build` without fixture overrides after Playwright for the normal artifact.

## Live testnet onboarding

- Default target: `z:dc439d3565dbc4d830f224afd9886d20688493f0:teamseal`, version `0.1.0` (registration `1303`). Override the qualified ID and exact stable version with `VITE_TEAMSEAL_CONTRACT_ID` / `VITE_TEAMSEAL_CONTRACT_VERSION`. Neither can switch the network to mainnet. Claim test credits through the linked Terminal 3 developer kit first.
- Open on HTTPS in a current browser with an injected EIP-1193 provider (e.g. MetaMask desktop extension or wallet in-app browser). The exact SDK 5.47.1 and its WASM wrapper load only after wallet access. The SDK authenticates using a signed challenge and a verified operator manifest, then the authenticated session calls `seal-profile`. Only a redacted DID and an exact `sealed: true` confirmation appear in the UI. Account/chain changes invalidate the in-memory session. Contact is sent to the testnet contract, not persisted by the app, replayed to social, or added to traction. Use a test contact you control.
- **Release gate:** GitHub Pages serving the bundle is not enough. A Chromium probe under `/teamseal-t3/` loaded the bundle but was blocked by CORS at `/api/trust-manifest`; the test endpoint also omitted `Access-Control-Allow-Origin` for the two sampled `github.io` origins. Terminal 3 must allow the actual site origin for the signed manifest and testnet transport (including preflights); confirm with a registered participant wallet and fictional contact before inviting participants. The UI fails closed and links to the CLI when blocked. It does not disable TLS/attestation or relay wallet data via a third party. For the CLI see `../packages/sdk-client/README.md`; use the member's own local credentials and private profile file with `live reseal`. Do not paste keys in the browser.
- Playwright verifies the missing-wallet fallback, actual lazy SDK/WASM load and safe failure, and a fixture wallet/SDK success path. A fixture seal is not a public testnet receipt. QA never calls this SDK or shares the wallet session. The SDK's Node-only `fs/promises` WASM loader branch is externalized by Vite; the browser uses the emitted WASM file. The SDK download is large but absent from initial load. `npm audit --omit=dev` flags the transitive Node `ws` dependency via `ethers`; audit reported no fix at verification time. Review before release, particularly if reusing this dependency tree server-side.

## Workbench and metrics

- Seal, Batch Match-Check and grant controls are QA-only. Use `did:example:builder` and up to 20 candidate lines such as `did:example:peer`. Three demo credits per distinct sealed QA DID; only completed checks cost one credit each. Blank lines, duplicates within a batch, self-checks, invalid input and rows over the remaining balance are not billed. Ranked scores are deterministic fixtures, not compatibility or identity verification. State resets on reload. The QA unique count is distinct SHA-256 fingerprints of sealed example DIDs; fingerprints are neither rendered nor sent.
- The browser simulates a least-privilege grant (`check-match` only, no profile paths or egress hosts). First seal opens a QA grant for that profile. Revoking immediately gates batch and instant checks for that profile. Resealing increments its revision without restoring the grant or refilling credits; re-enabling a revoked QA grant requires a separate action.
- Live counts stay unavailable until a source is configured and validated. Live unique DIDs count distinct HMACs among successful live checks from the SDK, not QA seals. A live snapshot displays the producer’s UTC timestamp, not the browser clock. Credits are exact SDK base units; if coverage is incomplete or no credit total is reported, no total is displayed. An empty snapshot is not simulated production traffic.

## Handoff to Tohru

- Frontend owns only `web/`; Rust/WASM stays in `contracts/` and the Node SDK stays in `packages/sdk-client/`. Do not bundle Node filesystem/crypto code or Terminal 3 signer material in the browser.
- The read-only frontend seam is `VITE_TRACTION_URL`. Serve a public JSON object over a same-origin route/file or HTTPS with suitable CORS. Use only `await metrics.report('live')` from the trusted deployment, with `snapshotUtc: new Date().toISOString()` set by the snapshot producer at capture. Publish exactly `mode`, `snapshotUtc`, `hashedUniqueDids`, `totalChecks`, `creditsConsumedBaseUnits`, and `checksWithKnownCredits`. No raw or hashed DIDs go into the response. Don’t publish test, QA or simulation logs labeled live. `src/traction.ts` enforces the frontend contract. Refresh live reads the configured source again; it does not run a check.
- The write seam is isolated in `src/qa.ts`. A production workbench needs a separate authenticated bridge for Seal Profile and Match-Check: wire the authenticated DID, confirmed operation result, and actual credit balance before enabling live mutations. Changing the dashboard source does not change the workbench mode.
- Tohru's contract boundary: `seal_profile({ role, skills, timezone_minutes, languages, contact })`; `check_match({ peer_did })` returns `score` and `matched`, not contact data. `mutual_reveal({ peer_did, consent })` is outside this frontend MVP. If added later, use a direct authenticated user action and require mutual consent before returning contact. Never pass private contact data to the public card or metrics pipeline. Keep `@terminal3/t3n-sdk` and agent credentials server-side. Live credits must come from verified Terminal 3 billing, not `fundAgent` amounts.

## Public cards

Generate a T3-Verified Builder QA preview, copy its permalink, or download a 1200×630 PNG to attach manually. The visible and image labels explicitly say the card is not verified. The card fragment contains the entered public fields and a random code independent of any DID. The card CTA and X/Telegram composers target `#check=<public-code>`; only that code is shared in the instant link. Opening it does not incur any credit charge or start a check; seal a local QA profile and explicitly run the simulated check. Nothing is posted automatically. Public recipients need HTTPS; `VITE_PUBLIC_WEB_URL` can point to the canonical app path. Social crawlers may not render a fragment-specific link preview, so attach the PNG for a consistent visual.

## Jury export

Live and QA downloads separately identify their modes and use the `teamseal.jury-proof.v1` schema. Each contains the UTC capture time from its snapshot and the UTC export time. The live button is enabled only after a valid live response; refreshing clears the stored snapshot immediately, so failed refreshes cannot export stale evidence. The QA download says `demo-not-grant-traction` and uses demo credits. A live file is an unsigned copy of validated public aggregates from the configured source, not a proof of data provenance or billing on its own.

### Wallet onboarding on Cloudflare Pages

Use a Git-connected Pages project with root directory `web`, build command
`npm ci && npm run build`, and output directory `dist`. Set the build variable
`VITE_TEAMSEAL_TESTNET_SAME_ORIGIN=true`. The Pages Function forwards only the
Terminal 3 testnet manifest, status, and session RPC routes. The browser still
verifies the Terminal 3 trust manifest and signs with the visitor's wallet.
Keep this variable unset on static GitHub Pages.
