import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkLive, matchingGrant } from '../src/client.js';
import { Metrics } from '../src/metrics.js';

const subject = `did:t3n:${'a'.repeat(40)}`;
const peer = `did:t3n:${'b'.repeat(40)}`;
const agent = `did:t3n:${'c'.repeat(40)}`;
const config = { contractId: `z:${'d'.repeat(40)}:teamseal`, version: '0.1.0', baseUrl: 'https://example.test' };

test('agent grant is limited to check-match with no profile paths or egress', () => {
  assert.deepEqual(matchingGrant(config, agent), [{ grantee: agent, contract_id: config.contractId,
    version_req: '=0.1.0', scopes: [], allowed_hosts: [], function: 'check-match' }]);
});

test('delegated success records the member as live, with no invented credit charge', async () => {
  const records: unknown[] = [];
  const result = await checkLive(config, 'agent-secret', subject, peer,
    { async recordCheck(...args) { records.push(args); } }, { mode: 'live', send: async (request) => {
      assert.deepEqual(request, { baseUrl: config.baseUrl, apiKey: 'agent-secret', request: {
        contract_id: config.contractId, contract_version: config.version, function_name: 'check-match',
        pii_did: subject, input: { peer_did: peer },
      } });
      return { score: 0, matched: false };
    } });
  assert.deepEqual(result, { score: 0, matched: false });
  assert.deepEqual(records, [['live', subject, null]]);
});

test('an unexpected PII field fails closed and is not counted', async () => {
  await assert.rejects(checkLive(config, 'agent-secret', subject, peer,
    { async recordCheck() { assert.fail('unexpected metric'); } },
    { mode: 'qa', send: async () => ({ score: 80, matched: true, contact: 'private@example.test' }) }), /^Error: Invalid match response$/);
});

test('real SDK invoke executes the request against a loopback QA endpoint', async () => {
  const { createServer } = await import('node:http');
  let observed: unknown;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    observed = { path: req.url, method: req.method, body: JSON.parse(Buffer.concat(chunks).toString()) };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ score: 85, matched: true }));
  });
  const dir = await mkdtemp(join(tmpdir(), 'teamseal-qa-'));
  const metrics = new Metrics(dir, Buffer.alloc(32, 42));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const result = await checkLive({ ...config, baseUrl: `http://127.0.0.1:${address.port}` },
      'local-test-key', subject, peer, metrics, { mode: 'qa' });
    assert.deepEqual(result, { score: 85, matched: true });
    assert.equal((await metrics.report('qa')).totalChecks, 1);
    assert.equal((await metrics.report('live')).totalChecks, 0);
    assert.deepEqual(observed, { path: '/api/invoke', method: 'POST', body: {
      contract_id: config.contractId, contract_version: config.version, function_name: 'check-match',
      pii_did: subject, input: { peer_did: peer },
    } });
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});
