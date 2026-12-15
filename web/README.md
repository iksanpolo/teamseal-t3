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

Deploy `dist/` to an HTTPS static host. Vite replaces `VITE_*` at build time; copy `.env.example` to `.env.local` only if configuring a source or canonical URL. Do not put credentials, hashing keys or raw logs into frontend files or environment variables. The included Playwright suite intentionally intercepts requests with fixtures; it does not exercise production, a live contract, or social account writes. Run `npm run build` without fixture overrides for the normal artifact.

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
