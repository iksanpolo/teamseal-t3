const testnet = 'https://cn-api.sg.testnet.t3n.terminal3.io';
const routes = new Map([
  ['/api/trust-manifest', 'GET'],
  ['/status', 'GET'],
  ['/api/rpc', 'POST'],
]);
const sessionCookies = new Set(['t3_session', 'GCLB']);
const maxRpcBytes = 256 * 1024;

function cookieName(cookie) {
  return cookie.split('=', 1)[0].trim();
}

export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  const method = routes.get(url.pathname);
  if (!method) return next();
  if (request.method !== method) return new Response(null, { status: 405, headers: { Allow: method } });

  const headers = new Headers();
  let body;
  if (method === 'POST') {
    if (request.headers.get('Origin') !== url.origin) return new Response(null, { status: 403 });
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') {
      return new Response(null, { status: 415 });
    }
    if (Number(request.headers.get('Content-Length')) > maxRpcBytes) return new Response(null, { status: 413 });
    body = await request.arrayBuffer();
    if (body.byteLength > maxRpcBytes) return new Response(null, { status: 413 });

    for (const name of ['Content-Type', 'Session-Id']) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    // A new handshake must prove the current wallet rather than reuse a previous login.
    const sessionId = headers.get('Session-Id');
    const cookies = (request.headers.get('Cookie') ?? '').split(';').filter(cookie => {
      const name = cookieName(cookie);
      return name === 'GCLB' || (name === 't3_session' && sessionId);
    });
    if (cookies.length) headers.set('Cookie', cookies.join(';'));
  }

  const upstream = new URL(url.pathname + url.search, testnet);
  const response = await fetch(upstream, { method, headers, body, redirect: 'manual' });
  const reply = new Headers({ 'Cache-Control': 'no-store' });
  for (const name of ['Content-Type', 'Session-Id', 'WWW-Authenticate', 'DPoP-Nonce']) {
    const value = response.headers.get(name);
    if (value) reply.set(name, value);
  }
  const setCookies = response.headers.getAll?.('Set-Cookie') ?? response.headers.getSetCookie();
  for (const cookie of setCookies) {
    if (sessionCookies.has(cookieName(cookie))) {
      reply.append('Set-Cookie', cookie.replace(/;\s*domain=[^;]*/gi, ''));
    }
  }
  return new Response(response.body, { status: response.status, headers: reply });
}
