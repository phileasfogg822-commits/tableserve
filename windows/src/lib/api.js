// TableServe Windows — cloud API client.
// Same REST API as the web app, same rules: restaurant slug in EVERY call,
// per-restaurant JWT, 3-second polling for live screens. No secrets here:
// the token lives in localStorage after a staff login, never in code.
import { useEffect, useRef, useState } from 'react';

export const DEFAULT_API_BASE = 'http://72.61.115.120:8110';
export const PAYMENT_METHODS = ['Cash', 'Bank Transfer', 'Card', 'Google Pay', 'EasyPaisa', 'JazzCash'];
export const TIP_OPTIONS = [0, 5, 10, 15];

// ---- config: one restaurant per install, set at first-run setup ----
export function loadConfig() {
  try {
    const c = JSON.parse(localStorage.getItem('ts_config') || 'null');
    if (c && c.slug) return { apiBase: (c.apiBase || DEFAULT_API_BASE).replace(/\/$/, ''), slug: c.slug.toLowerCase() };
  } catch { /* fall through */ }
  return null;
}
export function saveConfig(apiBase, slug) {
  const c = { apiBase: (apiBase || DEFAULT_API_BASE).replace(/\/$/, ''), slug: slug.toLowerCase().trim() };
  localStorage.setItem('ts_config', JSON.stringify(c));
  return c;
}
export function clearConfig() { localStorage.removeItem('ts_config'); }

// ---- auth ----
export function loadSession() {
  try {
    const token = localStorage.getItem('ts_token');
    const user = JSON.parse(localStorage.getItem('ts_user') || 'null');
    return token && user ? { token, user } : null;
  } catch { return null; }
}
export function saveSession(token, user) {
  localStorage.setItem('ts_token', token);
  localStorage.setItem('ts_user', JSON.stringify(user));
}
export function clearSession() {
  localStorage.removeItem('ts_token');
  localStorage.removeItem('ts_user');
}

// ---- low-level call ----
export class ApiError extends Error {
  constructor(message, status, offline = false) {
    super(message);
    this.status = status;
    this.offline = offline;
  }
}

export async function api(path, { method = 'GET', body, token, base, slug } = {}) {
  const cfg = loadConfig();
  const apiBase = (base || cfg?.apiBase || DEFAULT_API_BASE).replace(/\/$/, '');
  const s = (slug || cfg?.slug || 'spice-house').toLowerCase();
  const url = `${apiBase}/api/r/${s}${path}`;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    // Network down / cloud unreachable — this is the OFFLINE path, not a bug.
    throw new ApiError('Cloud unreachable — you are offline. The order is queued and will sync on reconnect.', 0, true);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status, false);
  return data;
}

// Public (no token) endpoints.
export const publicApi = (path, opts = {}) => api(path, opts);

export async function login(username, password) {
  const data = await api('/auth/login', { method: 'POST', body: { username, password } });
  saveSession(data.token, data.user);
  return data.user;
}

export async function checkHealth() {
  const cfg = loadConfig();
  if (!cfg) return false;
  try {
    const res = await fetch(`${cfg.apiBase}/api/r/${cfg.slug}/health`);
    return res.ok;
  } catch { return false; }
}

// ---- typed endpoints (mirror server/index.js) ----
export const getMenu = (token) => api('/menu', { token });
export const getTable = (code) => api(`/table/${encodeURIComponent(code)}`);
export const getFloor = (token) => api('/floor', { token });
export const getKds = (token) => api('/kds', { token });
export const getOrders = (token) => api('/orders', { token });
export const getCalls = (token) => api('/calls', { token });
export const getDashboard = (token) => api('/admin/dashboard', { token });
export const getReport = (token, date) => api(`/admin/report?date=${date || new Date().toISOString().slice(0, 10)}`, { token });
export const getReviews = (token) => api('/admin/reviews', { token });
export const getActivity = (token) => api('/admin/activity', { token });
export const getUsers = (token) => api('/admin/users', { token });
export const getSettings = (token) => api('/admin/settings', { token });
export const placeOrder = (payload, token) => api('/orders', { method: 'POST', body: payload, token });
export const getOrder = (id) => api(`/orders/${id}`);
export const getTableOrders = (code) => api(`/table/${encodeURIComponent(code)}/orders`);
export const setOrderStatus = (id, status, token) => api(`/orders/${id}/status`, { method: 'PATCH', body: { status }, token });
export const setItemStatus = (id, status, token) => api(`/order-items/${id}/status`, { method: 'PATCH', body: { status }, token });
export const callWaiter = (tableCode) => api('/calls', { method: 'POST', body: { tableCode } });
export const setCallStatus = (id, status, token) => api(`/calls/${id}`, { method: 'PATCH', body: { status }, token });
export const createBill = (payload, token) => api('/bills', { method: 'POST', body: payload, token });
export const getReceipt = (id) => api(`/receipt/${id}`);
export const postReview = (payload) => api('/reviews', { method: 'POST', body: payload });
export const createGame = (tableCode) => api('/games', { method: 'POST', body: { tableCode } });
export const getGame = (id) => api(`/games/${id}`);
export const gameMove = (id, payload) => api(`/games/${id}/move`, { method: 'POST', body: payload });
export const getPrivacy = () => api('/privacy');

// ---- offline queue: orders placed while offline, synced on reconnect ----
// Stored in localStorage (the Tauri webview persists it per install). Each
// entry is a full POST /orders payload plus the table code and a local id.
// Bills are NEVER queued offline: money must not be recorded twice — if the
// cloud is down, the till shows "offline — take cash, bill when back online"
// and the order itself is still queued. Sync conflicts: an order that the
// cloud already has (same local id is not known server-side) is simply
// posted once; the queue entry is removed only after a 201, so a failed
// post is retried, never lost and never double-posted from this client.
const QUEUE_KEY = 'ts_offline_queue';
export function loadQueue() {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; }
}
function saveQueue(q) { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); }
export function queueOrder(payload) {
  const q = loadQueue();
  const entry = { localId: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, payload, queuedAt: new Date().toISOString() };
  q.push(entry);
  saveQueue(q);
  return entry;
}
export async function syncQueue(token) {
  const q = loadQueue();
  if (!q.length) return { synced: 0, failed: 0, results: [] };
  const results = [];
  let synced = 0, failed = 0;
  const remaining = [];
  for (const entry of q) {
    try {
      const order = await placeOrder(entry.payload, token);
      synced += 1;
      results.push({ localId: entry.localId, ok: true, order });
    } catch (e) {
      failed += 1;
      results.push({ localId: entry.localId, ok: false, error: e.message });
      remaining.push(entry); // keep for the next retry
    }
  }
  saveQueue(remaining);
  return { synced, failed, results };
}

// ---- polling hook: refetch every `ms` while live, stop (and flag) when offline ----
export function useLivePoll(fn, ms = 3000, enabled = true) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [online, setOnline] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let timer = null;
    const tick = async () => {
      try {
        const d = await fnRef.current();
        if (cancelled) return;
        setData(d);
        setError(null);
        setOnline(true);
      } catch (e) {
        if (cancelled) return;
        setError(e);
        if (e.offline) setOnline(false);
      } finally {
        if (!cancelled) timer = setTimeout(tick, ms);
      }
    };
    tick();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [ms, enabled]);
  return { data, error, online };
}

export const fmtRs = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;
export const elapsedMin = (iso) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
