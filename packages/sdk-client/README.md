# TeamSeal SDK client

Build from the repository root with `npm ci && npm run build`. In the examples below, `cli=packages/sdk-client/dist/src/cli.js`. Network actions target Terminal 3 testnet. Set `TEAMSEAL_CONTRACT_ID` (`z:<tenant hex>:teamseal`) and `TEAMSEAL_CONTRACT_VERSION` (exact stable version) to the intended registration. Keep signer keys and metrics HMAC keys out of shell arguments, logs and shared files.

## Batch matching

```sh
node "$cli" check-batch --metrics-mode qa --dids-file /private/qa-batch.dids
node "$cli" check-batch --metrics-mode live --dids-stdin < /private/live-batch.dids
```

Supply the delegated member DID on the first line, then 1–20 distinct peer DIDs, one per line. The private file must be owned by the invoking user and not accessible to group/other (e.g. mode `0600`). Use the separate agent's `AGENT_API_KEY` and set `TEAMSEAL_METRICS_DIR` explicitly along with `TEAMSEAL_METRICS_KEY_HEX`. Keep testnet QA in its own journal directory and use `--metrics-mode qa`.

Output is an array of `{ peerIndex, score, matched }`, highest score first. `peerIndex` starts at 1 for the first peer (the line after the member), and ties follow input order. No DID is returned. All peers are validated before dispatch. Checks run sequentially; on any error, including an unexpected response field, there is no partial output and no further dispatch. Previously completed checks remain in the selected journal and may already have consumed credits; don't blindly retry the whole batch.

## Mandate, revoke and reseal

```sh
node "$cli" mandate-summary
node "$cli" live revoke --dids-file /private/agent.did
node "$cli" live reseal /private/profile.json
```

`mandate-summary` shows the intended policy, not a remote authorization audit. The mandate is for `check-match` at the exact version, with no delegated profile paths or allowed hosts. Revoke and reseal use the member's own `T3N_API_KEY`, not the agent API key. Revoke removes that agent's direct grants for this contract across functions/versions and reads the policy back; it does not revoke other agents or other contracts. Reseal replaces the member's profile and invalidates prior mutual contact consents; it does not revoke an agent's grants or recall already disclosed contacts.

## Jury proof

```sh
TEAMSEAL_METRICS_DIR=/private/traction node "$cli" export-proof > jury-proof.json
```

The export includes only live aggregates, a UTC capture timestamp and the public contract ID/version. It never includes raw DIDs, individual hashes, secrets or journal contents. Use a dedicated live directory for each contract/version: the export labels the local journal with the supplied metadata and is not a signed Terminal 3 attestation. Credit totals remain `null` when attribution is unknown. QA and simulation journals are never included.
