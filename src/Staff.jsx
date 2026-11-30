import { useEffect, useState } from 'react';
import { api, rs } from './api.js';

const METHODS = ['Cash', 'Bank Transfer', 'Card', 'Google Pay', 'EasyPaisa', 'JazzCash'];

export default function Staff({ user, slug, onLogout }) {
  const base = slug ? `/api/r/${slug}` : '/api';
  const guestBase = slug ? `/r/${slug}` : '';
  const TABS_BY_ROLE = {
    owner: ['floor', 'kds', 'orders', 'menu', 'tables', 'bills', 'reviews', 'users', 'activity'],
    manager: ['floor', 'kds', 'orders', 'menu', 'tables', 'bills', 'reviews', 'activity'],
    cashier: ['bills', 'orders'],
    waiter: ['floor', 'orders', 'bills'],
    cook: ['kds'],
  };
  const myTabs = TABS_BY_ROLE[user.role] || ['floor'];
  const [tab, setTab] = useState(user.role === 'cook' ? 'kds' : user.role === 'cashier' ? 'bills' : 'floor');
  const [floor, setFloor] = useState([]);
  const [kds, setKds] = useState({ stations: { Grill: [], Fry: [], Bar: [] }, orders: [] });
  const [orders, setOrders] = useState([]);
  const [calls, setCalls] = useState([]);
  const [dishes, setDishes] = useState([]);
  const [tables, setTables] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [report, setReport] = useState(null);
  const [dash, setDash] = useState(null);
  const [selTable, setSelTable] = useState(null);
  const [msg, setMsg] = useState('');
  const [qr, setQr] = useState({});
  const [newDish, setNewDish] = useState({ name: '', price: '', category: 'Main', spice: 'Mild', veg: true, station: 'Fry', emoji: '🍽️', description: '' });
  const [newTable, setNewTable] = useState({ code: '', name: '', seats: 4 });
  const [billForm, setBillForm] = useState({ orderId: '', splitType: 'none', people: 2, tipAmt: 0, method: 'Cash' }); // 'none' = no split, one person pays the whole bill (the default); tip is an exact Rs amount, never a %
  const [billGen, setBillGen] = useState(null); // the generated bill record for the selected order (status 'generated' = unpaid, 'paid' = paid)
  const [notifs, setNotifs] = useState([]); // in-app live alerts: bill generated / bill paid (no SMS/email/push)
  const isOwnerManager = user.role === 'owner' || user.role === 'manager';
  // --- Manager order edits (owner + manager only) ---
  const [editOrderId, setEditOrderId] = useState(null); // order open in the editor (Orders tab, or jumped to from a floor table)
  const [editName, setEditName] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editAddDish, setEditAddDish] = useState('');
  const [editAddSize, setEditAddSize] = useState('');
  const [editAddQty, setEditAddQty] = useState(1);
  const [editMsg, setEditMsg] = useState('');
  // --- Manager bill edits (owner + manager only, unpaid generated bills) ---
  const [billEdit, setBillEdit] = useState(null); // { tipAmt, splitType, people, assign: {itemId: person}, custom: [] }
  const [billEditMsg, setBillEditMsg] = useState('');
  // Everyone with a Bills tab can record a payment: the manager records it
  // (and the tip, if any) when he receives the amount; cashier and waiter
  // too. Split / people are decided at GENERATION, not at payment.
  const [menuDishes, setMenuDishes] = useState([]); // live menu, for the waiter take-order form
  const [takeDish, setTakeDish] = useState('');
  const [takeSize, setTakeSize] = useState('');
  const [takeQty, setTakeQty] = useState(1);
  const [tableReviews, setTableReviews] = useState([]); // previous reviews for the selected table
  const [users, setUsers] = useState([]);
  const [activity, setActivity] = useState([]);
  const [settings, setSettings] = useState(null);
  const [newUser, setNewUser] = useState({ username: '', password: '', name: '', role: 'waiter' });
  const [settingsForm, setSettingsForm] = useState({ wifi_ssid: '', wifi_password: '', points_per_100: '1' });

  async function load() {
    const can = (...roles) => roles.includes(user.role);
    if (can('owner', 'manager', 'waiter', 'cashier')) { try { setFloor(await api(`${base}/floor`)); } catch {} }
    if (can('owner', 'manager', 'cook')) { try { setKds(await api(`${base}/kds`)); } catch {} }
    if (can('owner', 'manager', 'waiter', 'cashier')) { try { setOrders(await api(`${base}/orders`)); } catch {} }
    if (can('owner', 'manager', 'waiter', 'cashier')) { try { const m = await api(`${base}/menu`); setMenuDishes(m.dishes || []); } catch {} }
    if (can('owner', 'manager', 'waiter')) { try { setCalls(await api(`${base}/calls`)); } catch {} }
    if (can('owner', 'manager')) {
      try { setDishes(await api(`${base}/admin/dishes`)); } catch {}
      try { setTables(await api(`${base}/admin/tables`)); } catch {}
      try { setActivity(await api(`${base}/admin/activity`)); } catch {}
      try { const st = await api(`${base}/admin/settings`); setSettings(st); setSettingsForm({ wifi_ssid: st.wifi_ssid || '', wifi_password: st.wifi_password || '', points_per_100: st.points_per_100 || '1' }); } catch {}
    }
    if (can('owner')) { try { setUsers(await api(`${base}/admin/users`)); } catch {} }
    if (can('owner', 'manager', 'cashier')) {
      try { setReviews(await api(`${base}/admin/reviews`)); } catch {}
      try { setReport(await api(`${base}/admin/report`)); } catch {}
    }
    try { setNotifs(await api(`${base}/notifications`)); } catch {}
    try { setDash(await api(`${base}/admin/dashboard`)); } catch {}
  }
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, []);
  // Past reviews for the selected table (staff view).
  useEffect(() => {
    if (!selTable) { setTableReviews([]); return; }
    api(`${base}/table/${selTable.code}/reviews`).then(setTableReviews).catch(() => setTableReviews([]));
  }, [selTable?.code]);
  // When the selected order changes, show its bill if one was already generated.
  useEffect(() => {
    if (!billForm.orderId) { setBillGen(null); return; }
    api(`${base}/bills/order/${billForm.orderId}`).then(b => setBillGen(b)).catch(() => setBillGen(null));
  }, [billForm.orderId]);
  // Open the bill-edit form when an unpaid generated bill is selected
  // (owner/manager only) — prefilled from the bill, including its by-item
  // assignments so editing only the tip never loses the split.
  useEffect(() => {
    if (!billGen || billGen.status !== 'generated' || !isOwnerManager) { setBillEdit(null); return; }
    const meta = billGen.split_meta || {};
    const assign = {};
    (meta.assignments || []).forEach(a => { assign[a.itemId] = a.person; });
    setBillEdit({ tipAmt: String(billGen.tip ?? 0), splitType: billGen.split_type, people: billGen.people, assign, custom: (meta.customAmounts || []).slice() });
    setBillEditMsg('');
  }, [billGen?.id, billGen?.status]);
  async function dismissNotif(id) { try { await api(`${base}/notifications/${id}/read`, { method: 'PATCH' }); setNotifs(n => n.map(x => x.id === id ? { ...x, is_read: 1 } : x)); } catch {} }

  async function setOrderStatus(id, status) { try { await api(`${base}/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }); setMsg(`Order → ${status}`); load(); } catch (e) { setMsg(e.message); } }
  // "Mark table Available" — the MANAGER OVERRIDE close: the owner/manager
  // closes the order at ANY stage (New → Paid) without walking the pipeline
  // and frees the table for the next customer. Payment alone NEVER resets
  // the guest page — only this button does, and the guest page resets the
  // moment the order becomes Closed. Cook / waiter / cashier never see this
  // button (the server rejects them too); the cashier's own Close stays
  // Paid → Closed only. The confirm is required — it skips the pipeline.
  async function closeOrder(id, orderNo) {
    if (!confirm(`Close ${orderNo || 'this order'}? The table will be free for the next customer.`)) return;
    try { await api(`${base}/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'Closed' }) }); setMsg(`${orderNo || 'Order'} closed — the table is free for the next customer.`); setBillGen(null); load(); } catch (e) { setMsg(e.message); }
  }
  // Table sessions — the waiter confirms the seating. A held (Pending)
  // order is NOT on the kitchen screen: confirm it only if the customer
  // is really seated at that table (check the table number, the dishes
  // and the time). Decline it if nobody is there — it is cancelled and
  // never reaches the kitchen. "Open table" opens a table proactively
  // when customers sit down, so the first order goes straight to the
  // kitchen with no confirm step.
  async function confirmSeating(id, orderNo) {
    try { await api(`${base}/orders/${id}/confirm`, { method: 'POST' }); setMsg(`Seating confirmed — ${orderNo} is in the kitchen now.`); load(); } catch (e) { setMsg(e.message); }
  }
  async function declineSeating(id, orderNo) {
    if (!confirm(`No customer is seated at this table? Decline ${orderNo} — it will be cancelled and will never reach the kitchen.`)) return;
    try { await api(`${base}/orders/${id}/decline`, { method: 'POST' }); setMsg(`${orderNo} declined — cancelled, table session closed.`); load(); } catch (e) { setMsg(e.message); }
  }
  async function openTable(code) {
    try { const r = await api(`${base}/tables/${code}/open`, { method: 'POST' }); setMsg(r.confirmed_order ? `Table ${code} opened — order ${r.confirmed_order.order_no} confirmed and sent to the kitchen.` : `Table ${code} is now open for seating.`); load(); } catch (e) { setMsg(e.message); }
  }
  async function setItemStatus(id, status) { try { await api(`${base}/order-items/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }); load(); } catch (e) { setMsg(e.message); } }
  async function resolveCall(id, status) { try { await api(`${base}/calls/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }); load(); } catch (e) { setMsg(e.message); } }
  async function toggleDish(d) { try { await api(`${base}/admin/dishes/${d.id}`, { method: 'PATCH', body: JSON.stringify({ available: !d.available }) }); load(); } catch (e) { setMsg(e.message); } }
  async function saveDishPrice(d, price) { try { await api(`${base}/admin/dishes/${d.id}`, { method: 'PATCH', body: JSON.stringify({ price: parseInt(price) || d.price }) }); setMsg(`${d.name} price updated`); load(); } catch (e) { setMsg(e.message); } }
  async function addDish() {
    try { await api(`${base}/admin/dishes`, { method: 'POST', body: JSON.stringify({ ...newDish, price: parseInt(newDish.price) }) }); setNewDish({ name: '', price: '', category: 'Main', spice: 'Mild', veg: true, station: 'Fry', emoji: '🍽️', description: '' }); setMsg('Dish added'); load(); }
    catch (e) { setMsg(e.message); }
  }
  async function addTable() {
    try { await api(`${base}/admin/tables`, { method: 'POST', body: JSON.stringify(newTable) }); setNewTable({ code: '', name: '', seats: 4 }); setMsg('Table added'); load(); }
    catch (e) { setMsg(e.message); }
  }
  async function loadQr(code) { try { const r = await api(`${base}/table/${code}/qr`); setQr(q => ({ ...q, [code]: r })); } catch (e) { setMsg(e.message); } }
  // Record payment = the customer HAS paid. Needs a generated bill first
  // (the server returns 400 "Generate the bill first" otherwise). Records
  // the payment method and the tip, issues the receipt, marks the order Paid.
  // Payment does NOT close the order: the guest keeps seeing their paid
  // bill until the manager taps ✅ Mark table Available (Bills / Orders /
  // floor) — that closes the order, frees the table and resets the guest page.
  async function payBill() {
    if (!billGen || billGen.status !== 'generated') { setMsg('Generate the bill first'); return; }
    try {
      const b = await api(`${base}/bills`, { method: 'POST', body: JSON.stringify({ orderId: parseInt(billForm.orderId), paymentMethod: billForm.method, tipAmount: Math.max(0, parseInt(billForm.tipAmt) || 0) }) });
      setMsg(`Paid ${rs(b.total)} by ${b.method || billForm.method} — receipt ${b.receipt_no}. ${b.points_earned} points earned. Tap ✅ Mark table Available to close the order and free the table for the next customer.`);
      setBillGen(b);
      load();
    } catch (e) { setMsg(e.message); }
  }
  // Waiter takes the order at the table: adds dishes to the table's ONE open
  // order (the merge rule) or starts a new one if the table is free.
  async function takeOrder() {
    if (!selTable || !takeDish) { setMsg('Pick a dish first'); return; }
    const d = menuDishes.find(x => String(x.id) === String(takeDish));
    const size = takeSize || (d?.sizes?.[0]?.label || '');
    try {
      const o = await api(`${base}/orders`, { method: 'POST', body: JSON.stringify({ tableCode: selTable.code, items: [{ dishId: parseInt(takeDish), qty: parseInt(takeQty) || 1, size }] }) });
      setMsg(o.merged ? `Added ${takeQty}× ${d?.name} to ${o.order_no} — kitchen notified.` : `Order ${o.order_no} started at ${selTable.name} — kitchen notified.`);
      setTakeQty(1);
      load();
    } catch (e) { setMsg(e.message); }
  }
  // Bill copies for staff: WhatsApp share link + email (server sends it if
  // SMTP is set up, otherwise a mailto link). No WhatsApp API / SMS gateway.
  function staffReviewLink(tableCode) { return `${window.location.origin}/r/${slug}/t/${tableCode}#review`; }
  async function emailBillReceipt() {
    if (!billGen?.id) return;
    const em = prompt('Email address for this receipt:');
    if (!em) return;
    try {
      const r = await api(`${base}/receipt/${billGen.id}/email`, { method: 'POST', body: JSON.stringify({ email: em }) });
      setMsg(r.email_sent ? `Receipt sent to ${em}` : (r.email_error || 'Email could not be sent.'));
    } catch (e) { setMsg(e.message); }
  }
  // Generate bill = create a REAL bill record (status 'generated', unpaid)
  // on the server: items, subtotal, tip, total, split. No money is taken,
  // no receipt yet, the order stays open. Owner/manager generate with
  // tip 0, equal split, 1 person (the server forces that). Notifies the
  // waiter and the customer in-app.
  async function generateBill() {
    if (!billForm.orderId) { setMsg('Choose an open order first'); return; }
    try {
      const b = await api(`${base}/bills/generate`, { method: 'POST', body: JSON.stringify({ orderId: parseInt(billForm.orderId), splitType: billForm.splitType, people: billForm.splitType === 'none' ? 1 : parseInt(billForm.people), tipAmount: Math.max(0, parseInt(billForm.tipAmt) || 0) }) });
      setBillGen(b);
      setMsg(b.already_existed ? 'Bill was already generated for this order.' : `Bill generated — ${rs(b.total)}. No payment taken yet.`);
      load();
    } catch (e) { setMsg(e.message); }
  }

  // --- Manager order edits (owner + manager only) ---
  // Each change is its own API call, so every edit is logged separately
  // in the activity log. Changing items sends a Ready/Served order back
  // to Preparing and voids an unpaid generated bill (the server says so
  // in the response) — the bill must be generated again.
  function openOrderEditor(o) {
    setEditOrderId(o.id); setEditName(o.guest_name || ''); setEditNotes(o.notes || '');
    setEditAddDish(''); setEditAddSize(''); setEditAddQty(1); setEditMsg('');
  }
  function editNote(o) {
    const bits = [];
    if (o.reopened) bits.push('order back to Preparing — kitchen notified');
    if (o.bill_voided) bits.push('unpaid bill voided — generate it again');
    return bits.join(' · ');
  }
  async function editAddItem(orderId) {
    if (!editAddDish) { setEditMsg('Pick a dish first'); return; }
    const d = menuDishes.find(x => String(x.id) === String(editAddDish));
    try {
      const o = await api(`${base}/orders/${orderId}/items`, { method: 'POST', body: JSON.stringify({ dishId: parseInt(editAddDish), qty: parseInt(editAddQty) || 1, size: editAddSize || d?.sizes?.[0]?.label }) });
      setEditMsg(`Added ${editAddQty}× ${d?.name} to ${o.order_no}.${editNote(o) ? ' ' + editNote(o) + '.' : ''}`);
      setEditAddQty(1); load();
    } catch (e) { setEditMsg(e.message); }
  }
  async function editItemQty(itemId, qty) {
    try { const o = await api(`${base}/order-items/${itemId}`, { method: 'PATCH', body: JSON.stringify({ qty }) }); setEditMsg(`Quantity changed.${editNote(o) ? ' ' + editNote(o) + '.' : ''}`); load(); }
    catch (e) { setEditMsg(e.message); }
  }
  async function editItemSize(itemId, size) {
    try { const o = await api(`${base}/order-items/${itemId}`, { method: 'PATCH', body: JSON.stringify({ size }) }); setEditMsg(`Size changed.${editNote(o) ? ' ' + editNote(o) + '.' : ''}`); load(); }
    catch (e) { setEditMsg(e.message); }
  }
  async function editRemoveItem(itemId, name) {
    if (!confirm(`Remove ${name} from this order?`)) return;
    try { const o = await api(`${base}/order-items/${itemId}`, { method: 'DELETE' }); setEditMsg(`Removed ${name}.${editNote(o) ? ' ' + editNote(o) + '.' : ''}`); load(); }
    catch (e) { setEditMsg(e.message); }
  }
  async function editSaveDetails(orderId) {
    try { await api(`${base}/orders/${orderId}`, { method: 'PATCH', body: JSON.stringify({ guestName: editName, notes: editNotes }) }); setEditMsg('Order details saved.'); load(); }
    catch (e) { setEditMsg(e.message); }
  }
  // --- Manager bill edits (owner + manager only, unpaid generated bills) ---
  async function saveBillEdit() {
    if (!billGen || !billEdit) return;
    const body = { splitType: billEdit.splitType, people: billEdit.splitType === 'none' ? 1 : (parseInt(billEdit.people) || 1), tipAmount: Math.max(0, parseInt(billEdit.tipAmt) || 0) };
    if (billEdit.splitType === 'by-item') body.assignments = billGen.order.items.map(i => ({ itemId: i.id, person: billEdit.assign[i.id] || 1 })); // every item assigned — unassigned go to Person 1, so the split always adds up to the total
    if (billEdit.splitType === 'custom') body.customAmounts = billEdit.custom;
    try {
      const b = await api(`${base}/bills/${billGen.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      setBillGen(b); setBillEditMsg(`Bill updated — new total ${rs(b.total)}. The customer sees it on their page.`);
      load();
    } catch (e) { setBillEditMsg(e.message); }
  }
  async function regenerateBill() {
    if (!billGen) return;
    try {
      const b = await api(`${base}/bills/${billGen.id}`, { method: 'PATCH', body: JSON.stringify({ regenerate: true }) });
      setBillGen(b); setBillEditMsg(`Bill regenerated from the current order — ${rs(b.total)}.`);
      load();
    } catch (e) { setBillEditMsg(e.message); }
  }
  async function voidBill() {
    if (!billGen) return;
    if (!confirm(`Void this unpaid bill (${rs(billGen.total)})? It will need to be generated again.`)) return;
    try {
      await api(`${base}/bills/${billGen.id}/void`, { method: 'POST' });
      setBillGen(null); setBillEdit(null); setBillEditMsg('Bill voided — generate a fresh one from the new total.');
      load();
    } catch (e) { setBillEditMsg(e.message); }
  }
  async function addUser() {
    try { await api(`${base}/admin/users`, { method: 'POST', body: JSON.stringify(newUser) }); setNewUser({ username: '', password: '', name: '', role: 'waiter' }); setMsg('User created'); load(); }
    catch (e) { setMsg(e.message); }
  }
  async function deleteUser(id, name) {
    if (!confirm(`Delete login ${name}?`)) return;
    try { await api(`${base}/admin/users/${id}`, { method: 'DELETE' }); setMsg('User deleted'); load(); } catch (e) { setMsg(e.message); }
  }
  async function saveSettings() {
    try { await api(`${base}/admin/settings`, { method: 'PATCH', body: JSON.stringify(settingsForm) }); setMsg('Settings saved'); load(); } catch (e) { setMsg(e.message); }
  }
  async function eraseTable(code) {
    if (!confirm(`Erase guest data for ${code}? Names, notes, e-receipt emails and reviews for that table will be deleted/anonymised. Bills and totals stay for accounting.`)) return;
    try { const r = await api(`${base}/admin/gdpr/erase`, { method: 'POST', body: JSON.stringify({ tableCode: code }) }); setMsg(`GDPR erase done — ${r.orders_anonymised} orders anonymised for ${code}`); load(); } catch (e) { setMsg(e.message); }
  }

  const stationColor = { Grill: '#f97316', Fry: '#ea580c', Bar: '#ff8c42' };
  // One-way pipeline: each order shows ONLY its next action — never the
  // current status or an earlier one. Served orders go to billing; Paid
  // orders can only be Closed. The COOK only ever sees Preparing and
  // Ready — he cannot serve, so no Served button is shown to him at all
  // (the server already 403s it; the button must not even exist for him).
  function nextOrderAction(o, role = user.role) {
    if (!o) return null;
    if (o.status === 'New') return { label: 'Mark Preparing', status: 'Preparing' };
    if (o.status === 'Preparing') return { label: 'Mark Ready', status: 'Ready' };
    if (o.status === 'Ready') return role === 'cook' ? null : { label: 'Mark Served', status: 'Served' };
    if (o.status === 'Paid') return role === 'cook' ? null : { label: 'Close order', status: 'Closed' };
    return null;
  }
  // Active view: at most ONE open order per table (the latest — a table never
  // has a queue). Paid / Closed / Cancelled orders live in History only.
  const openOrders = orders.filter(o => !['Paid', 'Cancelled', 'Closed'].includes(o.status));
  const _seenTables = new Set();
  const activeOrders = openOrders.filter(o => { if (_seenTables.has(o.table_code)) return false; _seenTables.add(o.table_code); return true; });
  const historyOrders = orders.filter(o => ['Paid', 'Cancelled', 'Closed'].includes(o.status));
  function billOrder(o) {
    // Equal split divides by the number of SEATS at the table.
    const t = floor.find(x => x.code === o.table_code);
    setBillForm(f => ({ ...f, orderId: String(o.id), people: t?.seats || f.people }));
    setBillGen(null); setTab('bills');
  }
  return (
    <div className="wrap staff">
      <header className="app-header">
        <div className="brand"><span className="logo-badge">🍽️</span><b>TableServe Staff</b></div>
        <div className="header-actions"><span className="muted">Logged in as {user.name} ({user.role})</span><button className="btn primary login-btn" onClick={onLogout}>Log out</button></div>
      </header>
      {dash && <div className="stats"><span>Today: <b>{rs(dash.today_sales)}</b></span><span>Open orders: <b>{dash.open_orders}</b></span><span>Open calls: <b>{dash.open_calls}</b></span><span>Avg rating: <b>{Number(dash.avg_stars || 0).toFixed(1)} ★</b></span><span>Points given: <b>{dash.total_points}</b></span></div>}
      {msg && <p className="ok">{msg}</p>}
      {calls.length > 0 && <div className="calls">{calls.map(c => <div key={c.id} className="call">{c.kind === 'bill' ? <>🧾 <b>{c.table_name}</b> asked for the bill — {new Date(c.created_at).toLocaleTimeString()}</> : <>🔔 <b>{c.table_name}</b> needs help — {new Date(c.created_at).toLocaleTimeString()}</>} <button className="btn small" onClick={() => resolveCall(c.id, 'acknowledged')}>Acknowledge</button> <button className="btn small" onClick={() => resolveCall(c.id, 'resolved')}>Resolve</button></div>)}</div>}
      {notifs.filter(n => !n.is_read).length > 0 && <div className="calls">{notifs.filter(n => !n.is_read).map(n => <div key={n.id} className="call">🔔 {n.message} <span className="muted">· {new Date(n.created_at).toLocaleTimeString()}</span> <button className="btn small" onClick={() => dismissNotif(n.id)}>Dismiss</button></div>)}</div>}

      <nav className="tabs">
        {myTabs.map(t => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'kds' ? 'KDS' : t === 'users' ? 'Users & Settings' : t === 'activity' ? 'Activity Log' : t[0].toUpperCase() + t.slice(1)}</button>)}
      </nav>
      <p className="muted">You are signed in as <b>{user.name}</b> ({user.role}) at <b>{slug || 'spice-house'}</b> — you only see the tools for your role.</p>

      {tab === 'floor' && <>
        <p className="muted">Live floor map — tap a table for its order, bill & history. Statuses: Available (free for a new order) / Occupied (an open order is running) / Needs Help.</p>
        <div className="floor">
          {floor.map(t => <button key={t.id} className={`floor-table ${t.status.replace(/ /g, '-')}`} onClick={() => setSelTable(t)}>
            <b>{t.name}</b><span>{t.seats} seats</span><span>{t.status}</span>{t.openCall && <span>🔔</span>}{t.order && <span>{t.order.order_no} · {rs(t.order.subtotal)}</span>}{t.order?.ready_overdue && <span>🔴 Ready {t.order.ready_min} min — serve now!</span>}
          </button>)}
        </div>
        {selTable && <div className="card"><h3>{selTable.name} — {selTable.status}</h3>
          {/* Table session: the QR never changes, the session does. A closed
              session means nobody is seated yet — the waiter opens the table
              when customers sit down. A held order needs seating confirmation. */}
          {selTable.session_status === 'closed' && <p>🔒 Session closed — this table is not open for seating yet. {(user.role === 'waiter' || isOwnerManager) && <button className="btn primary" onClick={() => openTable(selTable.code)}>🔓 Open table</button>}</p>}
          {selTable.session_status && selTable.session_status !== 'closed' && <p className="muted">Session: {selTable.session_status}{selTable.session_started_at ? ` since ${new Date(selTable.session_started_at).toLocaleTimeString()}` : ''}{selTable.session_confirmed_by ? ` · opened by ${selTable.session_confirmed_by}` : ''}</p>}
          {selTable.order ? <>
            <p>Order {selTable.order.order_no} · <span className={`pill ${selTable.order.status}`}>{selTable.order.status}</span> · {rs(selTable.order.subtotal)}</p>
            {selTable.order.status === 'Pending' && <div>
              <p>⏳ <b>This order is HELD — it is NOT on the kitchen screen.</b> Confirm only if the customer is really seated at {selTable.name} (check the dishes and the time below).</p>
              <button className="btn primary" onClick={() => confirmSeating(selTable.order.id, selTable.order.order_no)}>✅ Confirm seating — send to kitchen</button>{' '}
              <button className="btn warn" onClick={() => declineSeating(selTable.order.id, selTable.order.order_no)}>❌ Not seated — decline</button>
            </div>}
            {selTable.order.ready_overdue && <p>🔴 <b>Ready {selTable.order.ready_min} min — serve it now!</b></p>}
            {selTable.order.items.map(i => <p key={i.id}>{i.qty}× {i.name}{i.size ? ` (${i.size})` : ''} — {rs(i.price * i.qty)} · {i.status}</p>)}
            {(() => { const a = nextOrderAction(selTable.order); return a && !(a.status === 'Closed' && isOwnerManager) ? <button className="btn" onClick={() => setOrderStatus(selTable.order.id, a.status)}>{a.label}</button> : null; })()}{' '}
            {selTable.order.status === 'Served' && <button className="btn" onClick={() => billOrder(selTable.order)}>Bill this table →</button>}{' '}
            {isOwnerManager && <button className="btn" onClick={() => { openOrderEditor(selTable.order); setTab('orders'); }}>✏️ Edit order</button>}{' '}
            {isOwnerManager && <button className="btn primary" onClick={() => closeOrder(selTable.order.id, selTable.order.order_no)}>✅ Mark table Available</button>}
          </> : <p>No open order — this table is free for a new order.</p>}
          {(user.role === 'owner' || user.role === 'manager' || user.role === 'waiter') && <div>
            <h3>📝 Take order at this table</h3>
            <p className="muted">Adds to the table's one open order (or starts one if the table is free). The kitchen and waiter are notified.</p>
            <select value={takeDish} onChange={e => { setTakeDish(e.target.value); const d = menuDishes.find(x => String(x.id) === e.target.value); setTakeSize(d?.sizes?.[0]?.label || ''); }}>
              <option value="">— pick a dish —</option>
              {menuDishes.map(d => <option key={d.id} value={d.id}>{d.name} — {rs(d.price)}</option>)}
            </select>{' '}
            {(() => { const d = menuDishes.find(x => String(x.id) === String(takeDish)); return d?.sizes?.length ? <select value={takeSize} onChange={e => setTakeSize(e.target.value)}>{d.sizes.map(s => <option key={s.label} value={s.label}>{s.label}{s.add ? ` (+${rs(s.add)})` : ''}</option>)}</select> : null; })()}{' '}
            <input type="number" min="1" max="20" value={takeQty} style={{ width: 70 }} onChange={e => setTakeQty(parseInt(e.target.value) || 1)} />{' '}
            <button className="btn primary" onClick={takeOrder}>Add to order</button>
          </div>}
          <h3>Previous reviews at this table</h3>
          {tableReviews.length ? tableReviews.map((r, i) => <p key={i}>{'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)} · {r.comment || '—'} · {new Date(r.created_at).toLocaleString()}</p>) : <p className="muted">No reviews at this table yet.</p>}
          <button className="btn" onClick={() => setSelTable(null)}>Close</button>
        </div>}
      </>}

      {tab === 'kds' && <div>
        <p className="muted">Kitchen Display — grouped by station, live timers. Red = waiting &gt; 15 min. Polls every 3s.</p>
        {Object.entries(kds.stations || {}).map(([station, items]) => (
          <div key={station} className="card"><h3 style={{ color: stationColor[station] || '#333' }}>{station} ({items.length})</h3>
            {!items.length && <p className="muted">Nothing here.</p>}
            {items.map(it => <div key={it.id} className={`kds-item ${it.ageing ? 'ageing' : ''}`}>
              <b>{it.qty}× {it.name}</b> · {it.order_no} · {it.table_code} · {it.elapsed_min} min · <span className={`pill ${it.status}`}>{it.status}</span>
              <span> {it.status === 'New' && <button className="btn small" onClick={() => setItemStatus(it.id, 'Preparing')}>Preparing</button>} {it.status === 'Preparing' && <button className="btn small" onClick={() => setItemStatus(it.id, 'Ready')}>Ready</button>}</span>
            </div>)}
          </div>
        ))}
        <div className="card"><h3>Orders</h3>{(kds.orders || []).map(o => { const a = nextOrderAction(o); return <p key={o.id}>{o.order_no} · {o.table_code} · <span className={`pill ${o.status}`}>{o.status}</span> · {o.elapsed_min} min {o.ageing ? '🔴 over 15 min' : ''} {o.ready_overdue ? `🔴 Ready ${o.ready_min} min — serve now!` : ''} · {rs(o.subtotal)} {a && <button className="btn small" onClick={() => setOrderStatus(o.id, a.status)}>{a.label}</button>}</p>; })}</div>
      </div>}

      {tab === 'orders' && <div className="card"><h3>Open orders — one per table (latest 50)</h3>
        <p className="muted">A table never has a queue: a second order at the same table is added to its one open order. Paid / Closed / Cancelled orders are in History below, and in the daily report.</p>
        {orders.filter(o => o.status === 'Pending').length > 0 && <div className="card">
          <h3>⏳ Waiting for seating confirmation</h3>
          <p className="muted">These orders are HELD — they are NOT on the kitchen screen and the cook cannot see them. Confirm only if the customer is really seated at that table (check the table number, the dishes and the time). If nobody is there, decline it.</p>
          {orders.filter(o => o.status === 'Pending').map(o => <div key={o.id}>
            <p><b>{o.table_code}</b> · Order {o.order_no} · placed {new Date(o.created_at).toLocaleTimeString()} · {rs(o.subtotal)}<br />{o.items.map(i => `${i.qty}× ${i.name}`).join(', ')}</p>
            <button className="btn primary" onClick={() => confirmSeating(o.id, o.order_no)}>✅ Confirm seating — send to kitchen</button>{' '}
            <button className="btn warn" onClick={() => declineSeating(o.id, o.order_no)}>❌ Not seated — decline</button>
          </div>)}
        </div>}
        {isOwnerManager && editOrderId && (() => { const o = orders.find(x => x.id === editOrderId); if (!o) return null; return (
          <div className="card">
            <h3>✏️ Edit {o.order_no} — {o.table_code} ({o.status}) · {rs(o.subtotal)}</h3>
            <p className="muted">If the customer needs a change: add a dish, change a quantity or size, remove a line, or edit the name/notes. Changing items sends a Ready/Served order back to Preparing (kitchen + waiter are notified) and voids an unpaid generated bill — generate it again afterwards. Every change is written to the Activity Log.</p>
            {o.items.map(i => { const d = menuDishes.find(x => x.id === i.dish_id); return (
              <div key={i.id} className="cart-row">
                <span>{i.qty}× {i.name}{i.size ? ` (${i.size})` : ''} — {rs(i.price * i.qty)}</span>
                <span>
                  <button className="btn small" onClick={() => editItemQty(i.id, i.qty - 1)} disabled={i.qty <= 1}>−</button>{' '}
                  <button className="btn small" onClick={() => editItemQty(i.id, i.qty + 1)}>+</button>{' '}
                  {d?.sizes?.length > 1 && <select value={i.size} onChange={e => editItemSize(i.id, e.target.value)}>{d.sizes.map(s => <option key={s.label} value={s.label}>{s.label}{s.add ? ` (+${rs(s.add)})` : ''}</option>)}</select>}{' '}
                  <button className="btn small" onClick={() => editRemoveItem(i.id, i.name)}>Remove</button>
                </span>
              </div>); })}
            <div>
              <select value={editAddDish} onChange={e => { setEditAddDish(e.target.value); const d = menuDishes.find(x => String(x.id) === e.target.value); setEditAddSize(d?.sizes?.[0]?.label || ''); }}>
                <option value="">— add a dish —</option>
                {menuDishes.map(d => <option key={d.id} value={d.id}>{d.name} — {rs(d.price)}</option>)}
              </select>{' '}
              {(() => { const d = menuDishes.find(x => String(x.id) === String(editAddDish)); return d?.sizes?.length ? <select value={editAddSize} onChange={e => setEditAddSize(e.target.value)}>{d.sizes.map(s => <option key={s.label} value={s.label}>{s.label}{s.add ? ` (+${rs(s.add)})` : ''}</option>)}</select> : null; })()}{' '}
              <input type="number" min="1" max="20" value={editAddQty} style={{ width: 70 }} onChange={e => setEditAddQty(parseInt(e.target.value) || 1)} />{' '}
              <button className="btn primary" onClick={() => editAddItem(o.id)}>Add to order</button>
            </div>
            <div>
              <input placeholder="Guest name" value={editName} onChange={e => setEditName(e.target.value)} />{' '}
              <input placeholder="Notes for the kitchen" value={editNotes} onChange={e => setEditNotes(e.target.value)} />{' '}
              <button className="btn" onClick={() => editSaveDetails(o.id)}>Save details</button>
            </div>
            {editMsg && <p className="ok">{editMsg}</p>}
            <button className="btn" onClick={() => setEditOrderId(null)}>Close editor</button>
          </div>); })()}
        {activeOrders.length ? activeOrders.map(o => { const a = nextOrderAction(o); return <p key={o.id}>{o.order_no} · {o.table_code} · <span className={`pill ${o.status}`}>{o.status}</span> · {rs(o.subtotal)} · {new Date(o.created_at).toLocaleString()} · {o.items.map(i => `${i.qty}× ${i.name}`).join(', ')} {a && !(a.status === 'Closed' && isOwnerManager) && <button className="btn small" onClick={() => setOrderStatus(o.id, a.status)}>{a.label}</button>} {o.status === 'Served' && <button className="btn small" onClick={() => billOrder(o)}>Bill →</button>} {isOwnerManager && <button className="btn small" onClick={() => openOrderEditor(o)}>✏️ Edit</button>} {isOwnerManager && <button className="btn small primary" onClick={() => closeOrder(o.id, o.order_no)}>✅ Mark table Available</button>}</p>; }) : <p className="muted">No open orders.</p>}
        <h3>History — paid / closed / cancelled</h3>
        {historyOrders.length ? historyOrders.map(o => <p key={o.id}>{o.order_no} · {o.table_code} · <span className={`pill ${o.status}`}>{o.status}</span> · {rs(o.subtotal)} · {new Date(o.created_at).toLocaleString()} · {o.items.map(i => `${i.qty}× ${i.name}`).join(', ')}{o.status === 'Paid' && isOwnerManager && <> <button className="btn small primary" onClick={() => closeOrder(o.id, o.order_no)}>✅ Mark table Available</button></>}</p>) : <p className="muted">Nothing in history yet.</p>}
      </div>}

      {tab === 'menu' && <div className="card"><h3>Menu management {!(user.role === 'owner' || user.role === 'manager') && '(admin only to edit)'}</h3>
        {(user.role === 'owner' || user.role === 'manager') && <div className="form-row">
          <input placeholder="Dish name" value={newDish.name} onChange={e => setNewDish({ ...newDish, name: e.target.value })} />
          <input placeholder="Price (Rs)" type="number" value={newDish.price} onChange={e => setNewDish({ ...newDish, price: e.target.value })} />
          <select value={newDish.category} onChange={e => setNewDish({ ...newDish, category: e.target.value })}>{['Starters', 'BBQ & Grill', 'Main', 'Breads', 'Drinks', 'Desserts'].map(c => <option key={c}>{c}</option>)}</select>
          <select value={newDish.station} onChange={e => setNewDish({ ...newDish, station: e.target.value })}><option>Grill</option><option>Fry</option><option>Bar</option></select>
          <select value={newDish.spice} onChange={e => setNewDish({ ...newDish, spice: e.target.value })}><option>Mild</option><option>Medium</option><option>Hot</option></select>
          <input placeholder="Description" value={newDish.description} onChange={e => setNewDish({ ...newDish, description: e.target.value })} />
          <button className="btn primary" onClick={addDish}>Add dish</button>
        </div>}
        {dishes.map(d => <p key={d.id}>{d.emoji} <b>{d.name}</b> · {d.category} · {d.station} · {d.spice} · Rs <input type="number" defaultValue={d.price} style={{ width: 90 }} onBlur={e => { if ((user.role === 'owner' || user.role === 'manager') && parseInt(e.target.value) !== d.price) saveDishPrice(d, e.target.value); }} /> · {d.available ? '✅ available' : '🚫 hidden'} {(user.role === 'owner' || user.role === 'manager') && <button className="btn small" onClick={() => toggleDish(d)}>{d.available ? 'Hide' : 'Show'}</button>}</p>)}
      </div>}

      {tab === 'tables' && <div className="card"><h3>Tables & QR codes — printable sheet</h3>
        <p className="muted">Customers only — each QR is a plain web link, so any phone camera / scan app opens that table's menu and order page. No login, no staff access from a QR scan. <b>QR codes never change — the session behind them does.</b> A link only works while the table's session is open: the waiter confirms the first order (or opens the table), and the link stops working when the manager closes the table.</p>
        <button className="btn" onClick={() => window.print()}>🖨️ Print QR sheet</button>
        {(user.role === 'owner' || user.role === 'manager') && <div className="form-row"><input placeholder="Code e.g. T09" value={newTable.code} onChange={e => setNewTable({ ...newTable, code: e.target.value })} /><input placeholder="Name" value={newTable.name} onChange={e => setNewTable({ ...newTable, name: e.target.value })} /><input type="number" placeholder="Seats" value={newTable.seats} onChange={e => setNewTable({ ...newTable, seats: parseInt(e.target.value) || 4 })} /><button className="btn primary" onClick={addTable}>Add table</button></div>}
        <div className="qr-grid">{tables.map(t => <div key={t.id} className="qr-card">
          <b>{t.name}</b> ({t.code}) · {t.seats} seats
          {qr[t.code] ? <><img src={qr[t.code].qr} alt={`QR ${t.code}`} /><p className="muted">{qr[t.code].url}</p></> : <button className="btn small" onClick={() => loadQr(t.code)}>Show QR</button>}
          <a href={`${guestBase}/t/${t.code}`} target="_blank" rel="noreferrer">Open guest page →</a>
        </div>)}</div>
      </div>}

      {tab === 'bills' && <div className="card"><h3>Billing — generate a bill first, then record the payment (no gateway, no card capture)</h3>
        <label>Order: <select value={billForm.orderId} onChange={e => { const o = activeOrders.find(x => String(x.id) === e.target.value); const t = o ? floor.find(x => x.code === o.table_code) : null; setBillForm({ ...billForm, orderId: e.target.value, people: t?.seats || billForm.people }); setBillGen(null); }}><option value="">— choose open order —</option>{activeOrders.map(o => <option key={o.id} value={o.id}>{o.order_no} · {o.table_code} · {rs(o.subtotal)}</option>)}</select></label>
        {isOwnerManager && <p className="muted">Owner / manager view: you generate the bill (no split, no tip), and you record the payment (and the tip, if any) when you receive the amount. Change the tip or the split afterwards with Edit bill below.</p>}
        {!isOwnerManager && <>
          <label>Split: <select value={billForm.splitType} onChange={e => setBillForm({ ...billForm, splitType: e.target.value })}><option value="none">No split — pay full</option><option value="equal">Equal</option><option value="by-item">By item</option><option value="custom">Custom</option></select></label>
          {billForm.splitType !== 'none' && <label>People: <input type="number" min="1" value={billForm.people} onChange={e => setBillForm({ ...billForm, people: e.target.value })} /></label>}
        </>}
        <label>Tip (Rs, recorded with the payment): <input type="number" min="0" value={billForm.tipAmt} style={{ width: 90 }} onChange={e => setBillForm({ ...billForm, tipAmt: Math.max(0, parseInt(e.target.value) || 0) })} /></label>
        <label>Method: <select value={billForm.method} onChange={e => setBillForm({ ...billForm, method: e.target.value })}>{METHODS.map(m => <option key={m}>{m}</option>)}</select></label>
        <div>
          <button className="btn" onClick={generateBill}>🧾 Generate bill</button>
          <p className="muted">Generate bill — creates the bill (items, subtotal, tip, total, split) and tells the waiter and the customer it is ready. No money is taken, no receipt yet, the order stays open.</p>
          <button className="btn primary" onClick={payBill} disabled={!billGen || billGen.status !== 'generated'}>Record payment</button>
          <p className="muted">Record payment — the customer HAS paid (online in the app, or cash to the waiter). This marks the bill paid, issues the receipt number and marks the order Paid. You can only record a payment after the bill is generated. Then tap ✅ Mark table Available (on the paid bill below) to close the order and free the table — payment alone does not reset the guest page.</p>
        </div>
        {billGen && <div className="card receipt" id="bill-preview">
          <h3>Bill — {billGen.order.order_no} · Table {billGen.order.table_code} · {billGen.status === 'paid' ? `✅ Paid — receipt ${billGen.receipt_no}` : '🕐 Generated — unpaid'}</h3>
          {billGen.order.items.map(i => <p key={i.id}>{i.qty}× {i.name}{i.size ? ` (${i.size})` : ''} — {rs(i.price * i.qty)}</p>)}
          <p>Subtotal: {rs(billGen.subtotal)}<br />Tip: {rs(billGen.tip)}<br /><b>Total: {rs(billGen.total)}</b><br />Split: {billGen.split_type === 'none' ? 'No split — paid in full' : `${billGen.split_type} (${billGen.people} ${billGen.people === 1 ? 'person' : 'people'})`}{billGen.split_type !== 'none' && billGen.split_details.map(s => <span key={s.person}><br />Person {s.person}: {rs(s.amount)}</span>)}{billGen.status === 'paid' && <><br />Payment: {billGen.payment_method}</>}</p>
          <button className="btn" onClick={() => window.print()}>🖨️ Print bill</button>
          {billGen.status === 'paid' && <>
            <button className="btn" onClick={emailBillReceipt}>✉️ Email receipt</button>{' '}
            <a className="btn" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`TableServe — Receipt ${billGen.receipt_no}, Order ${billGen.order.order_no}, Table ${billGen.order.table_code}. Total ${rs(billGen.total)} paid by ${billGen.payment_method}. How was your meal? Rate us here: ${staffReviewLink(billGen.order.table_code)}`)}`}>💬 WhatsApp receipt</a>
            <p className="muted">WhatsApp opens your own WhatsApp to send it — the app does not send messages by itself.</p>
          </>}
          {billGen.status === 'paid' && isOwnerManager && <>
            <hr />
            <button className="btn primary" onClick={() => closeOrder(billGen.order.id, billGen.order.order_no)}>✅ Mark table Available</button>
            <p className="muted">The guest still sees their paid bill until you tap this — payment alone does not reset their page. Closing frees the table for the next customer.</p>
          </>}
        </div>}
        {isOwnerManager && billGen && billGen.status === 'generated' && billEdit && <div className="card">
          <h3>✏️ Edit this bill (unpaid)</h3>
          <p className="muted">Change the tip or the split, regenerate it from the current order, or void it. The customer sees the updated bill on their page within seconds. Paid bills can't be edited — they are final for accounting.</p>
          <label>Tip (Rs): <input type="number" min="0" value={billEdit.tipAmt} style={{ width: 90 }} onChange={e => setBillEdit({ ...billEdit, tipAmt: e.target.value })} /></label>{' '}
          <label>Split: <select value={billEdit.splitType} onChange={e => setBillEdit({ ...billEdit, splitType: e.target.value })}><option value="none">No split — pay full</option><option value="equal">Equal</option><option value="by-item">By item</option><option value="custom">Custom</option></select></label>{' '}
          {billEdit.splitType !== 'none' && <label>People: <input type="number" min="1" value={billEdit.people} onChange={e => setBillEdit({ ...billEdit, people: e.target.value })} /></label>}
          {billEdit.splitType === 'by-item' && <div>
            {billGen.order.items.map(i => <p key={i.id}>{i.qty}× {i.name} — <select value={billEdit.assign[i.id] || 1} onChange={e => setBillEdit({ ...billEdit, assign: { ...billEdit.assign, [i.id]: parseInt(e.target.value) } })}>{Array.from({ length: parseInt(billEdit.people) || 1 }, (_, n) => n + 1).map(n => <option key={n} value={n}>Person {n}</option>)}</select></p>)}
          </div>}
          {billEdit.splitType === 'custom' && <div>
            {Array.from({ length: parseInt(billEdit.people) || 1 }, (_, i) => <label key={i}>Person {i + 1}: Rs <input type="number" min="0" value={billEdit.custom[i] || ''} style={{ width: 90 }} onChange={e => setBillEdit({ ...billEdit, custom: (() => { const n = [...billEdit.custom]; n[i] = parseInt(e.target.value) || 0; return n; })() })} /></label>)}
            <p className="muted">Custom amounts must add up to the total ({rs(billGen.subtotal + (parseInt(billEdit.tipAmt) || 0))}).</p>
          </div>}
          <div>
            <button className="btn primary" onClick={saveBillEdit}>Save bill changes</button>{' '}
            <button className="btn" onClick={regenerateBill}>↻ Regenerate</button>{' '}
            <button className="btn warn" onClick={voidBill}>Void bill</button>
          </div>
          {billEditMsg && <p className="ok">{billEditMsg}</p>}
        </div>}
        {billGen && billGen.status === 'paid' && <p className="muted">Paid bills can't be changed — they are final for accounting. If the customer needs a change, add a new order for the extras.</p>}
        {report && <><h3>Daily sales — {report.date}</h3>
          <p>Total sales: <b>{rs(report.total_sales)}</b> · Tips: {rs(report.tips)} · Orders: {report.orders} · Reviews: {report.reviews} (avg {report.avg_stars} ★)</p>
          <p>By method: {Object.entries(report.by_method).map(([m, v]) => `${m}: ${rs(v)}`).join(' · ') || '—'}</p>
          {report.bills.map(b => <p key={b.id}>{b.receipt_no} · {b.order_no} · {b.table_code} · {rs(b.total)} · {b.payment_method} · {b.split_type}{b.status === 'paid' && b.order_status === 'Paid' && isOwnerManager && <> <button className="btn small primary" onClick={() => closeOrder(b.order_id, b.order_no)}>✅ Mark table Available</button></>}</p>)}
        </>}
      </div>}

      {tab === 'reviews' && <div className="card"><h3>Reviews</h3>{reviews.length ? reviews.map(r => <p key={r.id}>{'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)} · {r.table_code || ''} · {r.comment} · {new Date(r.created_at).toLocaleString()}</p>) : <p>No reviews yet.</p>}</div>}

      {tab === 'users' && user.role === 'owner' && <div className="card"><h3>Users & logins — each person has their own login</h3>
        <p className="muted">Owner, Manager, Cashier, Waiter, Cook. Change passwords here; never share one login between people.</p>
        {users.map(u => <p key={u.id}><b>{u.username}</b> · {u.role} · {u.name} <button className="btn small" onClick={() => { const pw = prompt(`New password for ${u.username} (min 6 chars):`); if (pw) api(`${base}/admin/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ password: pw }) }).then(() => { setMsg('Password changed'); load(); }).catch(e => setMsg(e.message)); }}>Change password</button> <button className="btn small" onClick={() => deleteUser(u.id, u.username)}>Delete</button></p>)}
        <div className="form-row">
          <input placeholder="Username" value={newUser.username} onChange={e => setNewUser({ ...newUser, username: e.target.value })} />
          <input placeholder="Password (min 6)" value={newUser.password} onChange={e => setNewUser({ ...newUser, password: e.target.value })} />
          <input placeholder="Name" value={newUser.name} onChange={e => setNewUser({ ...newUser, name: e.target.value })} />
          <select value={newUser.role} onChange={e => setNewUser({ ...newUser, role: e.target.value })}>{['owner', 'manager', 'cashier', 'waiter', 'cook'].map(x => <option key={x}>{x}</option>)}</select>
          <button className="btn primary" onClick={addUser}>Add login</button>
        </div>
        <h3>Restaurant settings (owner only)</h3>
        <div className="form-row">
          <input placeholder="Wi-Fi SSID" value={settingsForm.wifi_ssid} onChange={e => setSettingsForm({ ...settingsForm, wifi_ssid: e.target.value })} />
          <input placeholder="Wi-Fi password" value={settingsForm.wifi_password} onChange={e => setSettingsForm({ ...settingsForm, wifi_password: e.target.value })} />
          <input placeholder="Points per Rs 100" value={settingsForm.points_per_100} onChange={e => setSettingsForm({ ...settingsForm, points_per_100: e.target.value })} />
          <button className="btn primary" onClick={saveSettings}>Save settings</button>
        </div>
        <h3>Privacy / GDPR — guest data</h3>
        <p className="muted">Export a table's data, or erase it (names, notes, e-receipt emails and reviews are deleted/anonymised; bill totals stay for accounting). See PRIVACY.md.</p>
        <div className="form-row">
          <input placeholder="Table code e.g. T07" id="gdpr-table" />
          <button className="btn" onClick={async () => { const code = document.getElementById('gdpr-table').value; if (!code) return setMsg('Enter a table code'); try { const r = await api(`${base}/admin/gdpr/export?tableCode=${code.toUpperCase()}`); const blob = new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `gdpr-export-${code.toUpperCase()}.json`; a.click(); setMsg('Export downloaded'); } catch (e) { setMsg(e.message); } }}>⬇️ Export table data</button>
          <button className="btn warn" onClick={() => { const code = document.getElementById('gdpr-table').value; if (code) eraseTable(code.toUpperCase()); else setMsg('Enter a table code'); }}>Erase table data</button>
        </div>
        <p><a href={`${guestBase}/privacy`} target="_blank" rel="noreferrer">View the guest Privacy notice →</a></p>
      </div>}

      {tab === 'activity' && <div className="card"><h3>Activity log — who did what, when</h3>
        {activity.length ? activity.map(a => <p key={a.id}>{new Date(a.created_at).toLocaleString()} · <b>{a.username}</b> ({a.role}) · {a.action} {a.details ? `— ${a.details}` : ''}</p>) : <p>No activity recorded yet.</p>}
      </div>}
    </div>
  );
}
