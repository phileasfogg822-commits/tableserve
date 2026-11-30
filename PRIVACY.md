# TableServe — Privacy Notice (GDPR)

This notice is shown in the app at `/r/<restaurant>/privacy` (and at
`/privacy` for Spice House) and is the same text the server returns from
`GET /api/r/<slug>/privacy`. It follows the pattern used for Madinah Cats:
plain words, honest hosting location, no "GDPR approved" stamp — there is
no such official stamp; compliance is the practices below, kept current.

## Who is in charge of your data

The restaurant you are ordering from — e.g. **Spice House** — is the data
controller for your order. TableServe is the software it runs on.

## Where your data lives

Your data is stored on TableServe servers on a VPS in **Kuala Lumpur,
Malaysia** (Hostinger). It does not leave that server, except for an
e-receipt email you ask for, which goes to the email address you give.

## What we collect

- **Table code and the dishes you order** — so the kitchen can cook them
  and staff can bill your table.
- **An optional name and kitchen notes** — only if you type them.
- **An optional email address** — only if you ask for an e-receipt.
- **A star rating and optional comment** — only if you leave a review.
  Your name is never published with it.

## What we do NOT collect

- No guest account, no phone number, no location.
- **No payment card details.** Payments are recorded by method only
  (Cash, Bank Transfer, Card, Google Pay, EasyPaisa, JazzCash) — the word
  "Card" means "the customer paid by card", never a card number.
- **No trackers, no analytics, no advertising cookies, no third-party
  fonts or requests in the guest flow.** The menu uses system fonts; the
  3D dish view is bundled with the app and loads nothing from outside.
- Staff logins are per-person (Owner, Manager, Cashier, Waiter, Cook) so
  the activity log can show who did what — that log holds usernames and
  actions only, never guest data.

## Why we need it

To take your order, cook it, bill your table and, if you ask, email your
receipt. Nothing else.

## How long we keep it

- Orders and bills: up to **24 months** for accounting, then deleted.
- Reviews: kept until you ask for them to be removed.
- Wi-Fi and rewards data is per-table, not per-person.

## Your rights

Ask any member of staff (or the restaurant owner) for a copy of your data
or for it to be deleted. The owner can export or erase a table's data from
the staff screen (Users & Settings → Privacy / GDPR):

- **Export** (`GET /api/r/<slug>/admin/gdpr/export?tableCode=T07`,
  owner only): downloads that table's orders, bills and reviews as JSON.
- **Erase** (`POST /api/r/<slug>/admin/gdpr/erase`, owner only):
  guest names and kitchen notes are blanked, e-receipt emails are
  removed, reviews for those orders are deleted. Item lines, totals and
  bills stay for accounting — they contain no personal data once
  anonymised.

You can also simply not give a name or email: ordering works without
either.

## Consent — reviews

Leaving a review is optional. The review form has a tick box; by ticking
it you agree your star rating and comment may be shown to restaurant
staff. The submit button stays disabled until you tick it.

## Contact

Speak to the restaurant manager on site, or the restaurant owner, for any
privacy question.

---

*Technical note for the restaurant owner:* staff passwords are hashed
(bcrypt), sessions are JWTs (12h), and every staff action is written to
the per-restaurant activity log. Change all demo passwords before going
live — see README.md.
