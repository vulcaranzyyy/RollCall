// The door: static files, the API and the live connection. All data lives in one Durable Object, close to Jakarta.
import { DurableObject } from 'cloudflare:workers';
import { createParish } from './parish.js';
import { placeOf } from './safety.js';

const API = '/functions/v1/app';
const LIVE = '/functions/v1/live';
const COOKIE = '__Host-misdinar';
const MAX_BODY = 400000;
const PHONES_PER_USER = 6;
// These check a password, which is slow on purpose, so a flood of them stops here and never reaches the data.
const SLOW = new Set(['login', 'ask_account', 'setup']);
const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=31536000',
};

const json = (reply, status = 200, headers = {}) => new Response(JSON.stringify(reply), { status, headers: { ...HEADERS, 'Content-Type': 'application/json', ...headers } });
const addressOf = (request) => placeOf(request.headers.get('CF-Connecting-IP') || '');
// The last one counts when an address names two actions, here and where it runs.
const actionOf = (url) => Object.fromEntries(url.searchParams).action;
const refuse = (status = 400) => json({ error: 'request_failed' }, status);
const tokenOf = (request) => (request.headers.get('Cookie') || '').split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || '';
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isLive = url.pathname === LIVE;
    if (!isLive && url.pathname !== API) return refuse(404);
    // Another website may not use a signed-in phone. The cookie is SameSite=Strict as well.
    const origin = request.headers.get('Origin');
    if ((origin && origin !== url.origin) || (isLive && !origin)) return refuse(403);
    if (request.method === 'POST') {
      const isJson = /^application\/json\b/i.test(request.headers.get('Content-Type') || '');
      const length = request.headers.get('Content-Length');
      if (!isJson || !length || !(Number(length) <= MAX_BODY)) return refuse(413);
      if (SLOW.has(actionOf(url)) && !(await env.DOOR.limit({ key: addressOf(request) })).success) return json({ error: 'too_many_tries' }, 429);
    } else if (request.method !== 'GET') return refuse(405);
    return env.PARISH.get(env.PARISH.idFromName('rafael'), { locationHint: 'apac' }).fetch(request);
  },
};

export class Parish extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.parish = createParish({
      // The database takes whole buffers only, not a view on a larger one.
      sql: (query, ...values) => ctx.storage.sql.exec(query, ...values.map((one) => (ArrayBuffer.isView(one) ? new Uint8Array(one).buffer : one))).toArray(),
      atomic: (work) => ctx.storage.transactionSync(work),
      setupCode: env.SETUP_CODE,
      notify: (isListener, exceptHash) => this.sockets().forEach(([socket, { hash, userId }]) => {
        const user = this.parish.userById(userId);
        if (user && hash !== exceptHash && isListener(user)) socket.send('changed');
      }),
      disconnect: (isGone) => this.sockets().filter(([, { hash }]) => isGone(hash)).forEach(([socket]) => socket.close(4001, 'signed out')),
    });
  }

  sockets() {
    return this.ctx.getWebSockets().map((socket) => [socket, socket.deserializeAttachment()]).filter(([socket, who]) => who && socket.readyState === WebSocket.OPEN);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === LIVE) return this.connect(request);
    const { action = '', ...params } = Object.fromEntries(url.searchParams);
    let body = {};
    if (request.method === 'POST') {
      try { body = JSON.parse(await request.text()); } catch { return refuse(); }
    }
    const { status, reply, file, cookie } = this.parish.handle({ method: request.method, action, params, body, token: tokenOf(request), address: addressOf(request) });
    if (file) return new Response(file, { headers: { ...HEADERS, 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' } });
    return json(reply, status, cookie ? { 'Set-Cookie': `${COOKIE}=${cookie.token}; Path=/; Max-Age=${cookie.seconds}; Secure; HttpOnly; SameSite=Strict` } : {});
  }

  /** The phone only hears "changed" and then asks for its own data, so nothing private travels here. */
  connect(request) {
    const who = this.parish.whoIs(tokenOf(request));
    if (!who) return json({ error: 'login_required' }, 401);
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return refuse(426);
    this.sockets().filter(([, { userId }]) => userId === who.userId).slice(0, 1 - PHONES_PER_USER).forEach(([socket]) => socket.close(4000, 'too many'));
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(who);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage() { /* phones have nothing to say here */ }
  webSocketClose(socket) { try { socket.close(); } catch { /* already closed */ } }
}
