import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeCard, cardUrl, readCard, shareLinks } from '../src/card.ts';

const card = { team: 'Team & Seal', role: 'Rust / WASM', skills: 'Testing + tooling' };

test('card URLs round trip from only explicitly public fields', () => {
  const url = cardUrl('https://teamseal.example/path/?debug=1#old', makeCard({ ...card, did: 'did:private:secret' }));
  assert.equal(url.search, '');
  assert.deepEqual(readCard(url.hash), card);
  assert.doesNotMatch(url.href, /private|secret|debug/);
  assert.throws(() => readCard('#card=%%%'));
  assert.throws(() => makeCard({ ...card, skills: 'did:example:alice' }));
});

test('social composers include the platform tag and public card link', () => {
  const url = cardUrl('https://teamseal.example/', card);
  const links = shareLinks(card, url);
  assert.equal(links.x.hostname, 'twitter.com');
  assert.match(links.x.searchParams.get('text'), /@terminal3io/);
  assert.equal(links.x.searchParams.get('url'), url.href);
  assert.equal(links.telegram.hostname, 't.me');
  assert.match(links.telegram.searchParams.get('text'), /@terminal3developer/);
  assert.equal(links.telegram.searchParams.get('url'), url.href);
  assert.throws(() => shareLinks(card, cardUrl('http://127.0.0.1:4173', card)));
});
