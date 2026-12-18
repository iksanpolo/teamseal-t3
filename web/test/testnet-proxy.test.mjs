import assert from 'node:assert/strict';
import test from 'node:test';
import { onRequest } from '../functions/_middleware.js';

const site = 'https://teamseal.example';
const next = () => new Response(null, { status: 404 });

function rpc(origin = site, sessionId) {
  const headers = {
    Origin: origin,
    'Content-Type': 'application/json',
    Cookie: 't3_session=old; GCLB=affinity; unrelated=private',
  };
  if (sessionId) headers['Session-Id'] = sessionId;
  return new Request(site + '/api/rpc', { method: 'POST', headers, body: '{}' });
}

test('testnet proxy limits routes and origin, and starts a new wallet handshake without the old session cookie', async t => {
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    sent.push({ url: url.href, init });
    const headers = new Headers({ 'Session-Id': 'new-session' });
    headers.append('Set-Cookie', 't3_session=new; Domain=terminal3.io; Secure; HttpOnly');
    headers.append('Set-Cookie', 'unrelated=private');
    return new Response('{}', { headers });
  });

  assert.equal((await onRequest({ request: rpc('https://other.example'), next })).status, 403);
  assert.equal((await onRequest({ request: new Request(site + '/api/admin'), next })).status, 404);
  assert.equal(sent.length, 0);

  const handshake = await onRequest({ request: rpc(), next });
  assert.equal(sent[0].url, 'https://cn-api.sg.testnet.t3n.terminal3.io/api/rpc');
  assert.equal(sent[0].init.headers.get('Cookie'), 'GCLB=affinity');
  assert.equal(handshake.headers.get('Session-Id'), 'new-session');
  assert.equal(handshake.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(handshake.headers.getSetCookie(), ['t3_session=new; Secure; HttpOnly']);

  await onRequest({ request: rpc(site, 'session'), next });
  assert.equal(sent[1].init.headers.get('Session-Id'), 'session');
  assert.equal(sent[1].init.headers.get('Cookie'), 't3_session=old; GCLB=affinity');
});
