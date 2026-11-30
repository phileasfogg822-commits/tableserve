// TableServe landing page — the root '/' of the cloud.
// Plain words for a restaurant owner: what the app does, how a table
// works, and how to try it. NO login button anywhere above the fold —
// the only login entry on this page is the discreet "Staff login" link
// in the footer (customers must never see a login). Demo passwords are
// NEVER listed here; they live only on the staff login page / README.
export default function Landing({ restaurants }) {
  return (
    <div className="wrap landing">
      <header className="app-header">
        <div className="brand"><span className="logo-badge">🍽️</span><b>TableServe</b></div>
        <div className="header-actions"><span className="muted">QR restaurant ordering</span></div>
      </header>

      <section className="hero">
        <span className="hero-pill">● FOR RESTAURANTS</span>
        <h2>Every table gets its own website</h2>
        <p>Put a QR code on each table. Your customers scan it with any phone camera — no app, no login, no phone number — see the menu, order straight to the kitchen, split the bill and pay at the table. You watch it all live.</p>
        <p><a className="btn primary big" href="/r/spice-house/t/T07" style={{ display: 'inline-block', textDecoration: 'none' }}>🍽️ Try it — Table 07 at Spice House →</a></p>
      </section>

      <div className="card"><h2>How a table works</h2>
        <ol>
          <li><b>Scan the QR</b> on the table — any phone camera opens that table's menu.</li>
          <li><b>Browse the 2D menu</b> — tap a dish to see it in <b>3D</b>, spin it around, pick a size and add it to the cart.</li>
          <li><b>Place the order</b> — it goes straight to the kitchen. The waiter can take the order at the table too.</li>
          <li><b>Kitchen works it</b> — the cook taps <b>Preparing</b>, then <b>Ready</b>. The customer and the waiter both see it live. If food sits Ready for 5 minutes, the waiter is reminded again.</li>
          <li><b>Waiter serves it</b> — taps Served. One table, one open order: extra dishes just join the order that is already running.</li>
          <li><b>Ask for the bill</b> — the customer taps "Ask for Bill" (or the waiter generates it). Split it <b>by item</b> or <b>equally by the number of seats</b>.</li>
          <li><b>Pay</b> — online in the app, or cash to the waiter. The manager records the payment and the tip when the money is in hand.</li>
          <li><b>Close the table</b> — the order closes, the bill is sent, the page goes fresh for the next customer, and the table is free for a new order.</li>
        </ol>
      </div>

      <div className="card"><h2>📋 Kitchen display (KDS)</h2>
        <p>Orders land on the kitchen screen grouped by station — <b>Grill, Fry, Bar</b> — with live timers. Food waiting over 15 minutes turns red. The cook only ever sees Preparing and Ready — nothing he cannot do.</p>
      </div>

      <div className="card"><h2>🗺️ Live floor map</h2>
        <p>Every table, live: <b>Available</b> (free), <b>Occupied</b> (an order is running), <b>Needs Help</b> (a customer called the waiter), <b>Bill Requested</b>. Tap a table to see its order, take an order there, generate its bill, or read its past reviews.</p>
      </div>

      <div className="card"><h2>🎮 Guest Zone — while they wait</h2>
        <p>Wi-Fi password on the table page, <b>rewards points</b> (1 point per Rs 100 spent), and Tic-Tac-Toe against another table or the house bot. Customers can <b>call the waiter</b> or <b>ask for the bill</b> from their phone at any time.</p>
      </div>

      <div className="card"><h2>🧾 Bills, receipts &amp; reviews</h2>
        <p><b>Generate the bill first, then record the payment</b> — a payment cannot be recorded without a generated bill. Split by item or equally by seats, add a tip, record the payment method. The bill copy goes by <b>email, WhatsApp or print</b>, with a link to rate the meal. <b>Reviews can be left at any time</b> — before, during or after the meal — and past reviews for each table are visible to staff and to the next customers at that table.</p>
        <p><b>One-way pipeline, no going back:</b> New → Preparing → Ready → Served → Paid → Closed. A Ready order cannot be marked Ready again, a Served order cannot be served twice, and a Closed order leaves the kitchen, orders and floor lists (its bill stays in the daily report).</p>
      </div>

      <div className="card"><h2>👥 Everyone has their own login</h2>
        <ul>
          <li><b>Owner</b> — everything: floor, kitchen, orders, menu, tables, bills, reviews, users, settings, activity log, GDPR export / erase.</li>
          <li><b>Manager</b> — everything except users and owner settings. Records the payment and the tip, and closes the table.</li>
          <li><b>Waiter</b> — only their own tables: floor, orders, bills, take orders, call alerts, bill requests.</li>
          <li><b>Cook</b> — the kitchen display only: Preparing and Ready, nothing else.</li>
          <li><b>Cashier</b> — bills, receipts and the daily report.</li>
        </ul>
        <p className="muted">Each person has their own username and password — logins are never shared between people.</p>
      </div>

      <div className="card"><h2>🏬 One cloud, many restaurants</h2>
        <p>Each restaurant has <b>its own separate database</b> — its own menu, tables, orders, bills and logins. Nothing is shared between restaurants. A new restaurant can be added by the platform admin and gets its own seeded menu and tables.</p>
      </div>

      <div className="card"><h2>💻 Windows desktop &amp; 📱 Android tablet</h2>
        <p>Same cloud, three screens: the <b>Windows desktop app</b> (Till / POS with hold and recall, self-service Kiosk like KFC / McDonald's, and a live dashboard) and the <b>Android tablet app for waiters</b> (their tables, take orders, serve, bill — works offline and syncs when back online). The cloud is the source of truth for all three.</p>
      </div>

      <div className="card"><h2>🔒 Privacy (GDPR)</h2>
        <p>No trackers, no analytics, no third-party fonts. Customers need <b>no login and no phone number</b> to order. Data stays on the restaurant's own server in Kuala Lumpur, Malaysia. Guest data can be exported or erased by the owner, and orders and bills are kept for up to 24 months for accounting.</p>
        <p><b>Payments are recorded only — there is no payment gateway and no card is ever captured.</b> The payment method is written down (Cash, Bank Transfer, Card, Google Pay, EasyPaisa, JazzCash); the money itself changes hands as it always has.</p>
      </div>

      <div className="card" id="try-it"><h2>🚀 Try it now</h2>
        <p><b>As a customer:</b> open the Spice House demo table — scan the idea, order, ask for the bill: <a href="/r/spice-house/t/T07"><b>Table 07 → /r/spice-house/t/T07</b></a></p>
        <p><b>As staff:</b> <a href="/r/spice-house/staff"><b>Staff login →</b></a> (owner, manager, waiter, cook and cashier each have their own login).</p>
        {restaurants.length > 0 && <>
          <h3>Restaurants on this cloud</h3>
          {restaurants.map(r => <p key={r.slug}><b>{r.name}</b> — guest demo <a href={`/r/${r.slug}/t/T07`}>Table 07 →</a> · <a href={`/r/${r.slug}/staff`}>Staff login →</a> · <a href={`/r/${r.slug}/privacy`}>Privacy notice</a></p>)}
        </>}
      </div>

      <footer className="landing-foot">
        <p><a href="/r/spice-house/staff">Staff login</a> · <a href="/privacy">Privacy notice</a></p>
        <p className="muted">TableServe — QR restaurant ordering. One database per restaurant. Payments recorded only, no gateway, no card capture.</p>
      </footer>
    </div>
  );
}
