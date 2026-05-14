# Evaluación de escalabilidad — CompetitorPulse Lite

## 1. Características de escalabilidad por componente

| Componente | Modelo | Escalamiento natural | Límite teórico |
|---|---|---|---|
| Workers (HTTP API) | Stateless, V8 isolates | Horizontal automático en cada POP CF | Millones req/s globalmente |
| Browser Run (REST) | Pool gestionado | Cloudflare escala internamente | 10 req/s plan paid, ∞ plan enterprise |
| Orchestrator DO | Single instance | Vertical (1 instance singleton) | 1000 req/s soft limit, 1 GB SQLite free / 10 GB paid |
| ScraperAgent DO | Multi instance (1 por URL) | Horizontal — ∞ instances | Sin límite per-namespace |
| R2 storage | Object store | Horizontal por bucket | TB sin tocar arquitectura |
| AI Gateway | Edge proxy | Horizontal | ~ Workers limits |
| OpenRouter (free) | Externo | Fixed quota | 20 req/min, 200 req/día |
| Pages | CDN estático | Global edge | ∞ |

## 2. Niveles de paralelismo (defendibles ante profesor)

### Nivel 1 — Fan-out scraping (horizontal)

`Promise.all` sobre N sub-agents:

```ts
async runRound() {
  const urls = this.sql<URL>`SELECT id, url FROM watched_urls WHERE status = 'active'`;
  const results = await Promise.all(
    urls.map(u =>
      this.subAgent<ScraperAgent>("scraper", u.id).scrape(u.url)
    )
  );
}
```

**Ganancia:** tiempo total = max(t_scrape_i), no sum. Si cada scrape tarda 2 s y hay 10 URLs:

- Secuencial: 20 s
- Paralelo: ~2.5 s (limitado por slot de browser concurrent)

**Cuello de botella:** rate limit Browser Run. En free plan ~3 req/s, así que 10 URLs ≈ 3-4 s. En paid 10 req/s, ≈ 1-2 s.

### Nivel 2 — Fan-out LLM summarization

```ts
const changed = results.filter(r => r.changed);
const summaries = await Promise.all(
  changed.map(c => summarize(c.diff))
);
```

**Ganancia:** M cambios resumidos simultáneo. Si cada llamada LLM tarda 5 s:

- Secuencial: 5M segundos
- Paralelo: ~5 s

**Cuello:** rate limit OpenRouter free (20 req/min). Si M=20 cambios, podemos disparar todos, pero el modelo procesa con cola interna.

### Nivel 3 — Edge geográfico

Cada Worker request se ejecuta en el POP más cercano al usuario (>300 ciudades). Latencia base <50 ms desde Latinoamérica al edge CF.

- DO se ancla a primera región que lo invoca (heurística CF)
- Subsequent requests al mismo DO viajan a esa región
- Optimización futura: Smart Placement para co-ubicar DO con backend frecuente

### Nivel 4 — I/O concurrente intra-agente

Dentro de `ScraperAgent.scrape()`:

```ts
async scrape(url: string) {
  // Browser Run (red externa) + lectura local en paralelo
  const [browserRes, prev] = await Promise.all([
    fetch(BROWSER_RUN_URL, { method: "POST", body: JSON.stringify({ url }) }),
    this.sql`SELECT hash FROM snapshots ORDER BY ts DESC LIMIT 1`
  ]);

  const md = (await browserRes.json()).result;
  const hash = await sha256(md);

  if (prev[0]?.hash === hash) return { changed: false };

  // R2 write + SQLite write en paralelo
  await Promise.all([
    this.env.SNAPSHOTS.put(`snapshots/${this.urlId}/${ts}.md`, md),
    this.sql`INSERT INTO snapshots (ts, hash, r2_key) VALUES (${ts}, ${hash}, ${r2Key})`
  ]);

  return { changed: true, diff: computeDiff(prev[0]?.content ?? "", md) };
}
```

## 3. Cuellos de botella identificados y mitigaciones

### CB-1: Orchestrator es single instance

**Problema:** Todo el coordination pasa por un solo DO. A escala >1000 URLs, podría saturarse (soft limit 1000 req/s).

**Plan de mitigación:**

- Sharding por hash de URL: `idFromName("shard-" + (hash(url) % N))`
- Cada shard maneja ~1000 URLs
- Tabla global `watched_urls` se mantiene en metadata table (D1) si crecemos

### CB-2: Browser Run rate limit

**Problema:** Free plan 3 req/s; con 100 URLs cada 30 min se cumple, pero 1000 URLs no.

**Plan de mitigación:**

- Upgrade Workers Paid: 10 req/s
- Enterprise: rate limits negociables
- Implementar **Queue** entre Orchestrator y ScraperAgents para throttling controlado:

```ts
import { Queue } from "cloudflare:workers";
await this.env.SCRAPE_QUEUE.send({ urlId, url });
// Consumer corre con concurrency limit configurable
```

### CB-3: OpenRouter free quota

**Problema:** 200 req/día. Con 100 URLs y 5% cambian = 5 calls/round × 48 rounds = 240/día.

**Plan de mitigación:**

- Cache en AI Gateway (diff idéntico → respuesta cacheada gratis)
- Fallback a Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) cuando free agotada — Workers AI tiene cuota propia
- Multi-key rotation (varios accounts OpenRouter)
- Upgrade paid OpenRouter ($1/1M tokens en modelos cheap)

### CB-4: WebSocket connections per DO

**Problema:** Soft limit ~100 connections concurrent por DO.

**Plan de mitigación:**

- Sharding de connections: usar [PartyKit pattern](https://docs.partykit.io/) — Orchestrator delega WS a "RoomAgent" especializado
- Para producción: dedicated DO para WS broadcasting, separate del DO con SQLite

### CB-5: SQLite size en Orchestrator

**Problema:** 1 GB free / 10 GB paid. Con `change_events` históricos infinitos podríamos llenarlo.

**Plan de mitigación:**

- Retention policy (7 días para snapshots, 90 días para events)
- Archivo a R2 (más barato) cuando event >30 días
- D1 para queries cross-shard

### CB-6: Cron concurrency

**Problema:** Si un round tarda >30 min, el siguiente se solapa.

**Plan de mitigación:**

- Lock en SQLite: `INSERT INTO locks ON CONFLICT DO NOTHING` antes de empezar round
- Si lock activo > timeout, soltar y empezar nuevo
- Métricas: alertar si `round_duration > 25 min`

## 4. Plan de crecimiento (escala paso a paso)

### Demo / desarrollo (5 URLs, 1 usuario)

Arquitectura actual. Free tier en todo lo que se pueda. Costo: ~$5/mes (Workers Paid).

### Producción inicial (100 URLs, 10 usuarios)

- Sin cambios arquitectónicos
- AI Gateway caché activada con TTL 1 hora
- Logs structured + alertas en errores >5%
- Costo: ~$15/mes (Workers Paid + Browser Run usage)

### Escala media (1k URLs, 100 usuarios)

- Sharding Orchestrator por hash URL (10 shards)
- Queue entre Orchestrator y Scrapers
- D1 para metadata cross-shard
- Cloudflare Access para auth real
- Workers AI fallback (cuota más alta que OpenRouter free)
- Costo: ~$80/mes

### Escala grande (10k URLs, 1k usuarios)

- Workflows para pipelines con retries durables
- Vectorize para búsqueda semántica
- Hyperdrive si conectamos Postgres externo
- Email Workers para notificaciones
- OpenRouter paid + multi-provider fallback
- Costo: ~$500/mes (dominado por Browser Run uso)

### Escala enterprise (100k+ URLs)

- Multi-region active-active (DO replication)
- Custom Browser Run quota negociado con CF
- Pipelines de streaming a R2 Data Catalog (Iceberg)
- R2 SQL para analytics históricos
- Análisis de tendencias con Workers AI
- Costo: depende, $5k-$50k/mes

## 5. Patrones de escalamiento usados

### Sharding por consistent hash

```ts
function shardId(urlId: string, shards: number = 10): string {
  const hash = parseInt(urlId.slice(0, 8), 16);
  return `shard-${hash % shards}`;
}

const stub = env.Orchestrator.get(env.Orchestrator.idFromName(shardId(urlId)));
```

### Fan-out / fan-in

Patrón ya implementado en `runRound()` con `Promise.all`.

### Bulkhead

ScraperAgent aislado por URL: si una URL falla repetidamente (timeout, 403), no afecta a las demás. Cada sub-agent tiene su propio estado y manejo de errores.

### Circuit breaker (post-MVP)

```ts
class ScraperAgent {
  private failureCount = 0;
  async scrape(url: string) {
    if (this.failureCount > 5) {
      throw new Error("circuit_open");
    }
    try {
      const r = await this.actualScrape(url);
      this.failureCount = 0;
      return r;
    } catch (e) {
      this.failureCount++;
      throw e;
    }
  }
}
```

### Caché en cascada

1. AI Gateway cache (LLM responses)
2. SQLite hash check (skip si markdown idéntico)
3. R2 ETag (idempotent put)

## 6. Métricas observables

Visibles en dashboard CF + nuestro dashboard:

| Métrica | Donde se ve | Indica |
|---|---|---|
| Worker requests/s | CF Analytics | Carga HTTP |
| DO CPU time | CF Analytics | Carga compute orchestrator |
| Browser Run sessions | CF Browser Run | Quota usada |
| AI Gateway logs | CF AI Gateway | Costo + cache hit rate |
| R2 storage GB | CF R2 | Crecimiento storage |
| Custom: `total_changes` | nuestro dashboard | Tasa detección cambios |
| Custom: `round_duration_ms` | logs structured | Salud del cron |

## 7. Comparación vs alternativas no-edge

| Aspecto | CompetitorPulse Lite (CF) | Stack tradicional (AWS) |
|---|---|---|
| Cold start | <5 ms (V8 isolate) | 500-3000 ms (Lambda) |
| Scale-to-zero | Sí, automático | Sí, Lambda |
| Stateful coordination | DO built-in | DynamoDB + SQS + Lambda (manual) |
| Browser pool | Managed (Browser Run) | EC2 + chromium (DIY) o ScraperAPI ($$$) |
| WebSocket | DO built-in | API Gateway + Lambda (limited) |
| Cost @ 1k URLs/30min | ~$15/mes | ~$50-150/mes |
| Geográfico | 300+ POPs auto | Multi-region complejo |

Cloudflare gana en **latencia, simplicidad operacional, costo a baja escala**. Pierde en **vendor lock-in** y **opciones de modelos LLM** (pero AI Gateway mitiga).

## 8. Pruebas de carga (plan post-MVP)

Para validar escalamiento real:

```bash
# k6 load test
k6 run --vus 100 --duration 5m loadtest.js
```

Métricas a medir:

- p50, p95, p99 latency GET `/api/urls`
- Throughput `/api/run-now`
- Tiempo `runRound()` con N=10, 50, 100 URLs
- Connection ramp WebSocket: 10 → 100 conexiones

Objetivos demo:

- p95 GET < 200 ms
- runRound(10 URLs) < 10 s
- WS broadcast latency < 100 ms

## 9. Resumen de defensas ante preguntas frecuentes del profesor

> "¿Y si tienes 10000 URLs?"

→ Sharding Orchestrator por hash, Queue entre orquestador y scrapers, upgrade a paid plan. Arquitectura cambia mínimo, solo añadimos sharding wrapper.

> "¿Qué pasa si Cloudflare cae?"

→ Multi-region en DO (replication próximamente). Para fallback total, podríamos exportar snapshots a R2 cross-region (gratis dentro de R2). Demo es single point por design.

> "¿Por qué no microservices clásico?"

→ Edge runtime elimina coordinator overhead. DO da estado + compute en mismo proceso. Menos red, menos latencia, menos boilerplate.

> "¿Cómo manejas backpressure?"

→ Promise.all bloquea hasta que termine todo el batch. Browser Run pool rechaza con 429 si nos pasamos. Implementaríamos Queue + concurrency limit como next step.

> "¿Y si OpenRouter free se acaba?"

→ AI Gateway dynamic routing: fallback automático a Workers AI Llama 3.3 70B (cuota separada). Multi-provider redundancy built-in.
