# CompetitorPulse Lite Dashboard

React/Vite dashboard for the Scalers 6 final demo. It connects to the deployed Worker API, stores the demo token only in browser localStorage, and shows health, stats, monitored URLs, manual Run Now, recent events, summaries, and snapshot/diff evidence.

## Local development

```bash
cd frontend
npm install
npm run dev -- --port 5173
```

Open http://127.0.0.1:5173 and enter:

- Backend URL: local Wrangler URL such as `http://127.0.0.1:8787`, or the deployed Worker URL.
- Demo token: the shared demo token. Do not commit it.

Optional local env file, not committed:

```bash
VITE_API_BASE_URL=https://competitor-pulse.<subdomain>.workers.dev
VITE_DEMO_TOKEN=only-for-local-demo
```

## Quality gates

```bash
npm test
npm run typecheck
npm run build
```

Production build output is `frontend/dist/`.

## Cloudflare Pages

Use these Pages settings:

- Project root / build directory: `frontend`
- Build command: `npm run build`
- Build output directory: `dist`
- Optional public env var: `VITE_API_BASE_URL=https://competitor-pulse.<subdomain>.workers.dev`

Do not set `VITE_DEMO_TOKEN` for a public deployment unless the demo intentionally accepts a visible public token; prefer typing the token into the dashboard at presentation time.
