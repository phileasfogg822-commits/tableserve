// TableServe Windows — API verification against the cloud.
// Usage:
//   node scripts/verify-api.mjs                  — live cloud (default http://72.61.115.120:8110):
//       read checks + one order placed then CANCELLED (no bill, no money moved).
//   node scripts/verify-api.mjs --full --local   — full end-to-end incl. bill +
//       receipt + review against a SCRATCH local copy of the cloud server
//       (fresh temp database; does not touch the live cloud or the dev DB).
// Demo logins are the cloud's published demo-only credentials; override with
// env TS_OWNER_PASS / TS_WAITER_PASS / TS_COOK_PASS / TS_CASHIER_PASS.
import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LIVE_BASE = process.env.TABLESERVE_API_BASE || 'http://72.61.115.120:8110';
const SLUG = process.env.TABLESERVE_SLUG || 'spice-house';
const FULL = process.argv.includes('--full');
const LOCAL = process.argv.includes('--local');
const PASS = {
  owner: process.env.TS_OWNER_PASS || 'owner123',
  manager: process.env.TS_MANAGER_PASS || 'manager123',
  waiter1: process.env.TS_WAITER_PASS || 'waiter123',
  cook: process.env.TS_COOK_PASS || 'cook123',
  cashier: process.env.TS_CASHIER_PASS || 'cashier123',
};

let base = LIVE_BASE;
let serverProc = null;
let results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) process.exitCode = 1;
}

async function req(p, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${base}/api/r/${SLUG}${p}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${p} → ${res.status} ${data.error || ''}`);
  return data;
}
async function loginAs(user) {
  const d = await req('/auth/login', { method: 'POST', body: { username: user, password: PASS[user] } });
  return d.token;
}

async function startLocalCloud() {
  // Scratch copy of the cloud server in a temp dir: same code, fresh empty
  // data dir (seeded on boot), its own port. Nothing here touches the live
  // cloud or ~/workspace/tableserve/data.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-verify-'));
  const cloudDir = path.resolve(process.env.HOME, 'workspace/tableserve');
  fs.cpSync(path.join(cloudDir, 'server'), path.join(tmp, 'server'), { recursive: true });
  fs.cpSync(path.join(cloudDir, 'package.json'), path.join(tmp, 'package.json'));
  fs.symlinkSync(path.join(cloudDir, 'node_modules'), path.join(tmp, 'node_modules'), 'dir');
  const port = 8129;
  serverProc = spawn('node', ['server/index.js'], { cwd: tmp, env: { ...process.env, PORT: String(port), JWT_SECRET: 'verify-only-secret' }, stdio: 'pipe' });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try { const res = await fetch(`${base}/api/health`); if (res.ok) return; } catch { /* not up yet */ }
  }
  throw new Error('local scratch cloud did not start');
}

async function main() {
  if (LOCAL) {
    await startLocalCloud();
    check('scratch local cloud starts', true, base);
  }
  try {
    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    check('health', health.ok === true, `restaurants: ${(health.restaurants || []).join(', ')}`);

    const menu = await req('/menu');
    check('menu (public)', Array.isArray(menu.dishes) && menu.dishes.length > 0, `${menu.dishes.length} dishes, ${menu.categories.length} categories, ${menu.restaurant}`);
    const paneer = menu.dishes.find((d) => d.name === 'Paneer Tikka');
    const biryani = menu.dishes.find((d) => d.name === 'Veg Biryani');
    const lime = menu.dishes.find((d) => d.name === 'Fresh Lime');
    check('reel dishes present', !!(paneer && biryani && lime), [paneer?.name, biryani?.name, lime?.name].join(' + '));

    const tokens = {};
    for (const u of ['owner', 'manager', 'waiter1', 'cook', 'cashier']) {
      try { tokens[u] = await loginAs(u); check(`login ${u}`, true); }
      catch (e) { check(`login ${u}`, false, e.message); }
    }

    const floor = await req('/floor', { token: tokens.owner });
    check('floor (owner)', Array.isArray(floor) && floor.length > 0, `${floor.length} tables, e.g. ${floor[0]?.code} = ${floor[0]?.status}`);
    const kds = await req('/kds', { token: tokens.cook });
    check('KDS (cook)', kds.stations && ['Grill', 'Fry', 'Bar'].every((s) => s in kds.stations), 'stations Grill/Fry/Bar');
    const dash = await req('/admin/dashboard', { token: tokens.owner });
    check('dashboard (owner)', typeof dash.open_orders === 'number', `open_orders=${dash.open_orders} open_calls=${dash.open_calls}`);
    const report = await req('/admin/report', { token: tokens.cashier });
    check('daily report (cashier)', typeof report.total_sales === 'number', `total_sales Rs ${report.total_sales}, orders=${report.orders}`);
    const activity = await req('/admin/activity', { token: tokens.owner });
    check('activity log (owner)', Array.isArray(activity), `${activity.length} entries`);

    // Wrong-restaurant token must be rejected (slug binding).
    try {
      await req('/floor', { token: tokens.owner });
      const bad = await fetch(`${base}/api/r/lahore-grill/floor`, { headers: { Authorization: `Bearer ${tokens.owner}` } });
      check('slug-bound token rejected at other restaurant', bad.status === 403, `HTTP ${bad.status}`);
    } catch (e) { check('slug-bound token rejected at other restaurant', false, e.message); }

    // Guest flow: place order → KDS → Ready → call waiter → resolve → cancel (live) / bill (local full).
    const tableCode = floor[0]?.code || 'T01';
    const order = await req('/orders', { method: 'POST', body: { tableCode, items: [
      { dishId: paneer.id, qty: 1, size: paneer.sizes?.[0]?.label || 'Regular' },
      { dishId: biryani.id, qty: 1, size: biryani.sizes?.[0]?.label || 'Regular' },
      { dishId: lime.id, qty: 1, size: lime.sizes?.[0]?.label || 'Regular' },
    ], guestName: 'Windows verify', notes: 'verify-api test order' } });
    check('place order (guest)', !!order.order_no, `${order.order_no} subtotal Rs ${order.subtotal}`);
    const kds2 = await req('/kds', { token: tokens.cook });
    const seen = (kds2.orders || []).some((o) => o.id === order.id);
    check('order appears on KDS', seen, seen ? `stations: ${Object.entries(kds2.stations).filter(([, v]) => v.some((i) => i.order_id === order.id)).map(([k]) => k).join(', ')}` : 'not on KDS');
    const ready = await req(`/orders/${order.id}/status`, { method: 'PATCH', body: { status: 'Ready' }, token: tokens.cook });
    check('mark order Ready (cook)', ready.status === 'Ready');
    const call = await req('/calls', { method: 'POST', body: { tableCode } });
    check('call waiter (guest)', !!call.id, `call ${call.id} for ${tableCode}`);
    const calls = await req('/calls', { token: tokens.owner });
    check('call visible to staff', calls.some((c) => c.id === call.id), `${calls.length} open/ack calls`);
    await req(`/calls/${call.id}`, { method: 'PATCH', body: { status: 'resolved' }, token: tokens.owner });
    check('resolve call', true);

    if (FULL) {
      const bill = await req('/bills', { method: 'POST', body: { orderId: order.id, splitType: 'equal', people: 2, tipPct: 10, paymentMethod: 'Cash' }, token: tokens.cashier });
      check('bill: equal split, 10% tip, Cash', bill.receipt_no?.startsWith('RC-'), `${bill.receipt_no} total Rs ${bill.total} (subtotal ${bill.subtotal} + tip ${bill.tip}), split ${bill.split_details.map((s) => `P${s.person}: Rs ${s.amount}`).join(', ')}`);
      const receipt = await req(`/receipt/${bill.receipt_no}`);
      check('receipt', receipt.receipt_no === bill.receipt_no, receipt.receipt_no);
      const review = await req('/reviews', { method: 'POST', body: { orderId: order.id, stars: 5, comment: 'verify-api test review' } });
      check('review 5 stars', review.stars === 5);
      const tableOrders = await req(`/table/${tableCode}/orders`);
      check('table order history', tableOrders.some((o) => o.id === order.id), `${tableOrders.length} orders for ${tableCode}`);
    } else {
      const cancelled = await req(`/orders/${order.id}/status`, { method: 'PATCH', body: { status: 'Cancelled' }, token: tokens.owner });
      check('cancel test order (cleanup)', cancelled.status === 'Cancelled', `${order.order_no} cancelled — no bill, no money moved`);
    }
  } finally {
    if (serverProc) serverProc.kill();
  }
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed against ${base} (${LOCAL ? 'scratch local cloud' : 'LIVE cloud'})`);
  if (failed) process.exit(1);
}

main().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
