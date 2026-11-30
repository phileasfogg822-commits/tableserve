# TableServe v2 — QR Restaurant System (multi-tenant)

From the WebSoln Labs Reel: *"Har table par website"* — every table has a QR code.
Scan it, see the live menu, order from your phone, play while you wait, split the
bill and pay at the table. No app install, no guest login. Currency **PKR (Rs)**.

**v2 is multi-tenant, like Lubric / Madinah Cats / EZClinic: one database per
restaurant.** Each restaurant has its own SQLite file, its own menu, orders,
bills and logins — nothing leaks between restaurants. See
[ARCHITECTURE.md](ARCHITECTURE.md). GDPR: see [PRIVACY.md](PRIVACY.md).

## Restaurants (seeded on first run)

| Restaurant | Slug | Menu | Guest demo |
| --- | --- | --- | --- |
| Spice House | `spice-house` | 26 dishes, 8 tables | `/r/spice-house/t/T07` |
| Lahore Grill | `lahore-grill` | 8 dishes, 4 tables | `/r/lahore-grill/t/T01` |

Old v1 links still work: `/t/T07` and `/api/...` default to Spice House.
A v1 database (`data/tableserve.db`), if present on first v2 boot, is migrated
into Spice House (`admin`→owner, `staff`→waiter, `kitchen`→cook).

## What it does

- **QR menu** (`/r/spice-house/t/T07`): dishes with photo/emoji, description, spice level
  (Mild/Medium/Hot), size options, price, veg/non-veg, deals. Search + category filter.
  The menu stays flat 2D — tap any dish and it opens as an **interactive 3D dish**
  (Three.js, built procedurally with canvas textures: individual rice grains,
  glossy curry with oil sheen, char-grilled cubes with grill stripes, browned
  naan, syrup-gloss desserts, condensation on drinks; irregular displaced
  geometry, real lathe bowls/plates, wooden table + placemat, warm key light
  with ACES tone mapping; drag to rotate, pinch/scroll to zoom, auto-rotates,
  soft steam on hot dishes; falls back to 2D if WebGL is unavailable).
- **MenuLink-style orange theme**: primary orange #f97316 / #ff6a00, white background,
  dark navy text, orange hero card ("Find the best food around you"), pill filter
  chips, stat cards, orange logo + Cart header (no Login on the guest page —
  staff login is direct-URL only, `/r/<slug>/staff`), and a bottom nav
  (Home / Orders / Cart / Profile) on the guest view. Same orange theme on staff views.
- **Self-order**: cart → order goes straight to the kitchen; staff confirm in one tap.
- **KDS**: live orders grouped by station — Grill / Fry / Bar — with elapsed timers.
  Statuses New → Preparing → Ready → Served. Red when waiting > 15 min. Polls every 3s.
- **Guest Zone**: Wi-Fi SSID + password, rewards points (1 point per Rs 100),
  Tic-Tac-Toe vs another table (lobby: create/join by table) or vs the house bot.
- **Call Waiter**: one tap; appears instantly on the staff floor map with a badge + timestamp.
- **Live floor map** (staff): Available (free for a new order) / Occupied (an open order is running) / Bill Requested / Needs Help.
  Tap a table for its current order, bill & history. From a table the manager
  can jump straight to editing its open order.
- **Billing**: generate the bill first (by the customer or the waiter), then
  record the payment — a payment without a generated bill is refused. Split:
  **No split — pay full** (the default, one person pays the whole bill),
  Equal, By item or Custom. **Tip is an exact amount in Rs** — never a %.
  Payment is **recorded only — no gateway, no card capture**:
  Cash, Bank Transfer, Card, Google Pay, EasyPaisa, JazzCash. After payment
  the manager closes the order to free the table — only then does the guest
  page reset for the next customer.
- **Mark table Available (owner + manager only)**: after a payment the
  manager taps the big ✅ **Mark table Available** button — it sits on the
  paid bill card in the Bills tab, next to each still-open paid bill in the
  daily list, on every order row in the Orders tab (open + Paid history),
  and on the floor table detail. It closes the order at ANY stage
  (New/Preparing/Ready/Served/Paid) without walking the pipeline, voids
  any unpaid generated bill, and frees the table — the guest page resets
  to a fresh new-user state the moment it is tapped. **Payment alone never
  resets the guest page.** Cook/waiter/cashier never get this button (the
  cashier's own Close stays Paid → Closed only). A Paid-not-closed order
  still counts as Occupied on the floor until it is marked Available.
- **Guest page — one order only**: the guest sees at most ONE order — the
  latest open or Paid-not-closed order for their table, shown once in a
  single order-status block (order no, status, placed time, waiting time,
  items, subtotal). No history list, no old Paid orders from earlier
  sessions — those never come back, even after a newer order is closed.
- **Manager edits (owner + manager only)**: if a customer needs a change,
  the manager can edit an OPEN order from the Orders tab (or from the floor
  table) — add a dish, remove a line, change quantity/size, edit name/notes.
  Changing items sends a Ready/Served order back to Preparing and voids an
  unpaid generated bill, which must be generated again. An unpaid generated
  bill can be edited (tip in Rs, split, Regenerate, Void). **Paid bills are
  final** — they can never be edited or voided; for changes after payment,
  add a new order for the extras. Every edit is written to the Activity Log.
- **E-receipt**: view / download / print after payment; emailed only if an email is
  entered AND SMTP is configured — payment never fails if email is unavailable.
- **Review**: 1–5 stars + optional comment after payment, shown on the staff dashboard.
  The form has a GDPR consent tick box (submit stays disabled until ticked).
- **Roles — one login per person**: Owner, Manager, Cashier, Waiter, Cook.
  Each role sees only its own tabs, and every endpoint enforces the role
  server-side. Waiters see only their own tables. Activity log (who did what,
  when) for Owner + Manager. Owner manages users + settings + GDPR export/erase.

## Demo logins (changeable, demo only — change before going live)

Spice House (`/r/spice-house/staff`) — Lahore Grill uses the same usernames
and passwords, but they are **separate logins in its own database**:

| User | Password | Role | Sees |
| --- | --- | --- | --- |
| `owner` | `owner123` | Owner | Everything incl. users, settings, GDPR |
| `manager` | `manager123` | Manager | Everything except users + owner settings |
| `waiter1` | `waiter123` | Waiter | Floor / orders / bills — Tables 01–04 only |
| `waiter2` | `waiter123` | Waiter | Floor / orders / bills — Tables 05–08 only |
| `cook` | `cook123` | Cook | KDS only |
| `cashier` | `cashier123` | Cashier | Bills, receipts, daily report |

Platform admin (creates new restaurants): `platform` / `platform123`
(`POST /api/restaurants` with its token). Change this password in production.

## Stack

Node 24 + Express + built-in `node:sqlite` (DatabaseSync, no native modules, no
Postgres). React + Vite frontend, plain CSS, served as static files by the same
Express server. One Docker image, one container, SQLite files in `data/`
(`data/registry.db` + `data/restaurants/<slug>.db`).

## Run locally

```bash
npm install
npm run build
npm start          # http://localhost:8110 (PORT env to change)
```

Or with Docker:

```bash
cp .env.example .env   # edit JWT_SECRET at least
docker compose up --build -d
# http://localhost:8110
```

Seed data is created on first run and is **idempotent** — restarting never
duplicates tables, dishes or users. Menu edits persist in the restaurant's DB file.

## QR test steps (the Reel flow, Spice House)

1. Open http://localhost:8110/r/spice-house/t/T07 (Table 07, the Reel's birthday table).
2. Add **Paneer Tikka** + **Veg Biryani** + **Fresh Lime**, place the order.
3. Cook login (`cook` / `cook123`) → **KDS**: the order shows under
   Grill (Paneer Tikka), Fry (Veg Biryani) and Bar (Fresh Lime) with a timer.
   Mark it **Ready**.
4. From the guest phone tap **Call Waiter** → waiter2's **Floor** map shows
   Table 07 as *Needs Help*. Acknowledge / resolve it.
5. Cashier (`cashier` / `cashier123`) → **Bills**: split **Equal** between
   2 people, add 10% tip, record **Cash**.
6. Receipt shows (print / download). Leave a **5-star review** (tick the consent box).
7. Owner (`owner` / `owner123`) → **Tables** → *Show QR* → **Print QR sheet**.
8. Owner → **Users & Settings** → add a waiter login, check the **Activity Log**.

## GDPR (summary — full text in PRIVACY.md)

- Privacy notice in-app (`/r/<slug>/privacy`) and in `PRIVACY.md`: controller,
  hosting (VPS in Kuala Lumpur, Malaysia), what is collected and why, retention.
- No trackers/analytics, no third-party fonts or requests in the guest flow.
- Guest data minimised: no guest login, no phone number, email only for an
  e-receipt you ask for. Review consent tick box.
- Owner can export a table's data (JSON download) or erase it (names, notes,
  e-receipt emails and reviews deleted/anonymised; bill totals stay for accounting).

## Configuration (`.env`)

See `.env.example`. `PUBLIC_BASE_URL` sets the URL printed on QR codes
(default: the request origin). SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
`SMTP_PASS`, `SMTP_FROM`) is optional — without it, receipts are on-screen only.

## Deploy (VPS)

Repo: `phileasfogg822-commits/tableserve`. VPS `/opt/apps/tableserve`,
host port 8110 (check `docker ps` first — try 8110, then 8120, 8130 if taken).
Live URL after deploy: `http://72.61.115.120:<port>`.
Tailscale tunnel route that works from this VM: SSH to `deploy@172.28.0.1`
(via the 3130 tunnel proxy); the direct tailnet IP `100.67.201.16` was refused.

## What is NOT built yet (planned, see ARCHITECTURE.md)

- **Windows desktop app** (Tauri 2 + local SQLite, offline-first, syncs to this cloud) — plan/scaffold only.
- **Android tablet APK** (native Kotlin/Jetpack Compose, waiter-focused) — plan/scaffold only.

## Table sessions — nobody can order from outside the restaurant

One printed QR per table, forever — what rotates is the table's **session** on the server, not the QR code. A table's session is `closed` | `pending` | `active`:

- **Closed** — nobody is seated. The link only works to browse; the first order is held (see below). The manager closing a table (✅ Mark table Available) ends the session, so a saved link from home stops working.
- **Pending** — a customer scanned and placed a first order, but the waiter has not confirmed they are seated yet. The order is **HELD** (status `Pending`): it never appears on the KDS and the cook never sees it.
- **Active** — the waiter confirmed the seating (or opened the table proactively, or took the order at the table). The held order becomes `New` and goes to the kitchen; further orders in the same session go straight to the kitchen.

Flow: customer scans → places an order → order is held → that table's waiter gets a "Confirm seating" alert (table, dishes, time — confirm the RIGHT table) → waiter taps ✅ Confirm seating → order goes to the kitchen. If nobody is there, the waiter taps ❌ Not seated — the order is cancelled and never reaches the kitchen. No PIN, no GPS/location, no Wi-Fi check. A staff order (waiter/owner/manager taking the order at the table) confirms by itself, because the waiter is standing at the table.

Pipeline: `Pending → New → Preparing → Ready → Served → Paid → Closed`. The one-way rule applies from `New` onward; the manager can still close an order at any stage.
