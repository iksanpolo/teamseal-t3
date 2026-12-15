# TeamSeal — DoraHacks Terminal 3 Build+Scale

TeamSeal matches hackathon participants in a Terminal 3 enclave. Participants seal their own role, skills, UTC offset, languages and contact. A separately funded agent can check compatibility on behalf of members who delegate `check-match`; it cannot seal or reveal. Mutual contact disclosure is a direct, authenticated member action and requires both members’ consent. Resealing invalidates both consents.

## Layout

- `contracts/teamseal/`: Rust contract, Terminal 3 WIT, native tests and compiled-component smoke test. See [contract interface and security model](contracts/teamseal/README.md).
- `packages/sdk-client/`: Node 22+ TypeScript CLI and SDK library; `client.ts` handles Terminal 3 and `metrics.ts` handles local traction. The npm lockfile pins `@terminal3/t3n-sdk` 5.47.1.
- `web/`: separate frontend workstream; root npm scripts do not build or deploy it.

## Prerequisites

- **Node.js** `>= 22.12.0` (or `>= 24.0.0`) and `npm`
- **Rust toolchain** via `rustup` + target `wasm32-wasip2` (`rustup target add wasm32-wasip2`)
- **`wasm-tools`** (for validating the compiled WASI Preview 2 component)
- **OpenSSL** (for generating a high-entropy 32-byte HMAC key locally)

## Local build and demo

```sh
npm ci
npm test
npm run build
rustup target add wasm32-wasip2
cargo test --locked --manifest-path contracts/teamseal/Cargo.toml
cargo build --locked --release --target wasm32-wasip2 --manifest-path contracts/teamseal/Cargo.toml
wasm-tools validate contracts/teamseal/target/wasm32-wasip2/release/teamseal.wasm
```

Example fictional profile (`profile.json`, never use real contacts in QA):

```json
{
  "role": "rust-wasm-builder",
  "skills": ["rust", "wasm", "typescript"],
  "timezone_minutes": 420,
  "languages": ["en", "id"],
  "contact": "qa-fictional@teamseal.example"
}
```

Expected offline CLI output (`snapshot-live` returns an empty live aggregate when only `simulation`/`qa` samples have run):

```json
{"mode":"live","snapshotUtc":"2026-12-15T00:00:00.000Z","hashedUniqueDids":0,"totalChecks":0,"creditsConsumedBaseUnits":null,"checksWithKnownCredits":0}
```

For an offline CLI demo, use an isolated data directory. Keep the same high-entropy HMAC key for reports across sessions; rotating the key without migrating logs changes the distinct-count semantics. Never commit the key or upload raw event files.

```sh
export TEAMSEAL_METRICS_DIR="$(mktemp -d)"
export TEAMSEAL_METRICS_KEY_HEX="$(openssl rand -hex 32)"
cli=packages/sdk-client/dist/src/cli.js
node "$cli" sample simulation
node "$cli" sample qa
node "$cli" metrics simulation
node "$cli" snapshot-live
```

`sample` is synthetic bookkeeping, not a contract invocation; it writes one fixture check with one fictional credit. Real local WASM behavior is exercised by `contracts/teamseal/tests/component-smoke.mjs`, with no Terminal 3 connection and no metrics writes.

## Live testnet setup (not deployed by this scaffold)

1. Authenticate a testnet tenant with Terminal 3 credits. Use the official [registration walkthrough](https://docs.terminal3.io/developers/adk/get-started/walkthrough/register-contract) with **both tails set to `teamseal`**, exact version `0.1.0`, and the built component above. Create the **private** map and restrict both readers and writers to the exact numeric registered contract ID. Verify policy before uploading any real contact.
2. Use the [organization walkthrough](https://docs.terminal3.io/developers/adk/get-started/create-organisation) to provision one organization-owned agent. Save its DID and one-time API key in a secret store. The developer must administer an organization that includes the agent before funding it from the developer's own balance.
3. Set `TEAMSEAL_CONTRACT_ID` to the canonical `z:<tenant hex>:teamseal` and `TEAMSEAL_CONTRACT_VERSION=0.1.0`. Set `T3N_API_KEY` locally to the signer for each **current** admin/member action; set `AGENT_API_KEY` locally for the separate agent `check` path. Do not paste either in chat, print them, or ship them in the web bundle.

```sh
# Org admin; check the ledger verification result before any retry.
# Each DID input file is owned by you, mode 0600, with one DID per line.
node "$cli" live fund 5 --dids-file /local/private/agent.did
# Each member signs their own actions. Seal explicitly opts them into tenant-wide matching.
node "$cli" live seal /local/private/profile.json
node "$cli" live grant --dids-file /local/private/agent.did
# Agent API key only; check input order is member DID, then peer DID.
TEAMSEAL_METRICS_DIR=/local/private/traction node "$cli" live check --metrics-mode live --dids-stdin < /local/private/check.dids
# Each member supplies the other's DID and their own signer.
node "$cli" live reveal true --dids-file /local/private/peer.did --output /local/private/reveal.json
```

Use a directory writable only by you for DID inputs and reveal outputs. `--dids-file` rejects symlinks, non-regular files, files owned by another user and files with group/other permissions (POSIX). `--output` creates a new mode-0600 file without printing the result and refuses to overwrite anything. On failure it can leave an empty or incomplete private file; inspect it before retrying. Without `--output`, a successful reveal may print contact data to stdout.

`live` means real SDK activity on **Terminal 3 testnet**, not production adoption. `checkLive` requires an explicit `{ mode: 'live' | 'qa' }`; the CLI requires `--metrics-mode` and an explicit `TEAMSEAL_METRICS_DIR` for network checks. Use `--metrics-mode qa` with a separate QA directory when testing against testnet. `metrics live` and `snapshot-live` never read `.teamseal` by default. Configure `snapshot-live` with the dedicated traction directory and never publish QA journals. A confirmed agent response records one successful check even when unmatched. Unique DIDs count distinct delegated **member** DIDs, not peers or agents, via mode-separated HMAC-SHA256. Event logs are separate (`live.jsonl`, `simulation.jsonl`, `qa.jsonl`); only the aggregate `snapshot-live` JSON is intended for the web handoff. The local journal is not a remote audit ledger: e.g. a remote success followed by a failed local append is missing from the snapshot.

Credit amounts are integer base units serialized as strings. `creditsConsumedBaseUnits` is `null` if there are no observations or any successful check lacks verified credit attribution. The SDK's `invoke` response does not provide a per-check billing receipt; live checks are therefore unpriced for now. A funding transfer, balance delta, synthetic credit, or estimate is not a consumption measurement. Reconcile a trustworthy Terminal 3 billing source before reporting real credits. `checksWithKnownCredits` exposes coverage.

Before launch: verify ACLs, delegation denial, two distinct member signers and reciprocal reveal on testnet with fictitious contacts first. This repository does not auto-deploy contracts or web endpoints. Our recorded testnet verification (`demo/testnet-receipt.txt`) demonstrates a single `seal-profile` call on Terminal 3 testnet with a fictional QA profile (`contract_id: 1303`, redacted tenant DID `did:t3n:dc43...93f0`, `{"sealed":true}`); it is a live functional check, not a claim of production adoption or billed user credits. Tenant-wide matching and repeated score queries can reveal information indirectly; see the contract limitations before enrolling participants.

## Building Blocks Tested

- **Rust/WASM TEE contract (`contracts/teamseal/`):** Compiled to `wasm32-wasip2`, validated with `wasm-tools validate`, verified with 8 Rust unit tests and local component smoke tests (`seal_profile`, `check_match`, `mutual_reveal`, revoke/reseal). Registered on Terminal 3 testnet (`v0.1.0`, `contract_id: 1303`) with a private KV map restricted to `only[1303]`, and verified via a live fictional `seal-profile` call (`demo/testnet-receipt.txt`).
- **Node/TS SDK Client (`packages/sdk-client/`):** Built on `@terminal3/t3n-sdk` `5.47.1` (`T3nClient`, `TenantClient`, `fundAgent`, `fanOutGrant`, `readOnlyScopes`, `invoke`). Verified with 26 Node tests covering `check-batch` (1–20 peers, fail-closed on unexpected PII), `mandate-summary`, `live revoke`/`reseal`, private `0600` reveal output, and `export-proof` with strict `live` vs `qa` isolation.
- **Web Dashboard & QA Workbench (`web/`):** Built with Vite + TypeScript strict. Verified with 12 unit tests and 16 Playwright browser tests (desktop + mobile, including no-JS inert form regression), featuring Batch Match-Check, Mandate & Revoke panel, public builder cards (`#check=<public-code>`), and separate Live vs QA Jury Proof JSON export.
- **CI & Demo:** GitHub Actions (`.github/workflows/ci.yml`) runs `contract`, `sdk`, and `web` jobs on `main`. See `demo/test-summary.txt`, `demo/VOICEOVER-SCRIPT.md`, and `demo/teamseal-demo.mp4`.

## What We Learned

- **Explicit `baseUrl` and `readers` matter in `TenantClient`:** `TenantClient` control-plane calls require `baseUrl` alongside `environment: 'testnet'`, and `maps.create` defaults `readers` to deny-all if omitted—explicitly passing `{ only: [contract_id] }` for both `readers` and `writers` prevented silent read failures.
- **Per-check credit attribution gap:** `invoke()` responses do not include a per-check billing receipt, so honest traction reporting must separate verified billing (`tenant.token.getUsage()`) from local check counts and keep `creditsConsumedBaseUnits` as `null` when per-check attribution is incomplete.
- **Strict Live vs QA boundaries prevent accidental inflation:** Enforcing explicit `--metrics-mode`, explicit `TEAMSEAL_METRICS_DIR`, and strict frontend aggregate invariants ensures QA runs never leak into public traction snapshots.
