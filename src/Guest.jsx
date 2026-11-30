import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { api, rs } from './api.js';
import { drawBillToCanvas, billToHtml } from './billImage.js';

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
  const [session, setSession] = useState('closed'); // this table's session: 'closed' | 'pending' | 'active' — the QR never changes, the session does
  const [closedUnderMe, setClosedUnderMe] = useState(false); // this page saw the manager close the table: ordering stays disabled until the session is active again (a fresh scan by a new customer is unaffected)
  const [myOrders, setMyOrders] = useState([]);
  const [guestName, setGuestName] = useState('');
  const [notes, setNotes] = useState('');
  const [tab, setTab] = useState('menu'); // menu | zone | bill
  const [callMsg, setCallMsg] = useState('');
  const [bill, setBill] = useState(null);
  const [billGen, setBillGen] = useState(null); // generated (unpaid) bill record for the current order — Pay is only enabled after it exists
  const [guestNotifs, setGuestNotifs] = useState([]); // in-app live alerts for this table (bill ready / payment received)
  const [dismissedNotifs, setDismissedNotifs] = useState([]);
  const [splitType, setSplitType] = useState('none'); // 'none' = no split, one person pays the whole bill (the default)
  const [people, setPeople] = useState(2);
  const [tipAmt, setTipAmt] = useState(0); // tip is an EXACT amount in Rs — never a % anywhere in the UI
  const [method, setMethod] = useState('Cash');
  const [email, setEmail] = useState('');
  const [payMsg, setPayMsg] = useState('');
  const [stars, setStars] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewDone, setReviewDone] = useState(false);
  const [pastReviews, setPastReviews] = useState([]); // previous reviews for this table (stars + comment + date, no personal data)
  const [assign, setAssign] = useState({}); // by-item split: { orderItemId: personNumber }
  const [customAmounts, setCustomAmounts] = useState([]); // custom split: Rs per person
  const [toast, setToast] = useState(null); // friendly in-page notice, auto-dismisses after 3s — NO browser pop-ups anywhere on this page
  const toastTimer = useRef(null);
  function showToast(msg, err = false) {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ msg, err });
    toastTimer.current = setTimeout(() => setToast(null), 3000);
  }
  // Fresh page: ONLY when the manager closes the table (Paid → Closed)
  // does the page reset — nothing from the last customer may remain, and
  // the next customer gets a clean menu. After PAYMENT the page does NOT
  // reset: the customer keeps seeing their bill until the table is closed.
  function resetGuest(msg) {
    setOrder(null); setMyOrders([]); setBill(null); setBillGen(null);
    setCart([]); setGuestName(''); setNotes('');
    setGuestNotifs([]); setDismissedNotifs([]);
    setStars(5); setReviewComment(''); setReviewDone(false); setReviewConsent(false);
    setAssign({}); setCustomAmounts([]); setPayMsg(''); setEmail('');
    setReceiptEmail(''); setEmailMsg(''); setCallMsg('');
    setTab('menu'); setCat('All');
    if (msg) showToast(msg);
    setClosedUnderMe(true); // ordering stays disabled on THIS page until the waiter opens the table again
  }
  const [receiptEmail, setReceiptEmail] = useState('');
  const [emailMsg, setEmailMsg] = useState('');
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
    const done = o.status === 'Paid' || o.status === 'Served' || o.status === 'Closed';
    const etaMin = done ? 0 : Math.max(0, 15 - elapsedMin);
    return { placed, elapsedMin, etaMin, done };
  }

  useEffect(() => {
    api(`${base}/table/${code}`).then(t => { setTable(t); setPeople(t.seats || 4); setSession(t.session_status || 'closed'); }).catch(e => setErr(e.message));
    api(`${base}/menu`).then(setMenu).catch(e => setErr(e.message));
    // Open orders AND a Paid-but-not-yet-closed order come back from the
    // server: after paying, the same customer still sees their bill. A
    // Closed/Cancelled order belongs to a previous customer and never
    // comes back. If this table still has a live order (re-scan mid-meal,
    // or a reload after paying), pick it up as the current order.
    api(`${base}/table/${code}/orders`).then(os => { const visible = (os || []).filter(o => !['Closed', 'Cancelled'].includes(o.status)); setMyOrders(visible); if (visible.length) setOrder(visible[0]); }).catch(() => {});
    api(`${base}/table/${code}/reviews`).then(setPastReviews).catch(() => {});
    // Shareable review link: the guest URL with #review opens the review form.
    if (window.location.hash === '#review') setTimeout(() => document.getElementById('review-section')?.scrollIntoView({ behavior: 'smooth' }), 600);
  }, [code]);

  // Fetch the current order's bill (generated or paid) + this table's
  // notifications, so a bill generated by staff shows here too.
  async function fetchBill(orderId) {
    if (!orderId) return;
    try { const b = await api(`${base}/orders/${orderId}/bill`); setBillGen(b); if (b?.status === 'paid') setBill(b); } catch {}
  }
  useEffect(() => { if (order?.id) fetchBill(order.id); }, [order?.id]);
  useEffect(() => {
    const t = setInterval(() => api(`${base}/table/${code}/notifications`).then(setGuestNotifs).catch(() => {}), 5000);
    return () => clearInterval(t);
  }, [code]);

  // Live clock, ticking every 15s so the waiting time stays current
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  // Poll my latest order status every 3s, and refresh this table's orders
  // every 5s — so a re-scan (or a second phone at the same table) always
  // shows the current order, its time and its waiting time. The ONLY reset
  // trigger is the order becoming Closed (manager closed the table): after
  // payment the bill stays visible and the page never resets itself.
  // The bill is re-fetched on every poll, so a bill generated by the
  // waiter appears on the guest page too, not only on staff screens.
  useEffect(() => {
    if (!order) return;
    const t = setInterval(async () => {
      try {
        const o = await api(`${base}/orders/${order.id}`);
        setOrder(o);
        if (o.status === 'Closed') resetGuest('Thanks for visiting! The table is ready for the next guest. 👋');
        else fetchBill(o.id);
      } catch {}
    }, 3000);
    return () => clearInterval(t);
  }, [order?.id]);
  useEffect(() => {
    const t = setInterval(() => {
      api(`${base}/table/${code}/orders`).then(os => setMyOrders((os || []).filter(o => !['Closed', 'Cancelled'].includes(o.status)))).catch(() => {});
      // Keep the session state live: a table the waiter just opened becomes
      // orderable again, and a closed one stops taking orders on this page.
      api(`${base}/table/${code}/session`).then(s => { setSession(s.session_status || 'closed'); if (s.session_status === 'active') setClosedUnderMe(false); }).catch(() => {});
    }, 5000);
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
    showToast(`Added ${d.name} to your cart 🛒`);
  }
  function changeQty(idx, d) { setCart(c => c.map((i, j) => j === idx ? { ...i, qty: Math.max(0, i.qty + d) } : i).filter(i => i.qty > 0)); }

  async function placeOrder() {
    // This table was just closed under this page: ordering stays disabled
    // until the waiter opens it again. A fresh scan (a new customer) is
    // unaffected — their first order is held for waiter confirmation.
    if (closedUnderMe && session !== 'active') { showToast('This table has been closed — please ask your waiter to open it for the next guests.', true); return; }
    try {
      const names = cart.map(i => `${i.qty}× ${i.name}`).join(', ');
      // noAuth: the guest order must NEVER carry a staff token (a browser
      // where staff is logged in would otherwise bypass the seating hold).
      const o = await api(`${base}/orders`, { method: 'POST', noAuth: true, body: JSON.stringify({ tableCode: code, items: cart.map(i => ({ dishId: i.dishId, qty: i.qty, size: i.size })), guestName, notes }) });
      setOrder(o); setMyOrders(m => [o, ...m.filter(x => x.id !== o.id)]); setCart([]); setTab('menu'); setBillGen(null); setBill(null);
      if (o.status === 'Pending') showToast(`Order ${o.order_no} received — waiting for your waiter to confirm your table ⏳`);
      else showToast(o.merged ? `Added to your order ${o.order_no} — the kitchen has the new items! 🍽️` : `Order ${o.order_no} sent to the kitchen — ${names} on the way! 🍽️`);
    } catch (e) { showToast(e.message, true); }
  }
  async function callWaiter() {
    try { await api(`${base}/calls`, { method: 'POST', body: JSON.stringify({ tableCode: code }) }); setCallMsg('Waiter called — help is on the way!'); setTimeout(() => setCallMsg(''), 8000); }
    catch (e) { setCallMsg(e.message); }
  }
  // Ask for Bill: NOT a bill by itself — it asks the waiter to come and
  // generate the bill. Staff see "Bill Requested" on the floor + a
  // notification; the waiter and manager are notified.
  async function askForBill() {
    try { await api(`${base}/calls`, { method: 'POST', body: JSON.stringify({ tableCode: code, kind: 'bill' }) }); showToast('Your waiter is on the way with the bill! 🧾'); }
    catch (e) { showToast(e.message, true); }
  }
  // Step 1 — generate the bill (creates the bill record, no money taken).
  // Step 2 — pay it: online in the app (Bank Transfer / Card / Google Pay /
  // EasyPaisa / JazzCash, recorded only, no gateway, no card capture) or
  // cash to the waiter (Cash, recorded by waiter/cashier).
  async function generateBill() {
    if (!order) return;
    try {
      const assignments = splitType === 'by-item' ? (order.items || []).map(i => ({ itemId: i.id, person: assign[i.id] || 1 })) : []; // every item assigned — unassigned go to Person 1, so the split always adds up to the total
      const b = await api(`${base}/bills/generate`, { method: 'POST', noAuth: true, body: JSON.stringify({ orderId: order.id, splitType, people: splitType === 'none' ? 1 : people, tipAmount: Math.max(0, parseInt(tipAmt) || 0), assignments, customAmounts: splitType === 'custom' ? customAmounts : [] }) });
      setBillGen(b); setPayMsg(b.already_existed ? 'Bill was already generated for this order.' : 'Bill generated — pay online in the app or cash to your waiter.');
    } catch (e) { setPayMsg(e.message); }
  }
  async function pay() {
    if (!order || !billGen || billGen.status !== 'generated') { setPayMsg('Generate the bill first'); return; }
    try {
      const b = await api(`${base}/bills`, { method: 'POST', noAuth: true, body: JSON.stringify({ orderId: order.id, paymentMethod: method, email }) });
      setBill(b); setBillGen(b); setPayMsg(b.email_sent ? `Paid — receipt emailed to ${email}. You earned ${b.points_earned} points!` : `Paid ${rs(b.total)} by ${method}. You earned ${b.points_earned} points!` + (b.email_error ? ` (${b.email_error})` : ''));
      setOrder({ ...order, status: 'Paid' });
    } catch (e) { setPayMsg(e.message); }
  }
  // Reviews can be given at ANY time — no order and no paid bill needed.
  async function submitReview() {
    try {
      await api(`${base}/reviews`, { method: 'POST', body: JSON.stringify({ orderId: bill?.order?.id || order?.id || null, tableCode: code, stars, comment: reviewComment }) });
      setReviewDone(true);
      api(`${base}/table/${code}/reviews`).then(setPastReviews).catch(() => {});
    }
    catch (e) { showToast(e.message, true); }
  }
  // Bill copies: email (server sends it if SMTP is set up, otherwise the
  // mailto link below), WhatsApp share link, print. There is NO WhatsApp
  // Business API and NO SMS gateway in this app — the share link is what
  // the customer/staff taps to send it.
  function reviewLink() { return `${window.location.origin}/r/${slug}/t/${code}#review`; }
  function receiptShareText() {
    const b = billGen || bill;
    if (!b) return '';
    return `${menu.restaurant || 'TableServe'} — ${b.status === 'paid' ? `Receipt ${b.receipt_no}` : 'Bill'} ${b.receipt_no || ''}, Order ${b.order.order_no}, Table ${b.order.table_code}. Total ${rs(b.total)}${b.status === 'paid' ? ` paid by ${b.payment_method}` : ' (unpaid)'}. How was your meal? Rate us here: ${reviewLink()}`;
  }
  // Bill saving — three ways, all on the guest bill view: Print (physical
  // / Save as PDF), Save screenshot (PNG image of the bill, drawn with the
  // plain Canvas API — no library, no network), Download bill (standalone
  // printable HTML file with the full detail). The file name is the
  // receipt number once paid, otherwise the order number.
  function billFileName(ext) {
    const base = billGen?.status === 'paid' && billGen.receipt_no ? billGen.receipt_no : `bill-${billGen?.order?.order_no || code}`;
    return `${base}.${ext}`;
  }
  function downloadBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function saveBillScreenshot() {
    if (!billGen) return;
    try {
      const canvas = document.createElement('canvas');
      drawBillToCanvas(canvas, billGen, menu.restaurant || 'TableServe', reviewLink());
      canvas.toBlob(b => {
        if (!b) { showToast('Could not make the image on this phone — try Print instead.', true); return; }
        downloadBlob(b, billFileName('png'));
        showToast('Bill screenshot saved! 📸');
      }, 'image/png');
    } catch (e) { showToast('Could not make the image on this phone — try Print instead.', true); }
  }
  function downloadBillFile() {
    if (!billGen) return;
    try {
      const html = billToHtml(billGen, menu.restaurant || 'TableServe', reviewLink());
      downloadBlob(new Blob([html], { type: 'text/html' }), billFileName('html'));
      showToast('Bill downloaded! ⬇️');
    } catch (e) { showToast(e.message, true); }
  }
  async function emailReceipt() {
    if (!billGen || !receiptEmail) { setEmailMsg('Enter an email address first'); return; }
    try {
      const r = await api(`${base}/receipt/${billGen.id}/email`, { method: 'POST', body: JSON.stringify({ email: receiptEmail }) });
      setEmailMsg(r.email_sent ? `Receipt sent to ${receiptEmail}` : (r.email_error || 'Email could not be sent — use the mail-to link instead.'));
    } catch (e) { setEmailMsg(e.message); }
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

  const tip = Math.max(0, parseInt(tipAmt) || 0); // exact Rs tip — never a %
  const splitEach = order ? Math.round((order.subtotal + tip) / people) : 0;
  // Dishes in the selected category (for the count label + the chips).
  const catCount = cat === 'All' ? menu.dishes.length : menu.dishes.filter(d => d.category === cat).length;
  // The order's items, filtered by the same category chips as the menu —
  // the chips above filter the bill's item list too.
  const billItems = order ? order.items.filter(i => cat === 'All' || (i.category || '') === cat) : [];
  // Live split preview — each person's share updates as items are assigned
  // (by-item) or amounts are typed (custom).
  function splitPreview() {
    if (!order) return [];
    const total = order.subtotal + tip;
    if (splitType === 'none') return [{ person: 1, amount: total }]; // one person pays the whole bill
    if (splitType === 'equal') { const base = Math.floor(total / people); return Array.from({ length: people }, (_, i) => ({ person: i + 1, amount: i === people - 1 ? total - base * (people - 1) : base })); }
    if (splitType === 'by-item') {
      const per = Array.from({ length: people }, () => 0);
      for (const it of order.items) { const p = assign[it.id] || 1; if (p >= 1 && p <= people) per[p - 1] += it.price * it.qty; }
      const assigned = per.reduce((a, b) => a + b, 0);
      if (assigned === 0) { const base = Math.floor(total / people); return Array.from({ length: people }, (_, i) => ({ person: i + 1, amount: i === people - 1 ? total - base * (people - 1) : base })); }
      return per.map((amt, i) => ({ person: i + 1, amount: amt + Math.round(tip * amt / assigned) }));
    }
    return Array.from({ length: people }, (_, i) => ({ person: i + 1, amount: customAmounts[i] || 0 }));
  }

  return (
    <div className="wrap guest">
      <header className="app-header">
        <div className="brand"><span className="logo-badge">🍽️</span><b>TableServe</b></div>
      </header>
      <div className="guest-head">
        <div><h1>{table.name}</h1></div>
        <div className="guest-head-btns">
          <button className="btn warn" onClick={callWaiter}>🔔 Call Waiter</button>{' '}
          <button className="btn" onClick={askForBill}>🧾 Ask for Bill</button>
        </div>
      </div>
      {toast && <div className={`toast${toast.err ? ' err' : ''}`} role="status">{toast.msg}</div>}
      {callMsg && <p className="ok">{callMsg}</p>}
      {guestNotifs.filter(n => !dismissedNotifs.includes(n.id)).slice(0, 1).map(n => <p key={n.id} className="ok">🔔 {n.message} <button className="btn small" onClick={() => setDismissedNotifs(d => [...d, n.id])}>Dismiss</button></p>)}
      {/* THE order-status block — the ONLY place the current order is
          shown on this page. The old table card, the standalone status
          line and the "Your orders at this table" history list are gone:
          the guest sees at most ONE order — the latest open or
          Paid-not-closed order for this table, never old Paid orders.
          Hidden while the Orders screen is open: that screen shows the
          same single order, so the order is never rendered twice. */}
      {order && tab !== 'orders' && (() => { const w = waitInfo(order); return <div className="order-status"><b>Order {order.order_no}</b> — <span className={`pill ${order.status}`}>{order.status}</span> · placed {new Date(order.created_at).toLocaleTimeString()} · {w.done ? `waited ${w.elapsedMin} min` : `waiting ${w.elapsedMin} min · about ${w.etaMin} min left`} · {rs(order.subtotal)}<br />{order.items.map(i => `${i.qty}× ${i.name}`).join(', ')}{order.status === 'Pending' && <><br />⏳ <b>Waiting for your waiter to confirm your table</b> — your order goes to the kitchen once confirmed.</>}</div>; })()}
      {!order && tab !== 'orders' && <p className="muted">No order at this table yet — pick a dish below to start one.{session === 'closed' && !closedUnderMe && ' Your waiter will confirm your table when you place your first order.'}{closedUnderMe && session !== 'active' && ' This table has been closed — please ask your waiter to open it.'}</p>}

      <section className="hero">
        <span className="hero-pill">● LIVE AT YOUR TABLE</span>
        <h2>Find the best food around you</h2>
        <p>Browse the menu, tap a dish to see it in 3D, add to cart and order — straight to the kitchen.</p>
        <div className="hero-search"><span>🔍</span><input placeholder="Search restaurants, dishes, or cuisines" value={q} onChange={e => setQ(e.target.value)} aria-label="Search dishes" /></div>
      </section>

      {/* Compact tabs — small, one line, directly above the categories.
          Exactly 3 buttons: the cart lives ONLY in the bottom navigation. */}
      <nav className="tabs compact">
        <button className={tab === 'menu' ? 'on' : ''} onClick={() => setTab('menu')}>🍴 Menu</button>
        <button className={tab === 'zone' ? 'on' : ''} onClick={() => setTab('zone')}>🎮 Guest Zone</button>
        <button className={tab === 'bill' ? 'on' : ''} onClick={() => setTab('bill')}>🧾 Bill & Pay</button>
      </nav>

      <div className="section-head"><h2>Quick Picks</h2><span className="muted count-label">{catCount} dish{catCount === 1 ? '' : 'es'}</span></div>
      {/* Categories: one horizontal sliding line — slide sideways for more. */}
      <div className="chips">
        {['All', ...menu.categories].map(c => { const n = c === 'All' ? menu.dishes.length : menu.dishes.filter(d => d.category === c).length; return <button key={c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>{c} ({n})</button>; })}
      </div>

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
          <button className="btn primary big" onClick={placeOrder} disabled={closedUnderMe && session !== 'active'}>Place order — {rs(cartTotal)}</button>
          <p className="muted">Order goes straight to the kitchen. Staff confirm it with one tap.</p>
        </div>}
        {/* No history list: the guest sees only the current order, once,
            in the order-status block above — never old Paid orders. */}
      </>}

      {tab === 'orders' && <div className="card">
        <h2>📋 Your order</h2>
        {order ? (() => { const w = waitInfo(order); return <p>{order.order_no} · <span className={`pill ${order.status}`}>{order.status}</span> · placed {new Date(order.created_at).toLocaleTimeString()} · {w.done ? `waited ${w.elapsedMin} min` : `waiting ${w.elapsedMin} min · about ${w.etaMin} min left`} · {rs(order.subtotal)} · {order.items.map(i => `${i.qty}× ${i.name}`).join(', ')}{order.status === 'Pending' && ' — ⏳ waiting for your waiter to confirm your table'}</p>; })() : <p className="muted">No order at this table yet — pick a dish from the Menu tab.</p>}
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
        {order && !['Closed', 'Cancelled'].includes(order.status) && order.status === 'Pending' && <p>⏳ <b>Your order is waiting for your waiter to confirm your table.</b> The bill will be available once it is confirmed and in the kitchen.</p>}
        {order && !['Closed', 'Cancelled', 'Pending'].includes(order.status) && !billGen && <>
          <p>Order {order.order_no} · Subtotal <b>{rs(order.subtotal)}</b></p>
          {(!billGen || billGen.status !== 'generated') && <>
            <p className="muted">Step 1 — generate your bill first. The waiter can also generate it for you — or tap 🧾 Ask for Bill above and the waiter will come.</p>
            <label>Split:
              <select value={splitType} onChange={e => setSplitType(e.target.value)}>
                <option value="none">No split — pay full</option><option value="equal">Equal split</option><option value="by-item">By item</option><option value="custom">Custom amounts</option>
              </select></label>
            {splitType === 'equal' && <label>People: <input type="number" min="1" max="12" value={people} onChange={e => setPeople(parseInt(e.target.value) || 1)} /> → {rs(splitEach)} each <span className="muted">(defaults to the table's {table?.seats || ''} seats)</span></label>}
            {splitType === 'custom' && <div>
              <p className="muted">Type each person's amount — they must add up to the total {rs(order.subtotal + tip)}:</p>
              {Array.from({ length: people }, (_, i) => <label key={i}>Person {i + 1}: <input type="number" min="0" value={customAmounts[i] || ''} placeholder="0" onChange={e => setCustomAmounts(a => { const n = [...a]; n[i] = parseInt(e.target.value) || 0; return n; })} /></label>)}
              <p className="muted">Entered so far: {rs(customAmounts.reduce((a, b) => a + (b || 0), 0))} · Remaining: {rs((order.subtotal + tip) - customAmounts.reduce((a, b) => a + (b || 0), 0))}</p>
            </div>}
            <h3>Your items — tap a category chip above to filter</h3>
            {billItems.length ? billItems.map(i => <div key={i.id} className="cart-row">
              <span>{i.qty}× {i.name}{i.size ? ` (${i.size})` : ''}</span>
              <span>{rs(i.price * i.qty)}</span>
              {splitType === 'by-item' && <select value={assign[i.id] || 1} onChange={e => setAssign(a => ({ ...a, [i.id]: parseInt(e.target.value) }))}>{Array.from({ length: people }, (_, n) => n + 1).map(n => <option key={n} value={n}>Person {n}</option>)}</select>}
            </div>) : <p className="muted">No items in this category — tap All above to see everything.</p>}
            {splitType === 'by-item' && <p className="muted">Assign each dish to a person above — unassigned dishes go to Person 1.</p>}
            <p><b>Split preview:</b> {splitPreview().map(s => `Person ${s.person}: ${rs(s.amount)}`).join(' · ')}</p>
            <label>Tip: Rs <input type="number" min="0" value={tipAmt} style={{ width: 90 }} onChange={e => setTipAmt(Math.max(0, parseInt(e.target.value) || 0))} /> <span className="muted">(exact amount, not a %)</span></label>
            <p><b>Total: {rs(order.subtotal + tip)}</b></p>
            <button className="btn primary big" onClick={generateBill}>🧾 Generate bill — {rs(order.subtotal + tip)}</button>
            <p className="muted">Generate bill — creates your bill. No money is taken yet.</p>
          </>}
          </>}
        {/* FULL DETAILED BILL — professional format, shown as soon as the
            bill is generated (by the customer OR the waiter — the waiter
            one arrives here via the 3s poll) and after payment too. The
            page does NOT reset after payment: this bill stays until the
            manager closes the table. */}
        {billGen && <div className="receipt detailed-bill" id="receipt">
          <div className="bill-head">
            <div><h3>{menu.restaurant || 'TableServe'}</h3><p className="muted">Table {billGen.order.table_code} · Order {billGen.order.order_no}</p></div>
            <span className={`pill ${billGen.status === 'paid' ? 'Paid' : 'New'}`}>{billGen.status === 'paid' ? '✅ PAID' : '🕐 UNPAID'}</span>
          </div>
          <p className="muted">{new Date(billGen.created_at).toLocaleString('en-PK')}</p>
          <table className="bill-lines">
            <thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Total</th></tr></thead>
            <tbody>
              {billGen.order.items.map((it, i) => <tr key={i}><td>{it.name}{it.size ? ` (${it.size})` : ''}</td><td>{it.qty}</td><td>{rs(it.price)}</td><td>{rs(it.price * it.qty)}</td></tr>)}
            </tbody>
          </table>
          <p>Subtotal: {rs(billGen.subtotal)}<br />Tip: {rs(billGen.tip)}<br />Split: {billGen.split_type === 'none' ? 'No split — paid in full' : `${billGen.split_type} (${billGen.people} ${billGen.people === 1 ? 'person' : 'people'})`}{billGen.split_type !== 'none' && billGen.split_details.map(s => <span key={s.person}><br />Person {s.person}: {rs(s.amount)}</span>)}</p>
          <p className="bill-total">TOTAL: {rs(billGen.total)}</p>
          {billGen.status === 'paid'
            ? <p>✅ Paid by {billGen.payment_method} · Receipt <b>{billGen.receipt_no}</b></p>
            : <p className="muted">⏳ Unpaid — waiting for payment. Pay online in the app, or cash to your waiter.</p>}
          <button className="btn" onClick={() => window.print()}>🖨️ Print / Save as PDF</button>{' '}
          <button className="btn" onClick={saveBillScreenshot}>📸 Save screenshot</button>{' '}
          <button className="btn" onClick={downloadBillFile}>⬇️ Download bill</button>
          {billGen.status === 'paid' && <>
            <hr />
            <h3>Send this bill</h3>
            <input placeholder="Email for the receipt" value={receiptEmail} onChange={e => setReceiptEmail(e.target.value)} />
            <button className="btn" onClick={emailReceipt}>✉️ Email receipt</button>
            {emailMsg && <p className="muted">{emailMsg}</p>}
            <p><a className="btn" href={`mailto:?subject=${encodeURIComponent(`Receipt ${billGen.receipt_no} — ${menu.restaurant || 'TableServe'}`)}&body=${encodeURIComponent(receiptShareText())}`}>✉️ Email via your mail app</a>{' '}
              <a className="btn" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(receiptShareText())}`}>💬 WhatsApp receipt</a></p>
            <p className="muted">Email and WhatsApp send the receipt text with a link to rate your meal. WhatsApp opens your own WhatsApp to send it — the app does not send messages by itself.</p>
            <p>How was your meal? Rate us here: <a href={reviewLink()}>{reviewLink()}</a></p>
          </>}
        </div>}
        {billGen && billGen.status === 'generated' && order && order.status !== 'Paid' && <>
          <p className="muted">Step 2 — pay now: online in the app, or cash to your waiter.</p>
          <label>Payment method (recorded only — no card details taken):
            <select value={method} onChange={e => setMethod(e.target.value)}>{METHODS.map(m => <option key={m}>{m}</option>)}</select></label>
          <input placeholder="Email for e-receipt (optional)" value={email} onChange={e => setEmail(e.target.value)} />
          <button className="btn primary big" onClick={pay}>Pay {rs(billGen.total)} — {method}</button>
        </>}
        {payMsg && <p className="ok">{payMsg}</p>}
        {billGen && billGen.status === 'paid' && <div className="card">
          <h3>How was your meal? ⭐</h3>
          <p>Your payment is done — please rate your meal below. It only takes a moment.</p>
          <button className="btn primary" onClick={() => document.getElementById('review-section')?.scrollIntoView({ behavior: 'smooth' })}>⭐ Rate your meal</button>
        </div>}
        {reviewDone && <p className="ok">Thanks for the {stars}-star review! ⭐</p>}
      </div>}

      <div className="card" id="review-section">
        <h2>⭐ Rate your meal — any time</h2>
        <p className="muted">You can leave a review whenever you like — before, during or after your meal. No order or payment needed. Share this link with anyone at the table: <a href={reviewLink()}>{reviewLink()}</a></p>
        {!reviewDone && <>
          <div className="stars">{[1, 2, 3, 4, 5].map(s => <button key={s} className={s <= stars ? 'star on' : 'star'} onClick={() => setStars(s)}>{s <= stars ? '★' : '☆'}</button>)}</div>
          <input placeholder="Optional comment…" value={reviewComment} onChange={e => setReviewComment(e.target.value)} />
          <label className="consent"><input type="checkbox" checked={reviewConsent} onChange={e => setReviewConsent(e.target.checked)} /> I agree my star rating and comment may be shown to restaurant staff. No name is published with it. (<a href={privacyPath}>Privacy notice</a>)</label>
          <button className="btn primary" disabled={!reviewConsent} onClick={submitReview}>Submit {stars}-star review</button>
        </>}
        {reviewDone && <p className="ok">Thanks for the {stars}-star review! ⭐</p>}
        <h3>Previous reviews at this table</h3>
        {pastReviews.length ? pastReviews.map((r, i) => <p key={i}>{'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)} · {r.comment || '—'} · {new Date(r.created_at).toLocaleString()}</p>) : <p className="muted">No reviews at this table yet — be the first!</p>}
      </div>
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
