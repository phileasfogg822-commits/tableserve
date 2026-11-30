// TableServe v2 — multi-tenant cloud core.
// One SQLite file per restaurant (data/restaurants/<slug>.db); a tiny central
// registry (data/registry.db) holds only slug/name/status. Every API call is
// scoped by restaurant slug: /api/r/:slug/...  Legacy /api/... routes still
// work and default to Spice House, so old QR codes keep working.
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import QRCode from 'qrcode';
import nodemailer from 'nodemailer';
import {
  ensureBoot, openTenant, getRestaurant, listRestaurants, createRestaurant,
  platformUser, normalizeRole, ROLES, tableByCode, getSetting, setSetting,
  dishRow, orderWithItems, floorStatus, waiterTableIds, logActivity, fmtRs, notify,
  checkReadyReminders, readyMin, readyOverdue, setSession,
} from './db.js';

ensureBoot();

const app = express();
const PORT = process.env.PORT || 8110;
const JWT_SECRET = process.env.JWT_SECRET || 'tableserve-dev-secret-change-me';
app.use(express.json({ limit: '1mb' }));

const nowIso = () => new Date().toISOString();
const elapsedMin = (iso) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
const baseUrl = (req) => (process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

// ---------- tenant resolution ----------
function tenantMiddleware(req, res, next) {
  const slug = (req.params.slug || 'spice-house').toLowerCase();
  try { req.db = openTenant(slug); req.slug = slug; next(); }
  catch { return res.status(404).json({ error: 'Restaurant not found' }); }
}

// ---------- auth ----------
function auth(roles = []) {
  return (req, res, next) => {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Login required' });
    try {
      const p = jwt.verify(token, JWT_SECRET);
      const role = normalizeRole(p.role);
      // A token is bound to its restaurant: it cannot be replayed at another one.
      const tokenSlug = (p.slug || 'spice-house').toLowerCase();
      if (tokenSlug !== req.slug) return res.status(403).json({ error: 'This login belongs to a different restaurant' });
      if (roles.length && !roles.includes(role)) return res.status(403).json({ error: 'Role not allowed' });
      req.user = { ...p, role };
      next();
    } catch { return res.status(401).json({ error: 'Invalid session' }); }
  };
}
// Optional auth: guests may call without a token; if a token IS sent it is checked.
function optionalAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return next();
  try {
    const p = jwt.verify(token, JWT_SECRET);
    req.user = { ...p, role: normalizeRole(p.role) };
    next();
  } catch { return res.status(401).json({ error: 'Invalid session' }); }
}
function platformAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Login required' });
  try {
    const p = jwt.verify(token, JWT_SECRET);
    if (p.platform !== true) return res.status(403).json({ error: 'Platform admin only' });
    req.platformUser = p; next();
  } catch { return res.status(401).json({ error: 'Invalid session' }); }
}

// ---------- GDPR: privacy notice (per restaurant) ----------
function privacyNotice(db, slug) {
  const name = getSetting(db, 'restaurant_name', 'TableServe Restaurant');
  return {
    restaurant: name, slug,
    controller: `${name} — the restaurant you are ordering from. The restaurant is the data controller for your order; TableServe is the software it runs on.`,
    hosting: 'Data is stored on TableServe servers on a VPS in Kuala Lumpur, Malaysia (Hostinger). Your data does not leave that server except for an e-receipt email you ask for, which goes to the email address you give.',
    what_we_collect: [
      'Table code and the dishes you order, so the kitchen can cook them and staff can bill your table.',
      'An optional name and kitchen notes, only if you type them.',
      'An optional email address, only if you ask for an e-receipt.',
      'A star rating and optional comment, only if you leave a review (your name is never published with it).',
    ],
    what_we_do_not_collect: 'No guest account, no phone number, no location, no payment card details (payments are recorded by method only — Cash, Bank Transfer, Card, Google Pay, EasyPaisa, JazzCash). No trackers, no analytics, no advertising cookies, no third-party fonts or requests in the guest flow.',
    why: 'To take your order, cook it, bill your table and, if you ask, email your receipt.',
    retention: 'Orders and bills are kept for up to 24 months for accounting, then deleted. Reviews are kept until you ask for them to be removed. Wi-Fi and rewards data is per-table, not per-person.',
    your_rights: 'Ask any member of staff (or the restaurant owner) for a copy of your data or for it to be deleted — the owner can export or erase a table’s data from the staff screen (Privacy / GDPR). You can also simply not give a name or email: ordering works without either.',
    consent_review: 'Leaving a review is optional. By ticking the box on the review form you agree your star rating and comment may be shown to restaurant staff.',
    contact: 'Speak to the restaurant manager on site, or the restaurant owner, for any privacy question.',
  };
}

// ---------- platform / registry routes (before the tenant router) ----------
app.get('/api/health', (req, res) => res.json({ ok: true, restaurants: listRestaurants().map(r => r.slug), time: nowIso() }));
app.get('/api/restaurants', (req, res) => res.json(listRestaurants()));
app.post('/api/platform/login', (req, res) => {
  const { username, password } = req.body || {};
  const u = platformUser(username);
  if (!u || !bcrypt.compareSync(password || '', u.password_hash)) return res.status(401).json({ error: 'Invalid username or password' });
  const token = jwt.sign({ username: u.username, platform: true, role: 'platform_admin' }, JWT_SECRET, { expiresIn: '12h' });
  res.json({ token, user: { username: u.username, role: 'platform_admin' } });
});
app.post('/api/restaurants', platformAuth, (req, res) => {
  try {
    const r = createRestaurant(req.body?.slug, req.body?.name);
    res.status(201).json(r);
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ---------- tenant router (all restaurant-scoped routes) ----------
const r = express.Router({ mergeParams: true });

r.get('/health', (req, res) => res.json({ ok: true, restaurant: getSetting(req.db, 'restaurant_name'), slug: req.slug, time: nowIso() }));
r.get('/privacy', (req, res) => res.json(privacyNotice(req.db, req.slug)));
r.get('/menu', (req, res) => {
  const rows = req.db.prepare('SELECT * FROM dishes WHERE available=1 ORDER BY category, id').all().map(dishRow);
  res.json({ restaurant: getSetting(req.db, 'restaurant_name'), slug: req.slug, categories: [...new Set(rows.map(d => d.category))], dishes: rows });
});
r.get('/table/:code', (req, res) => {
  const t = tableByCode(req.db, req.params.code);
  if (!t) return res.status(404).json({ error: 'Table not found' });
  const points = req.db.prepare('SELECT COALESCE(SUM(points),0) s FROM points WHERE table_id=?').get(t.id).s;
  res.json({ ...t, points, wifi_ssid: getSetting(req.db, 'wifi_ssid'), wifi_password: getSetting(req.db, 'wifi_password'), restaurant: getSetting(req.db, 'restaurant_name'), slug: req.slug });
});
r.get('/table/:code/qr', async (req, res) => {
  const t = tableByCode(req.db, req.params.code);
  if (!t) return res.status(404).json({ error: 'Table not found' });
  const url = `${baseUrl(req)}/r/${req.slug}/t/${t.code}`;
  const dataUrl = await QRCode.toDataURL(url, { width: 400, margin: 1 });
  res.json({ table: t.code, url, qr: dataUrl, slug: req.slug });
});

// ---------- orders (guest) ----------
// TABLE SESSIONS — the printed QR never changes; the session behind it
// does. A table's session is 'closed' | 'pending' | 'active'. No order
// reaches the waiter/cook unless the customer is inside the restaurant,
// seated at that specific table: the first order at a table with no active
// session is HELD (status 'Pending') — it never appears on the KDS and the
// cook never sees it — until that table's waiter confirms the customer is
// seated (POST /orders/:id/confirm) or opens the table proactively
// (POST /tables/:code/open). A staff order (waiter/owner/manager taking
// the order at the table — recognised by the staff token on the request)
// confirms by itself: the waiter is standing at the table. Cooks and
// cashiers never place orders. No PIN, no GPS, no Wi-Fi check anywhere.
r.post('/orders', optionalAuth, (req, res) => {
  const db = req.db;
  const { tableCode, items, guestName = '', notes = '' } = req.body || {};
  const t = tableByCode(db, tableCode || '');
  if (!t) return res.status(400).json({ error: 'Unknown table code' });
  const staffOrder = !!req.user && ['waiter', 'owner', 'manager'].includes(req.user.role);
  if (req.user && !staffOrder) return res.status(403).json({ error: 'Role not allowed' });
  if (staffOrder && req.user.role === 'waiter') {
    const ids = waiterTableIds(db, req.user);
    if (ids && !ids.includes(t.id)) return res.status(403).json({ error: 'That table is not yours' });
  }
  const session = t.session_status || 'closed';
  if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'Cart is empty' });
  let subtotal = 0; const lines = [];
  for (const it of items) {
    const d = db.prepare('SELECT * FROM dishes WHERE id=? AND available=1').get(it.dishId);
    if (!d) return res.status(400).json({ error: `Dish ${it.dishId} unavailable` });
    const sizes = JSON.parse(d.sizes || '[]');
    const size = sizes.find(s => s.label === it.size) || sizes[0] || { label: '', add: 0 };
    const price = d.price + (size.add || 0);
    const qty = Math.max(1, Math.min(20, parseInt(it.qty) || 1));
    subtotal += price * qty;
    lines.push({ dish_id: d.id, name: d.name, price, qty, size: size.label, station: d.station, notes: it.notes || '' });
  }
  // ONE OPEN ORDER PER TABLE: if this table already has an open order
  // (anything except Paid / Cancelled), add the new items to THAT order
  // instead of creating a second one — same order_no, combined items.
  // The LATEST open order is the current session (a table can hold a
  // stale older open order from before this rule — the newest one wins).
  const existing = db.prepare("SELECT * FROM orders WHERE table_id=? AND status NOT IN ('Paid','Cancelled','Closed') ORDER BY created_at DESC, id DESC LIMIT 1").get(t.id);
  if (existing) {
    const insItem = db.prepare('INSERT INTO order_items (order_id,dish_id,name,price,qty,size,station,notes) VALUES (?,?,?,?,?,?,?,?)');
    for (const l of lines) {
      const ex = db.prepare('SELECT * FROM order_items WHERE order_id=? AND dish_id=? AND size=?').get(existing.id, l.dish_id, l.size);
      if (ex) db.prepare('UPDATE order_items SET qty=qty+? WHERE id=?').run(l.qty, ex.id);
      else insItem.run(existing.id, l.dish_id, l.name, l.price, l.qty, l.size, l.station, l.notes);
    }
    const newSubtotal = db.prepare('SELECT COALESCE(SUM(price*qty),0) s FROM order_items WHERE order_id=?').get(existing.id).s;
    // New items need cooking again: a Ready/Served order goes back to Preparing.
    let newStatus = (existing.status === 'Ready' || existing.status === 'Served') ? 'Preparing' : existing.status;
    // A held order is confirmed the moment the waiter opens the table (or
    // takes the order at it): it becomes a real order and goes to the KDS.
    // Otherwise a held order stays held — more items, still no kitchen.
    let confirmedNow = false;
    if (existing.status === 'Pending' && (staffOrder || session === 'active')) { newStatus = 'New'; confirmedNow = true; }
    db.prepare("UPDATE orders SET subtotal=?, status=?, guest_name=CASE WHEN ?<>'' THEN ? ELSE guest_name END, notes=CASE WHEN ?<>'' THEN ? ELSE notes END, updated_at=datetime('now') WHERE id=?")
      .run(newSubtotal, newStatus, guestName, guestName, notes, notes, existing.id);
    if (confirmedNow) setSession(db, t.id, 'active', req.user?.username || '');
    else if (existing.status === 'Pending') setSession(db, t.id, 'pending');
    else if (session === 'closed') setSession(db, t.id, 'active', req.user?.username || '');
    // The bill changed: any unpaid generated bill for this order is void, so
    // it must be generated again from the new total.
    const voided = db.prepare("SELECT id FROM bills WHERE order_id=? AND status='generated'").all(existing.id);
    for (const v of voided) {
      db.prepare("DELETE FROM notifications WHERE bill_id=? AND kind='bill_generated'").run(v.id);
      db.prepare('DELETE FROM bills WHERE id=?').run(v.id);
    }
    logActivity(db, null, 'order_merged', `${existing.order_no} + ${lines.length} item line(s), subtotal ${fmtRs(newSubtotal)}`);
    // A held order must NEVER notify the cook — the kitchen does not exist
    // for it until the waiter confirms. The waiter hears about every
    // addition either way.
    if (existing.status === 'Pending' && !confirmedNow) {
      notify(db, { audience: 'waiter', tableId: t.id, orderId: existing.id, kind: 'order_placed', message: `📋 ${t.name} added to held order ${existing.order_no} — ${lines.map(l => `${l.qty}× ${l.name}`).join(', ')} (still waiting for seating confirmation)` });
    } else {
      notify(db, { audience: 'cook', tableId: t.id, orderId: existing.id, kind: 'order_placed', message: `🍳 More items for ${existing.order_no} — ${t.name}: ${lines.map(l => `${l.qty}× ${l.name}`).join(', ')} (now ${fmtRs(newSubtotal)})` });
      notify(db, { audience: 'waiter', tableId: t.id, orderId: existing.id, kind: 'order_placed', message: `📋 ${t.name} added to ${existing.order_no} — ${lines.map(l => `${l.qty}× ${l.name}`).join(', ')} (now ${fmtRs(newSubtotal)})` });
    }
    return res.json({ ...orderWithItems(db, db.prepare('SELECT * FROM orders WHERE id=?').get(existing.id)), merged: true, held: newStatus === 'Pending' });
  }
  // Order numbers come from the HIGHEST existing number, not COUNT(*) —
  // COUNT collides after old orders are deleted (e.g. live: 4 orders left
  // but TS-0005 already exists, so COUNT+1 tried TS-0005 again → 500).
  const n = db.prepare("SELECT COALESCE(MAX(CAST(substr(order_no, 4) AS INTEGER)), 0) m FROM orders").get().m + 1;
  const orderNo = `TS-${String(n).padStart(4, '0')}`;
  const ins = db.prepare('INSERT INTO orders (order_no,table_id,guest_name,status,notes,subtotal) VALUES (?,?,?,?,?,?)');
  // First order at a table with no active session is HELD (Pending): it
  // does not exist for the kitchen until the waiter confirms the customer
  // is seated at that table. A staff order, or a table whose session is
  // already active, goes straight to New.
  const held = !staffOrder && session !== 'active';
  const startStatus = held ? 'Pending' : 'New';
  const row = ins.run(orderNo, t.id, guestName, startStatus, notes, subtotal);
  if (held) setSession(db, t.id, 'pending');
  else if (session !== 'active') setSession(db, t.id, 'active', req.user?.username || '');
  const insItem = db.prepare('INSERT INTO order_items (order_id,dish_id,name,price,qty,size,station,notes) VALUES (?,?,?,?,?,?,?,?)');
  for (const l of lines) insItem.run(row.lastInsertRowid, l.dish_id, l.name, l.price, l.qty, l.size, l.station, l.notes);
  if (held) {
    // Held: ONLY the waiter is told — and told to check the table first.
    // The cook hears nothing; the order is not on the KDS.
    notify(db, { audience: 'waiter', tableId: t.id, orderId: row.lastInsertRowid, kind: 'confirm_seating', message: `👋 New order ${orderNo} at ${t.name} needs seating confirmation — ${lines.map(l => `${l.qty}× ${l.name}`).join(', ')} (${fmtRs(subtotal)}), placed ${new Date().toLocaleTimeString()}. Confirm they are seated at the RIGHT table!` });
  } else {
    // Order placed: the kitchen and the waiter are NOTIFIED (KDS alone is not
    // a notification) — cook sees it in their alerts, waiter in theirs.
    notify(db, { audience: 'cook', tableId: t.id, orderId: row.lastInsertRowid, kind: 'order_placed', message: `🍳 New order ${orderNo} — ${t.name}: ${lines.map(l => `${l.qty}× ${l.name}`).join(', ')} (${fmtRs(subtotal)})` });
    notify(db, { audience: 'waiter', tableId: t.id, orderId: row.lastInsertRowid, kind: 'order_placed', message: `📋 New order ${orderNo} at ${t.name} — ${lines.length} item line(s), ${fmtRs(subtotal)}` });
  }
  res.status(201).json({ ...orderWithItems(db, db.prepare('SELECT * FROM orders WHERE id=?').get(row.lastInsertRowid)), merged: false, held });
});
r.get('/orders/:id', (req, res) => {
  const o = req.db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  res.json(orderWithItems(req.db, o));
});
r.get('/table/:code/orders', (req, res) => {
  const t = tableByCode(req.db, req.params.code);
  if (!t) return res.status(404).json({ error: 'Table not found' });
  // Guests see ONLY the current session: at most ONE order — the LATEST
  // order for the table, and only if it is open or Paid-but-not-yet-
  // closed. Old Paid orders from earlier sessions never come back: if the
  // latest order is Closed/Cancelled, the table is fresh and NOTHING is
  // returned — even when an older Paid order is still sitting un-closed
  // behind it (that is exactly what happened live on Table 07). Ties on
  // created_at (SQLite stamps whole seconds) break on id, so the newest
  // order always wins. (Staff history is separate.)
  const latest = req.db.prepare('SELECT * FROM orders WHERE table_id=? ORDER BY created_at DESC, id DESC LIMIT 1').get(t.id);
  if (!latest || ['Cancelled', 'Closed'].includes(latest.status)) return res.json([]);
  res.json([orderWithItems(req.db, latest)]);
});

// ---------- table sessions: waiter confirms the seating ----------
// Confirm seating: a held (Pending) order becomes a real order (New) and
// the table's session becomes active — only then does the kitchen hear
// about it. The waiter confirms ONLY their own tables (owner/manager any
// table); the confirm screen shows table, items and time so the waiter
// confirms the RIGHT table. Every confirm/decline is logged.
r.post('/orders/:id/confirm', auth(['owner', 'manager', 'waiter']), (req, res) => {
  const db = req.db;
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (o.status !== 'Pending') return res.status(400).json({ error: `Order is ${o.status} — only a held (Pending) order can be confirmed` });
  if (req.user.role === 'waiter') {
    const ids = waiterTableIds(db, req.user);
    if (ids && !ids.includes(o.table_id)) return res.status(403).json({ error: 'That table is not yours' });
  }
  db.prepare("UPDATE orders SET status='New', updated_at=datetime('now') WHERE id=?").run(o.id);
  setSession(db, o.table_id, 'active', req.user.username);
  const order = orderWithItems(db, db.prepare('SELECT * FROM orders WHERE id=?').get(o.id));
  const table = db.prepare('SELECT * FROM tables WHERE id=?').get(o.table_id);
  logActivity(db, req.user, 'session_confirm', `${o.order_no} confirmed at ${table?.name || o.table_id} by ${req.user.username} — session active`);
  notify(db, { audience: 'cook', tableId: o.table_id, orderId: o.id, kind: 'order_placed', message: `🍳 Order ${o.order_no} confirmed — ${table?.name || o.table_id}: ${order.items.map(i => `${i.qty}× ${i.name}`).join(', ')} (${fmtRs(o.subtotal)})` });
  notify(db, { audience: 'waiter', tableId: o.table_id, orderId: o.id, kind: 'order_confirmed', message: `✅ ${o.order_no} at ${table?.name || o.table_id} confirmed — in the kitchen now.` });
  notify(db, { audience: 'customer', tableId: o.table_id, orderId: o.id, kind: 'order_confirmed', message: `✅ Your table is confirmed — order ${o.order_no} is in the kitchen!` });
  res.json(order);
});
// Decline seating: nobody is at that table (wrong-table scan, or ordering
// from home) — the held order is cancelled, never reaches the kitchen, and
// the table's session goes back to closed.
r.post('/orders/:id/decline', auth(['owner', 'manager', 'waiter']), (req, res) => {
  const db = req.db;
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (o.status !== 'Pending') return res.status(400).json({ error: `Order is ${o.status} — only a held (Pending) order can be declined` });
  if (req.user.role === 'waiter') {
    const ids = waiterTableIds(db, req.user);
    if (ids && !ids.includes(o.table_id)) return res.status(403).json({ error: 'That table is not yours' });
  }
  db.prepare("UPDATE orders SET status='Cancelled', updated_at=datetime('now') WHERE id=?").run(o.id);
  setSession(db, o.table_id, 'closed');
  const table = db.prepare('SELECT * FROM tables WHERE id=?').get(o.table_id);
  logActivity(db, req.user, 'session_decline', `${o.order_no} declined at ${table?.name || o.table_id} by ${req.user.username} — no customer seated, session closed`);
  notify(db, { audience: 'customer', tableId: o.table_id, orderId: o.id, kind: 'order_declined', message: `Sorry — we couldn't confirm your table for order ${o.order_no}. Please call your waiter and they'll help.` });
  notify(db, { audience: 'waiter', tableId: o.table_id, orderId: o.id, kind: 'order_declined', message: `❌ ${o.order_no} at ${table?.name || o.table_id} declined — no customer seated, cancelled.` });
  res.json(orderWithItems(db, db.prepare('SELECT * FROM orders WHERE id=?').get(o.id)));
});
// Open a table proactively: the waiter (own tables) / owner / manager opens
// the table when customers sit down, so the first order goes straight to
// the kitchen with no confirm step — the waiter already knows they are
// seated. A held order at the table is confirmed by opening it.
r.post('/tables/:code/open', auth(['owner', 'manager', 'waiter']), (req, res) => {
  const db = req.db;
  const t = tableByCode(db, req.params.code);
  if (!t) return res.status(404).json({ error: 'Table not found' });
  if (req.user.role === 'waiter') {
    const ids = waiterTableIds(db, req.user);
    if (ids && !ids.includes(t.id)) return res.status(403).json({ error: 'That table is not yours' });
  }
  setSession(db, t.id, 'active', req.user.username);
  const held = db.prepare("SELECT * FROM orders WHERE table_id=? AND status='Pending' ORDER BY created_at DESC, id DESC LIMIT 1").get(t.id);
  let confirmed = null;
  if (held) {
    db.prepare("UPDATE orders SET status='New', updated_at=datetime('now') WHERE id=?").run(held.id);
    confirmed = orderWithItems(db, db.prepare('SELECT * FROM orders WHERE id=?').get(held.id));
    notify(db, { audience: 'cook', tableId: t.id, orderId: held.id, kind: 'order_placed', message: `🍳 Order ${held.order_no} confirmed — ${t.name}: ${confirmed.items.map(i => `${i.qty}× ${i.name}`).join(', ')} (${fmtRs(held.subtotal)})` });
    notify(db, { audience: 'customer', tableId: t.id, orderId: held.id, kind: 'order_confirmed', message: `✅ Your table is confirmed — order ${held.order_no} is in the kitchen!` });
  }
  logActivity(db, req.user, 'session_open', `${t.name} opened by ${req.user.username}${confirmed ? ` — ${confirmed.order_no} confirmed` : ''}`);
  res.json({ table: tableByCode(db, t.code), confirmed_order: confirmed });
});
// A table's session state (public — the guest page renders from it).
r.get('/table/:code/session', (req, res) => {
  const t = tableByCode(req.db, req.params.code);
  if (!t) return res.status(404).json({ error: 'Table not found' });
  const pending = req.db.prepare("SELECT * FROM orders WHERE table_id=? AND status='Pending' ORDER BY created_at DESC, id DESC LIMIT 1").get(t.id);
  res.json({ code: t.code, name: t.name, session_status: t.session_status || 'closed', session_started_at: t.session_started_at || null, session_confirmed_by: t.session_confirmed_by || '', has_pending_order: !!pending, pending_order_id: pending?.id || null });
});

// ---------- KDS ----------
r.get('/kds', auth(['owner', 'manager', 'cook']), (req, res) => {
  const db = req.db;
  checkReadyReminders(db);
  const orders = db.prepare("SELECT * FROM orders WHERE status IN ('New','Preparing','Ready') ORDER BY created_at ASC").all().map(o => {
    const w = orderWithItems(db, o);
    return { ...w, elapsed_min: elapsedMin(o.created_at), ageing: elapsedMin(o.created_at) > 15, ready_min: readyMin(o), ready_overdue: readyOverdue(o) };
  });
  const byStation = { Grill: [], Fry: [], Bar: [] };
  for (const o of orders) for (const it of o.items) (byStation[it.station] || (byStation[it.station] = [])).push({ ...it, order_no: o.order_no, order_id: o.id, table_code: o.table_code, order_status: o.status, elapsed_min: o.elapsed_min, ageing: o.ageing, ready_min: o.ready_min, ready_overdue: o.ready_overdue });
  res.json({ stations: byStation, orders });
});
r.patch('/orders/:id/status', auth(['owner', 'manager', 'cook', 'waiter', 'cashier']), (req, res) => {
  const db = req.db;
  const { status } = req.body || {};
  // ONE-WAY PIPELINE: Pending → New → Preparing → Ready → Served → Paid → Closed.
  // Only the NEXT forward step is allowed (Cancelled from New/Preparing
  // only). Same-status, backwards and skipped steps are 400. Paid is never
  // set here — only the payment flow (POST /bills, from Served, with a
  // generated bill) marks an order Paid. EXCEPTION — MANAGER OVERRIDE:
  // the owner/manager can Close an order at ANY stage (see managerClose
  // below) — that is the "Mark table Available" button, and it is the ONLY
  // thing that frees the table and resets the guest page. Payment alone
  // never closes or resets anything.
  if (status === 'Paid') return res.status(400).json({ error: 'Orders are marked Paid by recording a payment, not here.' });
  const NEXT = { Pending: ['New', 'Cancelled'], New: ['Preparing', 'Cancelled'], Preparing: ['Ready', 'Cancelled'], Ready: ['Served'], Served: [], Paid: ['Closed'], Closed: [], Cancelled: [] };
  if (!Object.keys(NEXT).includes(status)) return res.status(400).json({ error: 'Bad status' });
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  // MANAGER OVERRIDE — close anywhere: the owner/manager can close an
  // order at ANY stage (New/Preparing/Ready/Served/Paid) without walking
  // the pipeline — e.g. after payment, to free the table for the next
  // customer. The one-way rule still applies to cook/waiter/cashier and
  // to every non-close transition. Closing voids any unpaid generated
  // bill for the order and frees the table (guest page resets on close).
  const managerClose = status === 'Closed' && ['owner', 'manager'].includes(req.user.role) && ['Pending', 'New', 'Preparing', 'Ready', 'Served', 'Paid'].includes(o.status);
  if (!managerClose && !(NEXT[o.status] || []).includes(status)) return res.status(400).json({ error: `Cannot move an order from ${o.status} to ${status}` });
  // Who may take each step: cook runs the kitchen (Preparing/Ready), waiter
  // serves the food (Served), cashier closes a paid order (Closed);
  // owner/manager may take any allowed step.
  if (status === 'Closed' && !['owner', 'manager', 'cashier'].includes(req.user.role)) return res.status(403).json({ error: 'Only the owner, manager or cashier can close an order' });
  if (req.user.role === 'cashier' && status !== 'Closed') return res.status(403).json({ error: 'Cashier can only close a paid order' });
  if (req.user.role === 'cook' && !['Preparing', 'Ready'].includes(status)) return res.status(403).json({ error: 'Cook can only move an order to Preparing or Ready' });
  // The waiter serves the food (Served), confirms a held order (New) and
  // declines one when nobody is seated (Cancelled — from Pending only).
  if (req.user.role === 'waiter' && !['Served', 'New', 'Cancelled'].includes(status)) return res.status(403).json({ error: 'Waiter can only mark an order Served, confirm seating, or decline a held order' });
  if (req.user.role === 'waiter' && status === 'Cancelled' && o.status !== 'Pending') return res.status(403).json({ error: 'Waiter can only decline a held (Pending) order' });
  if (req.user.role === 'waiter') {
    const ids = waiterTableIds(db, req.user);
    if (ids && !ids.includes(o.table_id)) return res.status(403).json({ error: 'That table is not yours' });
  }
  db.prepare("UPDATE orders SET status=?, ready_at=CASE WHEN ?='Ready' THEN datetime('now') ELSE ready_at END, updated_at=datetime('now') WHERE id=?").run(status, status, o.id);
  // Sessions follow the order: closing the table ends the session (the
  // link stops working until a new session starts); declining a held
  // order ends it too. Confirming a held order (Pending → New) OPENS the
  // session — and the kitchen hears about the order for the first time.
  if (status === 'Closed') setSession(db, o.table_id, 'closed');
  if (status === 'Cancelled' && o.status === 'Pending') setSession(db, o.table_id, 'closed');
  if (status === 'New' && o.status === 'Pending') {
    setSession(db, o.table_id, 'active', req.user.username);
    const confirmedOrder = orderWithItems(db, db.prepare('SELECT * FROM orders WHERE id=?').get(o.id));
    const cTable = db.prepare('SELECT * FROM tables WHERE id=?').get(o.table_id);
    notify(db, { audience: 'cook', tableId: o.table_id, orderId: o.id, kind: 'order_placed', message: `🍳 Order ${o.order_no} confirmed — ${cTable?.name || o.table_id}: ${confirmedOrder.items.map(i => `${i.qty}× ${i.name}`).join(', ')} (${fmtRs(o.subtotal)})` });
    notify(db, { audience: 'customer', tableId: o.table_id, orderId: o.id, kind: 'order_confirmed', message: `✅ Your table is confirmed — order ${o.order_no} is in the kitchen!` });
  }
  if (status === 'Ready' || status === 'Served') db.prepare('UPDATE order_items SET status=? WHERE order_id=?').run(status, o.id);
  // Closing the table resolves any leftover bill request for it — the bill
  // is done, so the floor must show the table Available for a new order.
  if (status === 'Closed') db.prepare("UPDATE calls SET status='resolved', resolved_at=datetime('now') WHERE table_id=? AND kind='bill' AND status IN ('open','acknowledged')").run(o.table_id);
  // A manager close from an early stage voids any unpaid generated bill
  // for the order (it no longer matches anything — the table is free).
  if (managerClose) voidGeneratedBill(db, o.id);
  logActivity(db, req.user, 'order_status', managerClose ? `${o.order_no} → Closed (manager override from ${o.status})` : `${o.order_no} → ${status}`);
  if (status === 'Ready') {
    // Ready: the CUSTOMER sees the status live, and the WAITER is notified.
    const table = db.prepare('SELECT * FROM tables WHERE id=?').get(o.table_id);
    notify(db, { audience: 'waiter', tableId: o.table_id, orderId: o.id, kind: 'order_ready', message: `✅ Order ${o.order_no} (${table?.name || o.table_id}) is Ready — serve it now!` });
    notify(db, { audience: 'customer', tableId: o.table_id, orderId: o.id, kind: 'order_ready', message: `✅ Your food is ready — your waiter is on the way with order ${o.order_no}!` });
  }
  res.json(orderWithItems(db, db.prepare('SELECT * FROM orders WHERE id=?').get(o.id)));
});
r.patch('/order-items/:id/status', auth(['owner', 'manager', 'cook']), (req, res) => {
  const { status } = req.body || {};
  if (!['New', 'Preparing', 'Ready', 'Served'].includes(status)) return res.status(400).json({ error: 'Bad status' });
  const it = req.db.prepare('SELECT * FROM order_items WHERE id=?').get(req.params.id);
  if (!it) return res.status(404).json({ error: 'Item not found' });
  req.db.prepare('UPDATE order_items SET status=? WHERE id=?').run(status, it.id);
  logActivity(req.db, req.user, 'item_status', `item ${it.id} → ${status}`);
  res.json({ ok: true });
});

// ---------- manager order edits (owner + manager only) ----------
// A customer asks for a change mid-meal: the manager/owner can edit an
// OPEN order (not Paid/Closed/Cancelled) — add a dish, remove a line,
// change qty/size, edit name/notes. Totals are always recalculated
// server-side, never trusted from the client, and every edit is logged
// (audit trail: who changed what, old → new). Item changes send a
// Ready/Served order back to Preparing (the kitchen must cook the changed
// food again), notify the kitchen + waiter, and void any unpaid generated
// bill, which must then be generated again from the new total. Name/notes
// changes affect neither cooking nor the bill, so they reopen and void
// nothing. Paid/Closed orders are never editable here.
function openOrderOr400(db, id) {
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
  if (!o) return { error: { status: 404, message: 'Order not found' } };
  if (['Paid', 'Cancelled', 'Closed'].includes(o.status)) return { error: { status: 400, message: `Order is ${o.status} — ${o.status === 'Paid' ? "paid orders can't be changed; add a new order for extras" : "closed/cancelled orders can't be changed"}` } };
  return { order: o };
}
function recalcOrderSubtotal(db, orderId) {
  const s = db.prepare('SELECT COALESCE(SUM(price*qty),0) s FROM order_items WHERE order_id=?').get(orderId).s;
  db.prepare("UPDATE orders SET subtotal=?, updated_at=datetime('now') WHERE id=?").run(s, orderId);
  return s;
}
// Void an unpaid generated bill for an order (the bill no longer matches
// the order, so it must be generated again). Returns how many were voided.
function voidGeneratedBill(db, orderId) {
  const bills = db.prepare("SELECT id FROM bills WHERE order_id=? AND status='generated'").all(orderId);
  for (const b of bills) {
    db.prepare("DELETE FROM notifications WHERE bill_id=? AND kind='bill_generated'").run(b.id);
    db.prepare('DELETE FROM bills WHERE id=?').run(b.id);
  }
  return bills.length;
}
// A Ready/Served order whose items change goes back to Preparing so the
// kitchen cooks the changed food again. Returns true if it was reopened.
function reopenOrder(db, order) {
  if (order.status === 'Ready' || order.status === 'Served') {
    db.prepare("UPDATE orders SET status='Preparing', updated_at=datetime('now') WHERE id=?").run(order.id);
    return true;
  }
  return false;
}
function notifyOrderChanged(db, order, detail) {
  const t = db.prepare('SELECT * FROM tables WHERE id=?').get(order.table_id);
  const msg = `✏️ Order ${order.order_no} (${t?.name || order.table_id}) changed: ${detail}`;
  notify(db, { audience: 'cook', tableId: order.table_id, orderId: order.id, kind: 'order_changed', message: msg });
  notify(db, { audience: 'waiter', tableId: order.table_id, orderId: order.id, kind: 'order_changed', message: msg });
}
// Add a dish to an open order (the customer wants one more thing).
r.post('/orders/:id/items', auth(['owner', 'manager']), (req, res) => {
  const db = req.db;
  const { order, error } = openOrderOr400(db, req.params.id);
  if (error) return res.status(error.status).json({ error: error.message });
  const { dishId, qty, size, notes = '' } = req.body || {};
  const d = db.prepare('SELECT * FROM dishes WHERE id=? AND available=1').get(dishId);
  if (!d) return res.status(400).json({ error: 'Dish not available' });
  const sizes = JSON.parse(d.sizes || '[]');
  const sz = sizes.find(s => s.label === size) || sizes[0] || { label: '', add: 0 };
  const price = d.price + (sz.add || 0);
  const q = Math.max(1, Math.min(20, parseInt(qty) || 1));
  const ex = db.prepare('SELECT * FROM order_items WHERE order_id=? AND dish_id=? AND size=?').get(order.id, d.id, sz.label);
  if (ex) db.prepare('UPDATE order_items SET qty=qty+? WHERE id=?').run(q, ex.id);
  else db.prepare('INSERT INTO order_items (order_id,dish_id,name,price,qty,size,station,notes) VALUES (?,?,?,?,?,?,?,?)').run(order.id, d.id, d.name, price, q, sz.label, d.station, notes);
  const reopened = reopenOrder(db, order);
  const newSubtotal = recalcOrderSubtotal(db, order.id);
  const voided = voidGeneratedBill(db, order.id);
  logActivity(db, req.user, 'order_edit', `${order.order_no} +${q}× ${d.name} (${sz.label}); subtotal ${fmtRs(order.subtotal)} → ${fmtRs(newSubtotal)}${reopened ? '; back to Preparing' : ''}${voided ? '; generated bill voided' : ''}`);
  notifyOrderChanged(db, order, `added ${q}× ${d.name}${reopened ? ' — back to Preparing' : ''}`);
  res.status(201).json({ ...orderWithItems(db, db.prepare('SELECT * FROM orders WHERE id=?').get(order.id)), bill_voided: voided > 0, reopened });
});
// Change an item line's quantity and/or size (price follows the dish + size).
r.patch('/order-items/:id', auth(['owner', 'manager']), (req, res) => {
  const db = req.db;
  const it = db.prepare('SELECT * FROM order_items WHERE id=?').get(req.params.id);
  if (!it) return res.status(404).json({ error: 'Item not found' });
  const { order, error } = openOrderOr400(db, it.order_id);
  if (error) return res.status(error.status).json({ error: error.message });
  const { qty, size } = req.body || {};
  const changes = [];
  let newPrice = it.price, newSize = it.size, newQty = it.qty;
  if (size != null && size !== it.size) {
    const d = db.prepare('SELECT * FROM dishes WHERE id=?').get(it.dish_id);
    const sizes = JSON.parse(d?.sizes || '[]');
    const sz = sizes.find(s => s.label === size);
    if (!sz) return res.status(400).json({ error: `No size "${size}" for ${it.name}` });
    newPrice = d.price + (sz.add || 0); newSize = sz.label;
    changes.push(`size ${it.size || '—'} → ${newSize}`);
  }
  if (qty != null) {
    const q = parseInt(qty);
    if (!(q >= 1 && q <= 20)) return res.status(400).json({ error: 'Quantity must be 1–20' });
    if (q !== it.qty) { newQty = q; changes.push(`qty ${it.qty} → ${q}`); }
  }
  if (!changes.length) return res.json({ ...orderWithItems(db, order), changed: false });
  db.prepare('UPDATE order_items SET price=?, qty=?, size=? WHERE id=?').run(newPrice, newQty, newSize, it.id);
  const reopened = reopenOrder(db, order);
  const newSubtotal = recalcOrderSubtotal(db, order.id);
  const voided = voidGeneratedBill(db, order.id);
  logActivity(db, req.user, 'order_edit', `${order.order_no} ${it.name}: ${changes.join(', ')}; subtotal ${fmtRs(order.subtotal)} → ${fmtRs(newSubtotal)}${reopened ? '; back to Preparing' : ''}${voided ? '; generated bill voided' : ''}`);
  notifyOrderChanged(db, order, `${it.name} ${changes.join(', ')}${reopened ? ' — back to Preparing' : ''}`);
  res.json({ ...orderWithItems(db, db.prepare('SELECT * FROM orders WHERE id=?').get(order.id)), changed: true, bill_voided: voided > 0, reopened });
});
// Remove an item line from an open order (not the last one — cancel the
// whole order instead of leaving it empty).
r.delete('/order-items/:id', auth(['owner', 'manager']), (req, res) => {
  const db = req.db;
  const it = db.prepare('SELECT * FROM order_items WHERE id=?').get(req.params.id);
  if (!it) return res.status(404).json({ error: 'Item not found' });
  const { order, error } = openOrderOr400(db, it.order_id);
  if (error) return res.status(error.status).json({ error: error.message });
  const count = db.prepare('SELECT COUNT(*) c FROM order_items WHERE order_id=?').get(it.order_id).c;
  if (count <= 1) return res.status(400).json({ error: 'Cannot remove the last item — cancel the order instead' });
  db.prepare('DELETE FROM order_items WHERE id=?').run(it.id);
  const reopened = reopenOrder(db, order);
  const newSubtotal = recalcOrderSubtotal(db, order.id);
  const voided = voidGeneratedBill(db, order.id);
  logActivity(db, req.user, 'order_edit', `${order.order_no} removed ${it.qty}× ${it.name}; subtotal ${fmtRs(order.subtotal)} → ${fmtRs(newSubtotal)}${reopened ? '; back to Preparing' : ''}${voided ? '; generated bill voided' : ''}`);
  notifyOrderChanged(db, order, `removed ${it.qty}× ${it.name}${reopened ? ' — back to Preparing' : ''}`);
  res.json({ ...orderWithItems(db, db.prepare('SELECT * FROM orders WHERE id=?').get(order.id)), bill_voided: voided > 0, reopened });
});
// Edit an open order's guest name / kitchen notes (no cooking or billing
// impact, so this never reopens the order or voids the bill).
r.patch('/orders/:id', auth(['owner', 'manager']), (req, res) => {
  const db = req.db;
  const { order, error } = openOrderOr400(db, req.params.id);
  if (error) return res.status(error.status).json({ error: error.message });
  const { guestName, notes } = req.body || {};
  const changes = [];
  if (guestName != null && guestName !== order.guest_name) changes.push(`name "${order.guest_name || '—'}" → "${guestName}"`);
  if (notes != null && notes !== order.notes) changes.push('notes updated');
  if (!changes.length) return res.json(orderWithItems(db, order));
  db.prepare("UPDATE orders SET guest_name=?, notes=?, updated_at=datetime('now') WHERE id=?").run(guestName ?? order.guest_name, notes ?? order.notes, order.id);
  logActivity(db, req.user, 'order_edit', `${order.order_no} details: ${changes.join('; ')}`);
  res.json(orderWithItems(db, db.prepare('SELECT * FROM orders WHERE id=?').get(order.id)));
});

// ---------- call waiter / ask for bill ----------
// Two kinds of call, kept separate: 'help' (Call Waiter) and 'bill'
// (Ask for Bill). A bill request does NOT generate the bill — it asks the
// waiter to come and generate it. Both notify the waiter (+ manager for
// bill requests) and show on the staff floor.
r.post('/calls', (req, res) => {
  const t = tableByCode(req.db, req.body?.tableCode || '');
  if (!t) return res.status(400).json({ error: 'Unknown table' });
  const kind = req.body?.kind === 'bill' ? 'bill' : 'help';
  const existing = req.db.prepare("SELECT * FROM calls WHERE table_id=? AND kind=? AND status='open'").get(t.id, kind);
  if (existing) return res.json(existing);
  const row = req.db.prepare('INSERT INTO calls (table_id,kind) VALUES (?,?)').run(t.id, kind);
  const call = req.db.prepare('SELECT * FROM calls WHERE id=?').get(row.lastInsertRowid);
  if (kind === 'bill') {
    notify(req.db, { audience: 'waiter', tableId: t.id, kind: 'bill_requested', message: `🧾 ${t.name} asked for the bill — go and generate it!` });
    notify(req.db, { audience: 'manager', tableId: t.id, kind: 'bill_requested', message: `🧾 ${t.name} asked for the bill.` });
  }
  res.status(201).json(call);
});
r.get('/calls', auth(['owner', 'manager', 'waiter']), (req, res) => {
  const db = req.db;
  const ids = waiterTableIds(db, req.user);
  const rows = ids
    ? db.prepare(`SELECT c.*, t.code table_code, t.name table_name FROM calls c JOIN tables t ON t.id=c.table_id WHERE c.status IN ('open','acknowledged') AND c.table_id IN (${ids.map(() => '?').join(',')}) ORDER BY c.created_at DESC`).all(...ids)
    : db.prepare("SELECT c.*, t.code table_code, t.name table_name FROM calls c JOIN tables t ON t.id=c.table_id WHERE c.status IN ('open','acknowledged') ORDER BY c.created_at DESC").all();
  res.json(rows);
});
r.patch('/calls/:id', auth(['owner', 'manager', 'waiter']), (req, res) => {
  const { status } = req.body || {};
  if (!['acknowledged', 'resolved'].includes(status)) return res.status(400).json({ error: 'Bad status' });
  const call = req.db.prepare('SELECT * FROM calls WHERE id=?').get(req.params.id);
  if (!call) return res.status(404).json({ error: 'Call not found' });
  if (req.user.role === 'waiter') {
    const ids = waiterTableIds(req.db, req.user);
    if (ids && !ids.includes(call.table_id)) return res.status(403).json({ error: 'That table is not yours' });
  }
  req.db.prepare("UPDATE calls SET status=?, resolved_at=CASE WHEN ?= 'resolved' THEN datetime('now') ELSE resolved_at END WHERE id=?").run(status, status, req.params.id);
  logActivity(req.db, req.user, 'call_' + status, `call ${req.params.id}`);
  res.json({ ok: true });
});

// ---------- floor & orders list ----------
r.get('/floor', auth(['owner', 'manager', 'waiter', 'cashier']), (req, res) => {
  const db = req.db;
  checkReadyReminders(db);
  const ids = waiterTableIds(db, req.user);
  let tables = db.prepare('SELECT * FROM tables WHERE active=1 ORDER BY pos_y, pos_x').all();
  if (ids) tables = tables.filter(t => ids.includes(t.id));
  res.json(tables.map(t => ({ ...t, ...floorStatus(db, t) })));
});
r.get('/orders', auth(['owner', 'manager', 'waiter', 'cashier']), (req, res) => {
  const db = req.db;
  const ids = waiterTableIds(db, req.user);
  const rows = ids
    ? db.prepare(`SELECT * FROM orders WHERE table_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 50`).all(...ids)
    : db.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 50').all();
  res.json(rows.map(o => orderWithItems(db, o)));
});

// ---------- billing / receipt / review ----------
function billFor(db, orderId) {
  const b = db.prepare('SELECT * FROM bills WHERE order_id=? ORDER BY id DESC LIMIT 1').get(orderId);
  if (!b) return null;
  const order = orderWithItems(db, db.prepare('SELECT * FROM orders WHERE id=?').get(orderId));
  return { ...b, split_details: JSON.parse(b.split_details || '[]'), split_meta: JSON.parse(b.split_meta || '{}'), order };
}
function receiptText(db, b, reviewLink = '') {
  const lines = [`${getSetting(db, 'restaurant_name')}`, `Receipt ${b.receipt_no} — Order ${b.order.order_no}`, `Table ${b.order.table_code} — ${new Date(b.created_at).toLocaleString('en-PK')}`, ''];
  for (const it of b.order.items) lines.push(`${it.qty} x ${it.name}${it.size ? ' (' + it.size + ')' : ''} — ${fmtRs(it.price * it.qty)}`);
  lines.push('', `Subtotal: ${fmtRs(b.subtotal)}`, `Tip: ${fmtRs(b.tip)}`, `Total: ${fmtRs(b.total)}`, `Payment: ${b.payment_method}`, `Split: ${b.split_type === 'none' ? 'No split — paid in full' : `${b.split_type} (${b.people} ${b.people === 1 ? 'person' : 'people'})`}`);
  if (reviewLink) lines.push('', `How was your meal? Rate us here: ${reviewLink}`);
  return lines.join('\n');
}
// E-receipt by email. SMTP is optional: without it the caller gets an error
// and the UI falls back to a mailto link. Never throws — email must never
// break the payment itself.
async function sendReceiptEmail(db, bill, email, reviewLink) {
  if (!email) return { sent: false, error: 'No email address given' };
  if (!process.env.SMTP_HOST) return { sent: false, error: 'Email is not set up on this server — use the on-screen receipt, or the mail-to link below.' };
  try {
    const t = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: parseInt(process.env.SMTP_PORT || '587'), secure: parseInt(process.env.SMTP_PORT || '587') === 465, auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined });
    await t.sendMail({ from: process.env.SMTP_FROM || 'TableServe <noreply@example.com>', to: email, subject: `Your receipt ${bill.receipt_no} — ${getSetting(db, 'restaurant_name')}`, text: receiptText(db, bill, reviewLink) });
    return { sent: true };
  } catch (e) { return { sent: false, error: String(e.message || e) }; }
}
// ---------- billing: GENERATE bill, then RECORD payment ----------
// Generate bill = create a REAL bill record with status 'generated'
// (unpaid): items, subtotal, tip, total, split. No money is taken, no
// receipt is issued, the order stays open. Owner/manager CAN generate
// (tip 0, equal split, 1 person); cashier/waiter/guest can too.
// Record payment = the customer HAS paid: needs a generated bill first,
// then marks that bill 'paid', records the method, issues the receipt_no,
// marks the order Paid and awards points.
function computeSplit(db, order, { splitType = 'none', people = 1, assignments = [], customAmounts = [], tipPct = 0, tipAmount = null }) {
  const subtotal = order.subtotal;
  // Tip is an EXACT amount in Rs (tipAmount is the source of truth).
  // tipPct is only a legacy fallback — the UI never shows % any more.
  const tip = tipAmount != null ? Math.max(0, parseInt(tipAmount) || 0) : Math.round(subtotal * (parseFloat(tipPct) || 0) / 100);
  const total = subtotal + tip;
  // 'none' = no split, one person pays the whole bill (the default).
  const nPeople = splitType === 'none' ? 1 : Math.max(1, parseInt(people) || 1);
  let splitDetails = [];
  if (splitType === 'none') { splitDetails = [{ person: 1, amount: total }]; }
  else if (splitType === 'equal') { const base = Math.floor(total / nPeople); splitDetails = Array.from({ length: nPeople }, (_, i) => ({ person: i + 1, amount: i === nPeople - 1 ? total - base * (nPeople - 1) : base })); }
  else if (splitType === 'by-item') {
    const items = db.prepare('SELECT * FROM order_items WHERE order_id=?').all(order.id);
    const per = Array.from({ length: nPeople }, () => 0);
    for (const a of assignments) { const it = items.find(x => x.id === a.itemId); if (it && a.person >= 1 && a.person <= nPeople) per[a.person - 1] += it.price * it.qty; }
    const assigned = per.reduce((a, b) => a + b, 0);
    if (assigned === 0) { const base = Math.floor(total / nPeople); splitDetails = Array.from({ length: nPeople }, (_, i) => ({ person: i + 1, amount: i === nPeople - 1 ? total - base * (nPeople - 1) : base })); }
    else splitDetails = per.map((amt, i) => ({ person: i + 1, amount: amt + Math.round(tip * amt / assigned) }));
  } else if (splitType === 'custom') {
    const amounts = (customAmounts || []).map(v => Math.max(0, parseInt(v) || 0));
    while (amounts.length < nPeople) amounts.push(0);
    const sum = amounts.reduce((a, b) => a + b, 0);
    if (sum !== total) throw { status: 400, message: `Custom amounts must add up to ${fmtRs(total)} (got ${fmtRs(sum)})` };
    splitDetails = amounts.map((amount, i) => ({ person: i + 1, amount }));
  } else throw { status: 400, message: 'Bad split type' };
  return { subtotal, tip, total, nPeople, splitDetails };
}
function billPaidNotifications(db, bill) {
  const msg = `Bill paid — receipt ${bill.receipt_no}, ${fmtRs(bill.total)}, ${bill.payment_method}, Table ${bill.order.table_code}`;
  notify(db, { audience: 'manager', tableId: bill.order.table_id, orderId: bill.order.id, billId: bill.id, kind: 'bill_paid', message: msg });
  notify(db, { audience: 'waiter', tableId: bill.order.table_id, orderId: bill.order.id, billId: bill.id, kind: 'bill_paid', message: msg });
  notify(db, { audience: 'customer', tableId: bill.order.table_id, orderId: bill.order.id, billId: bill.id, kind: 'bill_paid', message: `Payment received — receipt ${bill.receipt_no}, ${fmtRs(bill.total)}. Thank you!` });
}
r.post('/bills/generate', optionalAuth, (req, res) => {
  const db = req.db;
  if (req.user?.role === 'cook') return res.status(403).json({ error: 'Role not allowed' });
  const { orderId, splitType = 'none', people, assignments = [], customAmounts = [], tipPct = 0, tipAmount = null } = req.body || {};
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  // Equal split divides by the number of SEATS at the table unless the
  // customer/waiter chose a different number of people.
  const tableSeats = (db.prepare('SELECT seats FROM tables WHERE id=?').get(order.table_id)?.seats) || 1;
  const peopleCount = people != null ? Math.max(1, parseInt(people) || 1) : (splitType === 'equal' ? tableSeats : 1);
  if (order.status === 'Paid') return res.status(400).json({ error: 'Order already paid' });
  if (order.status === 'Pending') return res.status(400).json({ error: 'Order is waiting for waiter confirmation — the bill can be generated once the table is confirmed' });
  if (order.status === 'Cancelled') return res.status(400).json({ error: 'Order is cancelled' });
  if (req.user?.role === 'waiter') {
    const ids = waiterTableIds(db, req.user);
    if (ids && !ids.includes(order.table_id)) return res.status(403).json({ error: 'That table is not yours' });
  }
  // Owner/manager generate with no tip and no split — one person pays the
  // whole bill. They never set split/tip/method at generation; the tip and
  // split can be changed afterwards with the bill-edit tools.
  const opts = (req.user?.role === 'owner' || req.user?.role === 'manager')
    ? { splitType: 'none', people: 1, tipAmount: 0 }
    : { splitType, people: peopleCount, assignments, customAmounts, tipPct, tipAmount };
  const existing = db.prepare("SELECT * FROM bills WHERE order_id=? AND status='generated' ORDER BY id DESC LIMIT 1").get(orderId);
  if (existing) return res.json({ ...billFor(db, orderId), generated: true, already_existed: true });
  let split;
  try { split = computeSplit(db, order, opts); }
  catch (e) { return res.status(e.status || 400).json({ error: e.message || 'Bad bill' }); }
  // The split choices (by-item assignments, custom amounts) are stored with
  // the bill, so a manager can Regenerate it later from the current order
  // with the same choices.
  db.prepare('INSERT INTO bills (order_id,receipt_no,split_type,people,split_details,split_meta,subtotal,tip,total,payment_method,status) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(orderId, null, opts.splitType, split.nPeople, JSON.stringify(split.splitDetails), JSON.stringify({ assignments: opts.assignments || [], customAmounts: opts.customAmounts || [] }), split.subtotal, split.tip, split.total, null, 'generated');
  const bill = billFor(db, orderId);
  logActivity(db, req.user, 'bill_generated', `${order.order_no} ${fmtRs(split.total)} (${opts.splitType})`);
  const table = db.prepare('SELECT * FROM tables WHERE id=?').get(order.table_id);
  // The bill request is fulfilled: the waiter came and generated the bill,
  // so any open "Ask for Bill" call for this table is resolved — the floor
  // goes back to Occupied, not stuck on Bill Requested.
  db.prepare("UPDATE calls SET status='resolved', resolved_at=datetime('now') WHERE table_id=? AND kind='bill' AND status IN ('open','acknowledged')").run(order.table_id);
  notify(db, { audience: 'waiter', tableId: order.table_id, orderId: order.id, billId: bill.id, kind: 'bill_generated', message: `Bill generated for ${table?.name || order.table_id} — Order ${order.order_no}, ${fmtRs(split.total)}. Customer can pay in the app or cash to the waiter.` });
  notify(db, { audience: 'customer', tableId: order.table_id, orderId: order.id, billId: bill.id, kind: 'bill_generated', message: `Your bill is ready — ${fmtRs(split.total)}. Pay online in the app or cash to your waiter.` });
  res.status(201).json({ ...bill, generated: true });
});
r.post('/bills', optionalAuth, async (req, res) => {
  const db = req.db;
  // Cooks never touch money. A logged-in waiter may only bill their own tables.
  // Owner, manager, cashier and waiter can all record a payment — the manager
  // records it (and the tip, if any) when he receives the amount.
  if (req.user?.role === 'cook') return res.status(403).json({ error: 'Role not allowed' });
  const { orderId, paymentMethod, email = '', tipPct, tipAmount } = req.body || {};
  const METHODS = ['Cash', 'Bank Transfer', 'Card', 'Google Pay', 'EasyPaisa', 'JazzCash'];
  if (!METHODS.includes(paymentMethod)) return res.status(400).json({ error: 'Payment method must be one of: ' + METHODS.join(', ') });
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.status === 'Paid') return res.status(400).json({ error: 'Order already paid' });
  // Pipeline: payment only from Served (food delivered), via a generated bill.
  if (order.status !== 'Served') return res.status(400).json({ error: `Order must be Served before payment (it is ${order.status})` });
  if (req.user?.role === 'waiter') {
    const ids = waiterTableIds(db, req.user);
    if (ids && !ids.includes(order.table_id)) return res.status(403).json({ error: 'That table is not yours' });
  }
  // NO PAYMENT WITHOUT A GENERATED BILL.
  const gen = db.prepare("SELECT * FROM bills WHERE order_id=? AND status='generated' ORDER BY id DESC LIMIT 1").get(orderId);
  if (!gen) return res.status(400).json({ error: 'Generate the bill first' });
  // Tip recorded at payment time (the manager records it when he receives
  // the amount). Equal splits are recomputed from the new total; by-item /
  // custom splits keep their amounts and the tip change goes on the last
  // person's share, so the split still adds up to the total.
  if (tipPct != null || tipAmount != null) {
    const newTip = tipAmount != null ? Math.max(0, parseInt(tipAmount) || 0) : Math.round(gen.subtotal * (parseFloat(tipPct) || 0) / 100);
    const newTotal = gen.subtotal + newTip;
    let newSplit;
    if (gen.split_type === 'equal') newSplit = computeSplit(db, order, { splitType: 'equal', people: gen.people, tipAmount: newTip }).splitDetails;
    else {
      newSplit = JSON.parse(gen.split_details || '[]');
      const delta = newTip - gen.tip;
      if (newSplit.length) newSplit[newSplit.length - 1] = { ...newSplit[newSplit.length - 1], amount: Math.max(0, newSplit[newSplit.length - 1].amount + delta) };
    }
    db.prepare('UPDATE bills SET tip=?, total=?, split_details=? WHERE id=?').run(newTip, newTotal, JSON.stringify(newSplit), gen.id);
  }
  const receiptNo = `RC-${String(db.prepare("SELECT COALESCE(MAX(CAST(substr(receipt_no, 4) AS INTEGER)), 0) m FROM bills WHERE status='paid'").get().m + 1).padStart(4, '0')}`; // MAX, not COUNT — same deletion-collision trap as order numbers
  db.prepare("UPDATE bills SET status='paid', payment_method=?, email=?, receipt_no=? WHERE id=?").run(paymentMethod, email, receiptNo, gen.id);
  db.prepare("UPDATE orders SET status='Paid', updated_at=datetime('now') WHERE id=?").run(orderId);
  const bill = billFor(db, orderId);
  const pts = Math.floor(bill.total / 100) * parseInt(getSetting(db, 'points_per_100', '1'));
  if (pts > 0) db.prepare('INSERT INTO points (table_id,order_id,points) VALUES (?,?,?)').run(order.table_id, orderId, pts);
  logActivity(db, req.user, 'bill_paid', `${receiptNo} ${fmtRs(bill.total)} by ${paymentMethod}`);
  billPaidNotifications(db, bill);
  const reviewLink = `${baseUrl(req)}/r/${req.slug}/t/${bill.order.table_code}#review`;
  const em = email ? await sendReceiptEmail(db, bill, email, reviewLink) : { sent: false, error: null };
  res.status(201).json({ ...bill, points_earned: pts, email_sent: em.sent, email_error: em.error, review_link: reviewLink });
});
// ---------- manager bill edits (owner + manager only) ----------
// An UNPAID generated bill can be edited: tip, split, regenerate, void.
// A PAID bill is final for accounting — it can never be edited. If the
// customer needs a change after payment, the manager adds a NEW order
// for the extras (or cancels + re-bills before payment).
r.patch('/bills/:id', auth(['owner', 'manager']), (req, res) => {
  const db = req.db;
  const b = db.prepare('SELECT * FROM bills WHERE id=?').get(req.params.id);
  if (!b) return res.status(404).json({ error: 'Bill not found' });
  if (b.status !== 'generated') return res.status(400).json({ error: 'Only an unpaid (generated) bill can be edited — paid bills are final for accounting' });
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(b.order_id);
  if (!order || ['Paid', 'Cancelled', 'Closed'].includes(order.status)) return res.status(400).json({ error: 'The order for this bill is no longer open' });
  const body = req.body || {};
  const stored = JSON.parse(b.split_meta || '{}');
  // Regenerate = recompute from the CURRENT order with the bill's stored
  // split/tip choices (used after the order's items were edited).
  const regenerate = body.regenerate === true;
  const splitType = regenerate ? b.split_type : (body.splitType || b.split_type);
  const people = regenerate ? b.people : (body.people != null ? Math.max(1, parseInt(body.people) || 1) : b.people);
  const assignments = regenerate ? (stored.assignments || []) : (body.assignments || stored.assignments || []);
  const customAmounts = regenerate ? (stored.customAmounts || []) : (body.customAmounts || stored.customAmounts || []);
  const tipOpt = regenerate
    ? { tipAmount: b.tip }
    : (body.tipAmount != null ? { tipAmount: body.tipAmount } : body.tipPct != null ? { tipPct: body.tipPct } : { tipAmount: b.tip });
  const subtotal = recalcOrderSubtotal(db, order.id);
  let split;
  try { split = computeSplit(db, { ...order, subtotal }, { splitType, people, assignments, customAmounts, ...tipOpt }); }
  catch (e) { return res.status(e.status || 400).json({ error: e.message || 'Bad bill' }); }
  db.prepare('UPDATE bills SET split_type=?, people=?, split_details=?, split_meta=?, subtotal=?, tip=?, total=? WHERE id=?')
    .run(splitType, split.nPeople, JSON.stringify(split.splitDetails), JSON.stringify({ assignments, customAmounts }), split.subtotal, split.tip, split.total, b.id);
  logActivity(db, req.user, 'bill_edit', `bill ${b.id} order ${order.order_no}: ${b.split_type}/${fmtRs(b.total)} → ${splitType}/${fmtRs(split.total)} (tip ${fmtRs(split.tip)})${regenerate ? ' [regenerated]' : ''}`);
  const table = db.prepare('SELECT * FROM tables WHERE id=?').get(order.table_id);
  // The customer sees the updated bill on their page within seconds (the
  // guest page re-fetches the bill every 3s), and gets told it changed.
  notify(db, { audience: 'customer', tableId: order.table_id, orderId: order.id, billId: b.id, kind: 'bill_updated', message: `🧾 Your bill was updated — new total ${fmtRs(split.total)}. Please check it before paying.` });
  notify(db, { audience: 'waiter', tableId: order.table_id, orderId: order.id, billId: b.id, kind: 'bill_updated', message: `🧾 Bill for ${table?.name || order.table_id} (${order.order_no}) updated — new total ${fmtRs(split.total)}.` });
  res.json(billFor(db, order.id));
});
// Void an unpaid generated bill — it is deleted, so a fresh one can be
// generated from the current order. Paid bills can never be voided.
r.post('/bills/:id/void', auth(['owner', 'manager']), (req, res) => {
  const db = req.db;
  const b = db.prepare('SELECT * FROM bills WHERE id=?').get(req.params.id);
  if (!b) return res.status(404).json({ error: 'Bill not found' });
  if (b.status !== 'generated') return res.status(400).json({ error: 'Only an unpaid (generated) bill can be voided — paid bills are final' });
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(b.order_id);
  db.prepare("DELETE FROM notifications WHERE bill_id=? AND kind='bill_generated'").run(b.id);
  db.prepare('DELETE FROM bills WHERE id=?').run(b.id);
  logActivity(db, req.user, 'bill_void', `bill ${b.id} order ${order?.order_no || b.order_id} (${fmtRs(b.total)}) voided — generate a fresh bill`);
  if (order) {
    notify(db, { audience: 'customer', tableId: order.table_id, orderId: order.id, kind: 'bill_voided', message: `🧾 Your bill was changed — please generate it again before paying.` });
    notify(db, { audience: 'waiter', tableId: order.table_id, orderId: order.id, kind: 'bill_voided', message: `🧾 Bill for order ${order.order_no} was voided — generate a fresh one.` });
  }
  res.json({ ok: true });
});
// Latest bill for an order — staff (so the Bills tab can show a generated
// bill and enable Record payment only after it exists) and guest (no auth,
// so Bill & Pay can show the generated bill and enable Pay).
r.get('/bills/order/:orderId', auth(['owner', 'manager', 'cashier', 'waiter']), (req, res) => {
  const b = req.db.prepare('SELECT * FROM bills WHERE order_id=? ORDER BY id DESC LIMIT 1').get(req.params.orderId);
  if (!b) return res.json(null);
  if (req.user.role === 'waiter') {
    const o = req.db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.orderId);
    const ids = waiterTableIds(req.db, req.user);
    if (o && ids && !ids.includes(o.table_id)) return res.status(403).json({ error: 'That table is not yours' });
  }
  res.json(billFor(req.db, req.params.orderId));
});
r.get('/orders/:id/bill', (req, res) => {
  const b = req.db.prepare('SELECT * FROM bills WHERE order_id=? ORDER BY id DESC LIMIT 1').get(req.params.id);
  if (!b) return res.json(null);
  res.json(billFor(req.db, req.params.id));
});

// ---------- in-app live notifications ----------
// Staff poll GET /notifications (the staff screen already refreshes every
// 3s); guests poll GET /table/:code/notifications. No SMS, email or push —
// these are live alerts inside the app.
r.get('/notifications', auth(['owner', 'manager', 'waiter', 'cashier', 'cook']), (req, res) => {
  const db = req.db;
  checkReadyReminders(db);
  if (req.user.role === 'cashier') return res.json([]); // cashier is not a notified party
  if (req.user.role === 'cook') return res.json(db.prepare("SELECT * FROM notifications WHERE audience='cook' ORDER BY created_at DESC, id DESC LIMIT 20").all());
  if (req.user.role === 'waiter') {
    const ids = waiterTableIds(db, req.user);
    if (!ids) return res.json(db.prepare("SELECT * FROM notifications WHERE audience='waiter' ORDER BY created_at DESC, id DESC LIMIT 20").all());
    // table_id IS NULL = a broadcast to all waiters (e.g. dish unavailable).
    return res.json(db.prepare(`SELECT * FROM notifications WHERE audience='waiter' AND (table_id IS NULL OR table_id IN (${ids.map(() => '?').join(',')})) ORDER BY created_at DESC, id DESC LIMIT 20`).all(...ids));
  }
  // owner + manager see manager alerts (bill paid) and waiter alerts (bill generated / paid)
  res.json(db.prepare("SELECT * FROM notifications WHERE audience IN ('manager','waiter') ORDER BY created_at DESC, id DESC LIMIT 20").all());
});
r.patch('/notifications/:id/read', auth(['owner', 'manager', 'waiter', 'cashier']), (req, res) => {
  req.db.prepare('UPDATE notifications SET is_read=1 WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});
r.get('/table/:code/notifications', (req, res) => {
  const t = tableByCode(req.db, req.params.code);
  if (!t) return res.status(404).json({ error: 'Table not found' });
  res.json(req.db.prepare("SELECT * FROM notifications WHERE audience='customer' AND table_id=? ORDER BY created_at DESC, id DESC LIMIT 10").all(t.id));
});
// Send a paid receipt to an email address, from the receipt screen after
// payment. Returns email_sent/email_error; the UI falls back to a mailto
// link when the server has no SMTP.
r.post('/receipt/:id/email', async (req, res) => {
  const b = req.db.prepare('SELECT * FROM bills WHERE id=?').get(req.params.id) || req.db.prepare('SELECT * FROM bills WHERE receipt_no=?').get(req.params.id);
  if (!b) return res.status(404).json({ error: 'Receipt not found' });
  const bill = billFor(req.db, b.order_id);
  if (bill.status !== 'paid') return res.status(400).json({ error: 'The receipt is issued once the bill is paid' });
  const reviewLink = `${baseUrl(req)}/r/${req.slug}/t/${bill.order.table_code}#review`;
  const em = await sendReceiptEmail(req.db, bill, req.body?.email, reviewLink);
  res.json({ email_sent: em.sent, email_error: em.error || null, review_link: reviewLink });
});
r.get('/receipt/:id', (req, res) => {
  const b = req.db.prepare('SELECT * FROM bills WHERE id=?').get(req.params.id) || req.db.prepare('SELECT * FROM bills WHERE receipt_no=?').get(req.params.id);
  if (!b) return res.status(404).json({ error: 'Receipt not found' });
  res.json(billFor(req.db, b.order_id));
});
// Reviews can be given at ANY time — no order and no paid bill needed.
// The guest page shows this form always; the shareable link is the guest
// table URL with #review. Only stars + comment + date are ever shown.
r.post('/reviews', (req, res) => {
  const { orderId, tableCode, stars, comment = '' } = req.body || {};
  const s = parseInt(stars);
  if (!(s >= 1 && s <= 5)) return res.status(400).json({ error: 'Stars must be 1–5' });
  const order = orderId ? req.db.prepare('SELECT * FROM orders WHERE id=?').get(orderId) : null;
  const table = tableCode ? tableByCode(req.db, tableCode) : null;
  const tableId = order?.table_id || table?.id || null;
  const row = req.db.prepare('INSERT INTO reviews (order_id,table_id,stars,comment) VALUES (?,?,?,?)').run(orderId || null, tableId, s, comment);
  res.status(201).json(req.db.prepare('SELECT * FROM reviews WHERE id=?').get(row.lastInsertRowid));
});
r.get('/table/:code/reviews', (req, res) => {
  const t = tableByCode(req.db, req.params.code);
  if (!t) return res.status(404).json({ error: 'Table not found' });
  res.json(req.db.prepare('SELECT stars, comment, created_at FROM reviews WHERE table_id=? ORDER BY created_at DESC, id DESC LIMIT 20').all(t.id));
});

// ---------- Guest Zone: games ----------
function botMove(board) {
  const empty = board.map((v, i) => v === '' ? i : -1).filter(i => i >= 0);
  if (!empty.length) return board;
  const lines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  const pick = (mark) => { for (const [a, b, c] of lines) { const l = [board[a], board[b], board[c]]; if (l.filter(x => x === mark).length === 2 && l.includes('')) return [a, b, c][l.indexOf('')]; } return -1; };
  let i = pick('O'); if (i < 0) i = pick('X'); if (i < 0) i = empty[Math.floor(Math.random() * empty.length)];
  board[i] = 'O'; return board;
}
function winnerOf(board) {
  const lines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  for (const [a, b, c] of lines) if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
  return board.every(v => v) ? 'draw' : '';
}
function gameJson(db, id) {
  const g = db.prepare('SELECT * FROM games WHERE id=?').get(id);
  if (!g) return null;
  const a = db.prepare('SELECT code FROM tables WHERE id=?').get(g.table_a_id);
  const b = g.table_b_id ? db.prepare('SELECT code FROM tables WHERE id=?').get(g.table_b_id) : null;
  return { ...g, board: JSON.parse(g.board), table_a: a?.code, table_b: b?.code };
}
r.post('/games', (req, res) => {
  const t = tableByCode(req.db, req.body?.tableCode || '');
  if (!t) return res.status(400).json({ error: 'Unknown table' });
  const waiting = req.db.prepare("SELECT * FROM games WHERE status='waiting' AND table_a_id != ? ORDER BY created_at ASC LIMIT 1").get(t.id);
  if (waiting) {
    req.db.prepare("UPDATE games SET table_b_id=?, status='playing' WHERE id=?").run(t.id, waiting.id);
    return res.json(gameJson(req.db, waiting.id));
  }
  const code = 'G' + Math.random().toString(36).slice(2, 7).toUpperCase();
  const row = req.db.prepare('INSERT INTO games (code,table_a_id) VALUES (?,?)').run(code, t.id);
  res.status(201).json(gameJson(req.db, row.lastInsertRowid));
});
r.get('/games/:id', (req, res) => { const g = gameJson(req.db, req.params.id); if (!g) return res.status(404).json({ error: 'Game not found' }); res.json(g); });
r.post('/games/:id/move', (req, res) => {
  const g = req.db.prepare('SELECT * FROM games WHERE id=?').get(req.params.id);
  if (!g) return res.status(404).json({ error: 'Game not found' });
  const { index, mark, vsBot } = req.body || {};
  let board = JSON.parse(g.board);
  if (g.status === 'waiting' && vsBot) { req.db.prepare("UPDATE games SET status='playing', table_b_id=NULL WHERE id=?").run(g.id); }
  if (g.status === 'done') return res.json(gameJson(req.db, g.id));
  if (board[index] !== '' || !['X', 'O'].includes(mark)) return res.status(400).json({ error: 'Invalid move' });
  board[index] = mark;
  let winner = winnerOf(board);
  if (!winner && !g.table_b_id && mark === 'X') { board = botMove(board); winner = winnerOf(board); }
  const status = winner ? 'done' : 'playing';
  req.db.prepare('UPDATE games SET board=?, turn=?, status=?, winner=? WHERE id=?').run(JSON.stringify(board), mark === 'X' ? 'O' : 'X', status, winner, g.id);
  res.json(gameJson(req.db, g.id));
});

// ---------- auth (per restaurant) ----------
r.post('/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  const u = req.db.prepare('SELECT * FROM users WHERE username=?').get(String(username || '').toLowerCase());
  if (!u || !bcrypt.compareSync(password || '', u.password_hash)) return res.status(401).json({ error: 'Invalid username or password' });
  const role = normalizeRole(u.role);
  const token = jwt.sign({ id: u.id, username: u.username, role, name: u.name, slug: req.slug }, JWT_SECRET, { expiresIn: '12h' });
  logActivity(req.db, { username: u.username, role }, 'login', `${u.username} logged in`);
  res.json({ token, user: { username: u.username, role, name: u.name, slug: req.slug } });
});
r.get('/auth/me', auth(), (req, res) => res.json({ user: req.user }));

// ---------- admin: menu & tables (owner + manager) ----------
r.get('/admin/dishes', auth(['owner', 'manager']), (req, res) => res.json(req.db.prepare('SELECT * FROM dishes ORDER BY category, id').all().map(dishRow)));
r.post('/admin/dishes', auth(['owner', 'manager']), (req, res) => {
  const d = req.body || {};
  if (!d.name || !d.price) return res.status(400).json({ error: 'Name and price required' });
  const row = req.db.prepare('INSERT INTO dishes (name,description,price,category,spice,veg,station,sizes,emoji,deal,available) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(d.name, d.description || '', parseInt(d.price), d.category || 'Main', d.spice || 'Mild', d.veg ? 1 : 0, d.station || 'Fry', JSON.stringify(d.sizes || [{ label: 'Regular', add: 0 }]), d.emoji || '🍽️', d.deal || '', d.available === false ? 0 : 1);
  logActivity(req.db, req.user, 'dish_add', d.name);
  res.status(201).json(dishRow(req.db.prepare('SELECT * FROM dishes WHERE id=?').get(row.lastInsertRowid)));
});
r.patch('/admin/dishes/:id', auth(['owner', 'manager']), (req, res) => {
  const d = req.db.prepare('SELECT * FROM dishes WHERE id=?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dish not found' });
  const b = req.body || {};
  const upd = { name: b.name ?? d.name, description: b.description ?? d.description, price: b.price != null ? parseInt(b.price) : d.price, category: b.category ?? d.category, spice: b.spice ?? d.spice, veg: b.veg != null ? (b.veg ? 1 : 0) : d.veg, station: b.station ?? d.station, sizes: b.sizes ? JSON.stringify(b.sizes) : d.sizes, emoji: b.emoji ?? d.emoji, deal: b.deal ?? d.deal, available: b.available != null ? (b.available ? 1 : 0) : d.available };
  req.db.prepare('UPDATE dishes SET name=?,description=?,price=?,category=?,spice=?,veg=?,station=?,sizes=?,emoji=?,deal=?,available=? WHERE id=?').run(...Object.values(upd), d.id);
  logActivity(req.db, req.user, 'dish_edit', d.name);
  if (d.available && !upd.available) {
    // Item flagged unavailable: the tables whose open order contains it
    // hear from their waiter + on their own page, and every waiter is told.
    const tables = req.db.prepare("SELECT DISTINCT o.table_id, o.id order_id FROM orders o JOIN order_items i ON i.order_id=o.id WHERE i.dish_id=? AND o.status NOT IN ('Paid','Cancelled','Closed')").all(d.id);
    for (const { table_id, order_id } of tables) {
      notify(req.db, { audience: 'waiter', tableId: table_id, orderId: order_id, kind: 'dish_unavailable', message: `⚠️ ${d.name} is now unavailable — it cannot be ordered again. The open order at this table still stands.` });
      notify(req.db, { audience: 'customer', tableId: table_id, orderId: order_id, kind: 'dish_unavailable', message: `⚠️ Sorry — ${d.name} is now unavailable and cannot be ordered again.` });
    }
    notify(req.db, { audience: 'waiter', tableId: null, kind: 'dish_unavailable', message: `⚠️ ${d.name} has been marked unavailable — do not take new orders for it.` });
  }
  res.json(dishRow(req.db.prepare('SELECT * FROM dishes WHERE id=?').get(d.id)));
});
r.delete('/admin/dishes/:id', auth(['owner', 'manager']), (req, res) => {
  const d = req.db.prepare('SELECT * FROM dishes WHERE id=?').get(req.params.id);
  req.db.prepare('DELETE FROM dishes WHERE id=?').run(req.params.id);
  logActivity(req.db, req.user, 'dish_delete', d?.name || req.params.id);
  res.json({ ok: true });
});
r.get('/admin/tables', auth(['owner', 'manager']), (req, res) => res.json(req.db.prepare('SELECT * FROM tables ORDER BY code').all()));
r.post('/admin/tables', auth(['owner', 'manager']), (req, res) => {
  const { code, name, seats = 4, pos_x = 0, pos_y = 0, assigned_waiter = '' } = req.body || {};
  if (!code) return res.status(400).json({ error: 'Code required (e.g. T09)' });
  try {
    const row = req.db.prepare('INSERT INTO tables (code,name,seats,pos_x,pos_y,assigned_waiter) VALUES (?,?,?,?,?,?)').run(code.toUpperCase(), name || `Table ${code}`, seats, pos_x, pos_y, assigned_waiter);
    logActivity(req.db, req.user, 'table_add', code.toUpperCase());
    res.status(201).json(req.db.prepare('SELECT * FROM tables WHERE id=?').get(row.lastInsertRowid));
  } catch { return res.status(400).json({ error: 'Table code already exists' }); }
});
r.patch('/admin/tables/:id', auth(['owner', 'manager']), (req, res) => {
  const t = req.db.prepare('SELECT * FROM tables WHERE id=?').get(req.params.id);
  if (!t) return res.status(404).json({ error: 'Table not found' });
  const b = req.body || {};
  req.db.prepare('UPDATE tables SET name=?, seats=?, pos_x=?, pos_y=?, active=?, assigned_waiter=? WHERE id=?')
    .run(b.name ?? t.name, b.seats ?? t.seats, b.pos_x ?? t.pos_x, b.pos_y ?? t.pos_y, b.active != null ? (b.active ? 1 : 0) : t.active, b.assigned_waiter ?? t.assigned_waiter ?? '', t.id);
  logActivity(req.db, req.user, 'table_edit', t.code);
  res.json(req.db.prepare('SELECT * FROM tables WHERE id=?').get(t.id));
});

// ---------- admin: reviews / report / dashboard ----------
r.get('/admin/reviews', auth(['owner', 'manager', 'cashier']), (req, res) => res.json(req.db.prepare('SELECT r.*, t.code table_code FROM reviews r LEFT JOIN tables t ON t.id=r.table_id ORDER BY r.created_at DESC LIMIT 50').all()));
r.get('/admin/report', auth(['owner', 'manager', 'cashier']), (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const bills = req.db.prepare("SELECT b.*, o.order_no, o.status AS order_status, t.code table_code FROM bills b JOIN orders o ON o.id=b.order_id JOIN tables t ON t.id=o.table_id WHERE date(b.created_at)=? ORDER BY b.created_at").all(date);
  const orders = req.db.prepare("SELECT COUNT(*) c, COALESCE(SUM(subtotal),0) s FROM orders WHERE date(created_at)=? AND status != 'Cancelled'").get(date);
  const reviews = req.db.prepare('SELECT COUNT(*) c, COALESCE(AVG(stars),0) avg FROM reviews WHERE date(created_at)=?').get(date);
  res.json({ date, bills, total_sales: bills.reduce((a, b) => a + b.total, 0), tips: bills.reduce((a, b) => a + b.tip, 0), orders: orders.c, orders_subtotal: orders.s, reviews: reviews.c, avg_stars: Math.round(reviews.avg * 10) / 10, by_method: bills.reduce((m, b) => { m[b.payment_method] = (m[b.payment_method] || 0) + b.total; return m; }, {}) });
});
r.get('/admin/dashboard', auth(['owner', 'manager', 'cashier', 'waiter']), (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const base = {
    open_orders: req.db.prepare("SELECT COUNT(*) c FROM orders WHERE status IN ('Pending','New','Preparing','Ready')").get().c,
    open_calls: req.db.prepare("SELECT COUNT(*) c FROM calls WHERE status='open'").get().c,
  };
  if (req.user.role === 'waiter') return res.json(base); // waiters see workload, not money
  res.json({
    ...base,
    today_sales: req.db.prepare("SELECT COALESCE(SUM(total),0) s FROM bills WHERE date(created_at)=?").get(today).s,
    avg_stars: req.db.prepare('SELECT COALESCE(AVG(stars),0) a FROM reviews').get().a,
    total_points: req.db.prepare('SELECT COALESCE(SUM(points),0) s FROM points').get().s,
  });
});

// ---------- admin: users (owner only) ----------
r.get('/admin/users', auth(['owner']), (req, res) => res.json(req.db.prepare('SELECT id,username,role,name FROM users ORDER BY role, username').all()));
r.post('/admin/users', auth(['owner']), (req, res) => {
  const { username, password, name = '', role } = req.body || {};
  if (!username || !password || !ROLES.includes(role)) return res.status(400).json({ error: 'Username, password and a valid role (owner/manager/cashier/waiter/cook) are required' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  try {
    const row = req.db.prepare('INSERT INTO users (username,password_hash,role,name) VALUES (?,?,?,?)')
      .run(username.toLowerCase(), bcrypt.hashSync(password, 10), role, name);
    logActivity(req.db, req.user, 'user_create', `${username} (${role})`);
    res.status(201).json(req.db.prepare('SELECT id,username,role,name FROM users WHERE id=?').get(row.lastInsertRowid));
  } catch { return res.status(400).json({ error: 'Username already exists' }); }
});
r.patch('/admin/users/:id', auth(['owner']), (req, res) => {
  const u = req.db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'User not found' });
  const b = req.body || {};
  if (b.role && !ROLES.includes(b.role)) return res.status(400).json({ error: 'Bad role' });
  if (b.role) req.db.prepare('UPDATE users SET role=? WHERE id=?').run(b.role, u.id);
  if (b.name != null) req.db.prepare('UPDATE users SET name=? WHERE id=?').run(b.name, u.id);
  if (b.password) {
    if (b.password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    req.db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(b.password, 10), u.id);
  }
  logActivity(req.db, req.user, 'user_edit', u.username);
  res.json(req.db.prepare('SELECT id,username,role,name FROM users WHERE id=?').get(u.id));
});
r.delete('/admin/users/:id', auth(['owner']), (req, res) => {
  const u = req.db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'User not found' });
  if (u.id === req.user.id) return res.status(400).json({ error: 'You cannot delete your own login' });
  if (u.role === 'owner' && req.db.prepare("SELECT COUNT(*) c FROM users WHERE role='owner'").get().c <= 1) return res.status(400).json({ error: 'Cannot delete the last owner' });
  req.db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  logActivity(req.db, req.user, 'user_delete', u.username);
  res.json({ ok: true });
});

// ---------- admin: settings (owner only to change) ----------
r.get('/admin/settings', auth(['owner', 'manager']), (req, res) => res.json({
  restaurant_name: getSetting(req.db, 'restaurant_name'),
  wifi_ssid: getSetting(req.db, 'wifi_ssid'),
  wifi_password: getSetting(req.db, 'wifi_password'),
  points_per_100: getSetting(req.db, 'points_per_100', '1'),
}));
r.patch('/admin/settings', auth(['owner']), (req, res) => {
  const b = req.body || {};
  for (const k of ['restaurant_name', 'wifi_ssid', 'wifi_password', 'points_per_100']) if (b[k] != null) setSetting(req.db, k, String(b[k]));
  logActivity(req.db, req.user, 'settings_edit', Object.keys(b).join(','));
  res.json({ ok: true });
});

// ---------- admin: activity log (owner + manager) ----------
r.get('/admin/activity', auth(['owner', 'manager']), (req, res) => res.json(req.db.prepare('SELECT * FROM activity_log ORDER BY created_at DESC, id DESC LIMIT 100').all()));

// ---------- GDPR: export + erasure (owner only) ----------
r.get('/admin/gdpr/export', auth(['owner']), (req, res) => {
  const { tableCode, orderId } = req.query;
  let orders = [];
  if (orderId) { const o = req.db.prepare('SELECT * FROM orders WHERE id=?').get(orderId); if (o) orders = [o]; }
  else if (tableCode) { const t = tableByCode(req.db, tableCode); if (!t) return res.status(404).json({ error: 'Table not found' }); orders = req.db.prepare('SELECT * FROM orders WHERE table_id=? ORDER BY created_at').all(t.id); }
  else return res.status(400).json({ error: 'Give tableCode or orderId' });
  const out = orders.map(o => {
    const items = req.db.prepare('SELECT * FROM order_items WHERE order_id=?').all(o.id);
    const bill = req.db.prepare('SELECT * FROM bills WHERE order_id=?').get(o.id);
    const reviews = req.db.prepare('SELECT * FROM reviews WHERE order_id=?').all(o.id);
    return { order: o, items, bill: bill ? { ...bill, email: bill.email || '' } : null, reviews };
  });
  logActivity(req.db, req.user, 'gdpr_export', `tableCode=${tableCode || ''} orderId=${orderId || ''} (${out.length} orders)`);
  res.json({ restaurant: getSetting(req.db, 'restaurant_name'), slug: req.slug, exported_at: nowIso(), orders: out });
});
r.post('/admin/gdpr/erase', auth(['owner']), (req, res) => {
  const { tableCode, orderId } = req.body || {};
  let orderIds = [];
  if (orderId) orderIds = [parseInt(orderId)];
  else if (tableCode) {
    const t = tableByCode(req.db, tableCode);
    if (!t) return res.status(404).json({ error: 'Table not found' });
    orderIds = req.db.prepare('SELECT id FROM orders WHERE table_id=?').all(t.id).map(o => o.id);
  } else return res.status(400).json({ error: 'Give tableCode or orderId' });
  let erased = 0;
  for (const id of orderIds) {
    // Anonymise the order (guest name + kitchen notes), drop the e-receipt email,
    // delete reviews for those orders. Item lines, totals and bills stay for
    // accounting — they contain no personal data once anonymised.
    req.db.prepare("UPDATE orders SET guest_name='', notes='' WHERE id=?").run(id);
    req.db.prepare("UPDATE bills SET email='' WHERE order_id=?").run(id);
    req.db.prepare('DELETE FROM reviews WHERE order_id=?').run(id);
    erased++;
  }
  logActivity(req.db, req.user, 'gdpr_erase', `tableCode=${tableCode || ''} orderId=${orderId || ''} (${erased} orders anonymised)`);
  res.json({ ok: true, orders_anonymised: erased });
});

// ---------- mount tenant router ----------
// Scoped: /api/r/<slug>/...   Legacy (defaults to Spice House): /api/...
app.use('/api/r/:slug', tenantMiddleware, r);
app.use('/api', tenantMiddleware, r);

// ---------- static frontend ----------
const dist = path.join(process.cwd(), 'dist');
if (fs.existsSync(dist)) app.use(express.static(dist));
app.get('*', (req, res) => {
  const index = path.join(dist, 'index.html');
  if (fs.existsSync(index)) res.sendFile(index);
  else res.status(503).send('TableServe frontend not built yet — run npm run build.');
});
app.listen(PORT, () => console.log(`TableServe v2 listening on http://localhost:${PORT} — restaurants: ${listRestaurants().map(x => x.slug).join(', ')}`));
// Serve reminders on the server too: every 60s, check every restaurant for
// Ready orders that have waited 5+ minutes and remind their waiter.
setInterval(() => {
  for (const rest of listRestaurants()) {
    try { checkReadyReminders(openTenant(rest.slug)); } catch { /* never crash the server on a reminder */ }
  }
}, 60000);
