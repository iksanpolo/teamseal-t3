import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { checkBatch, mandateSummary, revokeMatch, sealProfile } from '../src/client.js';

const subject = `did:t3n:${'a'.repeat(40)}`;
const peers = ['b', 'c', 'd'].map(ch => `did:t3n:${ch.repeat(40)}`);
const config = { contractId: `z:${'e'.repeat(40)}:teamseal`, version: '0.1.0', baseUrl: 'https://example.test' };
const agent = `did:t3n:${'f'.repeat(40)}`;

test('batch checks each peer, logs in the selected mode, and ranks without returning DIDs', async () => {
  const attempted: unknown[] = [];
  const records: unknown[] = [];
  const result = await checkBatch(config, 'fixture-key', subject, peers, {
    async recordCheck(...args) { records.push(args); },
  }, { mode: 'qa', send: async ({ request }) => {
    const peer = (request.input as { peer_did: string }).peer_did;
    assert.equal(request.pii_did, subject);
    attempted.push(peer);
    const score = peer === peers[0] ? 20 : 80;
    return { score, matched: score >= 70 };
  } });
  assert.deepEqual(attempted, peers);
  assert.deepEqual(result, [
    { peerIndex: 2, score: 80, matched: true }, { peerIndex: 3, score: 80, matched: true },
    { peerIndex: 1, score: 20, matched: false },
  ]);
  assert.deepEqual(records, peers.map(() => ['qa', subject, null]));
});

test('batch fails closed on extra response fields, keeps prior successes, and stops dispatching', async () => {
  let sent = 0;
  const records: unknown[] = [];
  await assert.rejects(checkBatch(config, 'fixture-key', subject, peers, {
    async recordCheck(...args) { records.push(args); },
  }, { mode: 'live', send: async () => ++sent === 1 ? { score: 70, matched: true } :
      { score: 80, matched: true, email: 'fixture@example.test' } }), /^Error: Invalid match response$/);
  assert.equal(sent, 2);
  assert.deepEqual(records, [['live', subject, null]]);
});

test('batch validates all peers before dispatching any request', async () => {
  for (const input of [[], [peers[0], subject], [peers[0], peers[0]], [peers[0], 'malformed'], Array(21).fill(peers[0])]) {
    await assert.rejects(checkBatch(config, 'fixture-key', subject, input,
      { async recordCheck() { assert.fail('unexpected metrics'); } },
      { mode: 'qa', send: async () => { assert.fail('unexpected dispatch'); } }), /^(Error: )(Invalid Terminal 3 DID|Batch )/);
  }
});

test('mandate exposes the exact least-privilege grant and separate member actions', () => {
  const summary = mandateSummary(config);
  assert.deepEqual(summary.grant, { contract_id: config.contractId, function: 'check-match',
    version_req: '=0.1.0', scopes: [], allowed_hosts: [] });
  assert.equal(summary.revoke.command, 'live revoke --dids-file <agent-did-file>');
  assert.equal(summary.reseal.command, 'live reseal <profile.json>');
});

test('revoke removes only the grantee/contract target and verifies absence on read-back', async () => {
  const row = { contract_id: config.contractId, grantee: agent, function: 'check-match', scopes: [] };
  let removed = false;
  const client = {
    async removeMemberDelegationGrants(targets: unknown) {
      assert.deepEqual(targets, [{ contract_id: config.contractId, grantee: agent }]);
      removed = true;
    },
    async getMemberDelegation() { return { grants: removed ? [{ ...row, grantee: peers[0] }] : [row], discover_dids: [] }; },
  };
  assert.deepEqual(await revokeMatch(client, config, agent), { revoked: true });
  await assert.rejects(revokeMatch({ ...client, async getMemberDelegation() { return { grants: [row], discover_dids: [] }; } },
    config, agent), /Revocation not confirmed/);
});

test('reseal uses the direct seal-profile wire call', async () => {
  const input = { role: 'fixture', contact: 'fixture@example.test' };
  const result = await sealProfile({ async executeAndDecode<T>(request: unknown) {
    assert.deepEqual(request, { contract_id: config.contractId, contract_version: config.version,
      function_name: 'seal-profile', input });
    return { sealed: true } as T;
  } }, config, input);
  assert.deepEqual(result, { sealed: true });
});
