# API Spec — CompetitorPulse Lite

## 1. Base URLs

- **Worker API:** `https://competitor-pulse.{subdomain}.workers.dev`
- **Dashboard:** `https://competitor-pulse.pages.dev`

## 2. Autenticación

Header en cada request:

```
X-Auth-Token: {DEMO_TOKEN}
```

`DEMO_TOKEN` es un string aleatorio compartido para la demo. Generado con `openssl rand -hex 32` y almacenado en Secrets Store. Validado por middleware en Worker.

WebSocket: token como query param `?token={DEMO_TOKEN}` durante handshake.

## 3. Endpoints HTTP

### Health check

```
GET /health
→ 200 { "status": "ok", "ts": 1747234567890 }
```

Sin auth. Útil para uptime monitors.

### Listar URLs monitoreadas

```
GET /api/urls
Headers: X-Auth-Token

→ 200
{
  "urls": [
    {
      "id": "abc-123",
      "url": "https://vercel.com/pricing",
      "label": "Vercel pricing",
      "status": "active",
      "last_scraped_at": 1747234567890,
      "last_changed_at": 1747200000000,
      "latest_summary": "..."
    }
  ],
  "stats": {
    "total_urls": 5,
    "total_scrapes": 142,
    "total_changes": 17
  }
}
```

### Agregar URL

```
POST /api/urls
Headers: X-Auth-Token, Content-Type: application/json
Body: { "url": "https://competitor.com/x", "label": "Competitor X" }

→ 201
{ "id": "uuid-new", "scraped_immediately": true }

→ 400  (URL inválida o filtrada por SSRF)
{ "error": "URL not allowed", "reason": "private_ip" }

→ 409  (URL ya existe)
{ "error": "URL already registered", "id": "existing-id" }
```

### Eliminar URL

```
DELETE /api/urls/:id
Headers: X-Auth-Token

→ 204 (vacío)
→ 404 si no existe
```

### Disparar scraping manual

```
POST /api/run-round
Headers: X-Auth-Token

→ 200
{
  "checked": 5,
  "changed": 2,
  "unchanged": 3,
  "errors": []
}
```

Es síncrono para la demo: ejecuta Browser Run, guarda snapshots en R2, calcula hash/diff y genera resumen LLM antes de responder.

### Eventos recientes

```
GET /api/events?limit=20
Headers: X-Auth-Token

→ 200
{
  "events": [
    {
      "id": "evt-1",
      "url_id": "abc-123",
      "url": "https://vercel.com/pricing",
      "label": "Vercel pricing",
      "detected_at": 1747234567890,
      "diff_size": 12,
      "summary": "Cambio en pricing del plan Pro de $20 a $25/mes",
      "model_used": "openrouter/free",
      "r2_key_new": "snapshots/abc-123/1747234567890-deadbeef.md"
    }
  ]
}
```

### Detalle de evento

```
GET /api/events/:eventId
Headers: X-Auth-Token

→ 200
{
  "event": {
    "id": "evt-1",
    "url_id": "abc-123",
    "url": "https://vercel.com/pricing",
    "label": "Vercel pricing",
    "detected_at": 1747234567890,
    "diff_size": 12,
    "summary": "Cambio en pricing del plan Pro de $20 a $25/mes",
    "model_used": "openrouter/free",
    "r2_key_new": "snapshots/abc-123/1747234567890-deadbeef.md",
    "diff_url": "/api/events/evt-1/diff",
    "snapshot_url": "/api/snapshots?key=snapshots%2Fabc-123%2F1747234567890-deadbeef.md",
    "previous_snapshot_url": null
  }
}

→ 404 { "error": "event_not_found" }
```

### Diff de un evento

```
GET /api/events/:eventId/diff
Headers: X-Auth-Token

→ 200 (text/plain)
[contenido del diff]

→ 404 { "error": "event_or_snapshot_not_found" }
```

### Snapshot raw

```
GET /api/snapshots?key=snapshots/{url_id}/{timestamp}-{hash}.md
# también soporta GET /api/snapshots/snapshots/{url_id}/{timestamp}-{hash}.md
Headers: X-Auth-Token

→ 200 (text/markdown)
[markdown del snapshot]

→ 400 { "error": "snapshot_key_required" }
→ 404 { "error": "snapshot_not_found" }
```

El Worker solo lee objetos cuyo key empiece con `snapshots/`, sin `..`, sin `//` y sin caracteres de control.

## 4. WebSocket

### Conexión

```
WSS /api/live?token={DEMO_TOKEN}
```

Sub-protocol: `competitor-pulse-v1`

### Mensajes

Ver [02-DATA-MODEL.md §6](02-DATA-MODEL.md) para schemas completos.

## 5. Validación de URLs (SSRF defense)

```ts
import { isIP } from "node:net";

function isAllowedUrl(rawUrl: string): { ok: boolean; reason?: string } {
  let u: URL;
  try { u = new URL(rawUrl); }
  catch { return { ok: false, reason: "invalid_url" }; }

  // Solo HTTPS
  if (u.protocol !== "https:") return { ok: false, reason: "https_required" };

  // Rechazar IPs literales
  if (isIP(u.hostname)) return { ok: false, reason: "ip_literal" };

  // Lista negra hostnames
  const blocked = ["localhost", "metadata.google.internal", "169.254.169.254"];
  if (blocked.includes(u.hostname)) return { ok: false, reason: "blocked_host" };

  // Sufijos privados
  if (u.hostname.endsWith(".local") || u.hostname.endsWith(".internal")) {
    return { ok: false, reason: "private_suffix" };
  }

  return { ok: true };
}
```

Adicionalmente: Cloudflare ya bloquea Browser Run a redes privadas en su lado.

## 6. Códigos HTTP usados

| Code | Significado |
|---|---|
| 200 | OK |
| 201 | Recurso creado |
| 202 | Aceptado (async) |
| 204 | Sin contenido |
| 400 | Bad request (validación) |
| 401 | Sin token |
| 403 | Token inválido |
| 404 | Recurso no existe |
| 409 | Conflict (duplicado) |
| 429 | Rate limit (URL register, no scrape) |
| 500 | Error interno |
| 502 | Browser Run / OpenRouter falló |
| 504 | Timeout upstream |

## 7. Rate limits internos

| Endpoint | Límite | Razón |
|---|---|---|
| `POST /api/urls` | 10 req/min por token | Evitar abuse de registro |
| `POST /api/run-round` | 1 req/min por token | Proteger Browser Run quota |
| `GET /api/urls/*` | sin límite | Read-only barato |
| WS conexiones | 100 simultáneas | DO `connections` limit |

Implementado vía WAF Rate Limit Rule (1 línea de config).

## 8. CORS

Worker permite solo origen del Pages deploy:

```ts
const ALLOWED_ORIGIN = "https://competitor-pulse.pages.dev";
// también añadir http://localhost:5173 en dev
```

Headers:

```
Access-Control-Allow-Origin: https://competitor-pulse.pages.dev
Access-Control-Allow-Methods: GET, POST, OPTIONS
Access-Control-Allow-Headers: X-Auth-Token, Content-Type
Access-Control-Max-Age: 86400
```

## 9. Ejemplo cURL extremo a extremo

```bash
# Agregar URL
curl -X POST https://competitor-pulse.workers.dev/api/urls \
  -H "X-Auth-Token: $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://vercel.com/pricing","label":"Vercel"}'

# Disparar scrape
curl -X POST https://competitor-pulse.workers.dev/api/run-round \
  -H "X-Auth-Token: $TOKEN"

# Listar resultados
curl https://competitor-pulse.workers.dev/api/urls \
  -H "X-Auth-Token: $TOKEN" | jq

# WebSocket (websocat)
websocat "wss://competitor-pulse.workers.dev/api/live?token=$TOKEN"
```
