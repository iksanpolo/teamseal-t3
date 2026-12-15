// Run against the real component transpiled with `jco transpile -I sync`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const component = resolve(process.argv[2]);
const { instantiate } = await import(pathToFileURL(component));
const bytes = n => Uint8Array.from({ length: 20 }, () => n);
const alice = bytes(0xaa), bob = bytes(0xbb), agent = bytes(0xcc);
const firstTenant = bytes(0x11), secondTenant = bytes(0x22);
const hex = data => Buffer.from(data).toString('hex');
const did = data => `did:t3n:${hex(data)}`;
const rows = new Map();
let tenant = firstTenant, subject = alice, authenticated = alice;
let failRead = false;
const keyFor = (map, key) => {
  assert.equal(map, `z:${hex(tenant)}:teamseal`);
  return `${map}:${hex(key)}`;
};
const guest = instantiate(
  name => new WebAssembly.Module(readFileSync(join(dirname(component), name))),
  {
    // Jco 1.43 uses unversioned import keys in its generated runtime.
    'host:tenant/tenant-context': {
      tenantDid: () => tenant,
      callingUserDid: () => subject,
      authenticatedDid: () => authenticated,
      isDelegated: () => !!subject && !!authenticated && hex(subject) !== hex(authenticated),
    },
    'host:interfaces/kv-store': {
      get: (map, key) => {
        if (failRead) throw 'private host details: bob@example.test';
        return rows.get(keyFor(map, key));
      },
      put: (map, key, value) => rows.set(keyFor(map, key), Uint8Array.from(value)),
      delete: (map, key) => rows.delete(keyFor(map, key)),
    },
  },
).contracts;

const call = (name, input) => JSON.parse(new TextDecoder().decode(guest[name]({
  input: new TextEncoder().encode(JSON.stringify(input)),
})));
const identity = (member, actor = member) => { subject = member; authenticated = actor; };
const profile = contact => ({ role: 'Developer', skills: ['Rust'], timezone_minutes: 60, languages: ['en'], contact });
const check = peer => call('checkMatch', { peer_did: did(peer) });
const reveal = (peer, consent = true) => call('mutualReveal', { peer_did: did(peer), consent });
const noContact = { revealed: false };
const noMatch = { score: 0, matched: false };
const hasError = payload => err => err.payload === payload;

assert.deepEqual(call('sealProfile', profile('alice@example.test')), { sealed: true });
assert.deepEqual(check(bob), noMatch);
identity(bob);
assert.deepEqual(call('sealProfile', profile('bob@example.test')), { sealed: true });
identity(alice, agent);
assert.deepEqual(check(bob), { score: 100, matched: true });
assert.throws(() => call('sealProfile', profile('not-authorized@example.test')), hasError('unauthorized'));
assert.throws(() => reveal(bob), hasError('unauthorized'));
assert.throws(() => call('checkMatch', { peer_did: 'private@example.test' }), hasError('invalid input'));
failRead = true;
assert.throws(() => check(bob), hasError('storage unavailable'));
failRead = false;
identity(undefined);
assert.throws(() => check(bob), hasError('unauthorized'));
identity(alice);
assert.deepEqual(reveal(bob), noContact);
identity(bob);
assert.deepEqual(reveal(alice), { revealed: true, contact: 'alice@example.test' });
identity(alice);
assert.deepEqual(reveal(bob), { revealed: true, contact: 'bob@example.test' });
assert.deepEqual(reveal(bob, false), noContact);
identity(bob);
assert.deepEqual(reveal(alice), noContact);
identity(alice);
assert.deepEqual(reveal(bob), { revealed: true, contact: 'bob@example.test' });
assert.deepEqual(call('sealProfile', profile('alice-new@example.test')), { sealed: true });
identity(bob);
assert.deepEqual(reveal(alice), noContact);
identity(alice);
assert.deepEqual(reveal(bob), { revealed: true, contact: 'bob@example.test' });
identity(bob);
assert.deepEqual(reveal(alice), { revealed: true, contact: 'alice-new@example.test' });

tenant = secondTenant;
identity(alice);
assert.deepEqual(call('sealProfile', profile('isolated@example.test')), { sealed: true });
assert.deepEqual(check(bob), noMatch);
assert.deepEqual(reveal(bob), noContact);
console.log('Component ABI smoke passed: self/delegated auth, score-only check, redacted errors, reciprocal reveal, revoke, reseal, tenant isolation.');
