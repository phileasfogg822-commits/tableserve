// Bill saving — screenshot (PNG) + downloadable bill file.
// Self-contained: plain Canvas 2D API + string building. NO external
// library, NO network fetch, NO third-party requests (GDPR rule: the app
// loads nothing from outside). Works offline on the customer's phone.
// Pure functions — drawBillToCanvas takes a canvas, billToHtml returns a
// string — so both are unit-testable without a browser.
const ORANGE = '#f97316';
const INK = '#1a1a2e';
const MUTED = '#6b7280';
const GREEN = '#15803d';
const AMBER = '#b45309';

const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK')}`;

function wrapText(ctx, text, maxWidth) {
  const words = String(text || '').split(' ');
  const out = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxWidth && line) { out.push(line); line = w; }
    else line = test;
  }
  if (line) out.push(line);
  return out.length ? out : [''];
}

// Draw the full detailed bill onto a canvas (720px wide, height fits the
// content). Returns the canvas — the caller downloads it as a PNG.
export function drawBillToCanvas(canvas, bill, restaurant, reviewLink) {
  const ctx = canvas.getContext('2d');
  const W = 720, PAD = 48, CW = W - PAD * 2;
  const LINE = 1.45;
  const rows = [];
  const text = (t, size = 28, opts = {}) => rows.push({ kind: 'text', text: t, size, ...opts });
  const pair = (left, right, size = 28, opts = {}) => rows.push({ kind: 'pair', left, right, size, ...opts });
  const gap = (h = 16) => rows.push({ kind: 'gap', h });

  text(restaurant, 46, { bold: true, color: ORANGE });
  text(`Table ${bill.order.table_code}  ·  Order ${bill.order.order_no}`, 28, { bold: true });
  text(new Date(bill.created_at).toLocaleString('en-PK'), 24, { color: MUTED });
  gap(10);
  rows.push({ kind: 'rule' });
  for (const it of bill.order.items) {
    pair(`${it.qty} × ${it.name}${it.size ? ` (${it.size})` : ''}`, rs(it.price * it.qty), 28);
  }
  rows.push({ kind: 'rule' });
  pair('Subtotal', rs(bill.subtotal), 28);
  pair('Tip', rs(bill.tip), 28);
  text(bill.split_type === 'none' ? 'Split: No split — paid in full' : `Split: ${bill.split_type} (${bill.people} ${bill.people === 1 ? 'person' : 'people'})`, 26, { color: MUTED });
  if (bill.split_type !== 'none') for (const s of (bill.split_details || [])) pair(`Person ${s.person}`, rs(s.amount), 26, { color: MUTED });
  gap(10);
  pair('TOTAL', rs(bill.total), 42, { bold: true });
  gap(10);
  if (bill.status === 'paid') text(`✅ Paid by ${bill.payment_method}  ·  Receipt ${bill.receipt_no}`, 28, { bold: true, color: GREEN });
  else text('⏳ Unpaid — waiting for payment', 28, { bold: true, color: AMBER });
  if (reviewLink) {
    gap(18);
    text('How was your meal? Rate us here:', 24, { color: MUTED });
    for (const ln of wrapText(ctx, reviewLink, CW)) text(ln, 24, { color: ORANGE });
  }
  gap(18);
  text('Thank you for dining with us!', 26, { color: MUTED, center: true });

  // Layout pass: wrap lines, measure the total height.
  const laid = [];
  let height = PAD;
  for (const r of rows) {
    if (r.kind === 'gap') { height += r.h; continue; }
    if (r.kind === 'rule') { laid.push({ ...r, h: 26 }); height += 26; continue; }
    if (r.kind === 'pair') {
      const leftLines = wrapText(ctx, r.left, CW - 190);
      const h = leftLines.length * r.size * LINE + 8;
      laid.push({ ...r, leftLines, h });
      height += h;
    } else {
      const lines = wrapText(ctx, r.text, CW);
      const h = lines.length * r.size * LINE + 6;
      laid.push({ ...r, lines, h });
      height += h;
    }
  }
  height += PAD;

  // Setting width/height resets the context — size first, then draw.
  canvas.width = W;
  canvas.height = Math.ceil(height);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, canvas.height);
  ctx.textBaseline = 'top';
  let y = PAD;
  for (const r of laid) {
    if (r.kind === 'rule') {
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(PAD, y + 10, CW, 2);
      y += 26;
      continue;
    }
    ctx.font = `${r.bold ? '700 ' : ''}${r.size}px system-ui, sans-serif`;
    ctx.fillStyle = r.color || INK;
    if (r.kind === 'pair') {
      r.leftLines.forEach((ln, i) => ctx.fillText(ln, PAD, y + i * r.size * LINE));
      ctx.textAlign = 'right';
      ctx.fillText(r.right, W - PAD, y);
      ctx.textAlign = 'left';
      y += r.h;
    } else {
      r.lines.forEach((ln, i) => {
        const x = r.center ? W / 2 - ctx.measureText(ln).width / 2 : PAD;
        ctx.fillText(ln, x, y + i * r.size * LINE);
      });
      y += r.h;
    }
  }
  return canvas;
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The full detailed bill as a standalone printable HTML file — opens in
// any browser, prints cleanly, keeps every line of the bill.
export function billToHtml(bill, restaurant, reviewLink) {
  const itemRows = bill.order.items.map((it) => `<tr><td>${esc(it.name)}${it.size ? ` (${esc(it.size)})` : ''}</td><td>${it.qty}</td><td>${rs(it.price)}</td><td>${rs(it.price * it.qty)}</td></tr>`).join('');
  const splitRows = bill.split_type === 'none' ? '' : (bill.split_details || []).map((s) => `<tr><td>Person ${s.person}</td><td></td><td></td><td>${rs(s.amount)}</td></tr>`).join('');
  const status = bill.status === 'paid'
    ? `<p class="paid">✅ Paid by ${esc(bill.payment_method)} · Receipt <b>${esc(bill.receipt_no)}</b></p>`
    : '<p class="unpaid">⏳ Unpaid — waiting for payment. Pay online in the app, or cash to your waiter.</p>';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Bill ${esc(bill.order.order_no)} — ${esc(restaurant)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:640px;margin:24px auto;padding:0 16px;color:#1a1a2e}h1{color:#f97316;margin:0}h2{margin:4px 0 0}.muted{color:#6b7280}table{width:100%;border-collapse:collapse;margin:16px 0}th,td{padding:6px 4px;border-bottom:1px solid #eee;text-align:left}th{font-size:12px;letter-spacing:.08em;color:#6b7280}td:nth-child(n+2){text-align:right;white-space:nowrap}.total{font-size:24px;font-weight:800;border-top:2px solid #1a1a2e;padding-top:8px}.paid{color:#15803d;font-weight:700}.unpaid{color:#b45309;font-weight:700}@media print{body{margin:0}}</style>
</head><body>
<h1>${esc(restaurant)}</h1>
<h2>Table ${esc(bill.order.table_code)} · Order ${esc(bill.order.order_no)}</h2>
<p class="muted">${esc(new Date(bill.created_at).toLocaleString('en-PK'))}</p>
<table><thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Total</th></tr></thead><tbody>${itemRows}</tbody></table>
<p>Subtotal: ${rs(bill.subtotal)}<br>Tip: ${rs(bill.tip)}<br>Split: ${bill.split_type === 'none' ? 'No split — paid in full' : `${esc(bill.split_type)} (${bill.people} ${bill.people === 1 ? 'person' : 'people'})`}</p>
<table><tbody>${splitRows}</tbody></table>
<p class="total">TOTAL: ${rs(bill.total)}</p>
${status}
${reviewLink ? `<p>How was your meal? Rate us here: <a href="${esc(reviewLink)}">${esc(reviewLink)}</a></p>` : ''}
<p class="muted">Thank you for dining with us!</p>
</body></html>`;
}
