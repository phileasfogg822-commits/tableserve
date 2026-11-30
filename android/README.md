# TableServe Waiter — Android tablet app

Native Kotlin + Jetpack Compose waiter app for TableServe (the Lubric-App
pattern — **no web wrapper, no WebView**). A waiter carries a tablet, signs
in with their own per-restaurant login, and sees **only their own tables**:
floor map, call-waiter alerts, take-order, live order status, bill + split +
pay, e-receipt. Same cloud API, same roles, PKR, no payment gateway.

Cloud API reference (read-only): `~/workspace/tableserve/` — `ARCHITECTURE.md`,
`README.md`, `SPEC.md`, `server/index.js`. This folder does **not** contain
or edit the cloud code.

## What it does

| Screen | What the waiter can do |
| --- | --- |
| **Login** | Restaurant slug + username + password → per-restaurant JWT (stored in DataStore; the password is never stored). Server URL editable. One-tap demo logins. |
| **My Floor** | Grid of **my tables only** (server-enforced scoping) with status — Free / Ordered / Food Ready / Bill Requested / Needs Help — seats, open call badge, live order. Polls every 3s. |
| **Table** | Current order with items + prices, mark Ready → Served, open the bill. |
| **Take order** | Menu as large dish cards (emoji, description, spice, veg, station, deal), category chips + search, size picker (price adds), qty stepper, cart with guest name + kitchen notes. Sends to the kitchen live — or queues offline (see below). |
| **Orders** | Live orders for my tables (open + paid), with Serve / Bill actions. |
| **Calls** | Call-waiter alerts for my tables: "I'm on my way" (acknowledge) / Resolved. |
| **Bill** | Split **Equal / By item / Custom**, tip 0/5/10/15% or custom amount, payment recorded only — Cash, Bank Transfer, Card, Google Pay, EasyPaisa, JazzCash — optional e-receipt email, then the receipt on screen (receipt no, items, split, tip, total, points earned). |
| **Offline queue** | Orders taken without Wi-Fi are stored as JSON on the tablet and sync oldest-first when the cloud answers. Nothing is dropped silently. |
| **Settings** | Change server/slug (signs out — a login belongs to one restaurant), view the queue, sign out. |

**LIVE / OFFLINE badge** on every screen, driven by `GET /api/health`.
Deliberate non-features (matching the cloud's own rules): no KDS — the server
only allows owner/manager/cook on `/kds`, so waiters track order status here
instead; no 3D dish view — that is web-only (Three.js), the tablet shows the
dish card; no menu/table/user admin — owner/manager only, on the web staff UI.

Theme: MenuLink orange (`#f97316` / `#ff6a00`), white background, dark navy
text, rounded cards, big touch targets (56dp minimum buttons, 17sp+ text).

## Point it at the cloud

Default: `http://72.61.115.120:8110` (the live VPS cloud). Change it on the
login screen or in Settings — any TableServe cloud works, e.g. a local one on
`http://<your-pc-ip>:8110`. The app uses cleartext HTTP because the cloud
default is `http://`; point it at an `https://` URL and it just works.

## Demo logins

Same usernames/passwords as the cloud README; each restaurant has its own
separate logins. **Demo only — change before going live.**

| Restaurant | Slug | User | Password | Sees |
| --- | --- | --- | --- | --- |
| Spice House | `spice-house` | `waiter1` | `waiter123` | Tables 01–04 |
| Spice House | `spice-house` | `waiter2` | `waiter123` | Tables 05–08 |
| Spice House | `spice-house` | `cook` | `cook123` | KDS only (web) — the tablet signs in but the floor is empty for cooks |
| Spice House | `spice-house` | `cashier` | `cashier123` | Bills (floor visible, orders read-only) |
| Lahore Grill | `lahore-grill` | `waiter1` | `waiter123` | Tables 01–04 |

A token is bound to its restaurant: a Spice House login is rejected with 403
at Lahore Grill, and vice versa.

## Project layout

```
tableserve-android/
  app/build.gradle.kts            # Gradle module (Compose BOM 2023.10.01, OkHttp, Gson, DataStore)
  app/src/main/AndroidManifest.xml
  app/src/main/java/com/tableserve/waiter/
    core/Models.kt                # API models (Gson) — no Android imports
    core/Api.kt                   # OkHttp client, every endpoint, per-slug + JWT
    core/Billing.kt               # Split/tip maths (mirrors server POST /bills)
    core/OfflineQueue.kt          # File-backed pending-order queue + sync
    data/SessionStore.kt          # DataStore session (URL, slug, JWT)
    ui/WaiterViewModel.kt         # Session + 3s polling + order/bill/call actions
    ui/App.kt                     # Navigation + shared components + LIVE badge
    ui/theme/Theme.kt             # MenuLink orange theme
    ui/screens/                   # Login, Floor, Table, TakeOrder, Orders+Calls, Bill, Queue+Settings
    MainActivity.kt
  jvmtest/Main.kt                 # JVM checks (units + real-response fixtures)
  jvmtest/fixtures/*.json         # Real cloud responses captured with curl
  scripts/verify-core.sh          # kotlinc core compile + JVM checks + live API flow
  scripts/verify-api.sh           # Live end-to-end API flow with curl
  scripts/compile-android.sh      # kotlinc + Compose plugin: full app type-check
  scripts/build-apk.sh            # kotlinc + aapt2 + d8: signed debug APK (no Gradle)
```

Deliberate library choices: the HTTP layer is **OkHttp + Gson directly**
instead of Retrofit, and the offline queue is a **file-backed JSON store**
instead of Room — one implementation each, with no annotation processing, so
the whole app (including the queue and the network code) is verifiable with
plain `kotlinc` on this VM. Same wire behaviour, same endpoints.

## Build / verify

### On this VM (no Gradle — it needs Java loopback TCP, which the sandbox blocks)

```bash
# 1. Start a throwaway copy of the exact cloud code (never the live VPS data):
mkdir -p /tmp/ts-local && cp -r ~/workspace/tableserve/server /tmp/ts-local/
cp ~/workspace/tableserve/package.json /tmp/ts-local/
ln -sfn ~/workspace/tableserve/node_modules /tmp/ts-local/node_modules
cd /tmp/ts-local && PORT=8110 node server/index.js   # http://127.0.0.1:8110

# 2. Core compile + unit/fixture checks + live API flow (54 + 24 checks):
bash scripts/verify-core.sh
#    (TS_BASE_URL=http://72.61.115.120:8110 bash scripts/verify-core.sh
#     runs the same checks against the live VPS cloud instead.)

# 3. Full Android compile (Compose UI type-check, kotlinc + Compose 1.5.10):
bash scripts/compile-android.sh

# 4. Signed debug APK (kotlinc + aapt2 + d8, library resources merged):
bash scripts/build-apk.sh   # -> build/tableserve-waiter-debug.apk
```

### Producing the APK (canonical path)

```bash
./gradlew assembleDebug   # needs Android Studio or CI with network + JDK 17
# -> app/build/outputs/apk/debug/app-debug.apk
```

`./gradlew` works in Android Studio / GitHub Actions. It cannot run in this
VM: Gradle's launcher↔daemon handshake needs Java loopback TCP, which this
sandbox blocks (same known limitation as the Lubric builds — see AGENTS.md).

## What was verified (2026-11-30, this VM)

- `scripts/verify-core.sh`: **54/54 passed** — billing maths (equal/by-item/
  custom splits, tip, `Rs` formatting), dish size pricing, offline-queue
  file store (incl. surviving a reload), the app's Gson models parsing **real
  responses captured from the cloud** (menu 26 dishes, waiter1 floor T01–T04,
  order, bill 1750+175=1925 split [962, 963], receipt, waiter dashboard with
  no money fields), and the request JSON the app sends.
- `scripts/verify-api.sh`: **24/24 passed** — live end-to-end flow against a
  local copy of the exact cloud code on `:8110`: health, login, wrong
  password → 401, token rejected at another restaurant → 403, menu, floor
  scoping, waiter cannot open KDS → 403, order (Reel flow: Paneer Tikka +
  Veg Biryani + Fresh Lime = Rs 1,750), floor status Ordered, Ready → Served,
  waiter1 cannot change or bill waiter2's T07 order → 403, guest call →
  waiter sees → acknowledge → resolve, equal-split bill + receipt, by-item
  split [250, 0], custom split must add up → 400 then pays, dashboard hides
  money from waiters.
- `scripts/compile-android.sh`: **all app sources compile** with kotlinc
  1.9.22 + Compose compiler 1.5.10 against `android.jar` (API 34) and the
  real Compose 1.5.4 / Material3 1.1.2 artifacts.
- `scripts/build-apk.sh`: **signed debug APK built** —
  `build/tableserve-waiter-debug.apk`, 6,371,439 bytes,
  SHA-256 `8d498891e8da39dc71e7fbbadc689f8b533996ccc6e58ba2a1202f7fee916689`,
  v1+v2+v3 signatures verified by `apksigner verify`, `aapt2 dump badging`
  shows package `com.tableserve.waiter`, label "TableServe Waiter",
  INTERNET + ACCESS_NETWORK_STATE permissions, and `dexdump` confirms the
  dex contains `MainActivity` and every `com.tableserve.waiter.*` class.
  Built with a fresh debug keystore in `build/debug.keystore` (not committed).

## What was NOT verified

- **Install / run on a real tablet or emulator.** There is no Android
  emulator or device in this VM, so the APK has never launched: first install
  must be checked on a real tablet (login as `waiter1`, open the floor,
  take an order on T02, watch it appear in the web KDS). The Gradle-built
  APK from Android Studio / CI is the one to ship for that test — it also
  merges library manifests, which the kotlinc-direct script does not.
- **The live VPS cloud from this VM.** `http://72.61.115.120:8110` was not
  reachable from here during this build (egress proxy failing — curl
  returned empty / 000 after retries). All live checks ran against a local
  copy of the **exact same server code and seed data**, and the app's default
  URL is the live one. Re-run `TS_BASE_URL=http://72.61.115.120:8110 bash
  scripts/verify-core.sh` from a machine that can reach the VPS to confirm
  the live cloud the same way.
- **The Kotlin OkHttp layer opening a real socket.** Java TCP is blocked in
  this VM (including loopback — the gatekeeper intercepts it), so the JVM
  test cannot perform HTTP from Kotlin here. The wire contract it relies on
  is proven live by `verify-api.sh` (curl), and the parsing of those exact
  responses is proven by the fixture checks. The OkHttp code is the standard
  one-call pattern (`OkHttpClient.newCall(...).execute()`).
- **Offline queue end-to-end on a device.** Queue store + sync logic are
  unit-tested and the sync target (`POST /orders`) is proven live; the
  Wi-Fi-drop → queue → reconnect → sync path on a real tablet is not.

## API contract (for future work)

Base: `{baseUrl}/api/r/:slug/...`, header `Authorization: Bearer <JWT>`.

| Call | Method | Notes |
| --- | --- | --- |
| `/auth/login` | POST | `{username, password}` → `{token, user}` |
| `/menu` | GET | Public. `{restaurant, slug, categories, dishes[]}` |
| `/floor` | GET | Waiter-scoped. Tables + `status`, `openCall`, `order` |
| `/orders` | GET | Waiter-scoped, latest 50 with items |
| `/table/:code/orders` | GET | Latest 10 for a table |
| `/orders` | POST | Guest endpoint (no auth): `{tableCode, items[{dishId,qty,size,notes}], guestName, notes}` |
| `/orders/:id/status` | PATCH | Waiter may set Ready/Served on own tables only |
| `/calls` | GET | Open + acknowledged, waiter-scoped |
| `/calls/:id` | PATCH | `{status: acknowledged\|resolved}` |
| `/bills` | POST | `{orderId, splitType, people, assignments, customAmounts, tipPct, tipAmount, paymentMethod, email}` |
| `/receipt/:id` | GET | By bill id or receipt number |
| `/admin/dashboard` | GET | Waiters get `open_orders` + `open_calls` only |
| `/kds` | GET | Owner/manager/cook only — waiters get 403 (app does not use it) |
| `/api/health` | GET | No slug, no auth — used for the LIVE/OFFLINE badge |

Split rules (server-enforced, mirrored in `core/Billing.kt`): equal = floor
share each, last person takes the remainder; by-item = each person's items
plus their proportional share of the tip; custom amounts must add up to the
total exactly. Payment methods: Cash, Bank Transfer, Card, Google Pay,
EasyPaisa, JazzCash. Currency: PKR (`Rs`).
