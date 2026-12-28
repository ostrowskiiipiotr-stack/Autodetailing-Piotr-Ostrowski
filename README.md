# Autodetailing

Website, booking API and owner's panel for piotr-ostrowski-autodetailing.de.

- `site/`: source of the public pages. Packages and prices are in `site/packages.mjs`, texts in `site/texts.mjs`. `npm run build` writes `index.html`, `pl/index.html`, `en/index.html` and `sitemap.xml`; commit them, because the hosting does not run the build.
- `site.css`, `site.js`, `impressum.html`, `datenschutz.html`: the other files of the public site. The booking form appears only where `/api/availability` answers.
- `panel/`: owner's panel (Polish) with a start page, bookings, jobs, calendar, clients, stock, tools, purchases with photos, costs, profit, visitor statistics, an example mode with invented data (`przyklad.js`), printable German invoices (`rechnung.html`), signed handover protocols and warranty cards (`dokument.html`), sign-in with a passkey.
- `worker/`: Cloudflare Worker with the API, web push and the daily reminder. `scales.js` turns the weight of a bottle into used concentrate. The scale box of `waga/` sends weights to `/api/scale`. `mail.js` reads the shop's forwarded order e-mails (Cloudflare Email Routing). Its secret address is only in the setting `order_mail`.
- `android/`: Android app (Trusted Web Activity) for the panel. The workflow builds an unsigned APK; it is signed outside this public repository. The key must match `.well-known/assetlinks.json`.
- `windows/`: Windows installer for the panel, built with `makensis windows/panel.nsi`.
- `waga/`: program of the home-made scale (ESP32, two load cells, NFC reader) that weighs bottles by itself. `instrukcja.html` (Polish) explains wiring, flashing and calibration. Build with `arduino-cli compile --fqbn esp32:esp32:esp32 waga/waga`.
- `migrations/`: D1 database schema. Apply with `npx wrangler d1 migrations apply DB --remote`.

Local start: `npm install`, `npx wrangler d1 migrations apply DB --local`, `npm run dev`.

A new passkey needs a one-time link `/panel/#start-CODE`. Store the base64url SHA-256 of CODE in `setup_codes` with an expiry in Unix seconds.
