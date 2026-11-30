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
  const [billForm, setBillForm] = useState({ orderId: '', splitType: 'equal', people: 2, tipPct: 10, method: 'Cash' });
  const [billPreview, setBillPreview] = useState(null); // Generate bill: on-screen preview only, nothing saved
  const isOwnerManager = user.role === 'owner' || user.role === 'manager';
  const canRecord = !isOwnerManager; // only cashier / waiter (staff) record payments; guests pay from their own page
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
    try { setDash(await api(`${base}/admin/dashboard`)); } catch {}
  }
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, []);

  async function setOrderStatus(id, status) { try { await api(`${base}/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }); setMsg(`Order → ${status}`); load(); } catch (e) { setMsg(e.message); } }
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
  async function payBill() {
    try {
      const b = await api(`${base}/bills`, { method: 'POST', body: JSON.stringify({ orderId: parseInt(billForm.orderId), splitType: billForm.splitType, people: parseInt(billForm.people), tipPct: parseInt(billForm.tipPct), paymentMethod: billForm.method }) });
      setMsg(`Paid ${rs(b.total)} by ${b.method || billForm.method} — receipt ${b.receipt_no}. ${b.points_earned} points earned.`);
      setBillPreview(null);
      load();
    } catch (e) { setMsg(e.message); }
  }
  // Generate bill = SHOW the bill (items, subtotal, tip, total, split) and
  // print it. No money is taken, no bill record is created, the order stays
  // open. Owner/manager: tip 0, equal split, 1 person. Cashier/waiter: uses
  // the split/tip form above (equal-split preview).
  function generateBill() {
    const o = orders.find(x => String(x.id) === String(billForm.orderId));
    if (!o) { setMsg('Choose an open order first'); return; }
    const tipPct = isOwnerManager ? 0 : (parseInt(billForm.tipPct) || 0);
    const people = isOwnerManager ? 1 : Math.max(1, parseInt(billForm.people) || 1);
    const tip = Math.round(o.subtotal * tipPct / 100);
    const total = o.subtotal + tip;
    const baseAmt = Math.floor(total / people);
    const split = Array.from({ length: people }, (_, i) => ({ person: i + 1, amount: i === people - 1 ? total - baseAmt * (people - 1) : baseAmt }));
    setBillPreview({ order: o, splitType: isOwnerManager ? 'equal' : billForm.splitType, people, tipPct, tip, total, split });
    setMsg('');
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
  return (
    <div className="wrap staff">
      <header className="app-header">
        <div className="brand"><span className="logo-badge">🍽️</span><b>TableServe Staff</b></div>
        <div className="header-actions"><span className="muted">Logged in as {user.name} ({user.role})</span><button className="btn primary login-btn" onClick={onLogout}>Log out</button></div>
      </header>
      {dash && <div className="stats"><span>Today: <b>{rs(dash.today_sales)}</b></span><span>Open orders: <b>{dash.open_orders}</b></span><span>Open calls: <b>{dash.open_calls}</b></span><span>Avg rating: <b>{Number(dash.avg_stars || 0).toFixed(1)} ★</b></span><span>Points given: <b>{dash.total_points}</b></span></div>}
      {msg && <p className="ok">{msg}</p>}
      {calls.length > 0 && <div className="calls">{calls.map(c => <div key={c.id} className="call">🔔 <b>{c.table_name}</b> needs help — {new Date(c.created_at).toLocaleTimeString()} <button className="btn small" onClick={() => resolveCall(c.id, 'acknowledged')}>Acknowledge</button> <button className="btn small" onClick={() => resolveCall(c.id, 'resolved')}>Resolve</button></div>)}</div>}

      <nav className="tabs">
        {myTabs.map(t => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'kds' ? 'KDS' : t === 'users' ? 'Users & Settings' : t === 'activity' ? 'Activity Log' : t[0].toUpperCase() + t.slice(1)}</button>)}
      </nav>
      <p className="muted">You are signed in as <b>{user.name}</b> ({user.role}) at <b>{slug || 'spice-house'}</b> — you only see the tools for your role.</p>

      {tab === 'floor' && <>
        <p className="muted">Live floor map — tap a table for its order, bill & history. Statuses: Free / Ordered / Food Ready / Bill Requested / Needs Help.</p>
        <div className="floor">
          {floor.map(t => <button key={t.id} className={`floor-table ${t.status.replace(/ /g, '-')}`} onClick={() => setSelTable(t)}>
            <b>{t.name}</b><span>{t.seats} seats</span><span>{t.status}</span>{t.openCall && <span>🔔</span>}{t.order && <span>{t.order.order_no} · {rs(t.order.subtotal)}</span>}
          </button>)}
        </div>
        {selTable && <div className="card"><h3>{selTable.name} — {selTable.status}</h3>
          {selTable.order ? <>
            <p>Order {selTable.order.order_no} · <span className={`pill ${selTable.order.status}`}>{selTable.order.status}</span> · {rs(selTable.order.subtotal)}</p>
            {selTable.order.items.map(i => <p key={i.id}>{i.qty}× {i.name}{i.size ? ` (${i.size})` : ''} — {rs(i.price * i.qty)} · {i.status}</p>)}
            <button className="btn" onClick={() => setOrderStatus(selTable.order.id, 'Ready')}>Mark Ready</button>{' '}
            <button className="btn" onClick={() => setOrderStatus(selTable.order.id, 'Served')}>Mark Served</button>{' '}
            <button className="btn" onClick={() => { setBillForm(f => ({ ...f, orderId: String(selTable.order.id) })); setTab('bills'); }}>Bill this table →</button>
          </> : <p>No open order. History: check Orders tab.</p>}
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
              <span> <button className="btn small" onClick={() => setItemStatus(it.id, 'Preparing')}>Preparing</button> <button className="btn small" onClick={() => setItemStatus(it.id, 'Ready')}>Ready</button></span>
            </div>)}
          </div>
        ))}
        <div className="card"><h3>Orders</h3>{(kds.orders || []).map(o => <p key={o.id}>{o.order_no} · {o.table_code} · <span className={`pill ${o.status}`}>{o.status}</span> · {o.elapsed_min} min {o.ageing ? '🔴 over 15 min' : ''} · {rs(o.subtotal)} <button className="btn small" onClick={() => setOrderStatus(o.id, 'Preparing')}>Preparing</button> <button className="btn small" onClick={() => setOrderStatus(o.id, 'Ready')}>Ready</button> <button className="btn small" onClick={() => setOrderStatus(o.id, 'Served')}>Served</button></p>)}</div>
      </div>}

      {tab === 'orders' && <div className="card"><h3>All orders (latest 50)</h3>{orders.map(o => <p key={o.id}>{o.order_no} · {o.table_code} · <span className={`pill ${o.status}`}>{o.status}</span> · {rs(o.subtotal)} · {new Date(o.created_at).toLocaleString()} · {o.items.map(i => `${i.qty}× ${i.name}`).join(', ')}</p>)}</div>}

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
        <p className="muted">Customers only — each QR is a plain web link, so any phone camera / scan app opens that table's menu and order page. No login, no staff access from a QR scan.</p>
        <button className="btn" onClick={() => window.print()}>🖨️ Print QR sheet</button>
        {(user.role === 'owner' || user.role === 'manager') && <div className="form-row"><input placeholder="Code e.g. T09" value={newTable.code} onChange={e => setNewTable({ ...newTable, code: e.target.value })} /><input placeholder="Name" value={newTable.name} onChange={e => setNewTable({ ...newTable, name: e.target.value })} /><input type="number" placeholder="Seats" value={newTable.seats} onChange={e => setNewTable({ ...newTable, seats: parseInt(e.target.value) || 4 })} /><button className="btn primary" onClick={addTable}>Add table</button></div>}
        <div className="qr-grid">{tables.map(t => <div key={t.id} className="qr-card">
          <b>{t.name}</b> ({t.code}) · {t.seats} seats
          {qr[t.code] ? <><img src={qr[t.code].qr} alt={`QR ${t.code}`} /><p className="muted">{qr[t.code].url}</p></> : <button className="btn small" onClick={() => loadQr(t.code)}>Show QR</button>}
          <a href={`${guestBase}/t/${t.code}`} target="_blank" rel="noreferrer">Open guest page →</a>
        </div>)}</div>
      </div>}

      {tab === 'bills' && <div className="card"><h3>Billing — generate a bill to show or print, or record a payment (no gateway, no card capture)</h3>
        <label>Order: <select value={billForm.orderId} onChange={e => { setBillForm({ ...billForm, orderId: e.target.value }); setBillPreview(null); }}><option value="">— choose open order —</option>{orders.filter(o => o.status !== 'Paid' && o.status !== 'Cancelled').map(o => <option key={o.id} value={o.id}>{o.order_no} · {o.table_code} · {rs(o.subtotal)}</option>)}</select></label>
        {isOwnerManager && <p className="muted">Owner / manager view: you can generate a bill to show or print. Recording a payment is the cashier's job — split, tip and payment method are set by the cashier (or the guest) when they pay.</p>}
        {canRecord && <>
          <label>Split: <select value={billForm.splitType} onChange={e => setBillForm({ ...billForm, splitType: e.target.value })}><option value="equal">Equal</option><option value="by-item">By item</option><option value="custom">Custom</option></select></label>
          <label>People: <input type="number" min="1" value={billForm.people} onChange={e => setBillForm({ ...billForm, people: e.target.value })} /></label>
          <label>Tip %: <select value={billForm.tipPct} onChange={e => setBillForm({ ...billForm, tipPct: e.target.value })}><option value="0">0%</option><option value="5">5%</option><option value="10">10%</option><option value="15">15%</option></select></label>
          <label>Method: <select value={billForm.method} onChange={e => setBillForm({ ...billForm, method: e.target.value })}>{METHODS.map(m => <option key={m}>{m}</option>)}</select></label>
        </>}
        <div>
          <button className="btn" onClick={generateBill}>🧾 Generate bill</button>
          <p className="muted">Generate bill — shows the bill on screen so you can print it. No money is taken, no bill is saved, the order stays open.</p>
          {canRecord && <>
            <button className="btn primary" onClick={payBill}>Record payment</button>
            <p className="muted">Record payment — the customer HAS paid. This saves the bill, marks the order Paid and issues a receipt number.</p>
          </>}
        </div>
        {billPreview && <div className="card receipt" id="bill-preview">
          <h3>Bill — {billPreview.order.order_no} · Table {billPreview.order.table_code}</h3>
          <p className="muted">Preview only — not paid, not saved. {billPreview.splitType === 'equal' ? `Equal split, ${billPreview.people} ${billPreview.people === 1 ? 'person' : 'people'}.` : ''}</p>
          {billPreview.order.items.map(i => <p key={i.id}>{i.qty}× {i.name}{i.size ? ` (${i.size})` : ''} — {rs(i.price * i.qty)}</p>)}
          <p>Subtotal: {rs(billPreview.order.subtotal)}<br />Tip ({billPreview.tipPct}%): {rs(billPreview.tip)}<br /><b>Total: {rs(billPreview.total)}</b></p>
          {billPreview.split.map(s => <p key={s.person}>Person {s.person}: {rs(s.amount)}</p>)}
          <button className="btn" onClick={() => window.print()}>🖨️ Print bill</button>
        </div>}
        {report && <><h3>Daily sales — {report.date}</h3>
          <p>Total sales: <b>{rs(report.total_sales)}</b> · Tips: {rs(report.tips)} · Orders: {report.orders} · Reviews: {report.reviews} (avg {report.avg_stars} ★)</p>
          <p>By method: {Object.entries(report.by_method).map(([m, v]) => `${m}: ${rs(v)}`).join(' · ') || '—'}</p>
          {report.bills.map(b => <p key={b.id}>{b.receipt_no} · {b.order_no} · {b.table_code} · {rs(b.total)} · {b.payment_method} · {b.split_type}</p>)}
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
