# TeamSeal contract

A Terminal 3 tenant WASM component (`z:teamseal/contracts@0.1.0`). Register with tail `teamseal`, then create a **private** KV map with tail `teamseal` and explicitly restrict its `readers` and `writers` to the registered numeric `contract_id`. The contract resolves the full name `z:<tenant DID hex>:teamseal` using trusted host context. The contract and map may have the same tail. It imports tenant context and KV only, with no WASI, HTTP, profile-store or logging imports.

## Interface

Use the hyphenated **T3N `function_name`** values for invocation and delegation (`wit/world.wit`). The Rust bindings use underscores. Arguments and results below are JSON inside the standard `generic-input`/result byte envelope. The contract does not use `user-profile` or `context` bytes from that envelope.

| Function | Caller | JSON input | JSON result |
| --- | --- | --- | --- |
| `seal-profile` (Rust `seal_profile`) | Direct self only | `{"role":"Developer","skills":["Rust"],"timezone_minutes":60,"languages":["en"],"contact":"member@example.test"}` | `{"sealed":true}` |
| `check-match` (Rust `check_match`) | Direct self or an agent with the member's `check-match` grant | `{"peer_did":"did:t3n:0123456789abcdef0123456789abcdef01234567"}` | `{"score":100,"matched":true}` |
| `mutual-reveal` (Rust `mutual_reveal`) | Direct self only | `{"peer_did":"did:t3n:0123456789abcdef0123456789abcdef01234567","consent":true}` | `{"revealed":false}` or `{"revealed":true,"contact":"peer@example.test"}` |

- On delegated checks, the scoring subject is `calling_user_did` (the member who delegated), not `authenticated_did` (the agent). Grant only **`check-match`**, with `readOnlyScopes([])` (no member profile paths) and no permitted outbound hosts. Direct calls require matching, present host subject and authenticated identities. Names, peer identifiers, profile fields and data-dependent labels are absent from check JSON and guest error strings. If the client needs an activity label, use the function name; the guest emits no `custom` field or logs. This is not a statement about node activity metadata or billing.
- `peer_did` must be `did:t3n:` followed by 40 lowercase hex characters and must differ from the subject DID. Unknown fields and malformed JSON are rejected. Inputs are capped at 8 KiB. UTC offset must be an integer from −720 to +840 minutes. Role/contact max lengths are 96/512 bytes; skill and language arrays contain at most 32/16 items of at most 64 bytes each. Strings must be nonblank and contain no control characters. Role, skills and languages are trimmed and lowercased; tags are deduplicated. Contact is trimmed and otherwise preserved.
- **Matching opt-in is tenant-wide:** voluntarily sealing a profile enrolls it for `check-match`; both parties must have self-sealed profiles. A missing profile gives `{ "score": 0, "matched": false }`. The fixed interface has neither pair-specific match consent nor an unenroll/delete operation. Do not present sealing as storage-only. A member able to reseal and query repeatedly can infer some attributes from changing scores; a score is not differential privacy. Use a trusted tenant and limit grants/queries in production.
- Score is a symmetric integer from 0 to 100: 20 for an exact normalized role match, up to 40 for skill overlap (`floor(40 × intersection / union)`, 0 for empty union), 25 for any common language, and 15/8/0 for absolute UTC-offset differences of 0–120/121–240/over 240 minutes. A score of at least 70 is a match. Neither contact nor contact consent influences scoring.
- **Contact sharing is pair-specific:** `consent:true` records the caller's consent only if both profiles exist. It returns only the peer's contact and only if their reciprocal consent is current. Each participant obtains the other's contact through their own self-call; the first participant may re-call with `true` once the other has consented. `consent:false` revokes the caller's direction and never returns a contact. A positive compatibility score is not authorization and is not a prerequisite for two people to knowingly share contacts. Previously disclosed contacts cannot be recalled.
- Re-sealing either profile, even unchanged, invalidates both directions for that pair. A private pair row is keyed by sorted DIDs and binds both consent flags to both sealed revisions. Each mutation reads/writes the pair atomically within the host transaction; the two callers cannot silently overwrite each other's consent as independent blind writers. Reseal uses a chained revision and reveal reads both profiles in the same host transaction. Concurrent behavior depends on Terminal 3's transactional conflict handling, not an in-guest lock. `consent:true` refers to the profiles observed by the executing transaction; the fixed wire shape has no client-supplied expected revision. Stale pair rows are ignored and overwritten on reconfirmation, not batch-deleted on reseal.
- `private` is a tenant map policy, not deletion, anonymity, or protection from a privileged tenant owner changing configuration or state. Use only contact details members intentionally supply for sharing. The guest does not pull data from the platform's user profile store.

## Build and verify

```sh
rustup target add wasm32-wasip2
cargo test --locked
cargo build --locked --release --target wasm32-wasip2
wasm-tools validate target/wasm32-wasip2/release/teamseal.wasm
wasm-tools component wit target/wasm32-wasip2/release/teamseal.wasm
```

For a local ABI smoke test with Node.js 22 and Jco 1.43.0:

```sh
npm install --prefix target/jco --no-audit --no-fund @bytecodealliance/jco@1.43.0
npm pkg set type=module --prefix target/jco
target/jco/node_modules/.bin/jco transpile target/wasm32-wasip2/release/teamseal.wasm \
  --instantiation sync --no-wasi-shim -o target/jco/out
node tests/component-smoke.mjs target/jco/out/teamseal.js
```

The smoke test runs the compiled component with local host stubs. It checks the WIT envelope, map name, and both success and redacted error paths.

The vendored host WIT is from [Terminal 3's Agent Vault Starter](https://github.com/Terminal-3/agent-vault-starter/tree/1c133f9035ed92db793daef0ce464beb87608014/wit/deps), with the public testnet ABI documented for `testnet-v1.0.12`. See the [Terminal 3 walkthrough](https://docs.terminal3.io/developers/adk/get-started/walkthrough/write-contract), [KV registration](https://docs.terminal3.io/developers/adk/get-started/walkthrough/register-contract) and [Host API](https://docs.terminal3.io/t3n/how-t3n-works/host-api) for deployment. Native tests and local component verification do not verify live deployment, grants, storage policy, transaction retries, activity logs or credits.
