import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQaClient, qaFingerprint } from '../src/qa.ts';

test('seal unlocks QA checks; only completed checks spend credits', async () => {
  const client = createQaClient(() => new Date('2026-12-15T01:00:00Z'));
  assert.throws(() => client.match('did:example:peer'), /Seal/);
  await client.seal('did:example:alpha');
  assert.equal(client.profile.credits, 3);
  assert.throws(() => client.match('did:example:alpha'), /different/);
  assert.throws(() => client.match('did:example:bad value'), /DID/);
  assert.equal(client.profile.credits, 3);
  assert.match(client.match('did:example:peer'), /no real match score/);
  await client.seal('did:example:alpha');
  assert.equal(client.profile.credits, 2);
  assert.deepEqual(client.snapshot(), {
    source: 'qa', snapshotUtc: '2026-12-15T01:00:00.000Z', hashedUniqueDids: 1,
    totalMatchChecks: 1, creditsConsumed: 1,
  });
  client.match('did:example:peer'); client.match('did:example:peer');
  assert.throws(() => client.match('did:example:peer'), /No QA credits/);
  assert.equal(client.snapshot().totalMatchChecks, 3);
});

test('counts distinct SHA-256 fingerprints without publishing DIDs', async () => {
  assert.match(await qaFingerprint('did:example:alpha'), /^[0-9a-f]{64}$/);
  const client = createQaClient();
  await client.seal('did:example:alpha');
  await client.seal('did:example:beta');
  await client.seal('did:example:alpha');
  assert.equal(client.snapshot().hashedUniqueDids, 2);
  assert.doesNotMatch(JSON.stringify(client.snapshot()), /did:example:/);
});
