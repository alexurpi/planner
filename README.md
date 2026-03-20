# FridgeBoard

A wall-mounted kitchen organizer powered by an Inkplate 6FLICK e-paper display. Displays a weekly calendar synced with Google Calendar and a weekly meal planner.

## Features

- Weekly calendar view synced with Google Calendar (current + next week)
- Meal planner: breakfast / lunch / dinner per day
- Edit meals via Web UI (any browser on the local network)
- E-paper touch interaction (navigate weeks, select days)
- Server-rendered display (HTML/CSS → PNG via Puppeteer)
- Deep sleep cycle for weeks-long battery life

## Stack

| Layer | Technology |
|---|---|
| Device | Inkplate 6FLICK (ESP32 + 6" e-paper) |
| Firmware | Arduino (C++) |
| Backend | Node.js, Express, WebSocket |
| Renderer | Puppeteer (HTML/CSS → PNG 1024×758) |
| Database | SQLite via better-sqlite3 |
| Calendar | Google Calendar API v3 |

## Quick Start

```bash
npm install
cp .env.example .env
# Edit .env with your Google Calendar credentials
npm start
```

- Screen PNG: `http://localhost:3000/screen.png`
- Browser preview: `http://localhost:3000/screen/preview`
- Meal planner UI: `http://localhost:3000`

## Tests

```bash
npm test
npm run test:coverage
```

## Architecture

The firmware is intentionally "dumb" — all logic lives in the Node.js backend. The screen is an HTML/CSS template rendered to PNG by Puppeteer and pushed to the device via WebSocket. This allows iterating on the display without reflashing the device.

See [doc/FRIDGEBOARD.md](doc/FRIDGEBOARD.md) for the full design document.

## Hardware

- **Inkplate 6FLICK** — 6" e-paper, 1024×758, capacitive touch, ESP32, USB-C charging
- Estimated battery life: 3–6 weeks (15-minute refresh cycle, 1200mAh battery)

## License

MIT — see [LICENSE](LICENSE).
