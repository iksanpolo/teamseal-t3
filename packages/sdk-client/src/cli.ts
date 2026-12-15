#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import {
  checkBatch, checkLive, connectOwner, did, directCall, fundMatchingAgent, grantMatch,
  mandateSummary, maxBatchPeers, revokeMatch, sealProfile, testnetUrl,
} from './client.js';
import { Metrics, type Mode } from './metrics.js';
import { readDidLines, UsageError, writePrivateResult } from './private-io.js';

const commands = `TeamSeal (network operations target Terminal 3 testnet)
  sample <simulation|qa>
  metrics <live|simulation|qa>
  snapshot-live
  export-proof
  mandate-summary
  check-batch (--dids-stdin | --dids-file <private-file>) --metrics-mode <live|qa>
  live check <member-did> <peer-did> --metrics-mode <live|qa>
  live grant <agent-did>
  live revoke <agent-did>
  live fund <agent-did> <whole-credits>
  live seal <profile.json>
  live reseal <profile.json>
  live reveal <peer-did> <true|false> [--output <new-private-file>]
Replace DID arguments with --dids-stdin or --dids-file <private-file>.
Provide one DID per line in the same order as the replaced arguments.
For check-batch, put the member DID first, followed by 1–${maxBatchPeers} peer DIDs.
For live metrics or any network check, set TEAMSEAL_METRICS_DIR explicitly.`;

function required(name: string): string {
  const value = process.env[name];
  if (!value?.trim()) throw new UsageError(`Set ${name} in your local environment`);
  return value;
}
function metrics(explicit: boolean) {
  const dir = explicit ? required('TEAMSEAL_METRICS_DIR') : process.env.TEAMSEAL_METRICS_DIR || '.teamseal';
  const key = required('TEAMSEAL_METRICS_KEY_HEX');
  if (key.length !== 64 || !/^[0-9a-fA-F]+$/.test(key)) throw new UsageError('Metrics key must be 64 hex digits');
  return new Metrics(dir, Buffer.from(key, 'hex'));
}
function mode(value: string): Mode {
  if (value !== 'live' && value !== 'simulation' && value !== 'qa') throw new UsageError('Invalid metrics mode');
  return value;
}

const liveActions = {
  check: { didCount: 2, otherCount: 0 }, grant: { didCount: 1, otherCount: 0 },
  'check-batch': { didCount: 0, otherCount: 0 }, revoke: { didCount: 1, otherCount: 0 },
  fund: { didCount: 1, otherCount: 1 }, seal: { didCount: 0, otherCount: 1 },
  reseal: { didCount: 0, otherCount: 1 },
  reveal: { didCount: 1, otherCount: 1 },
} as const;

async function parseLive(action: keyof typeof liveActions, args: string[]) {
  const options = {
    'dids-stdin': { type: 'boolean' }, 'dids-file': { type: 'string' },
    output: { type: 'string' }, 'metrics-mode': { type: 'string' },
  } as const;
  let parsed;
  try {
    parsed = parseArgs({ args, options, allowPositionals: true, tokens: true });
  } catch {
    throw new UsageError(commands);
  }
  const flags = parsed.tokens.flatMap(token => token.kind === 'option' ? [token.name] : []);
  if (new Set(flags).size !== flags.length) throw new UsageError('Do not repeat CLI options');
  const { 'dids-stdin': stdin, 'dids-file': file, output, 'metrics-mode': checkMode } = parsed.values;
  if (output !== undefined && (!output || action !== 'reveal')) throw new UsageError('--output requires a new reveal file');
  const isCheck = action === 'check' || action === 'check-batch';
  if (isCheck ? checkMode !== 'live' && checkMode !== 'qa' : checkMode !== undefined) {
    throw new UsageError('--metrics-mode <live|qa> is required only for check and check-batch');
  }
  const { didCount, otherCount } = liveActions[action];
  const source = stdin ? { stdin: true } as const : file !== undefined ? { file } : undefined;
  if ((stdin && file !== undefined) || file === '') throw new UsageError(commands);
  if (action === 'check-batch') {
    if (!source || parsed.positionals.length !== 0) throw new UsageError('check-batch requires a private DID source');
    const ids = (await readDidLines(source, { min: 2, max: maxBatchPeers + 1 })).map(did);
    return { ids, other: undefined, output, checkMode };
  }
  if (source && didCount === 0) throw new UsageError(commands);
  if (parsed.positionals.length !== otherCount + (source ? 0 : didCount)) throw new UsageError(commands);
  const ids = (source ? await readDidLines(source, didCount) : parsed.positionals.slice(0, didCount)).map(did);
  const [other] = parsed.positionals.slice(source ? 0 : didCount);
  return { ids, other, output, checkMode };
}

function contractMetadata() {
  const contractId = required('TEAMSEAL_CONTRACT_ID');
  const version = required('TEAMSEAL_CONTRACT_VERSION');
  if (!/^z:[0-9a-f]{40}:teamseal$/.test(contractId) || contractId.endsWith('\n') ||
    !/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(version) || version.endsWith('\n')) {
    throw new UsageError('Specify the tenant TeamSeal contract and its exact stable version');
  }
  return { contractId, version };
}

async function liveSnapshot() {
  const { hashedUniqueDids, totalChecks, creditsConsumedBaseUnits, checksWithKnownCredits } =
    await metrics(true).report('live');
  return { mode: 'live', snapshotUtc: new Date().toISOString(), hashedUniqueDids, totalChecks,
    creditsConsumedBaseUnits, checksWithKnownCredits };
}

async function main(args: string[]): Promise<unknown> {
  if (args[0] === 'check-batch') args = ['live', ...args];
  const [command, action, ...rest] = args;
  if (command === 'sample' && args.length === 2) {
    if (action !== 'simulation' && action !== 'qa') throw new UsageError('Sample accepts only simulation or qa');
    const ledger = metrics(false);
    await ledger.recordCheck(action, 'did:example:teamseal-sample', 1_000_000n);
    return ledger.report(action);
  }
  if (command === 'metrics' && args.length === 2) {
    const selected = mode(action);
    return metrics(selected === 'live').report(selected);
  }
  if (command === 'snapshot-live' && args.length === 1) {
    return liveSnapshot();
  }
  if (command === 'export-proof' && args.length === 1) {
    return { ...await liveSnapshot(), ...contractMetadata() };
  }
  if (command === 'mandate-summary' && args.length === 1) {
    return mandateSummary(contractMetadata());
  }
  if (command !== 'live' || !Object.hasOwn(liveActions, action)) throw new UsageError(commands);
  const { ids, other, output, checkMode } = await parseLive(action as keyof typeof liveActions, rest);
  const [first, second] = ids;
  if (action === 'fund') {
    if (!other || !/^[1-9][0-9]*$/.test(other) || !Number.isSafeInteger(Number(other) * 1_000_000)) {
      throw new UsageError('Amount must be a positive whole credit amount representable in base units');
    }
    const { client, identity } = await connectOwner(required('T3N_API_KEY'));
    if (identity === first) throw new UsageError('Agent DID must differ from the funder DID');
    const { seqNo } = await fundMatchingAgent(client, first, Number(other));
    const amountBaseUnits = Number(other) * 1_000_000;
    let verified = false;
    try {
      const { entries } = await client.getUsage({ kinds: ['transfer'], limit: 200 });
      verified = entries.some(entry => entry.seq_no === seqNo && entry.kind === 'transfer' && entry.direction === 'out' &&
        (entry.counterparty === first || entry.counterparty === first.slice(8)) && entry.amount === amountBaseUnits);
    } catch { /* The acknowledgement is not a verified read-back. */ }
    return { seqNo, amountBaseUnits, verified, ...(!verified && { note: 'Check ledger before any retry' }) };
  }
  const config = { ...contractMetadata(), baseUrl: testnetUrl() };
  if (action === 'check' || action === 'check-batch') {
    if (checkMode !== 'live' && checkMode !== 'qa') throw new UsageError('Select live or QA metrics explicitly');
    const ledger = metrics(true);
    const agentKey = required('AGENT_API_KEY');
    return action === 'check' ? checkLive(config, agentKey, first, second, ledger, { mode: checkMode }) :
      checkBatch(config, agentKey, first, ids.slice(1), ledger, { mode: checkMode });
  }
  if (action === 'reveal' && other !== 'true' && other !== 'false') throw new UsageError('Consent must be true or false');
  const key = required('T3N_API_KEY');
  if (action === 'reveal') {
    const reveal = async () => {
      const { client } = await connectOwner(key);
      return directCall(client, config, 'mutual-reveal', { peer_did: first, consent: other === 'true' });
    };
    return output === undefined ? reveal() : writePrivateResult(output, reveal);
  }
  const { client, identity } = await connectOwner(key);
  if (action === 'grant' || action === 'revoke') {
    if (identity === first) throw new UsageError('Agent DID must differ from the member DID');
    return action === 'grant' ? grantMatch(client, config, first) : revokeMatch(client, config, first);
  }
  if (!other) throw new UsageError('Provide a profile file');
  return sealProfile(client, config, JSON.parse(await readFile(other, 'utf8')));
}

if (process.argv.length === 2 || process.argv[2] === '--help') {
  console.log(commands);
} else {
  try {
    const result = await main(process.argv.slice(2));
    if (result !== undefined) console.log(JSON.stringify(result));
  } catch (error) {
    // Neither transport errors nor JSON parser excerpts may reach shared logs.
    console.error(error instanceof UsageError ? error.message : 'TeamSeal operation failed; check inputs, local permissions and T3N state. Do not blindly retry a write.');
    process.exitCode = 1;
  }
}
