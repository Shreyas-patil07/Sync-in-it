# Sync In It Frontend

The active product website and Lite UI. Lite is the current primary development stream; native Android and iOS clients are the next planned stream.

## Stack

- React + TypeScript
- Vite
- Custom responsive CSS
- Lite uses local Web Audio playback, browser decoding, WebSocket room signaling and HTTP media transfer.

## Local development

Requirements: Node.js 22+ and npm.

```bash
cd browser-signaling
npm install
npm run dev

cd ../frontend
npm ci
VITE_SIGNALING_URL=ws://localhost:8787/signal npm run dev
```

Run signaling tests and production build:

```bash
cd browser-signaling
npm test
cd ../frontend
npm run build
```

## Static generation

`npm run build` first type-checks and builds the Vite client, then runs `scripts/prerender.mjs`:

- `/` is rendered to static HTML from the React homepage and hydrated in the browser.
- `/lite` and `/downloads` are emitted as separate client-rendered HTML shells so the homepage markup is not served for those routes.
- The Vercel rewrites map those two routes to `lite.html` and `downloads.html`.

## Deployment

The `frontend/` directory is deployed to Vercel:

- Install: `npm install`
- Build: `npm run build`
- Output: `dist`
- Production signaling URL: `wss://sync-in-it.onrender.com/signal`

The Render service is defined by the root `render.yaml` and runs `browser-signaling/` as a Node.js service.

## Pages

- `/` — project overview, Lite as the current primary product, and the next native-app direction.
- `/lite` — Lite rooms, Host/Speaker flow, queue controls, per-device mix, timing diagnostics and chat. `/browser` permanently redirects to `/lite`.
- `/downloads` — legacy Android download route retained only to direct visitors to the current product and explain that old APKs are unsupported.

## Product boundaries

The retired Android/FastAPI/LiveKit implementation is not an active client or backend. See [legacy Android status](../android/README.md). Native Android and iOS are planned separately in [the mobile app direction](../docs/future/Native_Android_iOS_Apps.md).

Browser clock scheduling is not a guarantee of sample-accurate acoustic synchronization. Keep implementation claims separate from physical-device measurements.
