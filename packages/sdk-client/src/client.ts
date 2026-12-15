import {
  T3nClient, createEthAuthInput, eth_get_address, fanOutGrant, getNodeUrl,
  invoke, loadWasmComponent, metamask_sign, readOnlyScopes, resolveTrustAnchor,
  setEnvironment, toBaseUnits, type BoundGrant, type InvokeOptions,
} from '@terminal3/t3n-sdk';
import type { Metrics } from './metrics.js';

export type ContractConfig = { contractId: string; version: string; baseUrl: string };
export const checkFunction = 'check-match';

export function did(value: string): string {
  if (!/^did:t3n:[0-9a-f]{40}$/.test(value) || value.length !== 48) throw new Error('Invalid Terminal 3 DID');
  return value;
}

export function testnetUrl(): string {
  setEnvironment('testnet');
  return getNodeUrl();
}

export async function connectOwner(key: string) {
  testnetUrl();
  const address = eth_get_address(key);
  const client = new T3nClient({
    trustAnchor: await resolveTrustAnchor('testnet'), wasmComponent: await loadWasmComponent(),
    handlers: { EthSign: metamask_sign(address, undefined, key) },
  });
  await client.handshake();
  const identity = did((await client.authenticate(createEthAuthInput(address))).value);
  return { client, identity };
}

export function mandateSummary(config: Pick<ContractConfig, 'contractId' | 'version'>) {
  return {
    grant: {
      contract_id: config.contractId, version_req: `=${config.version}`, function: checkFunction,
      scopes: readOnlyScopes([]), allowed_hosts: [] as string[],
    },
    revoke: {
      command: 'live revoke --dids-file <agent-did-file>', signer: 'member',
      effect: 'Remove direct grants to this agent on this contract, across its functions and versions.',
    },
    reseal: {
      command: 'live reseal <profile.json>', signer: 'member',
      effect: 'Replace the profile and invalidate existing contact consents. Does not revoke agent grants.',
    },
  };
}

export function matchingGrant(config: ContractConfig, agentDid: string) {
  const { function: fn, ...bounds } = mandateSummary(config).grant;
  return fanOutGrant<BoundGrant>({ grantee: did(agentDid), ...bounds }, [fn]);
}

export async function revokeMatch(client: Pick<T3nClient, 'removeMemberDelegationGrants' | 'getMemberDelegation'>,
  config: ContractConfig, agentDid: string) {
  const grantee = did(agentDid);
  await client.removeMemberDelegationGrants([{ grantee, contract_id: config.contractId }]);
  const { grants } = await client.getMemberDelegation();
  if (grants.some(row => row.grantee === grantee && row.contract_id === config.contractId)) {
    throw new Error('Revocation not confirmed');
  }
  return { revoked: true };
}

export async function grantMatch(client: Pick<T3nClient, 'updateMemberDelegation' | 'getMemberDelegation'>,
  config: ContractConfig, agentDid: string) {
  const expected = matchingGrant(config, agentDid);
  await client.updateMemberDelegation(expected);
  const { grants } = await client.getMemberDelegation();
  const grant = grants.find(row => row.grantee === agentDid && row.contract_id === config.contractId &&
    row.function === checkFunction);
  if (!grant || grant.version_req !== expected[0].version_req || grant.scopes?.length !== 0 ||
    (grant.allowed_hosts?.length ?? 0) !== 0) throw new Error('Grant write not confirmed');
  return { granted: true };
}

export async function fundMatchingAgent(client: Pick<T3nClient, 'fundAgent'>, agentDid: string, credits: number) {
  if (!Number.isSafeInteger(credits) || credits < 1 || !Number.isSafeInteger(toBaseUnits(credits))) {
    throw new Error('Credits must be a positive whole number representable in base units');
  }
  return client.fundAgent(did(agentDid), toBaseUnits(credits), { note: 'TeamSeal agent funding' });
}

type Match = { score: number; matched: boolean };
type Send = (options: InvokeOptions) => Promise<unknown>;
type CheckOptions = { mode: 'live' | 'qa'; send?: Send };
type CheckMetrics = Pick<Metrics, 'recordCheck'>;
export const maxBatchPeers = 20;
function matchResponse(value: unknown): Match {
  const row = value as Partial<Match> | null;
  if (!row || typeof row !== 'object' || Object.keys(row).length !== 2 ||
    !Object.hasOwn(row, 'score') || !Object.hasOwn(row, 'matched') ||
    typeof row.score !== 'number' || !Number.isInteger(row.score) || row.score < 0 || row.score > 100 ||
    typeof row.matched !== 'boolean' || row.matched !== (row.score >= 70)) {
    throw new Error('Invalid match response');
  }
  return { score: row.score, matched: row.matched };
}

export async function checkLive(config: ContractConfig, agentKey: string, subject: string, peer: string,
  metrics: CheckMetrics, options: CheckOptions): Promise<Match> {
  if (options?.mode !== 'live' && options?.mode !== 'qa') throw new Error('Select live or QA metrics explicitly');
  const { mode, send = invoke } = options;
  if (did(subject) === did(peer)) throw new Error('Peer must differ from subject');
  if (!agentKey) throw new Error('Agent key is required');
  const result = matchResponse(await send({ baseUrl: config.baseUrl, apiKey: agentKey, request: {
    contract_id: config.contractId, contract_version: config.version,
    function_name: checkFunction, pii_did: subject, input: { peer_did: peer },
  } }));
  // invoke returns the decoded payload, not an attributable billing receipt.
  await metrics.recordCheck(mode, subject, null);
  return result;
}

export async function checkBatch(config: ContractConfig, agentKey: string, subject: string,
  peers: readonly string[], metrics: CheckMetrics, options: CheckOptions): Promise<Array<Match & { peerIndex: number }>> {
  if (!peers.length || peers.length > maxBatchPeers) throw new Error(`Batch requires 1–${maxBatchPeers} peers`);
  const seen = new Set([did(subject)]);
  const validated = Array.from(peers, peer => {
    const id = did(peer);
    if (seen.has(id)) throw new Error('Batch peers must be distinct and different from the member');
    seen.add(id);
    return id;
  });
  const results = [];
  for (const [index, peer] of validated.entries()) {
    const { score, matched } = await checkLive(config, agentKey, subject, peer, metrics, options);
    results.push({ peerIndex: index + 1, score, matched });
  }
  return results.sort((a, b) => b.score - a.score || a.peerIndex - b.peerIndex);
}

export function sealProfile(client: Pick<T3nClient, 'executeAndDecode'>, config: ContractConfig, input: unknown) {
  return directCall(client, config, 'seal-profile', input);
}

export function directCall(client: Pick<T3nClient, 'executeAndDecode'>, config: ContractConfig,
  fn: 'seal-profile' | 'mutual-reveal', input: unknown): Promise<unknown> {
  return client.executeAndDecode({ contract_id: config.contractId, contract_version: config.version,
    function_name: fn, input });
}
