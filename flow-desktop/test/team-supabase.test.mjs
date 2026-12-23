// The Supabase backend against a small stand-in for Supabase's web API: what happens when the server
// says the sign-in has expired (it can do so before this PC expects it, when the PC's clock is slow).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { supabaseBackend } = require('../src/team-supabase.js');

const servers = [];
after(() => { for (const s of servers) { s.closeAllConnections(); s.close(); } });

const jwt = n => [{ alg: 'HS256', typ: 'JWT' }, { sub: 'u1', n, exp: Math.floor(Date.now() / 1000) + 3600 }]
  .map(x => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.') + '.c2ln';

/** A signed-in backend on its own server. `state` steers and records what the server does. */
async function signedIn() {
  const state = { valid: '', n: 0, refreshes: 0, reads: 0, refresh: 'ok' };
  const session = () => {
    state.valid = jwt(++state.n);
    return { access_token: state.valid, refresh_token: `r${state.n}`, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u1', aud: 'authenticated', email: 'o@example.com' } };
  };
  const server = http.createServer((req, res) => {
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.url.includes('/auth/v1/token')) {
      if (!req.url.includes('refresh_token')) return send(200, session());
      state.refreshes++;
      if (state.refresh === 'offline') return req.socket.destroy();
      if (state.refresh === 'refused') return send(400, { code: 'refresh_token_not_found', error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' });
      return send(200, session());
    }
    state.reads++;
    if (req.headers.authorization !== `Bearer ${state.valid}`) return send(401, { code: 'PGRST303', message: 'JWT expired', details: null, hint: null });
    send(200, []);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  const kept = new Map();
  const storage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); }, removeItem: k => { kept.delete(k); } };
  const backend = supabaseBackend({ url: `http://127.0.0.1:${server.address().port}`, key: 'anon' }, storage);
  await backend.signIn('o@example.com', 'secret123');
  return { state, backend, kept };
}

test('a sign-in the server calls expired is renewed, and the request goes through', async () => {
  const { state, backend } = await signedIn();
  state.valid = 'expired on the server';
  assert.deepEqual(await backend.myTasks('t1'), []);
  assert.equal(state.refreshes, 1);
});

test('several requests at once renew the sign-in only once', async () => {
  const { state, backend } = await signedIn();
  state.valid = 'expired on the server';
  await Promise.all([backend.myTasks('t1'), backend.members('t1'), backend.teamTasks('t1', { older: true })]);
  assert.equal(state.refreshes, 1);
});

test('a sign-in the server refuses to renew is reported as expired, without trying forever', async () => {
  const { state, backend } = await signedIn();
  state.valid = 'expired on the server'; state.refresh = 'refused';
  await assert.rejects(backend.myTasks('t1'), /JWT expired/);
  assert.equal(state.refreshes, 1);
  assert.equal(state.reads, 1);
});

test('losing the network while renewing counts as offline, and keeps the sign-in', async () => {
  const { state, backend, kept } = await signedIn();
  state.valid = 'expired on the server'; state.refresh = 'offline';
  await assert.rejects(backend.myTasks('t1'), /fetch failed/);
  assert.ok(kept.get('flow-team'), 'the saved sign-in is still there');
});
