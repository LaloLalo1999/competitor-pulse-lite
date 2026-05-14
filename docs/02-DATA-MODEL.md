# Modelo de datos — CompetitorPulse Lite

## 1. SQLite global (en Orchestrator DO)

Tabla maestra accesible a toda la app vía Orchestrator.

```sql
-- Tabla de URLs registradas
CREATE TABLE IF NOT EXISTS watched_urls (
  id           TEXT PRIMARY KEY,         -- uuid v4
  url          TEXT NOT NULL UNIQUE,
  label        TEXT,                     -- nombre descriptivo
  created_at   INTEGER NOT NULL,         -- epoch ms
  last_scraped_at INTEGER,
  last_hash    TEXT,                     -- hash del último markdown
  last_changed_at INTEGER,
  status       TEXT DEFAULT 'active'     -- active | paused | error
);

CREATE INDEX idx_watched_status ON watched_urls(status);

-- Tabla de eventos de cambio (resumen agregado)
CREATE TABLE IF NOT EXISTS change_events (
  id            TEXT PRIMARY KEY,
  url_id        TEXT NOT NULL,
  detected_at   INTEGER NOT NULL,
  prev_hash     TEXT,
  new_hash      TEXT NOT NULL,
  diff_size     INTEGER,                 -- líneas añadidas + removidas
  r2_key_prev   TEXT,                    -- key R2 snapshot anterior
  r2_key_new    TEXT NOT NULL,
  summary       TEXT,                    -- resumen IA
  model_used    TEXT,                    -- ej: "google/gemma-4-31b-it:free"
  FOREIGN KEY (url_id) REFERENCES watched_urls(id)
);

CREATE INDEX idx_change_url_time ON change_events(url_id, detected_at DESC);

-- Estadísticas globales (counters)
CREATE TABLE IF NOT EXISTS stats (
  key   TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
-- Keys: 'total_scrapes', 'total_changes', 'total_llm_calls'
```

## 2. SQLite local (en cada ScraperAgent sub-agent)

Cada sub-agent tiene su propio SQLite aislado (facet DO).

```sql
CREATE TABLE IF NOT EXISTS snapshots (
  ts         INTEGER PRIMARY KEY,        -- epoch ms único por agente
  hash       TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  r2_key     TEXT NOT NULL,
  http_status INTEGER,
  fetch_ms   INTEGER                     -- duración del scrape
);

CREATE INDEX idx_snap_hash ON snapshots(hash);
```

## 3. R2 layout

Bucket: `competitor-pulse-snapshots`

```
snapshots/
  {url_id}/                              ← uuid de watched_urls
    2026-05-14T15-30-00.md               ← markdown completo
    2026-05-14T15-30-00.meta.json        ← metadata
    2026-05-14T16-00-00.md
    2026-05-14T16-00-00.meta.json
    ...

diffs/                                   ← opcional, computado on-demand
  {change_event_id}.diff.txt
```

### Formato `.meta.json`

```json
{
  "url": "https://vercel.com/pricing",
  "url_id": "abc-123",
  "scraped_at": 1747234567890,
  "hash_sha256": "ab12...",
  "size_bytes": 4521,
  "http_status": 200,
  "browser_run_ms": 2341,
  "user_agent": "Mozilla/5.0 ... CloudflareBrowserRun"
}
```

## 4. Política de retención

- **R2 snapshots:** TTL 7 días. Cleanup vía cron diario (Worker `scheduled`)
- **SQLite snapshots local:** retener últimos 50 por URL, DELETE old via cron
- **change_events:** retener todos (audit log)

## 5. Contratos JSON (API)

### `GET /api/urls` → 200

```json
{
  "urls": [
    {
      "id": "abc-123",
      "url": "https://vercel.com/pricing",
      "label": "Vercel pricing",
      "status": "active",
      "last_scraped_at": 1747234567890,
      "last_changed_at": 1747200000000,
      "latest_summary": "Vercel aumentó precio del plan Pro de $20 a $25/mes..."
    }
  ]
}
```

### `POST /api/urls` body

```json
{
  "url": "https://competitor.com/pricing",
  "label": "Competitor pricing page"
}
```

### `POST /api/urls` → 201

```json
{ "id": "uuid-new", "url": "...", "scraped_immediately": true }
```

### `POST /api/run-now` → 202

```json
{ "started_at": 1747234567890, "urls_count": 5 }
```

### `GET /api/urls/:id/history?limit=20` → 200

```json
{
  "url_id": "abc-123",
  "events": [
    {
      "id": "evt-1",
      "detected_at": 1747234567890,
      "diff_size": 12,
      "summary": "Cambio en sección hero...",
      "r2_keys": {
        "prev": "snapshots/abc-123/2026-05-14T15-30-00.md",
        "new":  "snapshots/abc-123/2026-05-14T16-00-00.md"
      }
    }
  ]
}
```

### `GET /api/urls/:id/diff/:event_id` → 200 (text/plain)

Devuelve diff unificado tipo `git diff`:

```
--- a/snapshots/abc-123/2026-05-14T15-30-00.md
+++ b/snapshots/abc-123/2026-05-14T16-00-00.md
@@ -42,7 +42,7 @@
 ## Pro Plan
-$20/month
+$25/month
 Includes unlimited deployments...
```

## 6. WebSocket protocol

Endpoint: `wss://{worker}.workers.dev/api/live`

### Mensajes server → cliente

```json
// On connect — snapshot inicial
{ "type": "init", "data": { "urls": [...], "stats": {...} } }

// Round started
{ "type": "round_started", "data": { "ts": 1747234567890, "urls_count": 5 } }

// URL scraping
{ "type": "url_scraping", "data": { "url_id": "abc-123" } }

// Change detected
{
  "type": "change_detected",
  "data": {
    "url_id": "abc-123",
    "url": "https://vercel.com/pricing",
    "event_id": "evt-1",
    "summary": "...",
    "diff_size": 12,
    "detected_at": 1747234567890
  }
}

// Round done
{ "type": "round_done", "data": { "ts": 1747234567990, "changes_count": 2 } }

// Error per URL
{ "type": "url_error", "data": { "url_id": "abc-123", "error": "Browser Run timeout" } }
```

### Mensajes cliente → server (opcional)

```json
// Trigger run now
{ "type": "run_now" }

// Subscribe a URL específica (filtros futuros)
{ "type": "subscribe", "data": { "url_id": "abc-123" } }
```

## 7. Algoritmo de diff

Simple line-based diff usando librería `diff` (npm, ~10KB):

```ts
import { diffLines } from "diff";

function computeDiff(prev: string, current: string): {
  diff: string,
  addedLines: number,
  removedLines: number
} {
  const changes = diffLines(prev, current);
  let added = 0, removed = 0;
  const out: string[] = [];

  for (const ch of changes) {
    if (ch.added) {
      added += ch.count ?? 0;
      out.push(...ch.value.split("\n").map(l => "+ " + l));
    } else if (ch.removed) {
      removed += ch.count ?? 0;
      out.push(...ch.value.split("\n").map(l => "- " + l));
    }
    // Context lines ignored to keep diff small
  }

  return { diff: out.join("\n"), addedLines: added, removedLines: removed };
}
```

### Filtro de cambios triviales

Ignorar cambio si:

- `addedLines + removedLines < 3` (probable timestamp/contador)
- diff contiene solo regex de fechas/horas
- diff < 50 bytes
