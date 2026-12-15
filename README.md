# TeamSeal — DoraHacks Terminal 3 Build+Scale

TeamSeal matches hackathon participants in a Terminal 3 enclave. Participants seal their own role, skills, UTC offset, languages and contact. A separately funded agent can check compatibility on behalf of members who delegate `check-match`; it cannot seal or reveal. Mutual contact disclosure is a direct, authenticated member action and requires both members’ consent. Resealing invalidates both consents.

## Layout

- `contracts/teamseal/`: Rust contract, Terminal 3 WIT, native tests and compiled-component smoke test. See [contract interface and security model](contracts/teamseal/README.md).
- `packages/sdk-client/`: Node 22+ TypeScript CLI and SDK library; `client.ts` handles Terminal 3 and `metrics.ts` handles local traction. The npm lockfile pins `@terminal3/t3n-sdk` 5.47.1.
- `web/`: separate frontend workstream; root npm scripts do not build or deploy it.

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

Before launch: verify ACLs, delegation denial, two distinct member signers and reciprocal reveal on testnet with fictitious contacts first. This scaffold has no production user-facing API or live deployment. Tenant-wide matching and repeated score queries can reveal information indirectly; see the contract limitations before enrolling participants.
