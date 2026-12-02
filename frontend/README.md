# Sync In It Frontend

The Next.js App Router website and Lite browser client. Lite is the active primary product; native Android and iOS are the next planned development stream.

## Stack

- Next.js 15.5.28 (App Router) and React 19
- TypeScript with strict checking and typed routes
- Tailwind CSS 4 through the PostCSS integration
- Lucide React icons
- Server Components for public pages; a narrow Client Component boundary for the interactive Lite room
- Static generation for known public sections, with route-specific metadata and canonical URLs

## Local development

Requirements: Node.js 22+ and npm 10+.

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

Production checks:

```bash
npm run typecheck
npm run build
npm run start
```

## Environment

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Canonical origin used by metadata and sitemap generation. |
| `NEXT_PUBLIC_SIGNALING_URL` | `ws://` or `wss://` endpoint for the Lite Node.js room service. |

The signaling endpoint defaults to `wss://sync-in-it.onrender.com/signal`. Do not put secrets in `NEXT_PUBLIC_` variables: Next.js inlines them into browser bundles.

## Routes and rendering

- `/` — statically rendered project overview and architecture.
- `/lite` — statically generated route shell with the interactive room isolated to a Client Component.
- `/downloads` — statically generated legacy status page, marked `noindex`.
- `/browser` — permanent redirect to `/lite`.
- `/sitemap.xml` and `/robots.txt` — generated metadata routes.
- `/api/health` — uncached route handler that validates signaling URL configuration without exposing credentials.

`app/[section]/page.tsx` uses `generateStaticParams` for known subpages. The homepage, legacy page and route metadata remain server-rendered; the room UI is client-side because it relies on Web Audio, WebSocket and browser APIs.

## Deployment

Configure Vercel with `frontend/` as the Root Directory and use the Next.js framework preset. Build command: `npm run build`. Do not set a custom output directory or add a catch-all SPA rewrite.

The Render service remains the Node.js room/signaling service defined by the root `render.yaml`; this frontend migration does not alter the audio backend.

## Product boundaries

The retired Android/FastAPI/LiveKit implementation is not an active client or backend. Native Android and iOS remain planned. Browser clock scheduling is not a guarantee of sample-accurate acoustic synchronization; keep implementation claims separate from physical-device measurements.