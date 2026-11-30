import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { api, rs } from './api.js';

// 3D dish detail is lazy — Three.js is only downloaded when a guest opens a dish.
const DishDetail = lazy(() => import('./DishDetail.jsx'));

const METHODS = ['Cash', 'Bank Transfer', 'Card', 'Google Pay', 'EasyPaisa', 'JazzCash'];

export default function Guest({ code, slug }) {
  const base = slug ? `/api/r/${slug}` : '/api';
  // No staff/login link anywhere on the guest page: customers scanning a QR
  // must never see a login. Staff login stays reachable ONLY by direct URL
  // (/r/<slug>/staff) — that route is untouched.
  const privacyPath = slug ? `/r/${slug}/privacy` : '/privacy';
  const [table, setTable] = useState(null);
  const [menu, setMenu] = useState({ categories: [], dishes: [] });
  const [err, setErr] = useState('');
  const [cat, setCat] = useState('All');
  const [q, setQ] = useState('');
  const [cart, setCart] = useState([]); // {dishId,name,price,size,qty,station,notes}
  const [order, setOrder] = useState(null);
  const [myOrders, setMyOrders] = useState([]);
  const [guestName, setGuestName] = useState('');
  const [notes, setNotes] = useState('');
  const [tab, setTab] = useState('menu'); // menu | zone | bill
  const [callMsg, setCallMsg] = useState('');
  const [bill, setBill] = useState(null);
  const [splitType, setSplitType] = useState('equal');
  const [people, setPeople] = useState(2);
  const [tipPct, setTipPct] = useState(0);
  const [method, setMethod] = useState('Cash');
  const [email, setEmail] = useState('');
  const [payMsg, setPayMsg] = useState('');
  const [stars, setStars] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewDone, setReviewDone] = useState(false);
  const [game, setGame] = useState(null);
  const [gameMsg, setGameMsg] = useState('');
  const [selectedDish, setSelectedDish] = useState(null); // dish open in the 3D detail view
  const [reviewConsent, setReviewConsent] = useState(false); // GDPR: affirmative consent for reviews
  const [now, setNow] = useState(Date.now()); // live clock — drives the waiting-time display
  const cartCount = cart.reduce((a, i) => a + i.qty, 0);
  // Waiting time for an order: minutes elapsed since it was placed, and an
  // estimated wait (kitchen average is 15 min). Paid / Served orders stop counting.
  function waitInfo(o) {
    if (!o?.created_at) return null;
    const placed = new Date(o.created_at).getTime();
    const elapsedMin = Math.max(0, Math.floor((now - placed) / 60000));
    const done = o.status === 'Paid' || o.status === 'Served';
    const etaMin = done ? 0 : Math.max(0, 15 - elapsedMin);
    return { placed, elapsedMin, etaMin, done };
  }

  useEffect(() => {
    api(`${base}/table/${code}`).then(setTable).catch(e => setErr(e.message));
    api(`${base}/menu`).then(setMenu).catch(e => setErr(e.message));
    api(`${base}/table/${code}/orders`).then(setMyOrders).catch(() => {});
  }, [code]);

  // Live clock, ticking every 15s so the waiting time stays current
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  // Poll my latest order status every 3s, and refresh this table's orders
  // every 5s — so a re-scan (or a second phone at the same table) always
  // shows the current order, its time and its waiting time.
  useEffect(() => {
    if (!order) return;
    const t = setInterval(() => api(`${base}/orders/${order.id}`).then(setOrder).catch(() => {}), 3000);
    return () => clearInterval(t);
  }, [order?.id]);
  useEffect(() => {
    const t = setInterval(() => api(`${base}/table/${code}/orders`).then(setMyOrders).catch(() => {}), 5000);
    return () => clearInterval(t);
  }, [code]);

  const dishes = useMemo(() => menu.dishes.filter(d =>
    (cat === 'All' || d.category === cat) &&
    (!q || (d.name + ' ' + d.description).toLowerCase().includes(q.toLowerCase()))), [menu, cat, q]);

  const cartTotal = cart.reduce((a, i) => a + i.price * i.qty, 0);
  function addToCart(d, sizeLabel, qty = 1) {
    const size = (d.sizes || []).find(s => s.label === sizeLabel) || d.sizes[0] || { label: '', add: 0 };
    const price = d.price + (size.add || 0);
    setCart(c => {
      const ex = c.find(i => i.dishId === d.id && i.size === size.label);
      if (ex) return c.map(i => i === ex ? { ...i, qty: i.qty + qty } : i);
      return [...c, { dishId: d.id, name: d.name, price, size: size.label, qty, station: d.station }];
    });
  }
  function changeQty(idx, d) { setCart(c => c.map((i, j) => j === idx ? { ...i, qty: Math.max(0, i.qty + d) } : i).filter(i => i.qty > 0)); }

  async function placeOrder() {
    try {
      const o = await api(`${base}/orders`, { method: 'POST', body: JSON.stringify({ tableCode: code, items: cart.map(i => ({ dishId: i.dishId, qty: i.qty, size: i.size })), guestName, notes }) });
      setOrder(o); setMyOrders(m => [o, ...m.filter(x => x.id !== o.id)]); setCart([]); setTab('menu');
      alert(o.merged ? `Added to your existing order ${o.order_no} — the kitchen has the new items!` : `Order ${o.order_no} sent to the kitchen!`);
    } catch (e) { alert(e.message); }
  }
  async function callWaiter() {
    try { await api(`${base}/calls`, { method: 'POST', body: JSON.stringify({ tableCode: code }) }); setCallMsg('Waiter called — help is on the way!'); setTimeout(() => setCallMsg(''), 8000); }
    catch (e) { setCallMsg(e.message); }
  }
  async function pay() {
    if (!order) return;
    try {
      const tip = Math.round(order.subtotal * tipPct / 100);
      const b = await api(`${base}/bills`, { method: 'POST', body: JSON.stringify({ orderId: order.id, splitType, people, tipPct, paymentMethod: method, email }) });
      setBill(b); setPayMsg(b.email_sent ? `Paid — receipt emailed to ${email}. You earned ${b.points_earned} points!` : `Paid ${rs(b.total)} by ${method}. You earned ${b.points_earned} points!` + (b.email_error ? ` (${b.email_error})` : ''));
      setOrder({ ...order, status: 'Paid' });
    } catch (e) { setPayMsg(e.message); }
  }
  async function submitReview() {
    try { await api(`${base}/reviews`, { method: 'POST', body: JSON.stringify({ orderId: bill?.order?.id || order?.id, stars, comment: reviewComment }) }); setReviewDone(true); }
    catch (e) { alert(e.message); }
  }
  async function startGame() {
    try { const g = await api(`${base}/games`, { method: 'POST', body: JSON.stringify({ tableCode: code }) }); setGame(g); setGameMsg(g.status === 'playing' ? `Joined a game vs ${g.table_b || g.table_a}! You are X.` : 'Waiting for another table… tap a square to play vs the house bot instead.'); }
    catch (e) { setGameMsg(e.message); }
  }
  async function move(i) {
    if (!game || game.status === 'done' || game.board[i]) return;
    try { const g = await api(`${base}/games/${game.id}/move`, { method: 'POST', body: JSON.stringify({ index: i, mark: 'X', vsBot: true }) }); setGame(g); }
    catch (e) { setGameMsg(e.message); }
  }

  if (err) return <div className="wrap"><h1>TableServe</h1><p className="err">{err}</p><p>Check the QR code — the table code should look like T07.</p><a href="/">← Home</a></div>;
  if (!table) return <div className="wrap"><p>Loading {code}…</p></div>;

  const tip = order ? Math.round(order.subtotal * tipPct / 100) : 0;
  const splitEach = order ? Math.round((order.subtotal + tip) / people) : 0;

  return (
    <div className="wrap guest">
      <header className="app-header">
        <div className="brand"><span className="logo-badge">🍽️</span><b>TableServe</b></div>
        <div className="header-actions">
          <button className="cart-btn" onClick={() => { setTab('menu'); setTimeout(() => document.getElementById('cart')?.scrollIntoView({ behavior: 'smooth' }), 50); }}>Cart <span className="cart-count">{cartCount}</span></button>
        </div>
      </header>
      <div className="guest-head">
        <div><h1>{table.name}</h1><p className="muted">{menu.restaurant || 'TableServe'} · Har table par website — no app, no login</p></div>
        <button className="btn warn" onClick={callWaiter}>🔔 Call Waiter</button>
      </div>
      {callMsg && <p className="ok">{callMsg}</p>}
      <div className="card table-card">
        <h3>🪑 {table.name} <span className="muted">· Table {code}</span></h3>
        <p className="muted">🕐 Now: {new Date(now).toLocaleTimeString()} · {menu.restaurant || 'TableServe'} · Customers only — scan with any phone camera app, no app or login needed.</p>
        {order && (() => { const w = waitInfo(order); return <p><b>Order {order.order_no}</b> — <span className={`pill ${order.status}`}>{order.status}</span> · placed {new Date(order.created_at).toLocaleTimeString()} · {w.done ? `waited ${w.elapsedMin} min` : `waiting ${w.elapsedMin} min · about ${w.etaMin} min left`} · {rs(order.subtotal)}<br />{order.items.map(i => `${i.qty}× ${i.name}`).join(', ')}</p>; })()}
        {!order && myOrders.length > 0 && (() => { const o = myOrders[0]; const w = waitInfo(o); return <p><b>Order {o.order_no}</b> — <span className={`pill ${o.status}`}>{o.status}</span> · placed {new Date(o.created_at).toLocaleTimeString()} · {w.done ? `waited ${w.elapsedMin} min` : `waiting ${w.elapsedMin} min · about ${w.etaMin} min left`} · {rs(o.subtotal)}<br />{o.items.map(i => `${i.qty}× ${i.name}`).join(', ')}</p>; })()}
        {!order && !myOrders.length && <p className="muted">No order at this table yet — pick a dish below to start one.</p>}
      </div>
      {order && <div className="order-status"><b>Order {order.order_no}</b> — <span className={`pill ${order.status}`}>{order.status}</span> · {rs(order.subtotal)} · {order.items.map(i => `${i.qty}× ${i.name}`).join(', ')}</div>}

      <section className="hero">
        <span className="hero-pill">● LIVE AT YOUR TABLE</span>
        <h2>Find the best food around you</h2>
        <p>Browse the menu, tap a dish to see it in 3D, add to cart and order — straight to the kitchen.</p>
        <div className="hero-search"><span>🔍</span><input placeholder="Search restaurants, dishes, or cuisines" value={q} onChange={e => setQ(e.target.value)} aria-label="Search dishes" /></div>
      </section>

      <div className="section-head"><h2>Quick Picks</h2><span className="muted filter-label">FILTER</span></div>
      <div className="chips">
        {['All', ...menu.categories].map(c => <button key={c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => { setCat(c); setTab('menu'); }}>{c}</button>)}
      </div>

      <div className="stats-row">
        <div className="stat-card"><span>TABLES</span><b>8</b></div>
        <div className="stat-card"><span>DISHES</span><b>{menu.dishes.length || '—'}</b></div>
        <div className="stat-card"><span>AVG WAIT</span><b>15m</b></div>
      </div>

      <nav className="tabs">
        <button className={tab === 'menu' ? 'on' : ''} onClick={() => setTab('menu')}>🍴 Menu</button>
        <button className={tab === 'zone' ? 'on' : ''} onClick={() => setTab('zone')}>🎮 Guest Zone</button>
        <button className={tab === 'bill' ? 'on' : ''} onClick={() => setTab('bill')}>🧾 Bill & Pay {order ? '' : ''}</button>
        <span className="cart-badge">🛒 {cartCount} · {rs(cartTotal)}</span>
      </nav>

      {tab === 'menu' && <>
        <div className="deals">{menu.dishes.filter(d => d.deal).map(d => <div key={d.id} className="deal">🔥 {d.deal}: {d.name} — {rs(d.price)}</div>)}</div>
        <div className="grid">
          {dishes.map(d => (
            <div key={d.id} className="dish" onClick={() => setSelectedDish(d)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setSelectedDish(d); }} title="Tap to view this dish in 3D">
              <div className="emoji">{d.emoji}</div>
              <div className="dish-body">
                <b>{d.name}</b> {d.veg ? <span className="veg">● veg</span> : <span className="nonveg">● non-veg</span>}
                <p className="muted">{d.description}</p>
                <p>🌶️ {d.spice} · {d.station} · <b>{rs(d.price)}</b>{d.deal ? ` · ${d.deal}` : ''}</p>
                <div className="sizes" onClick={(e) => e.stopPropagation()}>{(d.sizes || []).map(s => <button key={s.label} className="btn small" onClick={() => addToCart(d, s.label)}>+ {s.label}{s.add ? ` (+${rs(s.add)})` : ''}</button>)}</div>
                <span className="view3d">👁 View in 3D</span>
              </div>
            </div>
          ))}
          {!dishes.length && <p>No dishes match.</p>}
        </div>
        {selectedDish && <Suspense fallback={null}><DishDetail dish={selectedDish} onClose={() => setSelectedDish(null)} onAdd={(d, size, qty) => { addToCart(d, size, qty); setSelectedDish(null); }} /></Suspense>}
        {cart.length > 0 && <div className="cart" id="cart">
          <h3>Your cart — {rs(cartTotal)}</h3>
          {cart.map((i, idx) => <div key={idx} className="cart-row"><span>{i.qty}× {i.name}{i.size ? ` (${i.size})` : ''}</span><span>{rs(i.price * i.qty)}</span><span><button onClick={() => changeQty(idx, -1)}>−</button> <button onClick={() => changeQty(idx, 1)}>+</button></span></div>)}
          <input placeholder="Your name (optional)" value={guestName} onChange={e => setGuestName(e.target.value)} />
          <input placeholder="Notes for the kitchen (e.g. less spicy)" value={notes} onChange={e => setNotes(e.target.value)} />
          <button className="btn primary big" onClick={placeOrder}>Place order — {rs(cartTotal)}</button>
          <p className="muted">Order goes straight to the kitchen. Staff confirm it with one tap.</p>
        </div>}
        {myOrders.length > 0 && <div className="card"><h3>Your orders at this table</h3>{myOrders.map(o => { const w = waitInfo(o); return <p key={o.id}>{o.order_no} · <span className={`pill ${o.status}`}>{o.status}</span> · placed {new Date(o.created_at).toLocaleTimeString()} · {w.done ? `waited ${w.elapsedMin} min` : `waiting ${w.elapsedMin} min · about ${w.etaMin} min left`} · {rs(o.subtotal)} · {o.items.map(i => `${i.qty}× ${i.name}`).join(', ')}</p>; })}</div>}
      </>}

      {tab === 'orders' && <div className="card">
        <h2>📋 Your orders</h2>
        {myOrders.length ? myOrders.map(o => { const w = waitInfo(o); return <p key={o.id}>{o.order_no} · <span className={`pill ${o.status}`}>{o.status}</span> · placed {new Date(o.created_at).toLocaleTimeString()} · {w.done ? `waited ${w.elapsedMin} min` : `waiting ${w.elapsedMin} min · about ${w.etaMin} min left`} · {rs(o.subtotal)} · {o.items.map(i => `${i.qty}× ${i.name}`).join(', ')}</p>; }) : <p className="muted">No orders at this table yet — pick a dish from the Menu tab.</p>}
        <button className="btn primary" onClick={() => setTab('menu')}>Back to menu</button>
      </div>}

      {tab === 'zone' && <div className="card">
        <h2>🎮 Guest Zone — while you wait</h2>
        <p>📶 Wi-Fi: <b>{table.wifi_ssid}</b> · Password: <b>{table.wifi_password}</b></p>
        <p>⭐ Rewards: <b>{table.points} points</b> on this table — 1 point per Rs 100 spent.</p>
        <hr />
        <h3>Tic-Tac-Toe</h3>
        <p className="muted">Play another table (lobby: create/join by table) — or vs the house bot if no opponent. Tap a square to start.</p>
        {!game && <button className="btn primary" onClick={startGame}>Start / Join a game</button>}
        {game && <>
          <p>{gameMsg}</p>
          <p>Game {game.code} · {game.table_a || ''}{game.table_b ? ` vs ${game.table_b}` : ' vs house bot'} · {game.status === 'done' ? (game.winner === 'draw' ? "It's a draw!" : `Winner: ${game.winner}`) : 'Your turn — you are X'}</p>
          <div className="ttt">{game.board.map((v, i) => <button key={i} onClick={() => move(i)}>{v}</button>)}</div>
          <button className="btn" onClick={() => { setGame(null); }}>New game</button>
        </>}
      </div>}

      {tab === 'bill' && <div className="card">
        <h2>🧾 Bill & Pay</h2>
        {!order && <p>No open order at this table yet. Place an order from the Menu tab first.</p>}
        {order && order.status !== 'Paid' && !bill && <>
          <p>Order {order.order_no} · Subtotal <b>{rs(order.subtotal)}</b></p>
          <label>Split:
            <select value={splitType} onChange={e => setSplitType(e.target.value)}>
              <option value="equal">Equal split</option><option value="by-item">By item</option><option value="custom">Custom amounts</option>
            </select></label>
          {splitType === 'equal' && <label>People: <input type="number" min="1" max="12" value={people} onChange={e => setPeople(parseInt(e.target.value) || 1)} /> → {rs(splitEach)} each</label>}
          {splitType === 'by-item' && <p className="muted">By-item split is done on the staff floor screen (assign items to people) — here the bill splits equally by default. Choose Equal or Custom.</p>}
          {splitType === 'custom' && <p className="muted">Custom amounts are entered on the staff screen; the total must equal {rs(order.subtotal + tip)}.</p>}
          <label>Tip:
            <select value={tipPct} onChange={e => setTipPct(parseInt(e.target.value))}>
              <option value="0">No tip</option><option value="5">5%</option><option value="10">10%</option><option value="15">15%</option>
            </select> → {rs(tip)}</label>
          <p><b>Total: {rs(order.subtotal + tip)}</b></p>
          <label>Payment method (recorded only — no card details taken):
            <select value={method} onChange={e => setMethod(e.target.value)}>{METHODS.map(m => <option key={m}>{m}</option>)}</select></label>
          <input placeholder="Email for e-receipt (optional)" value={email} onChange={e => setEmail(e.target.value)} />
          <button className="btn primary big" onClick={pay}>Pay {rs(order.subtotal + tip)} — {method}</button>
        </>}
        {bill && <div className="receipt" id="receipt">
          <h3>{menu.restaurant || 'TableServe'}</h3>
          <p>Receipt {bill.receipt_no} · Order {bill.order.order_no}<br />Table {bill.order.table_code} · {new Date(bill.created_at).toLocaleString('en-PK')}</p>
          {bill.order.items.map((it, i) => <p key={i}>{it.qty} × {it.name}{it.size ? ` (${it.size})` : ''} — {rs(it.price * it.qty)}</p>)}
          <p>Subtotal: {rs(bill.subtotal)}<br />Tip: {rs(bill.tip)}<br /><b>Total: {rs(bill.total)}</b><br />Payment: {bill.payment_method}<br />Split: {bill.split_type} ({bill.people} {bill.people === 1 ? 'person' : 'people'}){bill.split_details.map(s => <><br />Person {s.person}: {rs(s.amount)}</>)}</p>
          <button className="btn" onClick={() => window.print()}>🖨️ Print / Save as PDF</button>
          <button className="btn" onClick={() => {
            const blob = new Blob([document.getElementById('receipt').innerText], { type: 'text/plain' });
            const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${bill.receipt_no}.txt`; a.click();
          }}>⬇️ Download receipt</button>
        </div>}
        {payMsg && <p className="ok">{payMsg}</p>}
        {bill && !reviewDone && <div className="card">
          <h3>How was your meal?</h3>
          <div className="stars">{[1, 2, 3, 4, 5].map(s => <button key={s} className={s <= stars ? 'star on' : 'star'} onClick={() => setStars(s)}>{s <= stars ? '★' : '☆'}</button>)}</div>
          <input placeholder="Optional comment…" value={reviewComment} onChange={e => setReviewComment(e.target.value)} />
          <label className="consent"><input type="checkbox" checked={reviewConsent} onChange={e => setReviewConsent(e.target.checked)} /> I agree my star rating and comment may be shown to restaurant staff. No name is published with it. (<a href={privacyPath}>Privacy notice</a>)</label>
          <button className="btn primary" disabled={!reviewConsent} onClick={submitReview}>Submit {stars}-star review</button>
        </div>}
        {reviewDone && <p className="ok">Thanks for the {stars}-star review! ⭐</p>}
      </div>}

      <p className="muted privacy-foot"><a href={privacyPath}>Privacy notice</a> · No account, no phone number needed — order without giving a name or email. Payments are recorded by method only.</p>
      <nav className="bottom-nav" aria-label="Guest navigation">
        <button className={tab === 'menu' ? 'on' : ''} onClick={() => setTab('menu')}><span className="bn-icon">⌂</span>Home</button>
        <button className={tab === 'orders' ? 'on' : ''} onClick={() => setTab('orders')}><span className="bn-icon">▤</span>Orders</button>
        <button className={tab === 'menu' ? 'on' : ''} onClick={() => { setTab('menu'); setTimeout(() => document.getElementById('cart')?.scrollIntoView({ behavior: 'smooth' }), 50); }}><span className="bn-icon">🛒</span>Cart{cartCount ? ` (${cartCount})` : ''}</button>
        <button className={tab === 'zone' ? 'on' : ''} onClick={() => setTab('zone')}><span className="bn-icon">◉</span>Profile</button>
      </nav>
    </div>
  );
}
