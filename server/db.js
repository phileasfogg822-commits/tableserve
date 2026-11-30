// TableServe v2 — multi-tenant: one SQLite file PER restaurant, plus a tiny
// central registry that holds only slug/name/status (never menu/order data).
// Pattern follows Umar's other VPS apps (Lubric / Madinah Cats / EZClinic):
// separate database per client, roles + individual logins per restaurant.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';

export const dataDir = path.join(process.cwd(), 'data');
export const restaurantsDir = path.join(dataDir, 'restaurants');
fs.mkdirSync(restaurantsDir, { recursive: true });

// ---------------- registry (central, metadata only) ----------------
const registry = new DatabaseSync(path.join(dataDir, 'registry.db'));
registry.exec('PRAGMA journal_mode = WAL;');
registry.exec(`
CREATE TABLE IF NOT EXISTS restaurants (slug TEXT PRIMARY KEY, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS platform_users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'platform_admin');
`);
{
  const ins = registry.prepare('INSERT OR IGNORE INTO platform_users (username,password_hash,role) VALUES (?,?,?)');
  // Demo platform admin (change the password in production). Can create restaurants.
  ins.run('platform', bcrypt.hashSync('platform123', 10), 'platform_admin');
}
export function listRestaurants() {
  return registry.prepare("SELECT slug,name,status,created_at FROM restaurants WHERE status='active' ORDER BY created_at").all();
}
export function getRestaurant(slug) {
  return registry.prepare('SELECT slug,name,status,created_at FROM restaurants WHERE slug=?').get(slug);
}
export function platformUser(username) {
  return registry.prepare('SELECT * FROM platform_users WHERE username=?').get(String(username || '').toLowerCase());
}

// ---------------- per-restaurant schema ----------------
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL, name TEXT);
CREATE TABLE IF NOT EXISTS tables (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, seats INTEGER NOT NULL DEFAULT 4, pos_x INTEGER NOT NULL DEFAULT 0, pos_y INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, assigned_waiter TEXT DEFAULT '', session_status TEXT NOT NULL DEFAULT 'closed', session_started_at TEXT, session_confirmed_by TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS dishes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT DEFAULT '', price INTEGER NOT NULL, category TEXT NOT NULL, spice TEXT DEFAULT 'Mild', veg INTEGER NOT NULL DEFAULT 1, station TEXT DEFAULT 'Fry', sizes TEXT DEFAULT '[]', emoji TEXT DEFAULT '🍽️', deal TEXT DEFAULT '', available INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, order_no TEXT UNIQUE NOT NULL, table_id INTEGER NOT NULL REFERENCES tables(id), guest_name TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'New', notes TEXT DEFAULT '', subtotal INTEGER NOT NULL DEFAULT 0, ready_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS order_items (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id), dish_id INTEGER, name TEXT NOT NULL, price INTEGER NOT NULL, qty INTEGER NOT NULL DEFAULT 1, size TEXT DEFAULT '', station TEXT DEFAULT 'Fry', status TEXT NOT NULL DEFAULT 'New', notes TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS calls (id INTEGER PRIMARY KEY AUTOINCREMENT, table_id INTEGER NOT NULL REFERENCES tables(id), kind TEXT NOT NULL DEFAULT 'help', status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL DEFAULT (datetime('now')), resolved_at TEXT);
CREATE TABLE IF NOT EXISTS bills (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id), receipt_no TEXT UNIQUE, split_type TEXT NOT NULL DEFAULT 'equal', people INTEGER NOT NULL DEFAULT 1, split_details TEXT DEFAULT '[]', split_meta TEXT DEFAULT '{}', subtotal INTEGER NOT NULL, tip INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, payment_method TEXT, email TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'generated', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, audience TEXT NOT NULL, table_id INTEGER, order_id INTEGER, bill_id INTEGER, kind TEXT NOT NULL, message TEXT NOT NULL, is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS reviews (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, table_id INTEGER, stars INTEGER NOT NULL, comment TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS points (id INTEGER PRIMARY KEY AUTOINCREMENT, table_id INTEGER NOT NULL, order_id INTEGER, points INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS games (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, table_a_id INTEGER NOT NULL, table_b_id INTEGER, board TEXT NOT NULL DEFAULT '["","","","","","","","",""]', turn TEXT NOT NULL DEFAULT 'X', status TEXT NOT NULL DEFAULT 'waiting', winner TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS activity_log (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, role TEXT NOT NULL, action TEXT NOT NULL, details TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));
`;

export const ROLES = ['owner', 'manager', 'cashier', 'waiter', 'cook'];
// v1 role names map onto v2 roles (old tokens / old DBs keep working).
export function normalizeRole(r) {
  return { admin: 'owner', staff: 'waiter', kitchen: 'cook' }[r] || r;
}

const DISHES = [
  ['Paneer Tikka', 'Char-grilled cottage cheese, peppers & onions, mint chutney', 850, 'Starters', 'Hot', 1, 'Grill', [{ label: 'Regular', add: 0 }, { label: 'Large', add: 300 }], '🧀', ''],
  ['Samosa Chaat', 'Crushed samosa, chana, yoghurt, tamarind & sev', 450, 'Starters', 'Medium', 1, 'Fry', [{ label: 'Regular', add: 0 }], '🥟', ''],
  ['Chicken Wings', 'Smoky peri-peri wings, 6 pcs, ranch dip', 750, 'Starters', 'Hot', 0, 'Fry', [{ label: '6 pcs', add: 0 }, { label: '12 pcs', add: 600 }], '🍗', ''],
  ['Dahi Puri', 'Crisp puris, yoghurt, chutneys, pomegranate', 400, 'Starters', 'Mild', 1, 'Bar', [{ label: 'Regular', add: 0 }], '🫓', ''],
  ['Seekh Kebab', 'Hand-minced beef kebabs, grilled over charcoal', 950, 'Starters', 'Medium', 0, 'Grill', [{ label: '4 pcs', add: 0 }, { label: '8 pcs', add: 800 }], '🍢', ''],
  ['Chicken Tikka', 'Overnight-marinated leg piece, charcoal grilled', 900, 'BBQ & Grill', 'Hot', 0, 'Grill', [{ label: 'Regular', add: 0 }, { label: 'Large', add: 350 }], '🍗', ''],
  ['Malai Boti', 'Creamy mild chicken boti, melt-in-mouth', 1050, 'BBQ & Grill', 'Mild', 0, 'Grill', [{ label: 'Regular', add: 0 }], '🍖', ''],
  ['Beef Chapli Kebab', 'Peshawari chapli kebab, tomato & green chilli', 1100, 'BBQ & Grill', 'Medium', 0, 'Grill', [{ label: '2 pcs', add: 0 }, { label: '4 pcs', add: 900 }], '🥩', ''],
  ['BBQ Family Platter', 'Tikka, seekh kebab, malai boti, wings & naan — serves 4', 2999, 'BBQ & Grill', 'Medium', 0, 'Grill', [{ label: 'Serves 4', add: 0 }], '🍖', 'Family Deal — save Rs 500'],
  ['Veg Biryani', 'Fragrant basmati, seasonal veg, raita & salad', 650, 'Main', 'Medium', 1, 'Fry', [{ label: 'Regular', add: 0 }, { label: 'Large', add: 250 }], '🍚', ''],
  ['Chicken Biryani', 'Karachi-style chicken biryani, aloo, raita', 750, 'Main', 'Hot', 0, 'Fry', [{ label: 'Regular', add: 0 }, { label: 'Large', add: 250 }], '🍚', ''],
  ['Chicken Karahi', 'Desi ghee karahi, green chilli, ginger, fresh tomato', 1250, 'Main', 'Hot', 0, 'Fry', [{ label: 'Half', add: 0 }, { label: 'Full', add: 900 }], '🍲', ''],
  ['Butter Chicken', 'Tandoori chicken in creamy tomato makhani', 1150, 'Main', 'Mild', 0, 'Fry', [{ label: 'Regular', add: 0 }, { label: 'Large', add: 400 }], '🍛', ''],
  ['Daal Makhani', 'Slow-cooked black lentils, butter & cream', 550, 'Main', 'Mild', 1, 'Fry', [{ label: 'Regular', add: 0 }], '🥘', ''],
  ['Palak Paneer', 'Spinach & paneer, mild spices, cream', 700, 'Main', 'Mild', 1, 'Fry', [{ label: 'Regular', add: 0 }], '🥬', ''],
  ['Butter Naan', 'Tandoor-baked, brushed with butter', 120, 'Breads', 'Mild', 1, 'Grill', [{ label: '1 pc', add: 0 }], '🫓', ''],
  ['Garlic Naan', 'Garlic, coriander & butter naan', 180, 'Breads', 'Mild', 1, 'Grill', [{ label: '1 pc', add: 0 }], '🧄', ''],
  ['Tandoori Roti', 'Whole-wheat tandoori roti', 80, 'Breads', 'Mild', 1, 'Grill', [{ label: '1 pc', add: 0 }], '🫓', ''],
  ['Fresh Lime', 'Fresh lime soda, sweet or salted', 250, 'Drinks', 'Mild', 1, 'Bar', [{ label: 'Regular', add: 0 }, { label: 'Large', add: 80 }], '🍋', ''],
  ['Mango Lassi', 'Thick mango lassi, desi style', 350, 'Drinks', 'Mild', 1, 'Bar', [{ label: 'Regular', add: 0 }, { label: 'Large', add: 100 }], '🥭', ''],
  ['Sweet Lassi', 'Classic sweet Punjabi lassi', 300, 'Drinks', 'Mild', 1, 'Bar', [{ label: 'Regular', add: 0 }, { label: 'Large', add: 100 }], '🥛', ''],
  ['Masala Chai', 'Doodh patti with cardamom & ginger', 200, 'Drinks', 'Mild', 1, 'Bar', [{ label: 'Regular', add: 0 }], '🍵', ''],
  ['Soft Drink', 'Chilled soft drink, 345ml can', 180, 'Drinks', 'Mild', 1, 'Bar', [{ label: 'Can', add: 0 }], '🥤', ''],
  ['Gulab Jamun', 'Warm gulab jamun, 2 pcs, syrup', 350, 'Desserts', 'Mild', 1, 'Bar', [{ label: '2 pcs', add: 0 }], '🍮', ''],
  ['Rasmalai', 'Saffron milk rasmalai, 2 pcs', 400, 'Desserts', 'Mild', 1, 'Bar', [{ label: '2 pcs', add: 0 }], '🍰', ''],
  ['Kulfi', 'Traditional malai kulfi on a stick', 300, 'Desserts', 'Mild', 1, 'Bar', [{ label: '1 pc', add: 0 }], '🍦', ''],
];

const SPICE_HOUSE_USERS = [
  ['owner', 'owner123', 'owner', 'Spice House Owner'],
  ['manager', 'manager123', 'manager', 'Restaurant Manager'],
  ['waiter1', 'waiter123', 'waiter', 'Waiter 1 (Tables 01–04)'],
  ['waiter2', 'waiter123', 'waiter', 'Waiter 2 (Tables 05–08)'],
  ['cook', 'cook123', 'cook', 'Head Cook'],
  ['cashier', 'cashier123', 'cashier', 'Cashier'],
];
const GRILL_USERS = [
  ['owner', 'owner123', 'owner', 'Lahore Grill Owner'],
  ['manager', 'manager123', 'manager', 'Restaurant Manager'],
  ['waiter1', 'waiter123', 'waiter', 'Waiter 1'],
  ['cook', 'cook123', 'cook', 'Head Cook'],
  ['cashier', 'cashier123', 'cashier', 'Cashier'],
];

function seedTenant(db, slug, name, users, tables, dishes) {
  db.exec(SCHEMA);
  // Migrate older per-restaurant DBs (e.g. imported v1 file): add missing columns.
  const cols = db.prepare('PRAGMA table_info(tables)').all().map(c => c.name);
  if (!cols.includes('assigned_waiter')) db.exec('ALTER TABLE tables ADD COLUMN assigned_waiter TEXT DEFAULT \'\'');
  const insUser = db.prepare('INSERT OR IGNORE INTO users (username,password_hash,role,name) VALUES (?,?,?,?)');
  for (const [u, p, r, n] of users) insUser.run(u, bcrypt.hashSync(p, 10), r, n);
  const insT = db.prepare('INSERT OR IGNORE INTO tables (code,name,seats,pos_x,pos_y,assigned_waiter) VALUES (?,?,?,?,?,?)');
  for (const t of tables) insT.run(...t);
  if (db.prepare('SELECT COUNT(*) c FROM dishes').get().c === 0) {
    const insD = db.prepare('INSERT INTO dishes (name,description,price,category,spice,veg,station,sizes,emoji,deal) VALUES (?,?,?,?,?,?,?,?,?,?)');
    for (const d of dishes) insD.run(d[0], d[1], d[2], d[3], d[4], d[5], d[6], JSON.stringify(d[7]), d[8], d[9]);
  }
  const set = db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)');
  set.run('restaurant_name', name);
  set.run('wifi_password', process.env.WIFI_PASSWORD || 'TableServe@2026');
  set.run('wifi_ssid', 'TableServe-Guest');
  set.run('points_per_100', '1');
}

const tenantCache = new Map();
// Migrate an existing per-restaurant DB to the bills status model:
// generated bills have no receipt_no / payment_method yet, so those columns
// must be nullable, and bills need a status ('generated' | 'paid').
// Old bills were all paid, so they migrate as status='paid'. Safe to run
// repeatedly: it only rebuilds when the status column is missing or
// receipt_no is still NOT NULL.
export function migrateBills(db) {
  const cols = db.prepare('PRAGMA table_info(bills)').all();
  if (!cols.length) return; // fresh DB: SCHEMA already created the new shape
  const hasStatus = cols.some(c => c.name === 'status');
  const receiptNotNull = cols.find(c => c.name === 'receipt_no')?.notnull === 1;
  if (hasStatus && !receiptNotNull) return;
  db.exec(`
    CREATE TABLE bills_new (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id), receipt_no TEXT UNIQUE, split_type TEXT NOT NULL DEFAULT 'equal', people INTEGER NOT NULL DEFAULT 1, split_details TEXT DEFAULT '[]', split_meta TEXT DEFAULT '{}', subtotal INTEGER NOT NULL, tip INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, payment_method TEXT, email TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'generated', created_at TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO bills_new (id,order_id,receipt_no,split_type,people,split_details,split_meta,subtotal,tip,total,payment_method,email,status,created_at) SELECT id,order_id,receipt_no,split_type,people,split_details,'{}',subtotal,tip,total,payment_method,email,'paid',created_at FROM bills;
    DROP TABLE bills;
    ALTER TABLE bills_new RENAME TO bills;
  `);
}
export function openTenant(slug) {
  const s = String(slug || '').toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(s)) throw new Error('Bad restaurant slug');
  const reg = getRestaurant(s);
  if (!reg) throw new Error('Restaurant not found');
  if (tenantCache.has(s)) return tenantCache.get(s);
  const file = path.join(restaurantsDir, `${s}.db`);
  const fresh = !fs.existsSync(file);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  tenantCache.set(s, db);
  if (fresh) {
    // A registered restaurant whose file is missing gets seeded from scratch.
    if (s === 'spice-house') seedSpiceHouse(db);
    else if (s === 'lahore-grill') seedLahoreGrill(db);
    else seedTenant(db, s, reg.name, SPICE_HOUSE_USERS, spiceTables(), DISHES);
  } else {
    db.exec(SCHEMA); // no-op if present; adds activity_log etc. on older files
    migrateBills(db);
    const cols = db.prepare('PRAGMA table_info(tables)').all().map(c => c.name);
    if (!cols.includes('assigned_waiter')) db.exec("ALTER TABLE tables ADD COLUMN assigned_waiter TEXT DEFAULT ''");
    // Table sessions: 'closed' | 'pending' | 'active'. The printed QR never
    // changes — the session behind it does. A link only works while the
    // table's session is open. Migration (runs ONLY when the columns are
    // first added, so a running session is never reset by a restart):
    // tables with a live order (New/Preparing/Ready/Served) start 'active'
    // so in-progress meals keep working; a table whose latest order is
    // Pending starts 'pending'; everything else starts 'closed'.
    if (!cols.includes('session_status')) {
      db.exec("ALTER TABLE tables ADD COLUMN session_status TEXT NOT NULL DEFAULT 'closed'");
      db.exec('ALTER TABLE tables ADD COLUMN session_started_at TEXT');
      db.exec("ALTER TABLE tables ADD COLUMN session_confirmed_by TEXT DEFAULT ''");
      for (const t of db.prepare('SELECT * FROM tables').all()) {
        const latest = db.prepare('SELECT * FROM orders WHERE table_id=? ORDER BY created_at DESC, id DESC LIMIT 1').get(t.id);
        const st = !latest ? 'closed' : ['New', 'Preparing', 'Ready', 'Served'].includes(latest.status) ? 'active' : latest.status === 'Pending' ? 'pending' : 'closed';
        db.prepare('UPDATE tables SET session_status=? WHERE id=?').run(st, t.id);
      }
    }
    // Calls gained a kind ('help' | 'bill') — the "Ask for Bill" button is a
    // bill-request call, not a call for help.
    const callCols = db.prepare('PRAGMA table_info(calls)').all().map(c => c.name);
    if (callCols.length && !callCols.includes('kind')) db.exec("ALTER TABLE calls ADD COLUMN kind TEXT NOT NULL DEFAULT 'help'");
    // Orders gained ready_at (when the kitchen marked them Ready) — the
    // 5-minute serve reminder is measured from it.
    const orderCols = db.prepare('PRAGMA table_info(orders)').all().map(c => c.name);
    if (!orderCols.includes('ready_at')) db.exec('ALTER TABLE orders ADD COLUMN ready_at TEXT');
    // Bills gained split_meta (the by-item assignments / custom amounts the
    // bill was generated with) — a manager editing a bill can Regenerate
    // it from the current order with the same split choices.
    const billCols = db.prepare('PRAGMA table_info(bills)').all().map(c => c.name);
    if (billCols.length && !billCols.includes('split_meta')) db.exec("ALTER TABLE bills ADD COLUMN split_meta TEXT DEFAULT '{}'");
    // Normalise any v1 role names stored in an imported DB.
    db.prepare("UPDATE users SET role='owner' WHERE role='admin'").run();
    db.prepare("UPDATE users SET role='waiter' WHERE role='staff'").run();
    db.prepare("UPDATE users SET role='cook' WHERE role='kitchen'").run();
  }
  return db;
}

function spiceTables() {
  return [
    ['T01', 'Table 01', 4, 0, 0, 'waiter1'], ['T02', 'Table 02', 4, 1, 0, 'waiter1'],
    ['T03', 'Table 03', 6, 2, 0, 'waiter1'], ['T04', 'Table 04', 2, 3, 0, 'waiter1'],
    ['T05', 'Table 05', 4, 0, 1, 'waiter2'], ['T06', 'Table 06', 6, 1, 1, 'waiter2'],
    ['T07', 'Table 07', 8, 2, 1, 'waiter2'], ['T08', 'Table 08', 4, 3, 1, 'waiter2'],
  ];
}
function seedSpiceHouse(db) { seedTenant(db, 'spice-house', 'Spice House', SPICE_HOUSE_USERS, spiceTables(), DISHES); }
function seedLahoreGrill(db) {
  const dishes = DISHES.filter(d => ['Chicken Karahi', 'Chicken Biryani', 'Seekh Kebab', 'Chicken Tikka', 'Butter Naan', 'Fresh Lime', 'Mango Lassi', 'Gulab Jamun'].includes(d[0]));
  const tables = [['T01', 'Table 01', 4, 0, 0, 'waiter1'], ['T02', 'Table 02', 4, 1, 0, 'waiter1'], ['T03', 'Table 03', 6, 2, 0, 'waiter1'], ['T04', 'Table 04', 2, 3, 0, 'waiter1']];
  seedTenant(db, 'lahore-grill', 'Lahore Grill', GRILL_USERS, tables, dishes);
}

export function createRestaurant(slug, name) {
  const s = String(slug || '').toLowerCase().trim();
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(s)) throw new Error('Slug must be lowercase letters, numbers and hyphens');
  if (!name || !name.trim()) throw new Error('Restaurant name required');
  if (getRestaurant(s)) throw new Error('Restaurant already exists');
  registry.prepare('INSERT INTO restaurants (slug,name) VALUES (?,?)').run(s, name.trim());
  openTenant(s); // creates + seeds the per-restaurant DB
  return getRestaurant(s);
}

// ---- v1 migration: a single old data/tableserve.db becomes Spice House ----
function migrateLegacyV1() {
  const legacy = path.join(dataDir, 'tableserve.db');
  if (!fs.existsSync(legacy) || getRestaurant('spice-house')) return;
  const dest = path.join(restaurantsDir, 'spice-house.db');
  fs.copyFileSync(legacy, dest);
  registry.prepare('INSERT INTO restaurants (slug,name) VALUES (?,?)').run('spice-house', 'Spice House');
  const db = new DatabaseSync(dest);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  db.prepare("UPDATE users SET role='owner' WHERE role='admin'").run();
  db.prepare("UPDATE users SET role='waiter' WHERE role='staff'").run();
  db.prepare("UPDATE users SET role='cook' WHERE role='kitchen'").run();
  db.close();
  tenantCache.delete('spice-house');
  console.log('TableServe v2: migrated legacy v1 database to restaurant spice-house');
}

export function ensureBoot() {
  migrateLegacyV1();
  if (!getRestaurant('spice-house')) {
    registry.prepare('INSERT INTO restaurants (slug,name) VALUES (?,?)').run('spice-house', 'Spice House');
    openTenant('spice-house');
  } else openTenant('spice-house');
  if (!getRestaurant('lahore-grill')) {
    registry.prepare('INSERT INTO restaurants (slug,name) VALUES (?,?)').run('lahore-grill', 'Lahore Grill');
    openTenant('lahore-grill');
  } else openTenant('lahore-grill');
}

// ---------------- per-tenant helpers (db is passed in — never a global) ----------------
export function tableByCode(db, code) { return db.prepare('SELECT * FROM tables WHERE code=?').get(String(code).toUpperCase()); }
export function getSetting(db, k, fallback = '') { const r = db.prepare('SELECT value FROM settings WHERE key=?').get(k); return r ? r.value : fallback; }
export function setSetting(db, k, v) { db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v); }
export function dishRow(r) { return r ? { ...r, veg: !!r.veg, available: !!r.available, sizes: JSON.parse(r.sizes || '[]') } : null; }
export function orderWithItems(db, order) {
  if (!order) return null;
  // Category comes from the dish, so the guest can filter the bill's items
  // by category exactly like the menu.
  const items = db.prepare('SELECT oi.*, d.category AS category FROM order_items oi LEFT JOIN dishes d ON d.id = oi.dish_id WHERE oi.order_id=? ORDER BY oi.id').all(order.id);
  const table = db.prepare('SELECT * FROM tables WHERE id=?').get(order.table_id);
  return { ...order, table_code: table?.code, table_name: table?.name, items };
}
export function floorStatus(db, table) {
  const openCall = db.prepare("SELECT * FROM calls WHERE table_id=? AND kind='help' AND status='open' ORDER BY created_at DESC LIMIT 1").get(table.id);
  const ackCall = db.prepare("SELECT * FROM calls WHERE table_id=? AND kind='help' AND status='acknowledged' ORDER BY created_at DESC LIMIT 1").get(table.id);
  // A bill request is a separate kind of call: the table asked for the bill.
  const billRequest = db.prepare("SELECT * FROM calls WHERE table_id=? AND kind='bill' AND status IN ('open','acknowledged') ORDER BY created_at DESC LIMIT 1").get(table.id);
  // The floor's order is the table's LATEST order — and only if it is not
  // Closed/Cancelled. A Paid-but-not-yet-closed order still occupies the
  // table: the guest still sees their paid bill until the manager marks
  // the table Available, so the floor shows Occupied (with the paid order
  // attached, so the manager can close it from the floor) until then. But
  // once the latest order is Closed, the table is fresh — an older Paid
  // order behind it must NOT keep the table Occupied. Ties on created_at
  // (whole-second stamps) break on id, so the newest order always wins.
  const latest = db.prepare('SELECT * FROM orders WHERE table_id=? ORDER BY created_at DESC, id DESC LIMIT 1').get(table.id);
  const order = latest && !['Cancelled', 'Closed'].includes(latest.status) ? latest : null;
  // Table status: Occupied while an open order exists, Available once the
  // order is Closed (or there is no order). A call for help overrides it;
  // a bill request shows as Bill Requested. A HELD order (Pending — the
  // waiter has not confirmed the customer is seated yet) shows as
  // Awaiting Confirmation, so the waiter can spot it on the floor.
  let status = 'Available';
  if (openCall || ackCall) status = 'Needs Help';
  else if (billRequest) status = 'Bill Requested';
  else if (order && order.status === 'Pending') status = 'Awaiting Confirmation';
  else if (order) status = 'Occupied';
  const withReady = order ? { ...orderWithItems(db, order), ready_min: readyMin(order), ready_overdue: readyOverdue(order) } : null;
  return { status, openCall: openCall || ackCall || null, billRequest: billRequest || null, order: withReady };
}
// Minutes since an order was marked Ready (null if never Ready).
export function readyMin(order) {
  if (!order?.ready_at) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(order.ready_at).getTime()) / 60000));
}
// A Ready order that has waited 5+ minutes to be served is overdue.
export function readyOverdue(order) {
  return order?.status === 'Ready' && readyMin(order) != null && readyMin(order) >= READY_REMINDER_MINUTES;
}
// 5-minute serve reminder: a Ready order not served within 5 minutes
// notifies that table's waiter AGAIN — one reminder per 5-minute window
// per order, repeating while it is still Ready. Called from the staff
// polling endpoints and from a 60s server interval, so it fires live
// without anyone having to press anything.
export const READY_REMINDER_MINUTES = 5;
export function checkReadyReminders(db) {
  const ready = db.prepare("SELECT * FROM orders WHERE status='Ready' AND ready_at IS NOT NULL").all();
  let created = 0;
  for (const o of ready) {
    if (readyMin(o) < READY_REMINDER_MINUTES) continue;
    const recent = db.prepare("SELECT * FROM notifications WHERE kind='ready_reminder' AND order_id=? AND datetime(created_at) >= datetime('now', ?) ORDER BY created_at DESC LIMIT 1")
      .get(o.id, `-${READY_REMINDER_MINUTES} minutes`);
    if (recent) continue; // already reminded inside this 5-minute window
    const table = db.prepare('SELECT * FROM tables WHERE id=?').get(o.table_id);
    notify(db, { audience: 'waiter', tableId: o.table_id, orderId: o.id, kind: 'ready_reminder', message: `⏰ Order ${o.order_no} (${table?.name || o.table_id}) has been Ready for ${readyMin(o)} min — serve it now!` });
    created++;
  }
  return created;
}
// Set a table's session state. 'active' records when it was opened and by
// whom (the waiter who confirmed the seating, or opened the table).
// 'pending' / 'closed' clear the opening record.
export function setSession(db, tableId, status, by = '') {
  if (status === 'active') db.prepare("UPDATE tables SET session_status='active', session_started_at=datetime('now'), session_confirmed_by=? WHERE id=?").run(by, tableId);
  else db.prepare('UPDATE tables SET session_status=?, session_started_at=NULL, session_confirmed_by=? WHERE id=?').run(status, '', tableId);
}
// Tables a waiter may see. Other roles see all tables.
export function waiterTableIds(db, user) {
  if (!user || user.role !== 'waiter') return null;
  const rows = db.prepare('SELECT id FROM tables WHERE assigned_waiter=?').all(user.username);
  if (!rows.length) return null; // waiter with no assignment sees all (fallback)
  return rows.map(r => r.id);
}
export function logActivity(db, user, action, details = '') {
  try {
    db.prepare('INSERT INTO activity_log (username,role,action,details) VALUES (?,?,?,?)')
      .run(user?.username || 'guest', user?.role || 'guest', action, String(details || '').slice(0, 500));
  } catch { /* activity log must never break the action itself */ }
}
// In-app live notification (no SMS/email/push — staff and guest screens poll
// every few seconds and show these). Audience: 'waiter' | 'manager' |
// 'customer'. Managers' alerts are also visible to owners.
export function notify(db, { audience, tableId = null, orderId = null, billId = null, kind, message }) {
  try {
    db.prepare('INSERT INTO notifications (audience,table_id,order_id,bill_id,kind,message) VALUES (?,?,?,?,?,?)')
      .run(audience, tableId, orderId, billId, kind, String(message || '').slice(0, 500));
  } catch { /* notifications must never break the action itself */ }
}
export const fmtRs = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;
