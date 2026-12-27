# Autodetailing

Website, booking API and owner's panel for piotr-ostrowski-autodetailing.de.

- `index.html`, `impressum.html`, `datenschutz.html`: public site. The booking form appears only where `/api/availability` answers.
- `panel/`: owner's panel (Polish) with bookings, jobs, clients, stock, costs, profit, visitor statistics, printable German invoices (`rechnung.html`), signed handover protocols and warranty cards (`dokument.html`), sign-in with a passkey.
- `worker/`: Cloudflare Worker with the API, web push and the daily reminder.
- `android/`: Android app (Trusted Web Activity) for the panel. The workflow builds an unsigned APK; it is signed outside this public repository. The key must match `.well-known/assetlinks.json`.
- `windows/`: Windows installer for the panel, built with `makensis windows/panel.nsi`.
- `migrations/`: D1 database schema. Apply with `npx wrangler d1 migrations apply DB --remote`.

Local start: `npm install`, `npx wrangler d1 migrations apply DB --local`, `npm run dev`.

A new passkey needs a one-time link `/panel/#start-CODE`. Store the base64url SHA-256 of CODE in `setup_codes` with an expiry in Unix seconds.
