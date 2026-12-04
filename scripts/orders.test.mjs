import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { orderDay } from '../orders/pricing.mjs';

const catalogUrl = new URL('../site/data.js', import.meta.url).href;
const hook = registerHooks({
  load(url, context, next) {
    if (url !== catalogUrl) return next(url, context);
    return { format: 'module', shortCircuit: true, source: 'export default ' + JSON.stringify(readFileSync(new URL(url), 'utf8')) };
  }
});
const { default: worker } = await import('../orders/worker.mjs');
hook.deregister();
const host = 'https://orders.example.com';
const origin = 'https://romic.co.il';

function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../orders/schema.sql', import.meta.url), 'utf8'));
  const DB = { prepare(sql) {
    return { bind(...args) {
      const indexed = Object.fromEntries(args.map((arg, index) => [index + 1, arg]));
      const parameters = sql.includes('?1') ? [indexed] : args;
      const statement = sqlite.prepare(sql);
      return { first: () => statement.get(...parameters), run: () => statement.run(...parameters),
        all: () => ({ results: statement.all(...parameters) }) };
    } };
  } };
  return { DB, sqlite };
}
function payload() {
  return { orderKey: crypto.randomUUID(), productIds: ['bali'], method: 'delivery', language: 'he',
    coupon: 'ROMICGIRLS30', expectedTotal: 254, details: {
      fullName: 'Test <script>', phone: '0500000000', email: 'test@example.com', city: 'גבעתיים', street: 'בדיקה', house: '1'
    } };
}
function submit(body, env) {
  return worker.fetch(new Request(host + '/api/orders', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body) }), env);
}

test('order number switches at Israel midnight in summer and winter', () => {
  assert.equal(orderDay(Date.parse('2026-12-03T21:59:59Z')), '03122026');
  assert.equal(orderDay(Date.parse('2026-12-03T22:00:00Z')), '04122026');
  assert.equal(orderDay(Date.parse('2026-07-03T21:00:00Z')), '04072026');
});

test('parallel checkout requests allocate unique sequences and retries reuse an order', async () => {
  const { DB, sqlite } = database();
  const orders = Array.from({ length: 12 }, payload);
  const replies = await Promise.all([...orders, orders[0]].map(order => submit(order, { DB })));
  assert.ok(replies.every(reply => reply.status === 200));
  const saved = await Promise.all(replies.map(reply => reply.json()));
  assert.equal(new Set(saved.map(order => order.id)).size, 12);
  assert.deepEqual(saved[0], saved.at(-1));
  assert.ok(saved.some(order => order.id === orderDay(Date.now()) + '04'));
  assert.equal((await submit({ ...orders[0], details: { ...orders[0].details, fullName: 'Other' } }, { DB })).status, 409);
  assert.equal((await submit({ ...payload(), expectedTotal: 1 }, { DB })).status, 409);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM orders').get().total, 12);
  sqlite.close();
});

test('dashboard and payment mutation enforce signed account identity and origin', async t => {
  const { DB, sqlite } = database();
  const env = { DB, ACCESS_ISSUER: 'https://romic-test.cloudflareaccess.com', ACCESS_AUDIENCE: 'test-audience' };
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const key = { ...await exportJWK(publicKey), kid: 'test-key', alg: 'RS256' };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ keys: [key] }));
  const sign = (email, audience = env.ACCESS_AUDIENCE) => new SignJWT({ email }).setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(env.ACCESS_ISSUER).setAudience(audience).setSubject('test').setExpirationTime('2m').sign(privateKey);
  const token = await sign('romic.brand@gmail.com');
  const order = await (await submit(payload(), env)).json();
  const visit = (claim, path = '/orders', init = {}) => worker.fetch(new Request(host + path, {
    ...init, headers: { ...(claim && { 'Cf-Access-Jwt-Assertion': claim }), ...init.headers }
  }), env);
  assert.equal((await visit(null)).status, 403);
  assert.equal((await visit(await sign('other@example.com'))).status, 403);
  assert.equal((await visit(await sign('romic.brand@gmail.com', 'wrong-audience'))).status, 403);
  const dashboard = await visit(token);
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.headers.get('Cache-Control'), 'no-store');
  assert.match(await dashboard.text(), /Test &lt;script&gt;/);
  const mark = (claim, requestOrigin) => visit(claim, '/orders/paid', {
    method: 'POST', headers: { Origin: requestOrigin }, body: new URLSearchParams({ id: order.id })
  });
  assert.equal((await mark(null, host)).status, 403);
  assert.equal((await mark(token, origin)).status, 403);
  assert.equal((await mark(token, host)).status, 303);
  assert.match(await (await visit(token)).text(), /אישור תשלום/);
  sqlite.close();
});
