export const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;
export async function api(path, opts = {}) {
  const token = localStorage.getItem('ts_token');
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(path, { ...opts, headers });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
  return data;
}
