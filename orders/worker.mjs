import { createRemoteJWKSet, jwtVerify } from 'jose';
import catalogSource from '../site/data.js';
import { priceOrder, orderDay } from './pricing.mjs';
import { insertOrder, findOrder } from './store.mjs';
import { adminPage } from './admin.mjs';

const catalog = JSON.parse(catalogSource.match(/const ROMIC_PRODUCTS\s*=\s*(\[[\s\S]*?\n\]);/)[1]);
const origins = new Set(['https://romic.co.il', 'https://www.romic.co.il']);
const adminEmail = 'romic.brand@gmail.com';
const securityHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
};
let accessKeys;

function json(data, status, origin) {
  return Response.json(data, { status, headers: { ...securityHeaders, 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } });
}

async function authorized(request, env) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  const issuer = env.ACCESS_ISSUER;
  if (!token || !env.ACCESS_AUDIENCE || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer || '')) return false;
  try {
    if (accessKeys?.issuer !== issuer) {
      accessKeys = { issuer, keys: createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer)) };
    }
    const { payload } = await jwtVerify(token, accessKeys.keys, {
      issuer, audience: env.ACCESS_AUDIENCE, algorithms: ['RS256'], requiredClaims: ['exp', 'sub']
    });
    return payload.email === adminEmail;
  } catch {
    return false;
  }
}

function validDetails(details, method) {
  if (!details || typeof details !== 'object') return null;
  const limits = { fullName:120, phone:25, email:254, extras:400 };
  if (method === 'delivery') Object.assign(limits, { city:100, street:120, house:20, apartment:20, floor:20, entrance:20, deliveryNotes:400 });
  const fields = {};
  for (const [key, limit] of Object.entries(limits)) {
    const value = details[key] ?? '';
    if (typeof value !== 'string' || value.length > limit) return null;
    fields[key] = value.trim();
  }
  const required = method === 'delivery' ? ['fullName', 'city', 'street', 'house'] : ['fullName'];
  if (required.some(key => !fields[key]) || !/^\+?[\d ()-]+$/.test(fields.phone)
    || fields.phone.replace(/\D/g, '').length < 8 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) return null;
  return fields;
}

async function readJson(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json') || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let body = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 8192) { await reader.cancel(); return null; }
    body += decoder.decode(value, { stream: true });
  }
  try { return JSON.parse(body + decoder.decode()); } catch { return null; }
}

async function createOrder(request, env, origin) {
  const body = await readJson(request);
  const { orderKey, productIds, method, language, coupon, expectedTotal } = body || {};
  if (typeof orderKey !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(orderKey)
    || !Array.isArray(productIds) || !productIds.length || productIds.length > 50
    || productIds.some(id => typeof id !== 'string' || !/^[a-z0-9-]+(?::[a-z0-9-]+)?$/.test(id))
    || !['pickup', 'delivery'].includes(method) || !['he', 'en'].includes(language)
    || !Number.isFinite(expectedTotal) || (coupon !== undefined && typeof coupon !== 'string')) {
    return json({ error: 'invalid_order' }, 400, origin);
  }
  const details = validDetails(body.details, method);
  if (!details) return json({ error: 'invalid_details' }, 400, origin);

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({
    details, productIds, method, language, coupon, expectedTotal
  })));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const lookup = env.DB.prepare(findOrder).bind(orderKey);
  let row = await lookup.first();
  if (!row) {
    const now = Date.now();
    const priced = priceOrder(catalog, productIds, coupon, method, language, now);
    if (!priced || Math.round(expectedTotal * 100) !== priced.total) return json({ error: 'price_changed' }, 409, origin);
    await env.DB.prepare(insertOrder).bind(orderDay(now), orderKey, hash, new Date(now).toISOString(), priced.total,
      JSON.stringify({ details, method, language, ...priced })).run();
    row = await lookup.first();
  }
  if (!row) return json({ error: 'temporarily_unavailable' }, 503, origin);
  if (row.request_hash !== hash) return json({ error: 'order_conflict' }, 409, origin);
  return json({ id: row.id, total: row.total_cents / 100, status: row.paid_at ? 'paid' : 'pending_payment' }, 200, origin);
}

async function admin(request, env, url) {
  if (!(await authorized(request, env))) return new Response('גישה מורשית בלבד', { status: 403, headers: securityHeaders });
  if (url.pathname === '/orders/paid' && request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin) return new Response(null, { status: 403, headers: securityHeaders });
    const id = (await request.formData()).get('id');
    if (typeof id !== 'string' || !/^\d{10,}$/.test(id)) return new Response(null, { status: 400, headers: securityHeaders });
    await env.DB.prepare('UPDATE orders SET paid_at = ? WHERE id = ? AND paid_at IS NULL').bind(new Date().toISOString(), id).run();
    return new Response(null, { status: 303, headers: { ...securityHeaders, Location: `/orders?id=${id}` } });
  }
  if (url.pathname !== '/orders' || request.method !== 'GET') return new Response(null, { status: 404, headers: securityHeaders });
  const search = url.searchParams.get('id') || '';
  const before = url.searchParams.get('before') || '';
  const result = search
    ? await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(search).all()
    : await env.DB.prepare(`SELECT rowid, * FROM orders WHERE (?1 = '' OR rowid < CAST(?1 AS INTEGER)) ORDER BY rowid DESC LIMIT 51`).bind(before).all();
  const rows = result.results.slice(0, 50);
  return new Response(adminPage(rows, result.results.length > 50 ? rows.at(-1).rowid : '', search), {
    headers: { ...securityHeaders, 'Content-Type': 'text/html; charset=utf-8' }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/orders')) return admin(request, env, url);
    const origin = request.headers.get('Origin');
    if (url.pathname !== '/api/orders' || !origins.has(origin)) return new Response(null, { status: 404, headers: securityHeaders });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin'
    } });
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, origin);
    try { return await createOrder(request, env, origin); }
    catch { return json({ error: 'temporarily_unavailable' }, 503, origin); }
  }
};
