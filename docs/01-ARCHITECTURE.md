# Arquitectura — CompetitorPulse Lite

## 1. Vista general

```
┌─────────────────────────────────────────────────────────────────┐
│                    CLOUDFLARE EDGE (300+ POPs)                  │
│                                                                 │
│  ┌──────────────┐         ┌─────────────────────────────────┐  │
│  │   Pages      │◄────────│  Worker API (Hono router)       │  │
│  │ React + WS   │  HTTPS  │  - POST /api/urls               │  │
│  │ Dashboard    │  +      │  - POST /api/run-now            │  │
│  │              │  WS     │  - GET  /api/urls               │  │
│  └──────┬───────┘         │  - WS   /api/live               │  │
│         │                 └────────────┬────────────────────┘  │
│         │                              │                        │
│         │                              ▼                        │
│         │              ┌─────────────────────────────────────┐ │
│         │              │  OrchestratorAgent (Durable Object) │ │
│         │              │  ─ SQLite local (URLs, snapshots)   │ │
│         │              │  ─ WebSocket hub (broadcast)        │ │
│         │              │  ─ Alarm/cron trigger every 30 min  │ │
│         │              └────────────┬────────────────────────┘ │
│         │                           │                          │
│         │            Promise.all (PARALELISMO L1) ──┐          │
│         │                           │               │          │
│         │              ┌────────────┼───────────────┼────────┐ │
│         │              ▼            ▼               ▼        │ │
│         │     ┌─────────────┐ ┌─────────────┐ ┌─────────────┐│ │
│         │     │ScraperAgent │ │ScraperAgent │ │ScraperAgent ││ │
│         │     │ subAgent #1 │ │ subAgent #2 │ │ subAgent #N ││ │
│         │     │ (facet DO)  │ │ (facet DO)  │ │ (facet DO)  ││ │
│         │     └──────┬──────┘ └──────┬──────┘ └──────┬──────┘│ │
│         │            │               │               │       │ │
│         │            └───────┬───────┴───────────────┘       │ │
│         │                    │                               │ │
│         │           Promise.all (PARALELISMO L2)             │ │
│         │                    ▼                               │ │
│         │            ┌──────────────┐                        │ │
│         │            │SummarizerAgnt│                        │ │
│         │            │  (LLM calls) │                        │ │
│         │            └──────┬───────┘                        │ │
│         │                   │                                │ │
│         │                   └────► broadcast WS ─────────────┘ │
│         │                                                      │
│         └──────────────────────────────────────────────────────┘
│                                                                  │
│  ┌──────────────────┐  ┌────────────┐  ┌──────────────────┐    │
│  │  Browser Run     │  │   R2       │  │ AI Gateway       │    │
│  │  (REST Quick     │  │ snapshots/ │  │      ↓           │    │
│  │   Actions)       │  │ {url}/     │  │  OpenRouter      │    │
│  │  POST /markdown  │  │ {ts}.md    │  │  (free models)   │    │
│  └──────────────────┘  └────────────┘  └──────────────────┘    │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

## 2. Componentes

### 2.1 Frontend — Pages (React)

- Stack: React + Vite + TanStack Query + shadcn/ui
- Hosting: Cloudflare Pages (deploy desde GitHub o `wrangler pages deploy`)
- Conexión a backend:
  - HTTP REST para CRUD URLs y `Run Now`
  - WebSocket vía `useAgent` hook (Agents SDK React) para realtime
- Vistas:
  - **Lista URLs** (estado, último cambio, resumen IA inline)
  - **Detalle URL** (timeline snapshots, diff side-by-side)
  - **Add URL** (modal con validación)
  - **Stats bar** (URLs, scrapes, cambios, latencia)

### 2.2 Worker API (entry point)

- Stack: TypeScript + Hono router (~3 KB, edge-optimized)
- Responsabilidades:
  - Routing HTTP entrante a métodos del Orchestrator DO
  - Validación de inputs (Zod)
  - Auth simple por header (`X-Auth-Token`)
  - Filtro SSRF para URLs entrantes
- No mantiene estado — todo va al Orchestrator DO

### 2.3 OrchestratorAgent (Durable Object padre)

Extiende `Agent` del Cloudflare Agents SDK (extiende `DurableObject`).

Una sola instancia única (singleton) — `idFromName("global")`. Concentra:

- **Estado autoritativo**: tabla `watched_urls` (id, url, label, created_at, last_scraped_at)
- **WebSocket hub**: lista de conexiones activas (`this.connections`)
- **Cron alarm**: cada 30 min dispara `runRound()`
- **Lógica fan-out**: invoca sub-agents en paralelo

Métodos públicos:

- `addUrl(url, label)` — registra URL
- `listUrls()` — lista actual con estado
- `runRound()` — ciclo completo de scraping
- `runNow()` — variante manual de `runRound()`
- `onConnect(conn)` — handshake WS
- `alarm()` — invocado por DO cron

### 2.4 ScraperAgent (sub-agent)

Sub-agent por URL — `this.subAgent("scraper", urlId)`. Cada uno:

- SQLite aislado para historial local
- Sin lógica de coordinación (single responsibility)
- Método `scrape(url)`:
  1. `fetch` a Browser Run `/markdown` Quick Action
  2. Calcula hash sha256 del markdown
  3. Lee último snapshot local
  4. Si hash igual → devuelve `{ changed: false }` rápido
  5. Si hash diferente → guarda en R2 + SQLite, genera diff, devuelve `{ changed: true, diff, urlId }`

### 2.5 SummarizerAgent (sub-agent o método)

Implementado como método del Orchestrator (simplifica vs sub-agent extra). Recibe lista de diffs en paralelo:

```ts
const summaries = await Promise.all(
  changes.map(c => this.summarize(c.diff))
);
```

`summarize()` hace fetch a AI Gateway → OpenRouter con modelo `:free`. Prompt:

```
Eres analista de competitive intel. Resume el siguiente cambio en
página de competidor en 2-3 oraciones, enfocándote en QUÉ cambió y
POR QUÉ es relevante para alguien que monitorea este competidor.

DIFF:
{diff}
```

### 2.6 Browser Run (Quick Actions REST)

Usado vía REST, NO via binding Puppeteer. Razones:

1. Cero código Puppeteer / Playwright
2. Pool de browsers gestionado por Cloudflare (transparente)
3. Render JS incluido por default
4. Endpoint `/markdown` devuelve markdown limpio (mejor para diff que HTML)
5. Endpoint `/json` opcional con AI extraction si necesitamos campos estructurados

Request:

```
POST https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/browser-rendering/markdown
Authorization: Bearer {BROWSER_RUN_TOKEN}
Content-Type: application/json

{ "url": "https://competitor.com/pricing" }
```

Response: `{ success: true, result: "# Pricing\n\n..." }`

### 2.7 R2 — Snapshots

Bucket: `competitor-pulse-snapshots`

Layout:

```
snapshots/
  {url_id}/
    {iso_timestamp}.md        ← snapshot completo
    {iso_timestamp}.meta.json ← metadata (hash, headers, status)
```

Beneficios:

- Storage barato sin egreso (vs S3)
- Auditoría / replay si necesitamos
- Posibilidad de diff visual histórico
- Backup natural si DO se corrompe

### 2.8 AI Gateway → OpenRouter

Por qué AI Gateway en medio:

- **Observabilidad**: logs de cada call LLM en dashboard CF
- **Caché**: requests idénticos cacheados (mismo diff → mismo summary gratis)
- **Rate limiting**: capa adicional vs límite OpenRouter
- **Fallback**: si OpenRouter falla, dynamic routing a Workers AI
- **Auth centralizada**: token CF AIG separa del token provider

Configuración:

- Gateway slug: `competitor-pulse`
- Provider: `openrouter` (nativo)
- Modelos preferidos (en orden de fallback):
  1. `openrouter/free` (router auto, selecciona modelo gratis disponible)
  2. `google/gemma-4-31b-it:free`
  3. `openai/gpt-oss-120b:free`
  4. `nvidia/nemotron-3-nano-30b-a3b:free`

Endpoint:

```
POST https://gateway.ai.cloudflare.com/v1/{ACCOUNT}/competitor-pulse/openrouter/v1/chat/completions
Authorization: Bearer {OPENROUTER_TOKEN}
cf-aig-authorization: Bearer {CF_AIG_TOKEN}
Content-Type: application/json
```

## 3. Niveles de paralelismo

Defendibles ante el profesor con código exacto:

### Nivel 1 — Scraping fan-out

```ts
async runRound() {
  const urls = this.sql<URL>`SELECT * FROM watched_urls`;
  // N peticiones a Browser Run salen simultáneas
  const results = await Promise.all(
    urls.map(u => this.subAgent<ScraperAgent>("scraper", u.id).scrape(u.url))
  );
}
```

N URLs procesadas en `O(max(t_i))` en lugar de `O(sum(t_i))`. Browser Run pool maneja concurrencia transparente.

### Nivel 2 — Resúmenes IA fan-out

```ts
const changed = results.filter(r => r.changed);
const summaries = await Promise.all(
  changed.map(c => this.summarize(c.diff))
);
```

M cambios resumidos en paralelo. OpenRouter free aguanta ~20 req/min.

### Nivel 3 — Edge geográfico

Workers ejecutan en el POP más cercano al request del usuario. Cada DO se ancla a una región, pero las llamadas externas (Browser Run, AI Gateway) salen del POP más eficiente. Cloudflare maneja routing inteligente.

### Nivel 4 — I/O paralelo dentro de cada agente

Dentro de un `ScraperAgent.scrape()`:

```ts
const [browserResult, prevSnapshot] = await Promise.all([
  fetch(BROWSER_RUN_URL, ...),
  this.sql`SELECT hash, content FROM snapshots WHERE url_id = ${id} ORDER BY ts DESC LIMIT 1`
]);
```

I/O independiente (fetch externo + query local) corre simultáneo.

## 4. Decisiones arquitectónicas clave (ADR resumidos)

### ADR-01: Browser Run REST vs Puppeteer SDK

**Decisión:** REST Quick Actions
**Por qué:** Cero código Puppeteer, sin binding `MYBROWSER`, sin manejo de browser lifecycle, render JS incluido, endpoint `/markdown` devuelve formato ideal para diff. Reduce código en ~70%.
**Trade-off:** menos control fino sobre interacciones. Aceptable para nuestro caso (no necesitamos clicks o login).

### ADR-02: Agents SDK vs Workflows vs raw DO

**Decisión:** Agents SDK
**Por qué:** Patrón `subAgent()` es ideal para multi-agente; WebSocket built-in via `this.connections`; schedule/alarm built-in. Workflows sería mejor para pipelines con retries durables, pero añade complejidad sin ganancia clara para nuestro scope.
**Trade-off:** menos durabilidad en falla mid-step que Workflows. Mitigado con idempotencia (hash check).

### ADR-03: OpenRouter vía AI Gateway vs Workers AI vs OpenRouter directo

**Decisión:** OpenRouter vía AI Gateway
**Por qué:** Gratis (modelos `:free`), modelos potentes (DeepSeek R1, Gemma 4), observabilidad CF, caché, fallback. Workers AI también gratis pero modelos más limitados. OpenRouter directo pierde observabilidad.
**Trade-off:** dependencia externa (OpenRouter). Mitigado con fallback a Workers AI vía AI Gateway dynamic routing.

### ADR-04: Diff a nivel markdown vs HTML

**Decisión:** Diff sobre markdown
**Por qué:** Markdown ya normaliza tags HTML, atributos, whitespace. Diff es semánticamente más relevante. Browser Run `/markdown` devuelve markdown limpio out-of-the-box.
**Trade-off:** perdemos info de styling. Para nuestro caso (cambios textuales) irrelevante.

### ADR-05: SQLite-per-agent (DO storage) vs D1 compartida

**Decisión:** SQLite en DO storage
**Por qué:** Co-locada con el agente, transactional, sin red, gratis hasta 1 GB en free plan. Cada sub-agent tiene su propia DB aislada — paralelismo natural. D1 sería opción si necesitáramos joins cross-URL frecuentes.
**Trade-off:** queries cross-agent requieren round-trip. Para dashboard agregado, Orchestrator concentra tabla maestra.

### ADR-06: WebSocket vía Durable Object vs SSE vs polling

**Decisión:** WebSocket vía Orchestrator DO
**Por qué:** Built-in en Agents SDK (`this.connections`, `onConnect`, broadcast). Bidireccional para acciones de UI. Persistente, low latency.
**Trade-off:** consume slot en DO. Aceptable para <100 clientes.

### ADR-07: Cron Trigger Worker vs DO Alarm

**Decisión:** DO Alarm (vía `this.schedule()`)
**Por qué:** Alarm se ejecuta dentro del propio Orchestrator (acceso directo a SQLite), sin coordinación adicional. Cron Trigger sería mejor para múltiples instancias paralelas — no es nuestro caso.
**Trade-off:** single instance bottleneck si crecemos. Plan de escalamiento: shardear URLs en múltiples Orchestrators.

## 5. Diagrama de flujo (caso UC-2)

```
[Cron Alarm 30min] ──► Orchestrator.runRound()
                              │
                              ├─► SELECT watched_urls (SQLite)
                              │
                              ├─► Promise.all([
                              │     scraper(url1).scrape(),
                              │     scraper(url2).scrape(),
                              │     scraper(url3).scrape()
                              │   ])
                              │       │
                              │       └─► cada scraper:
                              │             ├─► fetch Browser Run /markdown
                              │             ├─► sha256(md)
                              │             ├─► SELECT last snapshot (SQLite local)
                              │             ├─► if hash igual → return {changed: false}
                              │             ├─► R2.put(snapshot)
                              │             ├─► INSERT snapshot (SQLite local)
                              │             └─► diff(prev, current)
                              │
                              ├─► filter cambios
                              │
                              ├─► Promise.all([
                              │     summarize(diff1),
                              │     summarize(diff2)
                              │   ])
                              │       │
                              │       └─► fetch AI Gateway → OpenRouter
                              │             └─► JSON con summary
                              │
                              ├─► INSERT change_events (SQLite global)
                              │
                              └─► this.connections.forEach(c =>
                                    c.send({type: "changes", data: [...]})
                                  )
```

## 6. Stack de servicios — justificación matriz

| Servicio CF | ¿Por qué este y no otro? | Alternativa descartada |
|---|---|---|
| Workers | Compute edge serverless | Containers (over-kill para HTTP simple) |
| Agents SDK | Multi-agent + WS built-in | Raw DO (más boilerplate) |
| Durable Objects | Estado persistente + SQLite + coordination | KV (sin transactions) |
| Browser Run REST | Render JS sin código Puppeteer | Worker con Puppeteer (más complejo) |
| R2 | Object storage S3-compatible, sin egreso | KV (no diseñado para >25MB) |
| AI Gateway | Observabilidad + caché + fallback LLM | Llamar OpenRouter directo (sin observabilidad) |
| OpenRouter | Modelos free potentes | Workers AI (modelos menos potentes; usar como fallback) |
| Pages | Frontend con CI/CD desde Git | Hostear desde Worker (menos features) |
| Secrets Store | Gestión segura tokens API | Variables en wrangler.jsonc (commiteado, no seguro) |

## 7. Componentes futuros (post-MVP, mencionar en presentación)

- **Vectorize** para búsqueda semántica "qué cambios pasaron sobre pricing"
- **Workflows** para pipelines con retries durables si crecemos a >100 URLs
- **Queues** para desacoplar scraping si Browser Run rate limit nos pega
- **Email Workers** para notificaciones reales
- **Cloudflare Access** para auth de usuarios reales
- **Turnstile** anti-bot en form de registro
