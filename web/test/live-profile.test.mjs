import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultContract, liveContract, parseProfile, redactDid, sealConfirmed, walletAccount } from '../src/live-profile.ts';

const fields = { role: ' Developer ', skills: 'Rust, WASM', offset: '420', languages: 'id, en', contact: 'fictional@example.test' };

test('live contract defaults and validated overrides, without network switching', () => {
  assert.deepEqual(liveContract(), defaultContract);
  assert.equal(liveContract(`z:${'1'.repeat(40)}:teamseal`, '1.2.3').version, '1.2.3');
  assert.throws(() => liveContract('1303', '0.1.0'));
  assert.throws(() => liveContract(defaultContract.id, 'latest'));
});

test('live profile maps fields to the Rust wire schema and checks byte and offset limits', () => {
  assert.deepEqual(parseProfile(fields), { role: 'Developer', skills: ['Rust', 'WASM'], timezone_minutes: 420, languages: ['id', 'en'], contact: fields.contact });
  for (const patch of [{ offset: '-721' }, { offset: '841' }, { offset: '' }, { offset: '1.5' }, { role: 'é'.repeat(49) }, { languages: 'en, ' }, { contact: 'a\nb' }]) {
    assert.throws(() => parseProfile({ ...fields, ...patch }));
  }
});

test('only a well-formed DID is redacted and only exact seal confirmation counts', () => {
  const hex = `abcd${'1'.repeat(32)}efab`;
  assert.equal(redactDid(`did:t3n:${hex}`), 'did:t3n:abcd...efab');
  assert.throws(() => redactDid(`did:t3n:${hex}\n`));
  assert.throws(() => redactDid('did:example:builder'));
  assert.equal(walletAccount([`0x${hex.toUpperCase()}`]), `0x${hex}`);
  assert.throws(() => walletAccount([]));
  assert.equal(sealConfirmed({ sealed: true }), true);
  for (const row of [{ sealed: true, contact: fields.contact }, { sealed: 'true' }, { sealed: false }, null]) assert.equal(sealConfirmed(row), false);
});
