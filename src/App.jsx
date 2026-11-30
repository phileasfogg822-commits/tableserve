import { useEffect, useState } from 'react';
import Guest from './Guest.jsx';
import Staff from './Staff.jsx';
import { api } from './api.js';

// Routes:
//   /                          — restaurant picker (all restaurants on this cloud)
//   /r/:slug/t/:code           — guest QR menu for that restaurant
//   /t/:code                   — legacy guest link, defaults to Spice House
//   /r/:slug/staff  |  /staff  — staff login for that restaurant (legacy = Spice House)
//   /r/:slug/privacy | /privacy — guest privacy notice
function parsePath() {
  const parts = window.location.pathname.split('/').filter(Boolean);
  if (parts[0] === 'r' && parts[1]) {
    const slug = parts[1];
    if (parts[2] === 't' && parts[3]) return { view: 'guest', slug, code: parts[3].toUpperCase() };
    if (parts[2] === 'staff') return { view: 'staff', slug };
    if (parts[2] === 'privacy') return { view: 'privacy', slug };
  }
  if (parts[0] === 't' && parts[1]) return { view: 'guest', slug: 'spice-house', code: parts[1].toUpperCase() };
  if (parts[0] === 'staff') return { view: 'staff', slug: 'spice-house' };
  if (parts[0] === 'privacy') return { view: 'privacy', slug: 'spice-house' };
  return { view: 'home', slug: null };
}

export default function App() {
  const route = parsePath();
  const [user, setUser] = useState(null);
  const [login, setLogin] = useState({ username: '', password: '' });
  const [loginErr, setLoginErr] = useState('');
  const [restaurants, setRestaurants] = useState([]);
  const [privacy, setPrivacy] = useState(null);

  useEffect(() => { api('/api/restaurants').then(setRestaurants).catch(() => {}); }, []);
  useEffect(() => {
    if (route.view !== 'privacy') return;
    api(`/api/r/${route.slug}/privacy`).then(setPrivacy).catch(() => setPrivacy({ error: 'Privacy notice not available' }));
  }, [route.view]);
  useEffect(() => {
    const t = localStorage.getItem('ts_token');
    const s = localStorage.getItem('ts_slug');
    if (t && route.view === 'staff' && s === route.slug) api(`/api/r/${route.slug}/auth/me`).then(r => setUser(r.user)).catch(() => { localStorage.removeItem('ts_token'); });
  }, []);

  async function doLogin(e) {
    e.preventDefault();
    try {
      const r = await api(`/api/r/${route.slug}/auth/login`, { method: 'POST', body: JSON.stringify(login) });
      localStorage.setItem('ts_token', r.token);
      localStorage.setItem('ts_slug', route.slug);
      setUser(r.user);
    } catch (err) { setLoginErr(err.message); }
  }
  function logout() { localStorage.removeItem('ts_token'); localStorage.removeItem('ts_slug'); setUser(null); }

  if (route.view === 'guest') return <Guest code={route.code} slug={route.slug} />;

  if (route.view === 'privacy') {
    const p = privacy;
    return (
      <div className="wrap narrow">
        <h1>🔒 Privacy notice — {p?.restaurant || route.slug}</h1>
        {!p && <p>Loading…</p>}
        {p?.error && <p className="err">{p.error}</p>}
        {p && !p.error && <>
          <div className="card"><h3>Who is in charge of your data</h3><p>{p.controller}</p></div>
          <div className="card"><h3>Where your data lives</h3><p>{p.hosting}</p></div>
          <div className="card"><h3>What we collect</h3><ul>{p.what_we_collect.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
          <div className="card"><h3>What we do NOT collect</h3><p>{p.what_we_do_not_collect}</p></div>
          <div className="card"><h3>Why we need it</h3><p>{p.why}</p><p><b>How long we keep it:</b> {p.retention}</p></div>
          <div className="card"><h3>Your rights</h3><p>{p.your_rights}</p><p>{p.consent_review}</p><p>{p.contact}</p></div>
        </>}
        <p><a href={route.slug === 'spice-house' ? '/' : `/r/${route.slug}/t/T01`}>← Back</a></p>
      </div>
    );
  }

  if (route.view === 'staff') {
    const rest = restaurants.find(x => x.slug === route.slug);
    if (!user) return (
      <div className="wrap narrow"><h1>🍽️ TableServe — Staff Login</h1>
        <p className="muted">Restaurant: <b>{rest?.name || route.slug}</b> · Every person has their own login — Owner, Manager, Cashier, Waiter, Cook.</p>
        <p className="muted">Spice House demo: owner / owner123 · manager / manager123 · waiter1 / waiter123 · waiter2 / waiter123 · cook / cook123 · cashier / cashier123. (Lahore Grill: same usernames, same passwords — each restaurant has its own separate logins.)</p>
        <form onSubmit={doLogin} className="card">
          <input placeholder="Username" value={login.username} onChange={e => setLogin({ ...login, username: e.target.value })} />
          <input type="password" placeholder="Password" value={login.password} onChange={e => setLogin({ ...login, password: e.target.value })} />
          <button className="btn primary big">Log in</button>
          {loginErr && <p className="err">{loginErr}</p>}
        </form>
        <p><a href="/">← All restaurants</a></p>
      </div>
    );
    return <Staff user={user} slug={route.slug} onLogout={logout} />;
  }

  // Home — pick a restaurant (multi-tenant cloud front door)
  return (
    <div className="wrap">
      <header className="app-header">
        <div className="brand"><span className="logo-badge">🍽️</span><b>TableServe</b></div>
        <div className="header-actions"><span className="muted">Multi-restaurant cloud</span></div>
      </header>
      <section className="hero">
        <span className="hero-pill">● LIVE IN YOUR AREA</span>
        <h2>Find the best food around you</h2>
        <p>Har table par website — every table has a QR code. Scan it, see the live menu, order from your phone, play while you wait, split the bill and pay at the table.</p>
      </section>
      <div className="stats-row">
        <div className="stat-card"><span>RESTAURANTS</span><b>{restaurants.length || '—'}</b></div>
        <div className="stat-card"><span>TABLES</span><b>8</b></div>
        <div className="stat-card"><span>AVG WAIT</span><b>15m</b></div>
      </div>
      <h2>Choose a restaurant</h2>
      {!restaurants.length && <p className="muted">Loading restaurants…</p>}
      {restaurants.map(r => (
        <div key={r.slug} className="card">
          <h2>{r.name}</h2>
          <p>Guest demo — the Reel's birthday table: <a href={`/r/${r.slug}/t/T07`}><b>Table 07 → /r/{r.slug}/t/T07</b></a></p>
          <p><a href={`/r/${r.slug}/staff`}><b>Staff login →</b></a> · <a href={`/r/${r.slug}/privacy`}>Privacy notice</a></p>
          <p className="muted">Each restaurant has its own database, menu, orders and logins — nothing is shared between restaurants.</p>
        </div>
      ))}
      <div className="card"><h2>What it does</h2><ul>
        <li>QR menu with spice, sizes, deals, search &amp; filters — no app, no login. Tap a dish to see it in 3D.</li>
        <li>Self-order straight to the kitchen (KDS by Grill / Fry / Bar, timers, &gt;15 min turns red)</li>
        <li>Guest Zone: Wi-Fi password, rewards points, Tic-Tac-Toe vs another table or the house bot</li>
        <li>Call Waiter → live floor map, tap a table for order &amp; bill</li>
        <li>Split bill (equal / by-item / custom), tip, payment recorded only: Cash, Bank Transfer, Card, Google Pay, EasyPaisa, JazzCash</li>
        <li>E-receipt (view / download / print, email if SMTP set) + 1–5 star review</li>
        <li>Roles: Owner, Manager, Cashier, Waiter, Cook — each person has their own login and only sees their own tools</li>
      </ul></div>
      <p className="muted">TableServe v2 — one database per restaurant, GDPR privacy notice on every restaurant. See ARCHITECTURE.md and PRIVACY.md in the repo.</p>
    </div>
  );
}
