export const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;
export async function api(path, opts = {}) {
  // noAuth: the GUEST flow must never send a staff token — a browser where
  // staff is logged in would otherwise bypass the seating hold.
  const { noAuth, ...fetchOpts } = opts;
  const token = noAuth ? null : localStorage.getItem('ts_token');
  const headers = { 'Content-Type': 'application/json', ...(fetchOpts.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(path, { ...fetchOpts, headers });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
  return data;
}
