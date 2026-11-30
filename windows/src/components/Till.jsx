// Till / POS mode — the cashier at the counter.
// Big touch categories, quick-add dishes, dish detail on tap, spice/size
// modifiers, hold / recall orders, split bill, tip, pay (recorded only —
// NO real payment gateway, NO card capture), print receipt.
import { useEffect, useMemo, useState } from 'react';
import {
  PAYMENT_METHODS, TIP_OPTIONS, fmtRs, getFloor, getMenu, getOrders, getTableOrders,
  placeOrder, queueOrder, loadQueue, createBill, syncQueue,
} from '../lib/api.js';
import { DishDetail, Receipt, SpiceBadge } from './common.jsx';

const HELD_KEY = 'ts_held_orders';

function loadHeld() { try { return JSON.parse(localStorage.getItem(HELD_KEY) || '[]'); } catch { return []; } }

export default function Till({ session, online, onSync, restaurantName }) {
  const token = session?.token;
  const [menu, setMenu] = useState(null);
  const [floor, setFloor] = useState([]);
  const [orders, setOrders] = useState([]);
  const [cat, setCat] = useState('All');
  const [search, setSearch] = useState('');
  const [tableCode, setTableCode] = useState('');
  const [cart, setCart] = useState([]);
  const [detail, setDetail] = useState(null);
  const [guestName, setGuestName] = useState('');
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [held, setHeld] = useState(loadHeld());
  const [lastOrder, setLastOrder] = useState(null);
  const [billFor, setBillFor] = useState(null); // order being billed
  const [bill, setBill] = useState(null);
  const [queued, setQueued] = useState(loadQueue());

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const [m, f, o] = await Promise.all([getMenu(token), getFloor(token), getOrders(token)]);
        if (stop) return;
        setMenu(m); setFloor(f); setOrders(o);
      } catch (e) { if (!stop) setErr(e.message); }
    };
    load();
    const t = setInterval(load, 3000); // live refresh, same 3s as the web app
    return () => { stop = true; clearInterval(t); };
  }, [token]);

  const categories = useMemo(() => ['All', ...(menu?.categories || [])], [menu]);
  const dishes = useMemo(() => {
    const all = menu?.dishes || [];
    return all.filter((d) => (cat === 'All' || d.category === cat) && (!search || (d.name + d.description).toLowerCase().includes(search.toLowerCase())));
  }, [menu, cat, search]);

  const cartTotal = cart.reduce((a, l) => a + l.price * l.qty, 0);
  const addToCart = ({ dish, size, qty, notes: n }) => {
    const chosen = dish.sizes?.find((s) => s.label === size) || dish.sizes?.[0] || { label: '', add: 0 };
    setCart([...cart, { dishId: dish.id, name: dish.name, price: dish.price + (chosen.add || 0), qty, size: chosen.label, notes: n || '' }]);
    setDetail(null);
    setMsg(`${dish.name} added.`);
  };
  const quickAdd = (dish) => addToCart({ dish, size: dish.sizes?.[0]?.label || 'Regular', qty: 1, notes: '' });

  const holdOrder = () => {
    if (!cart.length) return;
    const h = [...held, { id: Date.now(), tableCode, guestName, notes, cart, at: new Date().toISOString() }];
    setHeld(h); localStorage.setItem(HELD_KEY, JSON.stringify(h));
    setCart([]); setTableCode(''); setGuestName(''); setNotes('');
    setMsg('Order held — recall it from Held orders.');
  };
  const recallHeld = (h) => {
    setCart(h.cart); setTableCode(h.tableCode); setGuestName(h.guestName); setNotes(h.notes);
    const rest = held.filter((x) => x.id !== h.id);
    setHeld(rest); localStorage.setItem(HELD_KEY, JSON.stringify(rest));
    setMsg(`Recalled held order for ${h.tableCode || 'no table'}.`);
  };

  const submitOrder = async () => {
    setErr(''); setMsg('');
    if (!tableCode) { setErr('Pick a table first.'); return; }
    if (!cart.length) { setErr('Cart is empty.'); return; }
    const payload = { tableCode, items: cart.map((l) => ({ dishId: l.dishId, qty: l.qty, size: l.size, notes: l.notes })), guestName, notes };
    try {
      const order = await placeOrder(payload, token);
      setLastOrder(order);
      setCart([]); setGuestName(''); setNotes('');
      setMsg(`✅ Order ${order.order_no} sent to the kitchen — ${fmtRs(order.subtotal)}.`);
      setOrders([order, ...orders]);
    } catch (e) {
      if (e.offline) {
        // OFFLINE FALLBACK ONLY: keep taking the order locally, sync on reconnect.
        const entry = queueOrder(payload);
        setQueued(loadQueue());
        setCart([]); setGuestName(''); setNotes('');
        setMsg(`📴 Offline — order queued locally (${entry.localId}). It will sync automatically when the cloud is back.`);
        onSync?.();
      } else setErr(e.message);
    }
  };

  const syncNow = async () => {
    const r = await syncQueue(token);
    setQueued(loadQueue());
    setMsg(r.synced ? `🔄 Synced ${r.synced} queued order(s).${r.failed ? ` ${r.failed} still failed.` : ''}` : 'Nothing to sync — queue is empty.');
    onSync?.();
  };

  const openBill = async (order) => {
    setBillFor(order); setBill(null); setErr(''); setMsg('');
  };

  const openOrders = orders.filter((o) => o.status !== 'Paid' && o.status !== 'Cancelled');
  const table = floor.find((t) => t.code === tableCode);

  return (
    <div className="till">
      <div className="till-top">
        <div className="field-row">
          <label>Table
            <select value={tableCode} onChange={(e) => setTableCode(e.target.value)}>
              <option value="">— pick a table —</option>
              {floor.map((t) => <option key={t.id} value={t.code}>{t.code} — {t.name} ({t.status})</option>)}
            </select>
          </label>
          <label>Guest name <input value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="optional" /></label>
          <label>Notes <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. birthday table" /></label>
        </div>
        {table?.status && <span className={`table-status st-${table.status.replace(/ /g, '')}`}>{table.code}: {table.status}</span>}
        {!online && <span className="offline-note">📴 Offline — new orders queue locally. Billing needs the cloud: take cash and bill when back online.</span>}
        {queued.length > 0 && <button type="button" className="btn-ghost" onClick={syncNow}>🔄 Sync now ({queued.length} queued)</button>}
      </div>

      {msg && <p className="ok">{msg}</p>}
      {err && <p className="err">{err}</p>}

      <div className="till-body">
        <div className="menu-col">
          <input className="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="🔍 Search dishes…" />
          <div className="chips">
            {categories.map((c) => <button key={c} type="button" className={cat === c ? 'chip active' : 'chip'} onClick={() => setCat(c)}>{c}</button>)}
          </div>
          <div className="dish-grid">
            {dishes.map((d) => (
              <div key={d.id} className="dish-card">
                <button type="button" className="dish-main" onClick={() => setDetail(d)}>
                  <span className="dish-emoji-lg">{d.emoji}</span>
                  <strong>{d.name}</strong>
                  <span className="muted">{d.description}</span>
                  <span className="dish-meta"><SpiceBadge spice={d.spice} /> {d.veg ? '🥬 Veg' : '🍗 Non-veg'}</span>
                  {d.deal && <span className="deal">🎉 {d.deal}</span>}
                  <span className="price">{fmtRs(d.price)}</span>
                </button>
                <button type="button" className="btn-primary" onClick={() => quickAdd(d)}>+ Quick add</button>
              </div>
            ))}
            {!dishes.length && <p className="muted">{menu ? 'No dishes match.' : 'Loading menu…'}</p>}
          </div>
        </div>

        <aside className="cart-col">
          <h3>🧾 Current order {tableCode && `— ${tableCode}`}</h3>
          {cart.length === 0 && <p className="muted">Tap a dish to add it, or quick-add.</p>}
          {cart.map((l, i) => (
            <div key={i} className="cart-line">
              <span>{l.qty} × {l.name}{l.size ? ` (${l.size})` : ''}{l.notes ? ` — ${l.notes}` : ''}</span>
              <span>{fmtRs(l.price * l.qty)}</span>
              <button type="button" className="link-btn" onClick={() => setCart(cart.filter((_, j) => j !== i))}>remove</button>
            </div>
          ))}
          <div className="cart-total"><span>Total</span><strong>{fmtRs(cartTotal)}</strong></div>
          <div className="btn-row">
            <button type="button" className="btn-ghost" onClick={holdOrder} disabled={!cart.length}>⏸ Hold</button>
            <button type="button" className="btn-primary big" onClick={submitOrder} disabled={!cart.length}>Send to kitchen →</button>
          </div>
          {held.length > 0 && (
            <div className="held">
              <h4>Held orders</h4>
              {held.map((h) => (
                <button key={h.id} type="button" className="held-row" onClick={() => recallHeld(h)}>
                  {h.tableCode || 'No table'} • {h.cart.length} items • {fmtRs(h.cart.reduce((a, l) => a + l.price * l.qty, 0))} • {new Date(h.at).toLocaleTimeString('en-PK')}
                </button>
              ))}
            </div>
          )}
          {lastOrder && (
            <div className="last-order">
              <p>Last order: <strong>{lastOrder.order_no}</strong> — {lastOrder.status}</p>
              <button type="button" className="btn-ghost" onClick={() => openBill(lastOrder)}>💳 Bill this order</button>
            </div>
          )}

          <h3>📋 Open orders</h3>
          {openOrders.slice(0, 8).map((o) => (
            <div key={o.id} className="order-row">
              <span><strong>{o.order_no}</strong> • {o.table_code} • {o.status} • {fmtRs(o.subtotal)}</span>
              <button type="button" className="btn-ghost" onClick={() => openBill(o)}>Bill</button>
            </div>
          ))}
          {!openOrders.length && <p className="muted">No open orders.</p>}
        </aside>
      </div>

      {detail && <DishDetail dish={detail} onClose={() => setDetail(null)} onAdd={addToCart} />}
      {billFor && (
        <BillPanel
          order={billFor} token={token} restaurantName={restaurantName} online={online}
          onClose={() => { setBillFor(null); setBill(null); }}
          onPaid={(b) => { setBill(b); setOrders(orders.map((o) => (o.id === b.order.id ? { ...o, status: 'Paid' } : o))); }}
        />
      )}
      {bill && (
        <div className="modal-backdrop" onClick={() => setBill(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="modal-close" onClick={() => setBill(null)}>✕</button>
            <h2>✅ Paid — {bill.receipt_no}</h2>
            <Receipt bill={bill} restaurant={restaurantName} />
            <div className="btn-row">
              <button type="button" className="btn-primary" onClick={() => window.print()}>🖨 Print receipt</button>
              <button type="button" className="btn-ghost" onClick={() => setBill(null)}>Done</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function BillPanel({ order, token, restaurantName, online, onClose, onPaid }) {
  const [splitType, setSplitType] = useState('equal');
  const [people, setPeople] = useState(2);
  const [tipPct, setTipPct] = useState(10);
  const [tipAmount, setTipAmount] = useState('');
  const [method, setMethod] = useState('Cash');
  const [email, setEmail] = useState('');
  const [assignments, setAssignments] = useState({});
  const [customAmounts, setCustomAmounts] = useState([]);
  const [err, setErr] = useState('');
  const [paying, setPaying] = useState(false);
  const [tableOrders, setTableOrders] = useState(null);

  useEffect(() => { getTableOrders(order.table_code).then(setTableOrders).catch(() => {}); }, [order.table_code]);

  const tip = tipAmount !== '' ? Math.max(0, parseInt(tipAmount) || 0) : Math.round(order.subtotal * tipPct / 100);
  const total = order.subtotal + tip;

  const splitPreview = () => {
    if (splitType === 'equal') {
      const base = Math.floor(total / people);
      return Array.from({ length: people }, (_, i) => ({ person: i + 1, amount: i === people - 1 ? total - base * (people - 1) : base }));
    }
    if (splitType === 'by-item') {
      const per = Array.from({ length: people }, () => 0);
      for (const it of order.items || []) { const p = assignments[it.id]; if (p) per[p - 1] += it.price * it.qty; }
      return per.map((a, i) => ({ person: i + 1, amount: a }));
    }
    return (customAmounts || []).map((a, i) => ({ person: i + 1, amount: parseInt(a) || 0 }));
  };

  const pay = async () => {
    setErr('');
    if (!online) { setErr('Offline — billing needs the cloud so the payment is recorded once. Take the cash and bill this order when back online.'); return; }
    setPaying(true);
    try {
      const payload = { orderId: order.id, splitType, people, tipPct, tipAmount: tipAmount === '' ? null : parseInt(tipAmount), paymentMethod: method, email };
      if (splitType === 'by-item') payload.assignments = Object.entries(assignments).map(([itemId, person]) => ({ itemId: parseInt(itemId), person }));
      if (splitType === 'custom') payload.customAmounts = customAmounts.map((v) => parseInt(v) || 0);
      const b = await createBill(payload, token);
      onPaid(b);
    } catch (e) { setErr(e.message); } finally { setPaying(false); }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close" onClick={onClose}>✕</button>
        <h2>💳 Bill — {order.order_no} • Table {order.table_code}</h2>
        {(order.items || []).map((it) => (
          <div key={it.id} className="cart-line">
            <span>{it.qty} × {it.name}{it.size ? ` (${it.size})` : ''}</span>
            <span>{fmtRs(it.price * it.qty)}</span>
            {splitType === 'by-item' && (
              <select value={assignments[it.id] || ''} onChange={(e) => setAssignments({ ...assignments, [it.id]: parseInt(e.target.value) })}>
                <option value="">— unassigned —</option>
                {Array.from({ length: people }, (_, i) => <option key={i} value={i + 1}>Person {i + 1}</option>)}
              </select>
            )}
          </div>
        ))}
        <div className="cart-total"><span>Subtotal</span><strong>{fmtRs(order.subtotal)}</strong></div>

        <div className="field-row">
          <label>Split
            <select value={splitType} onChange={(e) => setSplitType(e.target.value)}>
              <option value="equal">Equal</option>
              <option value="by-item">By item</option>
              <option value="custom">Custom amounts</option>
            </select>
          </label>
          <label>People
            <input type="number" min="1" max="20" value={people} onChange={(e) => setPeople(Math.max(1, parseInt(e.target.value) || 1))} />
          </label>
        </div>
        {splitType === 'custom' && (
          <div className="field-row">
            {Array.from({ length: people }, (_, i) => (
              <label key={i}>Person {i + 1} (Rs)
                <input type="number" min="0" value={customAmounts[i] || ''} onChange={(e) => { const c = [...customAmounts]; c[i] = e.target.value; setCustomAmounts(c); }} />
              </label>
            ))}
          </div>
        )}
        <div className="field-row">
          <label>Tip
            <div className="chips">
              {TIP_OPTIONS.map((p) => <button key={p} type="button" className={tipPct === p && tipAmount === '' ? 'chip active' : 'chip'} onClick={() => { setTipPct(p); setTipAmount(''); }}>{p}%</button>)}
            </div>
            <input type="number" min="0" placeholder="Custom tip (Rs)" value={tipAmount} onChange={(e) => setTipAmount(e.target.value)} />
          </label>
        </div>
        <div className="cart-total"><span>Tip</span><strong>{fmtRs(tip)}</strong></div>
        <div className="cart-total"><span>Total</span><strong>{fmtRs(total)}</strong></div>
        <h4>Each person pays</h4>
        {splitPreview().map((s) => <div key={s.person} className="cart-line"><span>Person {s.person}</span><span>{fmtRs(s.amount)}</span></div>)}
        {splitType === 'custom' && splitPreview().reduce((a, s) => a + s.amount, 0) !== total && <p className="err">Custom amounts must add up to {fmtRs(total)}.</p>}

        <label className="field">Payment method — recorded only, no card details are taken
          <select value={method} onChange={(e) => setMethod(e.target.value)}>
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <label className="field">E-receipt email (optional)
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="guest@example.com" />
        </label>
        {err && <p className="err">{err}</p>}
        <div className="btn-row">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary big" onClick={pay} disabled={paying}>{paying ? 'Recording…' : `Record ${method} payment — ${fmtRs(total)}`}</button>
        </div>
        {tableOrders && tableOrders.length > 1 && <p className="muted">Table {order.table_code} has {tableOrders.length} recent orders — this bill covers {order.order_no} only.</p>}
      </div>
    </div>
  );
}
