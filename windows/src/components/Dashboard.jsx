// Live dashboard mode — floor map, call-waiter alerts, KDS, live sales,
// who is on shift, activity log. Everything polls every 3s while live.
import { useEffect, useState } from 'react';
import {
  elapsedMin, fmtRs, getActivity, getCalls, getDashboard, getFloor, getKds,
  getOrders, getReport, getReviews, setCallStatus, setItemStatus, setOrderStatus,
} from '../lib/api.js';

const STATIONS = ['Grill', 'Fry', 'Bar'];

export default function Dashboard({ session }) {
  const token = session?.token;
  const role = session?.user?.role;
  const [tab, setTab] = useState(role === 'cook' ? 'kds' : 'floor');
  const [floor, setFloor] = useState([]);
  const [kds, setKds] = useState(null);
  const [calls, setCalls] = useState([]);
  const [dash, setDash] = useState(null);
  const [report, setReport] = useState(null);
  const [activity, setActivity] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [orders, setOrders] = useState([]);
  const [selected, setSelected] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const [f, k, c, d, r, a, o] = await Promise.all([
          getFloor(token).catch(() => []),
          getKds(token).catch(() => null),
          getCalls(token).catch(() => []),
          getDashboard(token).catch(() => null),
          getReport(token).catch(() => null),
          getActivity(token).catch(() => []),
          getOrders(token).catch(() => []),
        ]);
        if (stop) return;
        setFloor(f); setKds(k); setCalls(c); setDash(d); setReport(r); setActivity(a); setOrders(o);
        setErr('');
      } catch (e) { if (!stop) setErr(e.message); }
    };
    load();
    const t = setInterval(load, 3000);
    return () => { stop = true; clearInterval(t); };
  }, [token]);

  const refresh = async () => {
    try {
      const [f, k, c, o] = await Promise.all([getFloor(token), getKds(token), getCalls(token), getOrders(token)]);
      setFloor(f); setKds(k); setCalls(c); setOrders(o);
    } catch (e) { setErr(e.message); }
  };

  const act = async (fn, label) => {
    try { await fn(); setMsg(label); await refresh(); } catch (e) { setErr(e.message); }
  };

  // Who is on shift: derived honestly from today's login entries in the
  // activity log (the cloud has no live-presence endpoint).
  const onShift = [...new Map(
    activity.filter((a) => a.action === 'login' && a.created_at?.slice(0, 10) === new Date().toISOString().slice(0, 10))
      .map((a) => [a.username, a]),
  ).values()];

  const can = (tabs) => tabs.includes(role);
  const tabs = [
    { id: 'floor', label: '🗺️ Floor', roles: ['owner', 'manager', 'waiter', 'cashier'] },
    { id: 'kds', label: '👨‍🍳 KDS', roles: ['owner', 'manager', 'cook'] },
    { id: 'calls', label: `🔔 Calls ${calls.filter((c) => c.status === 'open').length ? `(${calls.filter((c) => c.status === 'open').length})` : ''}`, roles: ['owner', 'manager', 'waiter'] },
    { id: 'sales', label: '💰 Live sales', roles: ['owner', 'manager', 'cashier'] },
    { id: 'activity', label: '📋 Activity log', roles: ['owner', 'manager'] },
  ].filter((t) => can(t.roles));

  return (
    <div className="dash">
      {msg && <p className="ok">{msg}</p>}
      {err && <p className="err">{err}</p>}
      <div className="dash-head">
        <div className="chips">{tabs.map((t) => <button key={t.id} type="button" className={tab === t.id ? 'chip active' : 'chip'} onClick={() => setTab(t.id)}>{t.label}</button>)}</div>
        {dash && (
          <div className="stat-cards">
            <div className="stat"><strong>{dash.open_orders}</strong><span>open orders</span></div>
            <div className="stat"><strong>{dash.open_calls}</strong><span>open calls</span></div>
            {dash.today_sales != null && <div className="stat"><strong>{fmtRs(dash.today_sales)}</strong><span>today's sales</span></div>}
            {dash.avg_stars != null && <div className="stat"><strong>⭐ {Number(dash.avg_stars).toFixed(1)}</strong><span>avg rating</span></div>}
          </div>
        )}
      </div>

      {tab === 'floor' && (
        <div className="floor-wrap">
          <div className="floor-grid">
            {floor.map((t) => (
              <button key={t.id} type="button" className={`table-tile st-${(t.status || 'Free').replace(/ /g, '')}`} onClick={() => setSelected(t)}>
                <strong>{t.code}</strong>
                <span>{t.name}</span>
                <span>{t.seats} seats{t.assigned_waiter ? ` • ${t.assigned_waiter}` : ''}</span>
                <span className="tstatus">{t.status}</span>
                {t.openCall && <span className="call-badge">🔔 {new Date(t.openCall.created_at).toLocaleTimeString('en-PK')}</span>}
              </button>
            ))}
            {!floor.length && <p className="muted">Loading floor… (waiters see only their own tables)</p>}
          </div>
          {selected && (
            <div className="table-detail">
              <h3>{selected.code} — {selected.name} ({selected.status})</h3>
              {selected.order ? (
                <>
                  <p>Order <strong>{selected.order.order_no}</strong> — {selected.order.status} • {fmtRs(selected.order.subtotal)} • {elapsedMin(selected.order.created_at)} min ago</p>
                  {selected.order.items.map((it) => <div key={it.id} className="cart-line"><span>{it.qty} × {it.name}{it.size ? ` (${it.size})` : ''} — {it.status}</span><span>{fmtRs(it.price * it.qty)}</span></div>)}
                  <div className="btn-row">
                    {['Preparing', 'Ready', 'Served'].map((s) => (
                      <button key={s} type="button" className="btn-ghost" onClick={() => act(() => setOrderStatus(selected.order.id, s, token), `${selected.order.order_no} → ${s}`)}>Mark {s}</button>
                    ))}
                  </div>
                </>
              ) : <p className="muted">No open order on this table.</p>}
              {selected.openCall && (
                <div className="btn-row">
                  <button type="button" className="btn-primary" onClick={() => act(() => setCallStatus(selected.openCall.id, 'acknowledged', token), 'Call acknowledged')}>Acknowledge call</button>
                  <button type="button" className="btn-ghost" onClick={() => act(() => setCallStatus(selected.openCall.id, 'resolved', token), 'Call resolved')}>Resolve call</button>
                </div>
              )}
              <button type="button" className="link-btn" onClick={() => setSelected(null)}>Close</button>
            </div>
          )}
          <div className="shift-box">
            <h4>👥 On shift today (from logins)</h4>
            {onShift.length ? onShift.map((a) => <p key={a.username}>• <strong>{a.username}</strong> ({a.role}) — since {new Date(a.created_at).toLocaleTimeString('en-PK')}</p>) : <p className="muted">No logins recorded today yet.</p>}
          </div>
        </div>
      )}

      {tab === 'kds' && (
        <div className="kds">
          {STATIONS.map((st) => (
            <div key={st} className="station">
              <h3>🔥 {st}</h3>
              {(kds?.stations?.[st] || []).map((it) => (
                <div key={`${it.order_id}-${it.id}`} className={`kds-item ${it.ageing ? 'ageing' : ''}`}>
                  <strong>{it.qty} × {it.name}</strong>
                  <span>{it.order_no} • Table {it.table_code} • {it.size}{it.notes ? ` • ${it.notes}` : ''}</span>
                  <span>{it.order_status} • {it.elapsed_min} min{it.ageing ? ' — OVER 15 MIN' : ''}</span>
                  <div className="btn-row">
                    {['Preparing', 'Ready', 'Served'].map((s) => (
                      <button key={s} type="button" className="btn-ghost" onClick={() => act(() => setItemStatus(it.id, s, token), `Item → ${s}`)}>{s}</button>
                    ))}
                  </div>
                </div>
              ))}
              {!(kds?.stations?.[st] || []).length && <p className="muted">Nothing on {st}.</p>}
            </div>
          ))}
          <div className="kds-orders">
            <h3>Orders</h3>
            {(kds?.orders || []).map((o) => (
              <div key={o.id} className="order-row">
                <span><strong>{o.order_no}</strong> • {o.table_code} • {o.status} • {o.elapsed_min} min</span>
                <span className="btn-row">
                  {['Preparing', 'Ready', 'Served'].map((s) => (
                    <button key={s} type="button" className="btn-ghost" onClick={() => act(() => setOrderStatus(o.id, s, token), `${o.order_no} → ${s}`)}>{s}</button>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'calls' && (
        <div>
          <h3>🔔 Call-waiter requests</h3>
          {calls.map((c) => (
            <div key={c.id} className="order-row">
              <span><strong>{c.table_code}</strong> ({c.table_name}) — {c.status} • {new Date(c.created_at).toLocaleString('en-PK')}</span>
              <span className="btn-row">
                {c.status === 'open' && <button type="button" className="btn-primary" onClick={() => act(() => setCallStatus(c.id, 'acknowledged', token), 'Call acknowledged')}>Acknowledge</button>}
                <button type="button" className="btn-ghost" onClick={() => act(() => setCallStatus(c.id, 'resolved', token), 'Call resolved')}>Resolve</button>
              </span>
            </div>
          ))}
          {!calls.length && <p className="muted">No open calls. When a guest taps Call Waiter, it appears here instantly.</p>}
        </div>
      )}

      {tab === 'sales' && report && (
        <div>
          <h3>💰 Live sales — {report.date}</h3>
          <div className="stat-cards">
            <div className="stat"><strong>{fmtRs(report.total_sales)}</strong><span>total sales</span></div>
            <div className="stat"><strong>{fmtRs(report.tips)}</strong><span>tips</span></div>
            <div className="stat"><strong>{report.orders}</strong><span>orders</span></div>
            <div className="stat"><strong>⭐ {report.avg_stars}</strong><span>avg rating ({report.reviews} reviews)</span></div>
          </div>
          <h4>By payment method</h4>
          {Object.entries(report.by_method || {}).map(([m, v]) => <div key={m} className="cart-line"><span>{m}</span><span>{fmtRs(v)}</span></div>)}
          <h4>Bills today</h4>
          {report.bills.map((b) => (
            <div key={b.id} className="order-row"><span>{b.receipt_no} • {b.order_no} • Table {b.table_code} • {b.payment_method}</span><strong>{fmtRs(b.total)}</strong></div>
          ))}
          {!report.bills.length && <p className="muted">No bills yet today.</p>}
          <button type="button" className="btn-ghost" onClick={async () => { try { setReviews(await getReviews(token)); } catch (e) { setErr(e.message); } }}>Load recent reviews</button>
          {reviews.map((r) => <p key={r.id}>⭐ {r.stars} — {r.comment || '(no comment)'} • Table {r.table_code || '?'} • {new Date(r.created_at).toLocaleString('en-PK')}</p>)}
        </div>
      )}

      {tab === 'activity' && (
        <div>
          <h3>📋 Activity log</h3>
          {activity.map((a) => (
            <div key={a.id} className="order-row"><span><strong>{a.username}</strong> ({a.role}) — {a.action} — {a.details}</span><span className="muted">{new Date(a.created_at).toLocaleString('en-PK')}</span></div>
          ))}
          {!activity.length && <p className="muted">No activity yet.</p>}
        </div>
      )}
    </div>
  );
}
