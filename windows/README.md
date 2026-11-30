# TableServe Windows — Till, Kiosk & Live Dashboard

Tauri 2 + React desktop app for **one restaurant**. Live-first: when online it
talks to the TableServe cloud (same REST API as the web app, same JWT, slug in
every call, 3-second polling) so customers, waiters, kitchen and cashier all
see the same live orders, floor and bills instantly. Offline is **only a
fallback**: orders taken while offline queue on the PC and sync back on
reconnect, with a clear **● LIVE / ○ OFFLINE** badge. This is not an
offline-only app.

Three modes in one app:

| Mode | Who | What |
| --- | --- | --- |
| 🧾 **Till / POS** | Cashier / waiter / manager / owner (login) | Big touch categories, quick-add dishes, dish detail on tap (drag-to-rotate 3D-style view), spice/size modifiers, hold / recall orders, split bill (Equal / By item / Custom), tip, pay — **recorded only, no gateway, no card capture** (Cash / Card / Bank Transfer / Google Pay / EasyPaisa / JazzCash), print receipt |
| 🖥️ **Self-service Kiosk** | Customer, **no login** | Big pictures, eat-in / takeaway, pay at till or at kiosk (recorded only), order number + live status screen, rewards points, Guest Zone (Wi-Fi + Tic-Tac-Toe) while waiting |
| 📊 **Live Dashboard** | Owner / manager / cashier / waiter / cook | Live floor map, call-waiter alerts, KDS (Grill / Fry / Bar with >15-min ageing), live sales, who is on shift (from today's logins), activity log |

Theme: MenuLink orange (`#f97316` / `#ff6a00`), white background, dark navy
text, rounded 20px cards. Currency **PKR (Rs)**.

## Cloud it talks to

Default: `http://72.61.115.120:8110` (the live TableServe cloud). Change it at
first-run setup. Every call is scoped by restaurant slug
(`/api/r/:slug/…`); the JWT is bound to that restaurant. Endpoints used —
all from `../tableserve/server/index.js`:

- Public: `GET /health`, `GET /menu`, `GET /table/:code`, `POST /orders`,
  `GET /orders/:id`, `GET /table/:code/orders`, `POST /calls`, `POST /reviews`
- Staff (JWT): `POST /auth/login`, `GET /floor`, `GET /kds`,
  `PATCH /orders/:id/status`, `PATCH /order-items/:id/status`,
  `GET /calls`, `PATCH /calls/:id`, `GET /orders`,
  `POST /bills`, `GET /receipt/:id`,
  `GET /admin/dashboard`, `GET /admin/report`, `GET /admin/reviews`,
  `GET /admin/activity`, `GET /admin/settings`

## Run (development)

```bash
npm install
npm run dev        # Vite on http://localhost:1420
npm run tauri:dev  # Tauri window (needs Rust — see below)
```

## Build the Windows installer

Needs a Windows machine (or Windows CI) with **Rust stable + Node 20+**:

```bash
npm install
npm run tauri:build
# → src-tauri/target/release/bundle/nsis/TableServe_1.0.0_x64-setup.exe
#   and src-tauri/target/release/bundle/msi/TableServe_1.0.0_x64_en-US.msi
```

## First run (on the restaurant PC)

1. Install and open TableServe.
2. **Setup screen**: cloud URL (default `http://72.61.115.120:8110`) +
   restaurant slug (e.g. `spice-house`) + the **owner's login for that
   restaurant**. The app verifies the cloud answers for that slug and that
   the owner login works. **No logins are built into this app** — no seeded
   credentials; staff logins are created by the owner on the cloud
   (Users & Settings), exactly as in the web app.
3. Pick a mode from the top bar. Staff modes ask for a login; the kiosk
   needs none.

### Demo logins (cloud demo restaurants only — change before going live)

Same usernames/passwords on Spice House (`spice-house`) and Lahore Grill
(`lahore-grill`); they are separate logins per restaurant:

| User | Password | Role |
| --- | --- | --- |
| `owner` | `owner123` | Owner — everything |
| `manager` | `manager123` | Manager — everything except users + owner settings |
| `waiter1` | `waiter123` | Waiter — own tables only |
| `waiter2` | `waiter123` | Waiter — own tables only (Spice House) |
| `cook` | `cook123` | Cook — KDS only |
| `cashier` | `cashier123` | Cashier — bills, receipts, daily report |

## Offline fallback — how it works, honestly

- The header polls the cloud every 5s and shows **● LIVE** or **○ OFFLINE**.
- **Orders** placed offline are stored in `localStorage` (`ts_offline_queue`)
  and posted automatically on reconnect (or via **Sync now**). A queued entry
  is removed only after the cloud returns 201, so a failed post is retried,
  never lost and never double-posted from this client.
- **Billing is never queued offline.** Money must be recorded exactly once:
  while offline the till says so plainly — take the cash and bill the order
  when the connection is back.
- **Known limitation, not yet decided:** if the same table is billed in the
  cloud while an order for it sits in this PC's offline queue, the queued
  order still syncs as a new order for that table. There is no
  server-side merge/conflict rule yet — that decision belongs to the cloud
  (see `ARCHITECTURE.md` in the cloud repo).

## Other honest limitations

- **Takeaway in the kiosk:** the cloud API has no takeaway table — a takeaway
  order is rung through the restaurant's first table as the collection
  counter, labelled `TAKEAWAY — collect at counter` in the order notes.
  Eat-in orders use the real table code.
- **Dish view:** the web app renders a real Three.js 3D dish. The desktop
  app uses a drag-to-rotate CSS 3D-style view (same dish, same info) so the
  build stays light and works on any Windows PC, including without WebGL.
- **Who is on shift** is derived from today's `login` entries in the cloud
  activity log — the cloud has no live-presence endpoint.
- Kiosk Tic-Tac-Toe plays against the house bot on the screen; the cloud's
  table-vs-table lobby (`POST /games`) is not wired into the kiosk yet.

## Verify the API integration

```bash
# Live cloud, read + one order placed then cancelled (no bill, no money):
node scripts/verify-api.mjs
# Full end-to-end incl. bill + receipt + review, against a scratch local
# copy of the cloud (does not touch the live cloud or the dev database):
node scripts/verify-api.mjs --full --local
```

## What was verified / NOT verified

Verified 2026-11-30 (see the build report in the handoff):

- `npm install` + `npm run build` (Vite) succeed in this VM.
- `scripts/verify-api.mjs` against the **live** cloud
  (`http://72.61.115.120:8110`): health, menu, logins for all six demo roles,
  floor, KDS, dashboard, report, one live order placed → seen on KDS →
  marked Ready → call waiter → resolved → order cancelled (cleaned up).
- Full bill flow (split Equal, 10% tip, Cash, receipt, 5-star review) against
  a scratch local copy of the cloud server on a scratch database.
- Frontend served by `npm run preview` returns the app shell.

NOT verified / NOT built:

- **No `.exe` / `.msi` exists.** This VM has Node 24 but **no Rust
  toolchain** (`rustc`/`cargo` not installed), so `tauri build` cannot run
  here. The Tauri shell (`src-tauri/`, `Cargo.toml`, `tauri.conf.json`,
  icons) is complete and ready; the installer must be produced on a Windows
  machine or Windows CI with Rust installed (`npm run tauri:build`).
- The Tauri window itself (`tauri dev`) has not been run anywhere — the React
  frontend is proven in a browser build, not inside the Tauri webview yet.
- Printing is via the browser `window.print()` path; a real receipt printer
  on the restaurant PC has not been tested.

## Files

```
package.json / vite.config.js / index.html   — React + Vite frontend
src/main.jsx / src/App.jsx                   — shell: setup, login, modes, LIVE/OFFLINE badge
src/lib/api.js                               — cloud client, JWT, 3s polling hook, offline queue
src/components/Till.jsx                     — POS: menu, cart, hold/recall, split bill, tip, pay, receipt
src/components/Kiosk.jsx                    — self-service kiosk + live order tracking + Guest Zone
src/components/Dashboard.jsx                — floor map, KDS, calls, live sales, activity log
src/components/common.jsx                   — dish detail (3D-style), receipt, Tic-Tac-Toe
src/styles.css                               — MenuLink orange theme
src-tauri/                                   — Tauri 2 shell (Rust), icons, bundler config
scripts/verify-api.mjs                       — live + local API verification
```

No secrets in this repo: no passwords, tokens or keys in code. The JWT is
obtained at login and kept in the app's local storage; demo passwords above
are the cloud's published demo-only logins.
