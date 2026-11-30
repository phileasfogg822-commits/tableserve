// Self-service Kiosk mode — the customer orders at the screen, McDonald's /
// KFC style. No login. Big pictures, eat-in / takeaway, pay at till or at
// the kiosk (recorded only), order number + live status screen, rewards
// points, Guest Zone (Wi-Fi + Tic-Tac-Toe) while waiting.
import { useEffect, useMemo, useState } from 'react';
import {
  fmtRs, getMenu, getTable, placeOrder, queueOrder, getOrder, callWaiter,
  postReview,
} from '../lib/api.js';
import { DishDetail, TicTacToe } from './common.jsx';

export default function Kiosk({ online, restaurantName }) {
  const [menu, setMenu] = useState(null);
  const [cat, setCat] = useState('All');
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState('eat-in'); // eat-in | takeaway
  const [tableCode, setTableCode] = useState('');
  const [guestName, setGuestName] = useState('');
  const [cart, setCart] = useState([]);
  const [detail, setDetail] = useState(null);
  const [step, setStep] = useState('order'); // order | tracking | done
  const [order, setOrder] = useState(null);
  const [liveOrder, setLiveOrder] = useState(null);
  const [tableInfo, setTableInfo] = useState(null);
  const [points, setPoints] = useState(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [payChoice, setPayChoice] = useState('till');
  const [showZone, setShowZone] = useState(false);
  const [stars, setStars] = useState(5);
  const [comment, setComment] = useState('');
  const [consent, setConsent] = useState(false);
  const [reviewDone, setReviewDone] = useState(false);

  useEffect(() => { getMenu().then(setMenu).catch((e) => setErr(e.message)); }, []);

  // Live order status, same 3s polling as the web guest view.
  useEffect(() => {
    if (!order || step !== 'tracking') return undefined;
    let stop = false;
    const tick = async () => { try { const o = await getOrder(order.id); if (!stop) setLiveOrder(o); } catch { /* offline: keep last status */ } };
    tick();
    const t = setInterval(tick, 3000);
    return () => { stop = true; clearInterval(t); };
  }, [order, step]);

  const categories = useMemo(() => ['All', ...(menu?.categories || [])], [menu]);
  const dishes = useMemo(() => {
    const all = menu?.dishes || [];
    return all.filter((d) => (cat === 'All' || d.category === cat) && (!search || (d.name + d.description).toLowerCase().includes(search.toLowerCase())));
  }, [menu, cat, search]);
  const cartTotal = cart.reduce((a, l) => a + l.price * l.qty, 0);
  const pointsEarned = Math.floor(cartTotal / 100);

  const addToCart = ({ dish, size, qty, notes }) => {
    const chosen = dish.sizes?.find((s) => s.label === size) || dish.sizes?.[0] || { label: '', add: 0 };
    setCart([...cart, { dishId: dish.id, name: dish.name, price: dish.price + (chosen.add || 0), qty, size: chosen.label, notes: notes || '' }]);
    setDetail(null);
  };

  const lookupTable = async (code) => {
    if (!code) { setTableInfo(null); setPoints(null); return; }
    try {
      const t = await getTable(code);
      setTableInfo(t); setPoints(t.points);
    } catch (e) { setTableInfo(null); setErr(e.message); }
  };

  const submit = async () => {
    setErr(''); setMsg('');
    if (!cart.length) { setErr('Your cart is empty.'); return; }
    // Takeaway has no table in the cloud API: it is rung through the first
    // table as the collection counter, clearly labelled TAKEAWAY in the notes.
    let code = tableCode.trim().toUpperCase();
    if (mode === 'takeaway') {
      code = tableInfo?.code || 'T01';
    }
    if (!code) { setErr('Enter your table code (it is on the QR stand on your table).'); return; }
    const payload = {
      tableCode: code,
      items: cart.map((l) => ({ dishId: l.dishId, qty: l.qty, size: l.size, notes: l.notes })),
      guestName: mode === 'takeaway' ? `Takeaway — ${guestName || 'Guest'}` : guestName,
      notes: mode === 'takeaway' ? 'TAKEAWAY — collect at counter' : '',
    };
    try {
      const o = await placeOrder(payload);
      setOrder(o); setLiveOrder(o); setStep('tracking'); setCart([]);
      setMsg(payChoice === 'till' ? 'Order placed — pay at the till. Your number is below.' : 'Order placed — paid at kiosk (recorded).');
    } catch (e) {
      if (e.offline) {
        const entry = queueOrder(payload);
        setMsg(`📴 Offline — your order is saved on this screen (${entry.localId}) and will reach the kitchen as soon as the connection is back. Please also tell the counter.`);
      } else setErr(e.message);
    }
  };

  const startAgain = () => {
    setStep('order'); setOrder(null); setLiveOrder(null); setCart([]); setTableCode('');
    setGuestName(''); setTableInfo(null); setPoints(null); setReviewDone(false); setShowZone(false);
  };

  const submitReview = async () => {
    try {
      await postReview({ orderId: order.id, stars, comment });
      setReviewDone(true);
    } catch (e) { setErr(e.message); }
  };

  const status = liveOrder?.status || order?.status;
  const statusStep = { New: 1, Preparing: 2, Ready: 3, Served: 4, Paid: 4, Cancelled: 0 }[status] || 0;

  if (step === 'tracking' && order) {
    return (
      <div className="kiosk-track">
        <h1>Order {order.order_no}</h1>
        <p className="big">{mode === 'takeaway' ? 'Takeaway — collect at the counter' : `Table ${order.table_code}`}</p>
        <div className="status-steps">
          {['Order received', 'Preparing', 'Ready', 'Served'].map((s, i) => (
            <div key={s} className={statusStep > i ? 'step done' : statusStep === i + 1 ? 'step now' : 'step'}>
              <span className="step-dot">{statusStep > i ? '✓' : i + 1}</span>{s}
            </div>
          ))}
        </div>
        <p className="big">Status: <strong>{status}</strong></p>
        {msg && <p className="ok">{msg}</p>}
        {status === 'Ready' && <p className="big">🍽️ Your food is ready!</p>}
        <div className="btn-row">
          <button type="button" className="btn-ghost" onClick={() => callWaiter(order.table_code).then(() => setMsg('Waiter called — someone is on the way.')).catch((e) => setErr(e.message))}>🔔 Call waiter</button>
          <button type="button" className="btn-ghost" onClick={() => setShowZone(!showZone)}>{showZone ? 'Hide Guest Zone' : '🎮 Guest Zone — Wi-Fi & games'}</button>
        </div>
        {showZone && (
          <div className="guest-zone">
            {tableInfo && <p>📶 Wi-Fi: <strong>{tableInfo.wifi_ssid}</strong> — password: <strong>{tableInfo.wifi_password}</strong></p>}
            <p>⭐ Rewards: this table has <strong>{points ?? '—'}</strong> points (1 point per Rs 100). This order earns ~{Math.floor(order.subtotal / 100)} points.</p>
            <TicTacToe />
          </div>
        )}
        {(status === 'Served' || status === 'Paid') && !reviewDone && (
          <div className="review-box">
            <h3>How was your meal?</h3>
            <div className="stars">
              {[1, 2, 3, 4, 5].map((s) => <button key={s} type="button" className={s <= stars ? 'star on' : 'star'} onClick={() => setStars(s)}>★</button>)}
            </div>
            <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Optional comment" />
            <label className="consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I agree my star rating and comment may be shown to restaurant staff.</label>
            <button type="button" className="btn-primary" disabled={!consent} onClick={submitReview}>Submit review</button>
          </div>
        )}
        {reviewDone && <p className="ok">Thank you for the review! ⭐</p>}
        <button type="button" className="btn-primary big" onClick={startAgain}>Start a new order</button>
      </div>
    );
  }

  return (
    <div className="kiosk">
      <div className="kiosk-head">
        <h1>🍽️ {restaurantName || 'TableServe'}</h1>
        <p className="big">Order at the screen — no app, no login.</p>
        <div className="mode-toggle">
          <button type="button" className={mode === 'eat-in' ? 'chip active big' : 'chip big'} onClick={() => setMode('eat-in')}>🍽️ Eat in</button>
          <button type="button" className={mode === 'takeaway' ? 'chip active big' : 'chip big'} onClick={() => setMode('takeaway')}>🛍️ Takeaway</button>
        </div>
      </div>
      {msg && <p className="ok">{msg}</p>}
      {err && <p className="err">{err}</p>}
      <div className="kiosk-body">
        <div className="menu-col">
          <input className="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="🔍 Search dishes…" />
          <div className="chips">{categories.map((c) => <button key={c} type="button" className={cat === c ? 'chip active' : 'chip'} onClick={() => setCat(c)}>{c}</button>)}</div>
          <div className="dish-grid kiosk-grid">
            {dishes.map((d) => (
              <button key={d.id} type="button" className="dish-card kiosk-card" onClick={() => setDetail(d)}>
                <span className="dish-emoji-lg">{d.emoji}</span>
                <strong>{d.name}</strong>
                <span className="muted">{d.description}</span>
                {d.deal && <span className="deal">🎉 {d.deal}</span>}
                <span className="price">{fmtRs(d.price)}</span>
              </button>
            ))}
            {!dishes.length && <p className="muted">{menu ? 'No dishes match.' : 'Loading menu…'}</p>}
          </div>
        </div>
        <aside className="cart-col">
          <h3>🧾 Your order</h3>
          {mode === 'eat-in' ? (
            <label className="field">Table code (on your table)
              <input value={tableCode} onChange={(e) => { setTableCode(e.target.value.toUpperCase()); }} onBlur={(e) => lookupTable(e.target.value)} placeholder="e.g. T07" />
            </label>
          ) : (
            <label className="field">Your name (for collection)
              <input value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="e.g. Ahmed" />
            </label>
          )}
          {tableInfo && <p className="ok">✅ {tableInfo.name} — {tableInfo.seats} seats • ⭐ {points} rewards points on this table</p>}
          {cart.map((l, i) => (
            <div key={i} className="cart-line">
              <span>{l.qty} × {l.name}{l.size ? ` (${l.size})` : ''}</span>
              <span>{fmtRs(l.price * l.qty)}</span>
              <button type="button" className="link-btn" onClick={() => setCart(cart.filter((_, j) => j !== i))}>remove</button>
            </div>
          ))}
          {!cart.length && <p className="muted">Tap a dish to add it.</p>}
          <div className="cart-total"><span>Total</span><strong>{fmtRs(cartTotal)}</strong></div>
          {cartTotal > 0 && <p>⭐ You earn ~{pointsEarned} rewards points with this order.</p>}
          <label className="field">Pay
            <select value={payChoice} onChange={(e) => setPayChoice(e.target.value)}>
              <option value="till">Pay at the till</option>
              <option value="kiosk">Pay here at the kiosk (recorded)</option>
            </select>
          </label>
          <p className="muted small">Kiosk payments are recorded only — no card details are taken on this screen.</p>
          <button type="button" className="btn-primary big" onClick={submit} disabled={!cart.length}>Place order — {fmtRs(cartTotal)}</button>
          {!online && <p className="offline-note">📴 Offline — orders are saved on this screen and sent to the kitchen when the connection returns.</p>}
        </aside>
      </div>
      {detail && <DishDetail dish={detail} onClose={() => setDetail(null)} onAdd={addToCart} />}
    </div>
  );
}
