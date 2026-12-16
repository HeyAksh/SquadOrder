# SquadOrder

A group-ordering layer for food delivery. One host opens a shared cart at one restaurant, roommates join with a link and add their own items, and the squad places **one** order with **one** delivery fee and a fair, automatic bill split.

Built for Swiggy Food for Thought 2.0. This is a demo prototype, not production code.

## Run it

Requires **Node.js 22 LTS** (22.12 or newer). Older Node versions fail with `ERR_REQUIRE_ESM` from `next/font`.

```bash
npm install
npm run dev            # http://localhost:3000
```

To open it from phones on the same Wi-Fi, run `npm run build && npm start` (or `npm run dev -- -H 0.0.0.0`). When you open the app on `localhost`, the invite link and QR automatically use your laptop's Wi-Fi address, so phones can scan it directly.

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Unit tests: split maths, adapter, persistence (SQLite and Netlify Blobs) |
| `npm run split:demo` | Prints a worked example of all three split methods |
| `npm run build && npm start` | Production build (smoother for recording) |

Locally, squads and mock orders are saved in SQLite at `.data/squadorder.db` (Node's built-in `node:sqlite`, so there's nothing native to compile). They survive page refreshes and server restarts. Unordered squads are deleted 2 hours after their window closes, and ordered ones 24 hours after the order. Set `SQUADORDER_DB_PATH` to put the file somewhere else; delete `.data/` to start fresh.

## Deploy

**Netlify (recommended):** in Netlify choose *Add new project → Import an existing project*, pick this repo, and deploy. `netlify.toml` sets the build command and Node 22; Netlify detects Next.js on its own. Netlify runs the app as serverless functions with no lasting disk, so on Netlify squads are stored in **Netlify Blobs** instead of SQLite (switched automatically at build time; nothing to configure). Squads survive refreshes and redeploys. Writes are compare-and-swap with retries, so two people adding at the same moment don't overwrite each other.

**Render:** `render.yaml` still works (New → Blueprint). It uses the SQLite file, and the free plan's disk is wiped when the instance sleeps or redeploys. To keep squads across sleeps, add a paid disk at `/var/data` and set `SQUADORDER_DB_PATH=/var/data/squadorder.db`.

You can force a backend with `SQUADORDER_STORAGE=blobs` or `sqlite` at build time.

## User journey

1. **Home** (`/`): search or filter the campus restaurants, then pick one.
2. **Host setup** (`/new/[restaurantId]`): name, order window, split method, delivery address.
3. **Share**: QR code, copy link, WhatsApp share, 6-character squad code.
4. **Join** (`/s/CODE`): member enters a name only. If this device has been in the squad before, it offers "Continue as …".
5. **Live cart**: everyone sees the same cart, updated every 2.5 s (paused while the tab is hidden; a "Reconnecting…" note shows if the connection drops), with "Priya added Cold Coffee" toasts, per-person sections, a coupon-unlock progress bar and a running saving.
6. **Lock & split**: the timer ends or the host locks the cart. Everyone sees the savings banner, per-person breakdowns, and the Equal / Proportional / Custom switch (host only). Under Custom the host pins amounts and the rest auto-adjusts. The host can remove anyone who joined but added nothing.
7. **One order**: the host taps *Pay & place order*, pays the restaurant on a demo payment screen (clearly marked; no real money moves), and the order goes through `foodMcpAdapter.place_order`. Tracking goes Placed → Confirmed → Cooking → On the way → Delivered in about 2 minutes.
8. **Pay the host back (real UPI)**: if the host added a UPI ID (on the setup page or later), every member sees a UPI QR for their exact share, plus an *Open UPI app* button on phones. It's a standard `upi://pay` link, so GPay, PhonePe, Paytm and BHIM all read it and the money goes straight from their bank to the host's. Members tap *I've paid*, the host gets a toast and taps *Confirm* in the ledger. The home page's "Your squads" list shows what each person still owes.

### Recording tips

- **Several real windows:** open the share link in other browser windows or phones. Each tab can be a different person, because identity lives in the `?m=` URL parameter.
- **Solo recording:** add `&demo=1` to the host's URL to get a **Simulate roommate** button that joins a fake roommate who adds 1–3 items.

## Code map

```
src/
  data/mock-restaurants.json   mock Swiggy data, read ONLY by the adapter
  lib/
    foodMcpAdapter.ts          the only gateway to restaurant data (see header comment)
    swiggy/                    Swiggy Food MCP: OAuth (auth.ts), read-only MCP client
                               (client.ts), response mapping (normalize.ts, tested)
    split.ts                   pure bill + split maths (tested in split.test.ts)
    store.ts                   squad sessions and business rules
    storage.ts                 persistence: SQLite locally, Netlify Blobs on Netlify
    db.ts                      SQLite connection (node:sqlite)
    upi.ts                     UPI ID validation + upi://pay QR links
    lan.ts                     picks the laptop's Wi-Fi address for local share links
    types.ts                   domain model (all money in integer paise)
    money.ts                   ₹ formatting + exact largest-remainder allocation
    client.ts                  browser fetch helpers, polling hook, identity
  app/
    api/...                    thin JSON routes over store + adapter
    page.tsx                   home / restaurant discovery
    new/[restaurantId]/        host setup
    s/[code]/                  squad room (join → cart → split → tracking)
  components/session/          screens for the squad room
```

## Live restaurants via the Swiggy Food MCP

The home page can show **real restaurants that deliver to a location**, from Swiggy's Builders Club MCP server (`https://mcp.swiggy.com/food`):

1. The host picks a location: **Use my current location** (browser GPS) or types any place in India ("HSR Layout, Bengaluru"), so a squad can order to somewhere other than where the host is. Typed places are looked up with OpenStreetMap Nominatim through `/api/geocode`.
2. The host taps **Connect Swiggy** and signs in with their Swiggy phone number + OTP (OAuth 2.1 with PKCE). Only the host signs in: tokens stay on the server, and the browser holds only an httpOnly session cookie.
3. SquadOrder calls `search_restaurants` (cuisine chips, or a free-text search) and shows rating, distance, ETA, cost for two, the live offer and open/closed.
4. Starting a squad calls `get_restaurant_menu` once with the host's login and saves a **menu snapshot**, so roommates browse the real menu with just a name.

**Ordering stays simulated.** The MCP client in `lib/swiggy/client.ts` only lets through `search_restaurants`, `get_restaurant_menu` and `search_menu`. Cart, checkout, order and tracking tools are never called, so no order ever reaches Swiggy and no money moves. Fees aren't part of Swiggy's menu data, so delivery/platform fees are estimated from distance and labelled "estimated".

**Where sign-in works.** Swiggy only redirects back to addresses it has allowlisted. `http://localhost` is allowed, so with `npm run dev` the real login works on your laptop. The hosted site (`squadorder.netlify.app`) needs Swiggy to approve its callback URL first: apply at mcp.swiggy.com/builders/access (or email builders@swiggy.in) for `https://squadorder.netlify.app/api/swiggy/callback`. Until then, the site explains that and the demo restaurants keep working.

**Sharing a localhost squad with anyone (no deploy).** The host stays on `http://localhost:3000` (so the Swiggy login works); roommates join through a free tunnel and never need Swiggy. Run `cloudflared tunnel --url http://localhost:3000`, copy the `https://….trycloudflare.com` address it prints, then start the app with `SQUADORDER_PUBLIC_URL=https://….trycloudflare.com npm run dev`. The share link, QR and WhatsApp message then use that public address.

`SWIGGY_MCP_BASE` points the integration at another server (e.g. `https://mcp-staging.swiggy.com`, or a local fake for tests).

## Split rules (summary)

- Each person always pays for their own items.
- Delivery, platform and small-cart fees, GST and the coupon are charged once per order, then divided:
  - **Equal:** evenly between everyone who ordered.
  - **Proportional:** by each person's share of the food total.
  - **Custom:** the host pins amounts, and the remainder is spread over everyone else in proportion to their Proportional amounts.
- Members who join but order nothing owe ₹0.
- **Savings** = each person's solo order (their own fees plus the best coupon they'd get alone) minus the squad bill. Delivery fees are shown as their own line inside that total.
- Fees and coupons in the mock data are realistic but invented.
