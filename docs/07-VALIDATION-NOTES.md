# Notas de validación — Investigación de documentación oficial

Este documento registra las verificaciones hechas contra documentación Cloudflare y OpenRouter el **14 de mayo de 2026** para asegurar que el PRD es ejecutable.

---

## 1. Browser Run / Browser Rendering

### Confirmado: Quick Actions REST endpoints disponibles

Fuente: `https://developers.cloudflare.com/browser-run/quick-actions/`

Endpoints disponibles:

- `/content` — HTML raw
- `/screenshot` — captura PNG/JPEG
- `/pdf` — render PDF
- **`/markdown`** ← usamos este
- `/snapshot` — DOM snapshot
- `/scrape` — extracción por selectores CSS
- **`/json`** — extracción estructurada con AI (Llama 3.3 70B builtin)
- `/links` — extrae todos los links
- `/crawl` — crawler multi-página

### Confirmado: rate limits actuales

Fuente: changelog Cloudflare `2026-03-04-br-rest-api-limit-increase`

- **Workers Paid:** 10 req/s (600/min)
- **Workers Free:** menor — Cloudflare no publica exacto, ~3 req/s razonable

### Confirmado: Browser Run renombrado de "Browser Rendering"

Producto se llama oficialmente **Browser Run** desde Q1 2026. Antiguo nombre persiste en bindings + URLs API por compatibilidad. Usaremos "Browser Run" en docs/presentación.

### Endpoint REST validado

```
POST https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/browser-rendering/markdown
Authorization: Bearer {TOKEN}
Content-Type: application/json

{ "url": "https://example.com" }
```

Path conserva `browser-rendering` por compatibilidad.

---

## 2. OpenRouter

### Confirmado: integración nativa en Cloudflare AI Gateway

Fuente: `https://developers.cloudflare.com/ai-gateway/usage/providers/openrouter/`
Changelog: `2024-11-28` — OpenRouter añadido como provider

Endpoint:

```
https://gateway.ai.cloudflare.com/v1/{ACCOUNT_ID}/{GATEWAY_ID}/openrouter/v1/chat/completions
```

Auth headers:

- `Authorization: Bearer {OPENROUTER_TOKEN}`
- `cf-aig-authorization: Bearer {CF_AIG_TOKEN}` (opcional pero recomendado)

Formato OpenAI-compatible (chat completions API).

### Confirmado: modelos free disponibles (mayo 2026)

Fuente: `https://openrouter.ai/collections/free-models`

Sufijo `:free` identifica modelos gratuitos. Identificados:

- `nvidia/nemotron-3-super-120b:free` — 120B params, 1M context
- `openai/gpt-oss-120b:free` — 117B MoE con chain-of-thought
- `google/gemma-4-31b-it:free` — 30.7B multimodal
- `nvidia/nemotron-3-nano-30b-a3b:free` — MoE pequeño
- `inclusionai/ring-2.6-1t:free` — thinking model
- **`openrouter/free`** — router auto que selecciona free model disponible

### Rate limits free tier OpenRouter

Fuente: documentación general OpenRouter + comunidad

- ~20 requests/minuto
- ~200 requests/día
- Sin tarjeta de crédito requerida

**Implicación:** suficiente para demo. Si demo necesita más calls, agregar tarjeta y usar modelos cheap pagados (Gemini Flash Lite, Llama 3 8B, etc.) — costo <$1.

### Decisión: usar `openrouter/free` como modelo principal

Razones:

1. Router auto selecciona modelo free disponible (resilience built-in)
2. Si un modelo free se cae, fallback transparente
3. No quedamos atados a un modelo específico

Fallback: si el router falla, hardcode a `google/gemma-4-31b-it:free` (balance calidad/velocidad).

---

## 3. Cloudflare Agents SDK

### Confirmado: SDK v0.x disponible y estable

Fuente: `https://developers.cloudflare.com/agents/`

Package: `agents` (npm)

```bash
npm install agents
```

### Confirmado: API `subAgent()` para multi-agente

Fuente: `https://developers.cloudflare.com/agents/api-reference/sub-agents/`

```ts
class Orchestrator extends Agent<Env> {
  async someMethod() {
    const child = this.subAgent<ChildAgent>("child-name");
    await child.doWork();
  }
}
```

Características:

- Solo el agente padre necesita binding DO + migration
- Sub-agents son "facets" del mismo DO (comparten máquina, SQLite aislado)
- `onStart()` del child se dispara en primer `subAgent()` call

### Configuración requerida

```jsonc
{
  "compatibility_flags": ["nodejs_compat"],
  "durable_objects": {
    "bindings": [{ "name": "Orchestrator", "class_name": "OrchestratorAgent" }]
  },
  "migrations": [
    { "tag": "v1", "new_sqlite_classes": ["OrchestratorAgent"] }
  ]
}
```

### `keepAlive()` para operaciones largas

DOs evictan después de ~70-140s inactividad. Para LLM streaming u operaciones largas:

```ts
const dispose = await this.keepAlive();
// ... operación larga ...
dispose();
```

`AIChatAgent` lo hace automático. Para nuestro `runRound()` (típicamente <30s) no es necesario, pero lo añadimos como defensa.

---

## 4. Durable Objects

### Confirmado: SQLite-backed DO en Free Plan

Fuente: changelog `2025-04-07-durable-objects-free-tier`

Free plan:

- 1 GB storage por DO
- Disponible sin tarjeta
- Tiers de compute y request count aplicables

Paid ($5/mes):

- 10 GB storage por DO
- Storage adicional billed (desde enero 2026)

### Confirmado: límites soft

Fuente: `https://developers.cloudflare.com/durable-objects/platform/limits/`

- 1000 req/s soft limit per DO instance
- `SQLITE_FULL` error si excede storage
- Reads + DELETEs siguen funcionando si está lleno
- Sin límite en número de DOs por namespace

### Confirmado: SQLite API `this.sql\`\``

Template literals con parameter binding automático:

```ts
const users = this.sql<User>`SELECT * FROM users WHERE id = ${id}`;
```

Protege contra SQL injection.

---

## 5. AI Gateway

### Confirmado: provider nativo OpenRouter

Configuración en dashboard:

1. AI Gateway → Create gateway → slug `competitor-pulse`
2. Activar authentication → genera CF AIG token
3. (Opcional) BYOK: almacenar OpenRouter token en gateway para no enviarlo en cada request

### Features aplicables al proyecto

| Feature | Beneficio |
|---|---|
| Logs | Cada call LLM con request/response/latency |
| Cache | Requests idénticos cacheados (TTL configurable) |
| Rate limiting | Throttle a nivel gateway |
| Dynamic routing | Fallback entre modelos/providers |
| Cost tracking | Tokens y $ visible en dashboard |
| Observability | Métricas agregadas |

### Endpoint OpenAI-compatible "compat"

Permite usar OpenAI SDK con cualquier provider:

```ts
const openai = new OpenAI({
  apiKey: env.OPENROUTER_TOKEN,
  baseURL: `https://gateway.ai.cloudflare.com/v1/${env.CF_ACCOUNT_ID}/competitor-pulse/openrouter`,
});

const r = await openai.chat.completions.create({
  model: "openrouter/free",
  messages: [...]
});
```

---

## 6. R2

### Confirmado: integración nativa Workers

Binding tipo `R2Bucket` con métodos `put`, `get`, `delete`, `list`. Sin egress fees. S3-compatible API también disponible.

### Patrón validado

```ts
await env.SNAPSHOTS.put(
  `snapshots/${urlId}/${ts}.md`,
  markdownContent,
  { httpMetadata: { contentType: "text/markdown" } }
);

const obj = await env.SNAPSHOTS.get(key);
const md = await obj?.text();
```

---

## 7. Cloudflare Pages

### Confirmado: deploy desde build local

```bash
npm run build  # → dist/
npx wrangler pages deploy dist --project-name competitor-pulse
```

URL pública automática: `https://competitor-pulse.pages.dev`

### Confirmado: integración React + WebSocket

Hook oficial Agents SDK React:

```tsx
import { useAgent } from "agents/react";

const agent = useAgent({ agent: "OrchestratorAgent", name: "global" });
// Devuelve socket-like interface
```

---

## 8. Secrets Store

### Confirmado: secretos via wrangler CLI

```bash
npx wrangler secret put BROWSER_RUN_TOKEN
# Prompt para pegar valor
```

Almacenados encriptados, accesibles vía `env.BROWSER_RUN_TOKEN`. Nunca en repo.

---

## 9. Riesgos identificados durante validación

| Riesgo | Detalle | Plan |
|---|---|---|
| Browser Run free podría ser <3 req/s real | No publicado oficialmente | Upgrade a Workers Paid ($5/mes) garantiza 10 req/s |
| `:free` model puede ser deprecated | OpenRouter cambia inventory | Usar `openrouter/free` router auto |
| DO `nodejs_compat` flag obligatorio | Sin él, agents falla | Configurar desde fase 0 |
| Agents SDK puede tener breaking changes | v0.x está pre-1.0 | Lockfile pinned a versión exacta |
| Diff library en Workers runtime | Algunas libs npm asumen Node | Verificar `diff` package puro JS — confirmado, sin deps Node |

---

## 10. Comandos de validación rápida

Para verificar antes de empezar Fase 0:

```bash
# Verificar wrangler instalado
npx wrangler --version  # >= 3.0

# Login
npx wrangler login

# Verificar plan
npx wrangler whoami

# Probar Browser Run con cURL
curl -X POST https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/browser-rendering/markdown \
  -H "Authorization: Bearer ${BROWSER_RUN_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com"}' | jq

# Probar OpenRouter via AI Gateway
curl -X POST https://gateway.ai.cloudflare.com/v1/${CF_ACCOUNT_ID}/competitor-pulse/openrouter/v1/chat/completions \
  -H "Authorization: Bearer ${OPENROUTER_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"model":"openrouter/free","messages":[{"role":"user","content":"Say hi"}]}' | jq
```

Si ambos cURL devuelven respuestas exitosas, el stack está listo.

---

## 11. Fuentes consultadas

- Cloudflare Docs (MCP search):
  - browser-run/quick-actions
  - browser-run/puppeteer
  - ai-gateway/usage/providers/openrouter
  - ai-gateway/configuration/custom-providers
  - ai-gateway/features/dynamic-routing
  - agents/api-reference/sub-agents
  - agents/api-reference/configuration
  - durable-objects/platform/limits
  - durable-objects/release-notes
  - workers-ai/configuration/open-ai-compatibility
  - queues/tutorials/web-crawler-with-browser-run
- OpenRouter docs:
  - openrouter.ai/collections/free-models
  - openrouter.ai/docs/api-reference
- Changelogs CF:
  - 2026-03-04 Browser Run rate limit increase
  - 2025-04-07 Durable Objects Free plan
  - 2024-11-28 OpenRouter AI Gateway provider
