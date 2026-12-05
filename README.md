# Scout Group Inventory

Inventory, booking and maintenance tracker for a scout group. A plain static site: no server, no database, no build step, no running cost. Installable on phones as an offline app (PWA).

## Features
- **Booking calendar** – month view, filter by item; booked / out / overdue / returned colours; maintenance due dates shown.
- **Multiples of an item** – quantity per item, date-range bookings, over-booking blocked, partial returns (missing units stay "out").
- **Level awareness** – owned / in store / out / needs repair / reserved, optional low-stock warning.
- **Alerts** – booked soon, due back soon, overdue, **booked soon but previous borrower hasn't returned it**, never collected, low stock, maintenance due. Optional browser notifications.
- **Maintenance on return** – per-item return checklist; damaged units go out of service onto the maintenance list until fixed.
- **Maintenance list + recurring tasks** (e.g. check pegs every 90 days).
- Items tracked by unique name with optional code. Activity log, JSON backup/restore, CSV export, print.

## Deploy (free)
**GitHub Pages** (included workflow): repo **Settings → Pages → Source: GitHub Actions**, then push to `main`. Site appears at `https://<user>.github.io/scout-inventory/`. Note: Pages on a *private* repo needs a paid GitHub plan – the repo contains no secrets, so you can make it public.

**Alternatives, also free:** drag the folder onto [Netlify Drop](https://app.netlify.com/drop), or connect the repo to Cloudflare Pages (build command: none, output directory: `/`).

**Or no hosting at all:** open `index.html` from a USB stick / shared drive.

## Data & sharing
Data lives in the browser on each device (localStorage). Use **Settings → Export backup / Import backup** to move it. Easiest setup: one shared tablet or laptop at the store is the master copy. If several leaders need live shared data, the next step is a small backend (e.g. Cloudflare Workers + D1, or Firebase free tier) – not included.

## Development
`node test/logic.test.js` runs the logic tests. When you change app files, bump `VERSION` in `sw.js` so installed copies refresh.
