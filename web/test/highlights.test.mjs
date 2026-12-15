import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQaClient } from '../src/qa.ts';
import { cardUrl, checkUrl, createBuilderCode, makeCard, readCard, readCheckCode, shareLinks } from '../src/card.ts';
import { liveProof, qaProof } from '../src/proof.ts';

test('batch ranks successful checks and bills only distinct, valid completed rows', async () => {
  const client = createQaClient();
  await client.seal('did:example:self');
  const result = client.batch('did:example:z\n\ndid:example:a\ndid:example:z\ndid:key:private-fixture\ndid:example:self\ndid:example:b\ndid:example:c');
  assert.equal(result.ranked.length, 3);
  assert.deepEqual(result.ranked.map(row => row.score), result.ranked.map(row => row.score).sort((a, b) => b - a));
  assert.ok(result.ranked.every(row => row.score >= 0 && row.score <= 100));
  assert.deepEqual(result.skipped.map(row => row.line), [4, 5, 6, 8]);
  assert.doesNotMatch(JSON.stringify(result), /private-fixture/);
  assert.equal(client.profile.credits, 0);
  assert.equal(client.snapshot().creditsConsumed, 3);
});

test('QA grants are least-privilege, revoke blocks checks, and reseal never restores a revoked grant or credits', async () => {
  const client = createQaClient();
  await client.seal('did:example:alice');
  assert.deepEqual(client.mandate, { status: 'active', functions: ['check-match'], profilePaths: [], egressHosts: [] });
  client.batch('did:example:bob');
  client.revoke();
  assert.throws(() => client.batch('did:example:bob'), /revoked/i);
  await client.reseal();
  assert.equal(client.mandate.status, 'revoked');
  assert.equal(client.profile.credits, 2);
  client.enableGrant();
  assert.equal(client.batch('did:example:bob').ranked.length, 1);
  assert.equal(client.profile.credits, 1);
});

test('generated codes round trip and deep links carry only a public code', () => {
  const code = createBuilderCode();
  assert.match(code, /^ts-[0-9a-f]{24}$/);
  const card = makeCard({ team: 'Seal', role: 'Dev', skills: 'WASM', code, did: 'did:private:secret' });
  const base = 'https://teamseal.example/?did=private';
  assert.deepEqual(readCard(cardUrl(base, card).hash), card);
  const url = checkUrl(base, code);
  assert.equal(url.href, `https://teamseal.example/#check=${code}`);
  assert.equal(readCheckCode(url.hash), code);
  assert.throws(() => readCheckCode('#check=did:private:secret'));
  assert.throws(() => readCheckCode(`#check=${code}&mode=live`));
  for (const link of Object.values(shareLinks(card, cardUrl(base, card)))) {
    assert.equal(link.searchParams.get('url'), url.href);
  }
});

test('jury proof keeps evidence modes, timestamps and aggregate allowlists explicit', () => {
  const live = { mode: 'live', snapshotUtc: '2026-12-15T08:30:05Z', totalChecks: 1, hashedUniqueDids: 1, creditsConsumedBaseUnits: '9007199254740993123', checksWithKnownCredits: 1 };
  const clock = new Date('2026-12-15T08:31:00Z');
  const proof = liveProof({ ...live, did: 'did:private:secret' }, clock);
  assert.equal(proof.mode, 'live');
  assert.equal(proof.exportedAtUtc, clock.toISOString());
  assert.deepEqual(proof.snapshot, live);
  assert.throws(() => liveProof({ ...live, mode: 'qa' }, clock));
  const fixture = qaProof({ source: 'qa', snapshotUtc: live.snapshotUtc, hashedUniqueDids: 0, totalMatchChecks: 0, creditsConsumed: 0, private: 'secret' }, clock);
  assert.equal(fixture.mode, 'qa');
  assert.equal(fixture.evidence, 'demo-not-grant-traction');
  assert.doesNotMatch(JSON.stringify(fixture), /secret|creditsConsumedBaseUnits/);
});
