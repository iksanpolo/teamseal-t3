export type Card = { team: string; role: string; skills: string; code?: string };

const builderCode = /^ts-[a-f0-9]{24}$/;

export function createBuilderCode() {
  return `ts-${Array.from(crypto.getRandomValues(new Uint8Array(12)), n => n.toString(16).padStart(2, '0')).join('')}`;
}

function requireCode(value: unknown): string {
  if (typeof value !== 'string' || value.length !== 27 || !builderCode.test(value)) throw new Error('Invalid public builder code.');
  return value;
}

export function makeCard(input: Record<string, unknown>): Card {
  function field(key: string, max: number) {
    const raw = input[key];
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (!text || text.length > max || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]|\bdid:/iu.test(text)) throw new Error(`Enter public ${key} text (1–${max} characters, no DIDs or control characters).`);
    return text;
  }
  const card: Card = { team: field('team', 28), role: field('role', 35), skills: field('skills', 50) };
  if (input.code !== undefined) card.code = requireCode(input.code);
  return card;
}

function publicBase(base: string) {
  const url = new URL(base);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('An HTTP(S) site URL is required.');
  url.search = '';
  return url;
}

export function cardUrl(base: string, card: Card): URL {
  const url = publicBase(base);
  url.hash = `card=${new URLSearchParams(makeCard(card))}`;
  return url;
}

export function checkUrl(base: string, code: string): URL {
  const url = publicBase(base);
  url.hash = `check=${requireCode(code)}`;
  return url;
}

export function readCheckCode(hash: string): string | null {
  return hash.startsWith('#check=') ? requireCode(hash.slice(7)) : null;
}

export function telegramInvite(target: URL, text = 'Try your DID with TeamSeal on the Terminal 3 testnet. Join @terminal3developer.') {
  const telegram = new URL('https://t.me/share/url');
  telegram.search = new URLSearchParams({ text, url: target.href }).toString();
  return telegram;
}

export function readCard(hash: string): Card | null {
  if (!hash.startsWith('#card=')) return null;
  if (hash.length > 1500) throw new Error('This card link is too long.');
  return makeCard(Object.fromEntries(new URLSearchParams(hash.slice(6))));
}

export function shareLinks(card: Card, url: URL) {
  if (url.protocol !== 'https:' || /^(localhost|127\.|\[::1\])/i.test(url.hostname)) throw new Error('Social sharing needs a public HTTPS deployment.');
  const target = card.code ? checkUrl(url.href, card.code) : url;
  const text = `Looking for Teammate · ${card.team}\nRole: ${card.role}\nSkills: ${card.skills}${card.code ? '\nTry a QA match check:' : ''}`;
  const x = new URL('https://twitter.com/intent/tweet');
  x.search = new URLSearchParams({ text: `${text}\n@terminal3io`, url: target.href }).toString();
  const telegram = new URL('https://t.me/share/url');
  telegram.search = new URLSearchParams({ text: `${text}\n@terminal3developer`, url: target.href }).toString();
  return { x, telegram };
}
