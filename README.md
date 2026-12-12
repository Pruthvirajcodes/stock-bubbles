# NIFTY 50 stock bubbles

Drag a stock through the field or flick it across the screen. Tap it to see the price chart. Press `/` to find a company by name or symbol. Pause stops the drift. If your device uses Reduce Motion, the map starts still. You can flick a bubble or press Play for continuous motion.

![NIFTY 50 on the day view](docs/desktop.png)

## Run locally

Use Bun and Node 22.12 or newer.

```sh
bun install --frozen-lockfile
bun run dev
```

Run `bun run check` for TypeScript and the tests. To exercise the Cloudflare Worker and WebSocket locally, run the following and open `/stocks/` on the URL Wrangler prints.

```sh
bun run build
bunx wrangler dev --config dist/server/wrangler.json
```

## Rendering and motion

Astro loads the map as a set of buttons. Three.js draws the background and all 50 glass surfaces on one WebGL2 canvas behind them. The labels stay sharp when a bubble stretches. If WebGL is unavailable, CSS draws the bubbles.

The TypeScript simulation in `src/field.ts` handles drift, drag, collisions and changes in size. GSAP animates the chart and period controls.

## How to read the map

Green stocks gained and red stocks fell. Bubble area tracks the absolute percentage move. A minimum size keeps small moves tappable. The footer shows the NIFTY 50 level and its return. The counts at the top give each stock one vote.

Day starts at the previous session's close. Week covers five trading sessions. Month starts at the last close on or before the same date a month ago. Year uses the starting reference price from the one-year history. The charts use five-minute prices for Day and daily closes for longer periods.

## Data

The Worker requests Yahoo Finance quotes every five minutes while someone is connected. Prices may be delayed. One Cloudflare Durable Object shares the last complete result with every viewer. The page shows the quote time in IST. If an update fails, it marks the last snapshot as saved.

Run `bun run snapshot` to refresh the bundled fallback before building. Update the constituent list in `src/companies.ts` and the matching TradingView logo files in `public/logos/` when the index changes.
