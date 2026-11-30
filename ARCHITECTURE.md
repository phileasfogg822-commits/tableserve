# TableServe v2 — Architecture

## The one rule: one database per restaurant

TableServe follows the same pattern as Umar's other VPS apps (Lubric,
Madinah Cats, EZClinic): **separate database for each client**.

```
data/
  registry.db                  # central registry — ONLY slug, name, status, created_at
  restaurants/
    spice-house.db             # Spice House: users, menu, tables, orders, bills, …
    lahore-grill.db            # Lahore Grill: its own everything
    <new-restaurant>.db        # created by the platform admin, seeded on creation
```

- The registry never holds menu, order, user or billing data. It only knows
  that a restaurant exists and what it is called.
- Every API call is scoped by restaurant slug: `/api/r/:slug/...` for staff
  and `/r/:slug/t/:code` for guests. The server opens that restaurant's file
  and **only** that file for the request. A token issued for one restaurant is
  rejected at another (the JWT carries the slug; the middleware compares it
  with the URL slug).
- Old v1 links keep working: `/api/...` and `/t/:code` default to Spice
  House, so printed QR codes from v1 still open the right menu.
- A v1 single database (`data/tableserve.db`), if present on first v2 boot,
  is copied to `data/restaurants/spice-house.db` and its roles are mapped
  (`admin`→owner, `staff`→waiter, `kitchen`→cook). Verified with a rebuilt
  v1 database: dishes, tables and passwords survive the move.
- Seeding is idempotent: restarting never duplicates dishes, tables or users.
  A restaurant whose DB file is missing but is registered gets re-seeded.

## Roles — one login per person

| Role | Sees / can do | Cannot do |
| --- | --- | --- |
| **Owner** | Everything: floor, KDS, orders, menu, tables, bills, reviews, reports, **users**, **settings**, activity log, GDPR export/erase | — |
| **Manager** | Everything except users and owner settings: floor, KDS, orders, menu, tables, bills, reviews, reports, activity log | Create/delete logins, change settings, GDPR erase |
| **Cashier** | Bills, receipts, daily report, orders list (read) | KDS, menu, users, activity log |
| **Waiter** | Floor, orders and bills **for their own tables only** (tables carry `assigned_waiter`), call-waiter | KDS, menu, users, reports, other waiters' tables |
| **Cook** | KDS only (stations Grill / Fry / Bar, item + order status) | Bills, reports, floor, menu, users |

Enforcement is **server-side on every endpoint** (`auth([...])` + slug
check + waiter table scoping), not just by hiding tabs in the UI. The UI
also only shows each role its own tabs, so a waiter never even sees a
Users button — but the 403 comes from the server if they try anyway.

Waiter scoping: `tables.assigned_waiter` holds a waiter's username.
A waiter with assigned tables sees only those tables on the floor, in
orders, in calls and in bills. A waiter with no assignment sees all
tables (fallback for small restaurants).

**Activity log** (per restaurant, `activity_log` table): login, order/item
status changes, bills paid, dishes/tables added or edited, users created /
edited / deleted, settings changes, GDPR export/erase. Visible to
Owner + Manager on the staff **Activity Log** tab.

**Platform admin** (registry-level, not a restaurant user): login
`platform` can create new restaurants (`POST /api/restaurants`). Each new
restaurant gets its own seeded DB (full demo menu + owner/manager/waiter/
cook/cashier logins). This is the SuperAdmin pattern from EZClinic.

## The three builds

Umar's plan is one product, three ways to run it. **Only the Cloud build
is built in this task.** The other two are planned + scaffolded here, not
built — they share the same API, so no backend rewrite is needed later.

### 1. Cloud (this code) — DONE
- Node 24 + Express + `node:sqlite`, React + Vite, one Docker container,
  port 8110. VPS `/opt/apps/tableserve`, data volume `./data`.
- This is the source of truth. Restaurants are created here, data lives here.

### 2. Windows desktop app — LIVE-FIRST, PLAN ONLY (next, Umar 2026-11-30)
- **NOT an offline-only app.** A non-live app would be too simple. The
  desktop app is **live and connected** to the cloud at all times when
  online: customers, waiters, kitchen and cashier all see the same live
  orders, floor and bills instantly (same REST API + 3s polling / SSE,
  same JWT, restaurant slug in every call). Offline is only a fallback:
  if the internet drops it keeps taking orders locally and syncs them
  back when it returns, with a clear LIVE / OFFLINE badge.
- **Tauri 2 + the same React frontend**, single restaurant per install
  (like Lubric Windows). First run = owner setup, no seeded credentials.
- **Two modes in one app — the KFC / McDonald's capability, plus more:**
  - **Till / POS mode** (cashier at the counter): big touch categories,
    quick-add dishes, 3D dish view on tap, modifiers (spice/size),
    hold / recall orders, split bill, tip, pay (Cash / Card / Bank /
    Google Pay / EasyPaisa / JazzCash, recorded), print receipt.
  - **Self-service Kiosk mode** (customer orders at the screen, like
    McDonald's): no login, big pictures, 3D dish on tap, eat-in /
    takeaway, pay at till or at the kiosk, order number + live status
    screen, loyalty / rewards points.
  - **Manager / live dashboard mode:** live floor map, call-waiter
    alerts, KDS, live sales, who is logged in (which waiters are on
    shift), activity log — all updating live.
- **More interactive / advanced than a till:** live chat-style
  call-waiter, Guest Zone (Wi-Fi, rewards, Tic-Tac-Toe) on the kiosk,
  dish recommendations / deals, live order tracking for the customer,
  waiter assignment per table, table timers.
- Scaffolding to do then: `src-tauri/` (Tauri 2, Node sidecar or Rust
  sqlite), live-connection indicator + reconnect, sync queue table in
  the local DB (pending orders/bills with retry), "Sync now" status,
  installer via Tauri bundler.
- Deliberately NOT built here: the cloud deploy is landing first, and
  the desktop build then builds against that live API. Needs the
  sync-conflict rules decided first (e.g. an order paid offline while
  the same table is billed in the cloud).

### 3. Android tablet APK (waiters) — PLAN ONLY (next)
- **Native Kotlin + Jetpack Compose** (the Lubric-App pattern — no web
  wrapper), waiter-focused: big touch targets, floor map, call-waiter
  alerts, take-order + bill for **my tables only**, works on cheap tablets.
- Same REST API + same per-waiter JWT. Offline queue for orders placed
  without Wi-Fi, syncing when back online.
- Scaffolding to do then: `android/` module (Compose, Retrofit/OkHttp,
  Room for the offline queue), login screen (restaurant slug + username +
  password), floor screen, order screen, KDS-read screen for waiters.
- Deliberately NOT built here: needs the waiter UX decisions first (which
  screens a waiter actually carries on a tablet vs the full staff web UI).

## GDPR

See [PRIVACY.md](PRIVACY.md). In short, following the Madinah Cats
pattern: privacy notice in-app and in the repo, no trackers/analytics,
no third-party fonts or requests in the guest flow (system fonts only,
Three.js bundled locally), guest data minimised (no guest login, no phone
number, email only for an e-receipt you ask for), owner-run export +
erasure per table/order, consent checkbox on reviews, 24-month retention
for orders/bills.

## Stack recap

Node 24, Express, `node:sqlite` (DatabaseSync, no native modules),
React + Vite + plain CSS, Three.js (bundled, lazy-loaded) for the 3D dish
view, JWT + bcryptjs, nodemailer (SMTP optional). No Postgres, no paid
services, no external requests at runtime.
