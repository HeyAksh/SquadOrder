# SquadOrder

A group-ordering layer for food delivery. One host opens a shared cart at one restaurant, roommates join with a link and add their own items, and the squad places **one** order with **one** delivery fee and a fair, automatic bill split.

Built for Swiggy Food for Thought 2.0. This is a demo prototype, not production code.

## Run it

Requires **Node.js 22 LTS** (22.12 or newer). Older Node versions fail with `ERR_REQUIRE_ESM` from `next/font`.

```bash
npm install
npm run dev            # http://localhost:3000
```

To open it from phones on the same Wi-Fi, run `npm run dev -- -H 0.0.0.0` and visit `http://<your-laptop-ip>:3000`.

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Unit tests for the split maths and the adapter |
| `npm run split:demo` | Prints a worked example of all three split methods |
| `npm run build && npm start` | Production build (smoother for recording) |

State lives in server memory, so restarting the server clears all squads.

## Deploy

Use a host that runs **one long-running Node server**. Squads are held in memory, so serverless hosts such as Vercel's default setup will lose them between requests.

**Render (free):** on render.com choose New → Blueprint, pick this repo, and apply. `render.yaml` sets the build/start commands and Node 22. Free instances sleep after ~15 min idle: the first visit takes about a minute to wake, and waking clears all squads. Open the site a minute before you present.

## User journey

1. **Home** (`/`): search or filter the campus restaurants, then pick one.
2. **Host setup** (`/new/[restaurantId]`): name, order window, split method, delivery address.
3. **Share**: QR code, copy link, WhatsApp share, 6-character squad code.
4. **Join** (`/s/CODE`): member enters a name only. If this device has been in the squad before, it offers "Continue as …".
5. **Live cart**: everyone sees the same cart, updated every 2.5 s, with "Priya added Cold Coffee" toasts, per-person sections, a coupon-unlock progress bar and a running saving.
6. **Lock & split**: the timer ends or the host locks the cart. Everyone sees the savings banner, per-person breakdowns, and the Equal / Proportional / Custom switch (host only). Under Custom the host pins amounts and the rest auto-adjusts.
7. **One order**: the host places it through `foodMcpAdapter.place_order`. Tracking goes Placed → Confirmed → Cooking → On the way → Delivered in about 2 minutes.
8. **Ledger**: each member sees "You owe Aakash ₹X", and the host ticks people off as paid.

### Recording tips

- **Several real windows:** open the share link in other browser windows or phones. Each tab can be a different person, because identity lives in the `?m=` URL parameter.
- **Solo recording:** add `&demo=1` to the host's URL to get a **Simulate roommate** button that joins a fake roommate who adds 1–3 items.

## Code map

```
src/
  data/mock-restaurants.json   mock Swiggy data, read ONLY by the adapter
  lib/
    foodMcpAdapter.ts          the only gateway to restaurant data (see header comment)
    split.ts                   pure bill + split maths (tested in split.test.ts)
    store.ts                   in-memory sessions and business rules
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

### Swapping in the real Swiggy Food MCP

Only `src/lib/foodMcpAdapter.ts` needs to change. Replace the bodies of `search_restaurants`, `get_menu`, `place_order` and `track_order` with MCP client calls, then map the responses onto `lib/types.ts`. Nothing else imports the mock data.

## Split rules (summary)

- Each person always pays for their own items.
- Delivery, platform and small-cart fees, GST and the coupon are charged once per order, then divided:
  - **Equal:** evenly between everyone who ordered.
  - **Proportional:** by each person's share of the food total.
  - **Custom:** the host pins amounts, and the remainder is spread over everyone else in proportion to their Proportional amounts.
- Members who join but order nothing owe ₹0.
- **Savings** = each person's solo order (their own fees plus the best coupon they'd get alone) minus the squad bill. Delivery fees are shown as their own line inside that total.
- Fees and coupons in the mock data are realistic but invented.
