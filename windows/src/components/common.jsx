// Shared pieces: dish detail (interactive 3D-style view), receipt, split bill, Tic-Tac-Toe.
// The web app renders a real Three.js dish; the desktop app uses a drag-to-
// rotate CSS 3D-style view (same dish, same info) so the build stays light
// and works on any Windows PC, including without WebGL.
import { useRef, useState } from 'react';
import { fmtRs } from '../lib/api.js';

export function SpiceBadge({ spice }) {
  const cls = spice === 'Hot' ? 'spice-hot' : spice === 'Medium' ? 'spice-med' : 'spice-mild';
  return <span className={`spice ${cls}`}>{spice === 'Hot' ? '🌶🌶' : spice === 'Medium' ? '🌶' : ''} {spice}</span>;
}

// Drag-to-rotate dish: the emoji dish sits on a plate that tilts with the
// pointer, auto-rotates when idle, and steams on hot dishes.
export function DishViewer({ dish }) {
  const [rot, setRot] = useState({ x: -18, y: 0 });
  const [auto, setAuto] = useState(true);
  const drag = useRef(null);

  const onDown = (e) => { drag.current = { x: e.clientX, y: e.clientY, rx: rot.x, ry: rot.y }; setAuto(false); };
  const onMove = (e) => {
    if (!drag.current) return;
    setRot({ x: Math.max(-50, Math.min(10, drag.current.rx + (e.clientY - drag.current.y) * 0.4)), y: drag.current.ry + (e.clientX - drag.current.x) * 0.6 });
  };
  const onUp = () => { drag.current = null; };

  return (
    <div
      className="dish3d"
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}
      title="Drag to rotate"
    >
      {dish.spice === 'Hot' && <div className="steam"><span>~</span><span>~</span><span>~</span></div>}
      <div className={`plate ${auto ? 'spin' : ''}`} style={{ transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)` }}>
        <span className="dish-emoji">{dish.emoji || '🍽️'}</span>
      </div>
      <div className="dish3d-hint">{auto ? 'Auto-rotating — drag to spin it yourself' : 'Drag to rotate • double-click to resume auto-spin'}</div>
      <button type="button" className="link-btn" onClick={() => { setAuto(true); setRot({ x: -18, y: 0 }); }}>Resume auto-spin</button>
    </div>
  );
}

export function DishDetail({ dish, onClose, onAdd }) {
  const [size, setSize] = useState(dish.sizes?.[0]?.label || 'Regular');
  const [qty, setQty] = useState(1);
  const [notes, setNotes] = useState('');
  const [spice, setSpice] = useState(dish.spice || 'Mild');
  const chosen = dish.sizes?.find((s) => s.label === size) || dish.sizes?.[0] || { label: '', add: 0 };
  const price = dish.price + (chosen.add || 0);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close" onClick={onClose}>✕</button>
        <DishViewer dish={dish} />
        <h2>{dish.emoji} {dish.name}</h2>
        <p className="muted">{dish.description}</p>
        <p><SpiceBadge spice={dish.spice} /> {dish.veg ? '🥬 Veg' : '🍗 Non-veg'} • {dish.station} station • {dish.category}</p>
        {dish.deal && <p className="deal">🎉 {dish.deal}</p>}
        <div className="field-row">
          <label>Size
            <select value={size} onChange={(e) => setSize(e.target.value)}>
              {(dish.sizes || [{ label: 'Regular', add: 0 }]).map((s) => (
                <option key={s.label} value={s.label}>{s.label}{s.add ? ` (+${fmtRs(s.add)})` : ''}</option>
              ))}
            </select>
          </label>
          <label>Spice
            <select value={spice} onChange={(e) => setSpice(e.target.value)}>
              {['Mild', 'Medium', 'Hot'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label>Qty
            <div className="qty-ctl">
              <button type="button" onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
              <span>{qty}</span>
              <button type="button" onClick={() => setQty(Math.min(20, qty + 1))}>+</button>
            </div>
          </label>
        </div>
        <label className="field">Kitchen notes
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. no onion, extra spicy" />
        </label>
        <button type="button" className="btn-primary big" onClick={() => onAdd({ dish, size, qty, notes: notes || (spice !== dish.spice ? `Spice: ${spice}` : '') })}>
          Add {qty} × {fmtRs(price)} = {fmtRs(price * qty)}
        </button>
      </div>
    </div>
  );
}

export function Receipt({ bill, restaurant }) {
  if (!bill) return null;
  const order = bill.order || {};
  return (
    <div className="receipt" id="print-receipt">
      <h3>{restaurant || 'TableServe'}</h3>
      <p>Receipt {bill.receipt_no} — Order {order.order_no}</p>
      <p>Table {order.table_code} • {new Date(bill.created_at).toLocaleString('en-PK')}</p>
      <hr />
      {(order.items || []).map((it) => (
        <div key={it.id} className="receipt-line"><span>{it.qty} × {it.name}{it.size ? ` (${it.size})` : ''}</span><span>{fmtRs(it.price * it.qty)}</span></div>
      ))}
      <hr />
      <div className="receipt-line"><span>Subtotal</span><span>{fmtRs(bill.subtotal)}</span></div>
      <div className="receipt-line"><span>Tip</span><span>{fmtRs(bill.tip)}</span></div>
      <div className="receipt-line total"><span>Total</span><span>{fmtRs(bill.total)}</span></div>
      <div className="receipt-line"><span>Payment</span><span>{bill.payment_method}</span></div>
      <div className="receipt-line"><span>Split</span><span>{bill.split_type} × {bill.people}</span></div>
      {(bill.split_details || []).map((s) => (
        <div key={s.person} className="receipt-line"><span>Person {s.person}</span><span>{fmtRs(s.amount)}</span></div>
      ))}
      {bill.points_earned > 0 && <p>🎉 {bill.points_earned} rewards points earned</p>}
      <p className="muted">Payment recorded only — no card details are stored.</p>
    </div>
  );
}

const WIN = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
function winnerOf(b) {
  for (const [a, c, d] of WIN) if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a];
  return b.every(Boolean) ? 'draw' : '';
}

// Tic-Tac-Toe vs the house bot, played locally on the kiosk while waiting.
// (The cloud also has a table-vs-table lobby at POST /games; the bot game is
// the instant fallback when no other table joins.)
export function TicTacToe() {
  const [board, setBoard] = useState(Array(9).fill(''));
  const [msg, setMsg] = useState('You are X — tap a square.');
  const win = winnerOf(board);
  const play = (i) => {
    if (board[i] || win) return;
    const b = [...board]; b[i] = 'X';
    let w = winnerOf(b);
    if (!w) {
      const empty = b.map((v, j) => (v === '' ? j : -1)).filter((j) => j >= 0);
      if (empty.length) {
        const lines = WIN;
        const pick = (mark) => { for (const [a, c, d] of lines) { const l = [b[a], b[c], b[d]]; if (l.filter((x) => x === mark).length === 2 && l.includes('')) return [a, c, d][l.indexOf('')]; } return -1; };
        let j = pick('O'); if (j < 0) j = pick('X'); if (j < 0) j = empty[Math.floor(Math.random() * empty.length)];
        b[j] = 'O';
      }
      w = winnerOf(b);
    }
    setBoard(b);
    setMsg(w === 'X' ? '🎉 You win!' : w === 'O' ? 'House bot wins — rematch?' : w === 'draw' ? "It's a draw." : 'Your move — you are X.');
  };
  return (
    <div className="tictactoe">
      <div className="ttt-grid">
        {board.map((v, i) => (
          <button key={i} type="button" className="ttt-cell" onClick={() => play(i)}>{v}</button>
        ))}
      </div>
      <p>{msg}</p>
      <button type="button" className="btn-ghost" onClick={() => { setBoard(Array(9).fill('')); setMsg('You are X — tap a square.'); }}>New game</button>
    </div>
  );
}
