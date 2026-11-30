# TableServe — QR Restaurant System (from the WebSoln Labs Reel)

Owner: Umar Jamal. Repo: `phileasfogg822-commits/tableserve` (private if possible, public only if creation forces it).
VPS: 72.61.115.120, /opt/apps/tableserve, Docker, host port TBD free (try 8110, then 8120, 8130 — check `docker ps` on VPS first; do NOT clash with existing apps).
Live URL after deploy: http://72.61.115.120:<port> (sslip.io https later if nginx allows; do not invent a domain).

## What the Reel showed (must all work)
1. "Har table par website" — every table has a QR code. Scanning opens that table's live menu in the phone browser, no app install, no login.
2. QR menu: dish name, photo/emoji, description, spice level (Mild/Medium/Hot), size options (Regular/Large etc where applicable), price, veg/non-veg, deals/offers. Search + category filter.
3. Self-order: guest adds items to a cart, places the order. Order goes straight to the kitchen. Staff can confirm it with one tap.
4. Kitchen Display System (KDS): live orders grouped by station — Grill, Fry, Bar — with elapsed timers, item quantities, table number, special notes. Statuses: New → Preparing → Ready → Served. Colour ages red when waiting too long (>15 min).
5. Guest Zone (while waiting): Wi-Fi password shown, rewards points earned per order, Tic-Tac-Toe — play against another table (simple lobby: create/join a game by table) or vs the house bot if no opponent in 10s.
6. Call Waiter: one tap from the guest phone. Request appears instantly on the staff live floor map, with table highlighted + sound-free badge + timestamp. Staff can acknowledge / resolve it.
7. Live floor map (staff): grid of tables with status — Free / Seated / Ordered / Food Ready / Bill Requested / Needs Help (call waiter). Tap a table to see its current order, bill, and history.
8. One open order per table: a second order at a table with an open order (anything except Paid/Cancelled/Closed) is ADDED to that existing order — same order_no, same dish+size increments qty, subtotal recalculated; a Ready/Served order goes back to Preparing so the kitchen sees the new items. Staff Orders list and KDS therefore show at most 1 open order per table.
9. Billing — two steps, in this order: (a) "Generate bill" creates a REAL bill record with status 'generated' (unpaid): items, subtotal, tip, total, split. No money taken, no receipt yet, order stays open. Owner/manager CAN generate (tip 0, equal split, 1 person); cashier/waiter/guest can too. (b) "Record payment" = the customer HAS paid — REQUIRES a generated bill first (POST /bills with no generated bill returns 400 "Generate the bill first"). It marks that bill 'paid', records the payment method, issues receipt_no, marks the order Paid, awards points. Owner/manager see ONLY Generate bill (no Split / People / Tip % / Method controls, no Record payment button; POST /bills with an owner/manager token is 403 server-side). Cashier/waiter record payments; guest Bill & Pay is two-step: Generate bill button first, Pay enabled only after a bill is generated. Payment covers both paths: pay online through the app (Bank Transfer / Card / Google Pay / EasyPaisa / JazzCash, recorded only, no gateway, no card capture) OR pay cash to the waiter (Cash, recorded by waiter/cashier). Adding items to an order voids its unpaid generated bill — it must be generated again from the new total.
10. Notifications — in-app live alerts only (no SMS/email/push; staff screens poll every 3s, guest table page polls every 5s), stored in a notifications table (audience waiter/manager/customer, kind, message, bill/order refs, read flag). Bill GENERATED → waiter (of that table) + customer ("Your bill is ready — pay online in the app or cash to your waiter."). Bill PAID → manager + waiter + customer ("Bill paid — receipt RC-…, Rs …, method …" / customer: "Payment received — receipt RC-…").
10. Billing: bill per table, split automatically — Equal split, By item (assign items to people), Custom amounts. Tip (0/5/10/15% or custom). Payment at the table, recorded only (NO real payment gateway, NO card capture): Cash, Bank Transfer, Card (recorded), Google Pay, EasyPaisa, JazzCash (PK improvisation — keep Google Pay too, as in the Reel).
9. E-receipt: after payment, generate a receipt (order no, items, split, tip, total, payment method, date/time, restaurant name). Email it if an email is entered AND SMTP is configured; otherwise show/download/print the receipt in-browser. Never fail the payment if email is unavailable.
10. Review: one-tap review prompt after payment — 1–5 stars + optional comment, stored and shown on the staff dashboard.
11. Staff/admin: login, menu management (add/edit/hide dishes, categories, prices, spice, sizes, deals), table management (add tables, set seats, QR code per table — printable QR page), floor layout positions, orders list, bills, rewards, reviews, simple daily sales report.
12. Order status pipeline (one-way only): New → Preparing → Ready → Served → Paid → Closed. Server enforces only the next forward step in PATCH /orders/:id/status (same-status, backwards or skipped steps are 400; Cancelled only from New/Preparing). Paid is set ONLY by the payment flow (from Served, with a generated bill); Closed only from Paid (owner/manager/cashier). A Closed order leaves all active lists (KDS, Orders active view, floor open orders) but stays in the daily report / bill history — never deleted. Staff screens show only the ONE next action button per order; the guest page shows no actions for a status already passed. One open order per table (item 8) is the same rule restated: a table never has a queue.

## Improvisations (allowed, keep them small and honest)
- Currency PKR (Rs) — Reel was INR/Hindi, Umar is in Pakistan. Keep the Reel's dishes (Paneer Tikka, Veg Biryani, Fresh Lime) plus Pakistani dishes (Chicken Karahi, Seekh Kebab, Biryani, Lassi, etc).
- Demo data seeded on first run: 8 tables (incl. Table 07, the Reel's birthday table), ~24 dishes across Starters / BBQ & Grill / Main / Breads / Drinks / Desserts, deals (e.g. Family Deal), Wi-Fi password, rewards rule (1 point per Rs 100).
- Roles: admin (everything), staff/waiter (orders, floor, KDS, bills), kitchen (KDS only). Demo logins, changeable, documented in README — NO seeded real passwords beyond demo.
- Live updates: polling every 3s (KDS, floor, guest order status) — no websockets needed. Must work on a phone browser.
- Language: English UI (Reel was Hindi voiceover; UI in English, dish names as in Reel).

## Stack (keep it deployable, no native builds)
- Backend: Node 24 + Express, built-in `node:sqlite` (DatabaseSync), single `data/tableserve.db` file. No Postgres, no native modules, no paid services.
- Frontend: React + Vite, plain CSS (no Tailwind build step), served as static build by the same Express server. One Docker image, one container, `PORT` env (default 8110).
- QR codes: generate in-browser/client with a tiny vendored QR helper or `qrcode` npm package (pure JS, no native). Printable QR sheet at /staff/tables (print view).
- Auth: simple JWT (jsonwebtoken) + bcryptjs, sessions in DB. Demo accounts seeded.
- Email: nodemailer, SMTP optional via env; receipt always viewable/downloadable regardless.
- Docker: `Dockerfile` (node:24-alpine, npm ci, vite build, node server), `docker-compose.yml`, `.env.example`, `README.md` with run + demo logins + QR test steps. `.gitignore` must exclude `data/*.db`, `.env`, `node_modules`, `dist`.
- No secrets in the repo. No real payment credentials anywhere.

## Acceptance (prove before calling it done)
- `npm install && npm run build && npm start` works locally; `docker build` succeeds.
- Guest flow end-to-end via API + browser check: scan/open /t/T07 → add Paneer Tikka + Veg Biryani + Fresh Lime → place order → KDS shows it under Grill/Fry/Bar with timer → mark Ready → call waiter shows on floor map → bill splits equally, tip added, pay Cash → receipt shows → review 5 stars.
- Staff login works; menu edit persists after restart (SQLite file).
- Seed is idempotent (restart does not duplicate tables/dishes).

## v2 — multi-tenant, roles, GDPR (2026-11-30, Umar)

Same pattern as Lubric / Madinah Cats / EZClinic: **one database per
restaurant/client** (`data/restaurants/<slug>.db`), tiny central registry
(`data/registry.db`: slug/name/status only). All APIs scoped by slug
(`/r/:slug/...`, `/t/:slug/:tableCode` for guests); legacy `/t/:code` and
`/api/...` default to Spice House. Two restaurants seeded: Spice House
(26 dishes, 8 tables) and Lahore Grill (8 dishes, 4 tables).

Roles with **individual logins per person**: Owner, Manager, Cashier,
Waiter (own tables only, via `tables.assigned_waiter`), Cook (KDS only).
Role-based tabs in the UI **and** server-side enforcement on every
endpoint; tokens are bound to their restaurant. Activity log (Lubric
pattern) for Owner/Manager. Platform admin (`platform`) creates restaurants.

GDPR (Madinah Cats pattern): privacy notice in-app + PRIVACY.md, hosting
named (VPS, Kuala Lumpur, Malaysia), no trackers/analytics, no third-party
fonts/requests in the guest flow, guest data minimised (no login, no phone,
email only for e-receipt), owner export + erasure per table/order, consent
tick box on reviews, 24-month retention for orders/bills.

Three builds: **Cloud = this code (done)**; Windows desktop (Tauri 2,
local SQLite, offline-first, syncs to cloud) and Android tablet APK
(native Kotlin/Compose, waiter-focused) are **plan/scaffold only** — see
ARCHITECTURE.md. Keep PKR, 3D dish view, orange MenuLink theme, all v1
features, idempotent seed.

## Service flow (v2.1 — full table journey)
1. **Order:** customer scans the table QR and orders, or the waiter takes the
   order at the table (floor → table → Take order). One open order per table:
   a second order merges into it. The moment an order is placed, the kitchen
   (cook) and the waiter are NOTIFIED in-app — KDS alone is not a notification.
2. **Kitchen:** cook taps Preparing, works, taps Ready. Customer AND waiter
   see the Ready status; the waiter gets a notification.
3. **Serve:** waiter serves and marks Served. If Ready → Served does not
   happen within 5 minutes, the waiter is notified AGAIN (one reminder per
   5-minute window, repeating while still Ready; KDS/floor show a red
   "Ready X min — serve now" badge). Statuses are one-way only:
   New → Preparing → Ready → Served → Paid → Closed.
4. **Reviews:** can be given at ANY time — no order or paid bill needed — via
   the live link on the customer's phone (`/r/<slug>/t/<code>#review`), and
   the review link is in the emailed / WhatsApp bill copy too. Previous
   reviews for a table are shown on the guest page and in the staff table
   detail (stars + comment + date, no personal data).
5. **Bill:** the waiter generates it, or the customer generates it, split
   either item-wise or equally divided by the number of SEATS at the table.
   The waiter gets a notification when a bill is generated.
6. **Payment + close:** the MANAGER (or cashier/waiter) records the payment
   and tip when he receives the amount — online in the app or cash to the
   waiter. No payment without a generated bill. After payment the order is
   Closed and the table is Available again for a new order.
7. **Bill copies:** after payment the receipt offers Email (server SMTP if
   set up, otherwise a mailto link), WhatsApp (wa.me share link with receipt
   + review link — no WhatsApp Business API, no SMS gateway; the share link
   is what the customer/staff taps), and Print (physical copy). The screen
   after payment shows the review/rating prompt.
8. **Extras:** marking a dish unavailable notifies the waiter and the
   customers of tables whose open order contains it (and broadcasts to all
   waiters); floor status is Occupied while an open order exists, Available
   after Close.
