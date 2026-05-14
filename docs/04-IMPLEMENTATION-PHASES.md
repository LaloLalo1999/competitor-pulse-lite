# Fases de implementación — CompetitorPulse Lite

Implementación secuencial en fases ordenadas. Cada fase tiene criterios de aceptación claros. Estimación total: **4–6 horas de trabajo efectivo**.

---

## Fase 0 — Setup (30 min)

**Objetivo:** entorno listo para escribir código.

### Pasos

1. Crear cuenta Cloudflare si no existe; activar Workers Paid Plan ($5/mes) para Browser Run sin rate limits drásticos
2. Crear cuenta OpenRouter en https://openrouter.ai; obtener API key
3. Crear repositorio GitHub `competitor-pulse-lite`
4. Clonar local; instalar dependencias base:
   ```bash
   npm create cloudflare@latest competitor-pulse -- --type=hello-world --lang=ts --no-deploy
   cd competitor-pulse
   npm install agents hono zod diff @ai-sdk/openai-compatible
   ```
5. Crear AI Gateway en dashboard Cloudflare:
   - Dashboard → AI → AI Gateway → Create gateway → slug `competitor-pulse`
   - Activar autenticación (genera `CF_AIG_TOKEN`)
6. Crear bucket R2:
   ```bash
   npx wrangler r2 bucket create competitor-pulse-snapshots
   ```
7. Configurar secrets:
   ```bash
   npx wrangler secret put BROWSER_RUN_TOKEN
   npx wrangler secret put OPENROUTER_TOKEN
   npx wrangler secret put CF_AIG_TOKEN
   npx wrangler secret put DEMO_TOKEN   # generar con openssl rand -hex 32
   ```
8. Generar API token Browser Rendering en dashboard CF:
   - My Profile → API Tokens → Create Token → "Browser Rendering - Edit"

### Aceptación

- [ ] `npx wrangler dev` arranca local
- [ ] `curl localhost:8787` devuelve hello world
- [ ] Secrets configurados (verificar `npx wrangler secret list`)
- [ ] AI Gateway creada y visible en dashboard

---

## Fase 1 — Esqueleto Worker + DO (45 min)

**Objetivo:** Worker API responde, Orchestrator DO existe.

### Tareas

1. Configurar `wrangler.jsonc` con bindings (ver §Apéndice A)
2. Crear `src/index.ts` con router Hono
3. Crear `src/orchestrator.ts` con clase `OrchestratorAgent extends Agent`
4. Implementar schema SQLite inicial en `onStart()`
5. Endpoint `GET /health` y `GET /api/urls` (devuelve array vacío)
6. Middleware auth `X-Auth-Token`
7. Validación SSRF para URLs
8. Endpoint `POST /api/urls` que inserta en SQLite del Orchestrator

### Aceptación

- [ ] `POST /api/urls` con URL válida → 201
- [ ] `POST /api/urls` con `http://localhost` → 400 (SSRF)
- [ ] `GET /api/urls` lista la URL recién agregada
- [ ] Sin token → 401

---

## Fase 2 — Scraping con Browser Run (45 min)

**Objetivo:** scrape funciona end-to-end para una URL.

### Tareas

1. Crear `src/scraper-agent.ts` con clase `ScraperAgent extends Agent`
2. Configurar Orchestrator como parent con `subAgent("scraper", urlId)`
3. Implementar método `scrape(url)`:
   - `fetch` a Browser Run `/markdown` con auth header
   - Calcular hash sha256 (Web Crypto API)
   - SELECT último snapshot del SQLite local
   - Si hash igual → return `{ changed: false, hash }`
   - Si hash diferente → R2.put + INSERT snapshot
4. Diff line-based con librería `diff`
5. Endpoint `POST /api/run-now` que llama `orchestrator.runRound()`
6. `runRound()` hace `Promise.all` sobre todas las URLs (paralelismo L1)

### Aceptación

- [ ] `POST /api/run-now` ejecuta scrape de URLs registradas
- [ ] R2 contiene snapshots `.md` (verificar `npx wrangler r2 object list ...`)
- [ ] Segundo `run-now` sin cambios devuelve `changed: false` rápido (<500ms)
- [ ] Logs muestran tiempo paralelo ≈ tiempo de una URL

---

## Fase 3 — Resumen IA con OpenRouter (30 min)

**Objetivo:** cambios detectados se resumen con LLM gratis.

### Tareas

1. Crear helper `src/llm.ts` con función `summarizeDiff(diff)`:
   - POST a AI Gateway → OpenRouter endpoint
   - Modelo: `openrouter/free` o `google/gemma-4-31b-it:free`
   - Prompt según [01-ARCHITECTURE.md §2.5](01-ARCHITECTURE.md)
2. En `runRound()` después de scraping → `Promise.all(changes.map(summarize))` (paralelismo L2)
3. Persistir summary en `change_events` SQLite global
4. Manejar fallos: si OpenRouter timeout → fallback a `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (Workers AI) vía AI Gateway

### Aceptación

- [ ] Cambio simulado (cambiar URL fuente) genera resumen IA
- [ ] AI Gateway dashboard muestra request log
- [ ] Cache hit en segundo diff idéntico
- [ ] Fallback funciona si modelo principal falla (testear con modelo inválido)

---

## Fase 4 — WebSocket + broadcast (45 min)

**Objetivo:** UI recibe cambios en realtime.

### Tareas

1. En Orchestrator implementar `onConnect(conn, ctx)`:
   - Validar token query param
   - Enviar `{type: "init", data: {urls, stats}}`
2. En `runRound()` broadcast eventos:
   - `round_started` al inicio
   - `url_scraping` por URL
   - `change_detected` cuando hay cambio + summary
   - `round_done` al final
3. Endpoint `/api/live` retorna WebSocket upgrade
4. Probar con `websocat`

### Aceptación

- [ ] Cliente WS recibe `init` al conectar
- [ ] `POST /api/run-now` dispara mensajes WS
- [ ] Múltiples clientes WS reciben mismos eventos
- [ ] Sin token → close 1008

---

## Fase 5 — Frontend Pages (1 h)

**Objetivo:** dashboard funcional para demo.

### Tareas

1. Crear app React + Vite en `frontend/` con shadcn/ui
2. Componentes:
   - `<UrlList>` — lista con badges de status
   - `<AddUrlModal>` — form con validación zod
   - `<UrlDetail>` — modal con timeline + summary
   - `<DiffView>` — diff side-by-side (librería `react-diff-viewer-continued`)
   - `<StatsBar>` — counters globales
   - `<EventToast>` — notificación realtime de cambios
3. Hook `useAgent` para WebSocket
4. TanStack Query para CRUD HTTP
5. Build + deploy:
   ```bash
   npm run build
   npx wrangler pages deploy frontend/dist --project-name competitor-pulse
   ```

### Aceptación

- [ ] Dashboard accesible en `https://competitor-pulse.pages.dev`
- [ ] Agregar URL desde UI funciona
- [ ] Botón "Run Now" dispara scraping
- [ ] Toast aparece cuando WS recibe `change_detected`
- [ ] Diff visible al hacer click en evento

---

## Fase 6 — Cron + polish (30 min)

**Objetivo:** sistema corre automático.

### Tareas

1. En `OrchestratorAgent.onStart()` agendar alarm cada 30 min:
   ```ts
   this.schedule("*/30 * * * *", "runRound", {});
   ```
2. Cleanup job diario: borrar snapshots R2 + SQLite rows >7 días
3. Endpoint `/health` con verificación R2 + OpenRouter
4. Logs estructurados con `console.log(JSON.stringify(...))`
5. Sembrar 3-5 URLs reales:
   - `https://vercel.com/pricing`
   - `https://www.netlify.com/pricing/`
   - `https://render.com/pricing`
   - `https://supabase.com/pricing`
6. Correr 2-3 rondas para generar historial visible
7. Documentar URL pública en README

### Aceptación

- [ ] Cron dispara automático (verificar logs en dashboard)
- [ ] URLs sembradas con historial
- [ ] Demo flow: refresh dashboard, click "Run Now", esperar cambio simulado

---

## Fase 7 — Documentación + presentación (1.5 h)

**Objetivo:** entregables académicos listos.

### Tareas

1. Diagrama arquitectura final (Excalidraw o Mermaid)
   - Exportar PNG y SVG
   - Incluir en presentación + documento
2. Presentación (10–12 slides):
   1. Portada (equipo, fecha)
   2. Visión general (problema + solución, 1 slide)
   3. Solución general (qué hace, captura UI)
   4. Diagrama arquitectura
   5. Decisiones arquitectónicas clave (ADR top 4)
   6. Paralelismo en 4 niveles
   7. Demo (placeholder — pasar a app real)
   8. Seguridad (top 5 vectores + mitigación)
   9. Escalabilidad (top 3 cuellos + plan)
   10. Lecciones aprendidas
   11. Q&A
3. Documento (este conjunto de MD + PDF):
   - Convertir docs/ a PDF con `pandoc` o web-to-pdf
4. Video backup demo (grabar con OBS por si WiFi falla)
5. URL pública verificada accesible desde celular (no caché local)

### Aceptación

- [ ] PDF generado
- [ ] Slides terminados
- [ ] Video demo grabado
- [ ] URL pública funcional desde 2+ dispositivos

---

## Apéndice A — wrangler.jsonc final

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "competitor-pulse",
  "main": "src/index.ts",
  "compatibility_date": "2026-05-01",
  "compatibility_flags": ["nodejs_compat"],

  "durable_objects": {
    "bindings": [
      { "name": "Orchestrator", "class_name": "OrchestratorAgent" }
    ]
  },

  "migrations": [
    {
      "tag": "v1",
      "new_sqlite_classes": ["OrchestratorAgent"]
    }
  ],

  "r2_buckets": [
    {
      "binding": "SNAPSHOTS",
      "bucket_name": "competitor-pulse-snapshots"
    }
  ],

  "ai": {
    "binding": "AI"
  },

  "vars": {
    "CF_ACCOUNT_ID": "REPLACE_WITH_ACCOUNT_ID",
    "AI_GATEWAY_SLUG": "competitor-pulse",
    "BROWSER_RUN_BASE": "https://api.cloudflare.com/client/v4/accounts"
  },

  "triggers": {
    "crons": ["*/30 * * * *"]
  },

  "observability": {
    "enabled": true
  }
}
```

## Apéndice B — Estructura de carpetas

```
competitor-pulse/
├── wrangler.jsonc
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts              ← Worker entry + Hono router
│   ├── orchestrator.ts       ← OrchestratorAgent DO
│   ├── scraper-agent.ts      ← ScraperAgent (sub-agent)
│   ├── llm.ts                ← OpenRouter via AI Gateway helper
│   ├── browser-run.ts        ← Browser Run REST client
│   ├── diff.ts               ← Diff utility
│   ├── ssrf-filter.ts        ← URL validation
│   ├── auth.ts               ← Token middleware
│   └── types.ts              ← Shared types
├── frontend/
│   ├── vite.config.ts
│   ├── src/
│   │   ├── App.tsx
│   │   ├── components/
│   │   │   ├── UrlList.tsx
│   │   │   ├── AddUrlModal.tsx
│   │   │   ├── UrlDetail.tsx
│   │   │   ├── DiffView.tsx
│   │   │   ├── StatsBar.tsx
│   │   │   └── EventToast.tsx
│   │   ├── hooks/
│   │   │   └── useAgent.ts
│   │   └── lib/
│   │       └── api.ts
├── docs/                     ← este conjunto de MD
└── README.md
```

## Apéndice C — Checklist final pre-demo

24 h antes:

- [ ] URL pública accesible desde celular (sin caché ni VPN)
- [ ] 5 URLs sembradas con ≥3 cambios históricos cada una
- [ ] Video backup grabado (3 min)
- [ ] Slides finales en PDF + en cloud (Google Slides)
- [ ] Repo público con README
- [ ] PDF documento final subido a Canvas
- [ ] Cuentas demo: token guardado en cada laptop del equipo
- [ ] Plan B si WiFi T216 falla: hotspot móvil prearmado

Día demo (9:50 AM):

- [ ] Llegar 15 min antes
- [ ] Abrir dashboard + slides + repo en pestañas separadas
- [ ] Tener `wrangler tail` corriendo para mostrar logs en vivo
- [ ] Hacer "Run Now" inicial para tener data fresca
