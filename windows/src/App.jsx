// TableServe Windows — app shell.
// One restaurant per install. First run = owner setup (cloud URL + slug,
// verified with the owner's own login — NO seeded credentials in this app).
// Modes: Till / POS, Self-service Kiosk, Live Dashboard. LIVE-FIRST: the
// header badge shows LIVE while the cloud answers, OFFLINE while it does
// not, and any orders taken offline queue locally and sync on reconnect.
import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_API_BASE, checkHealth, clearConfig, clearSession, getSettings,
  loadConfig, loadQueue, loadSession, login, saveConfig, syncQueue,
} from './lib/api.js';
import Till from './components/Till.jsx';
import Kiosk from './components/Kiosk.jsx';
import Dashboard from './components/Dashboard.jsx';

const MODES = [
  { id: 'till', label: '🧾 Till / POS', roles: ['owner', 'manager', 'cashier', 'waiter'] },
  { id: 'kiosk', label: '🖥️ Self-service Kiosk', roles: null }, // no login needed
  { id: 'dashboard', label: '📊 Live Dashboard', roles: ['owner', 'manager', 'cashier', 'waiter', 'cook'] },
];

export default function App() {
  const [config, setConfig] = useState(() => loadConfig());
  const [session, setSession] = useState(() => loadSession());
  const [mode, setMode] = useState('till');
  const [online, setOnline] = useState(true);
  const [restaurantName, setRestaurantName] = useState('');
  const [queuedCount, setQueuedCount] = useState(() => loadQueue().length);
  const [syncMsg, setSyncMsg] = useState('');
  const [showSetup, setShowSetup] = useState(false);

  const refreshOnline = useCallback(async () => {
    const ok = await checkHealth();
    setOnline(ok);
    setQueuedCount(loadQueue().length);
    if (ok && loadQueue().length && session?.token) {
      const r = await syncQueue(session.token);
      setQueuedCount(loadQueue().length);
      if (r.synced) setSyncMsg(`🔄 Back online — synced ${r.synced} queued order(s).`);
    }
    return ok;
  }, [session]);

  useEffect(() => {
    if (!config) return;
    refreshOnline();
    const t = setInterval(refreshOnline, 5000);
    return () => clearInterval(t);
  }, [config, refreshOnline]);

  useEffect(() => {
    if (!config || !session?.token) return;
    getSettings(session.token).then((s) => setRestaurantName(s.restaurant_name)).catch(() => setRestaurantName(config.slug));
  }, [config, session]);

  // ---- first-run setup ----
  if (!config || showSetup) {
    return <Setup initial={config} onDone={(c) => { setConfig(c); setShowSetup(false); }} onCancel={config ? () => setShowSetup(false) : null} />;
  }

  const visibleModes = MODES.filter((m) => !m.roles || (session && m.roles.includes(session.user.role)));
  const activeMode = visibleModes.some((m) => m.id === mode) ? mode : (session ? 'till' : 'kiosk');

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo">🍽️</span>
          <div>
            <strong>TableServe</strong>
            <span className="muted">{restaurantName || config.slug} • {config.apiBase}</span>
          </div>
        </div>
        <div className="top-right">
          <span className={`live-badge ${online ? 'live' : 'offline'}`}>{online ? '● LIVE' : '○ OFFLINE'}</span>
          {queuedCount > 0 && <span className="queue-badge">⏳ {queuedCount} queued — will sync</span>}
          <div className="chips">
            {visibleModes.map((m) => (
              <button key={m.id} type="button" className={activeMode === m.id ? 'chip active' : 'chip'} onClick={() => setMode(m.id)}>{m.label}</button>
            ))}
          </div>
          {session ? (
            <span className="user-chip">{session.user.name || session.user.username} ({session.user.role}) <button type="button" className="link-btn" onClick={() => { clearSession(); setSession(null); }}>Log out</button></span>
          ) : (
            <span className="user-chip">Kiosk — no login <button type="button" className="link-btn" onClick={() => setMode('till')}>Staff login →</button></span>
          )}
          <button type="button" className="link-btn" onClick={() => setShowSetup(true)}>⚙️ Setup</button>
        </div>
      </header>

      {syncMsg && <p className="ok banner">{syncMsg} <button type="button" className="link-btn" onClick={() => setSyncMsg('')}>dismiss</button></p>}
      {!online && <p className="err banner">📴 OFFLINE — live data is paused. Orders taken now are queued on this PC and sync automatically when the cloud is back. Billing needs the connection.</p>}

      <main>
        {activeMode === 'kiosk' && <Kiosk online={online} restaurantName={restaurantName} />}
        {activeMode === 'till' && (session ? (
          <Till session={session} online={online} onSync={refreshOnline} restaurantName={restaurantName} />
        ) : (
          <Login onLogin={(u) => setSession(u)} apiBase={config.apiBase} slug={config.slug} />
        ))}
        {activeMode === 'dashboard' && (session ? (
          <Dashboard session={session} />
        ) : (
          <Login onLogin={(u) => setSession(u)} apiBase={config.apiBase} slug={config.slug} />
        ))}
      </main>

      <footer className="foot">
        <span>TableServe Windows • {restaurantName || config.slug} • {online ? 'Live — connected to the cloud' : 'Offline fallback — queue & sync'} • PKR (Rs) • Payments are recorded only, no card details are taken.</span>
      </footer>
    </div>
  );
}

function Setup({ initial, onDone, onCancel }) {
  const [apiBase, setApiBase] = useState(initial?.apiBase || DEFAULT_API_BASE);
  const [slug, setSlug] = useState(initial?.slug || 'spice-house');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    const s = slug.toLowerCase().trim();
    const base = apiBase.replace(/\/$/, '');
    try {
      // Verify the cloud + slug answer, then verify the OWNER's own login.
      // No seeded credentials: the owner signs in with the login the cloud
      // already has for this restaurant (created on the cloud / by the owner).
      const res = await fetch(`${base}/api/r/${s}/health`);
      if (!res.ok) throw new Error(`Cloud did not answer for restaurant "${s}" — check the URL and slug.`);
      const cfg = saveConfig(base, s);
      clearSession();
      await login(username, password); // throws on bad login; also proves the slug binds the token
      onDone(cfg);
    } catch (e2) {
      setErr(e2.message || 'Setup failed — check the cloud URL, slug and owner login.');
    } finally { setBusy(false); }
  };

  return (
    <div className="setup">
      <div className="setup-card">
        <h1>🍽️ TableServe — first-run setup</h1>
        <p>One restaurant per install. This app talks live to your TableServe cloud — set it up once, then the till, kiosk and dashboard all share the same live orders, floor and bills.</p>
        <p className="muted">No logins are built into this app. Sign in with the <strong>owner login for this restaurant</strong> (the one from your cloud restaurant). Staff logins are created by the owner on the cloud.</p>
        <form onSubmit={submit}>
          <label className="field">Cloud URL
            <input value={apiBase} onChange={(e) => setApiBase(e.target.value)} placeholder={DEFAULT_API_BASE} />
          </label>
          <label className="field">Restaurant slug
            <input value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} placeholder="spice-house" />
            <span className="muted small">The slug in every cloud call, e.g. spice-house or lahore-grill.</span>
          </label>
          <label className="field">Owner username
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" placeholder="owner" />
          </label>
          <label className="field">Owner password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="••••••••" />
          </label>
          {err && <p className="err">{err}</p>}
          <button type="submit" className="btn-primary big" disabled={busy}>{busy ? 'Checking cloud…' : 'Connect this restaurant →'}</button>
          {onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>}
        </form>
        <p className="muted small">Default cloud: {DEFAULT_API_BASE}. If the cloud is unreachable right now you cannot finish setup — the till needs the live menu and tables. (Offline order-taking works only after setup, as a fallback.)</p>
      </div>
    </div>
  );
}

function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      await login(username, password);
      onLogin(loadSession());
    } catch (e2) { setErr(e2.message || 'Login failed'); } finally { setBusy(false); }
  };

  return (
    <div className="login-wrap">
      <div className="login-card">
        <h2>👋 Staff login</h2>
        <p className="muted">Owner, manager, waiter, cook or cashier — each person has their own login. Your role decides which screens you see.</p>
        <form onSubmit={submit}>
          <label className="field">Username <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" /></label>
          <label className="field">Password <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
          {err && <p className="err">{err}</p>}
          <button type="submit" className="btn-primary big" disabled={busy}>{busy ? 'Signing in…' : 'Sign in →'}</button>
        </form>
        <p className="muted small">No login? Ask the owner to create one for you on the cloud (Users &amp; Settings). The kiosk needs no login — customers order straight from the screen.</p>
      </div>
    </div>
  );
}
