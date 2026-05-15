---
title: "CompetitorPulse Lite — Documento Final"
subtitle: "Proyecto Final · Diseño de Sistemas Escalables · ITESO"
author: "Scalers 6 — Carlos Cervantes, Eduardo García, Sebastián García-Moreno"
date: "15 de mayo de 2026"
lang: es-MX
geometry: margin=1in
fontsize: 11pt
mainfont: Helvetica
---

# 1. Resumen ejecutivo

CompetitorPulse Lite es un sistema multi-agente para monitorear cambios en sitios web de competidores. El caso de uso principal es que un equipo de producto o marketing registre páginas públicas relevantes —por ejemplo pricing, changelog o landing pages— y reciba una señal cuando el contenido cambie. El sistema captura snapshots en markdown, calcula hashes SHA-256, genera diffs y resume el cambio con un modelo LLM usando Cloudflare AI Gateway y OpenRouter.

El proyecto se construyó como una solución serverless y edge-first sobre Cloudflare Workers. La decisión central fue usar un Worker HTTP stateless como entrada, un Durable Object con SQLite como coordinador persistente, R2 para snapshots históricos, Browser Rendering/Browser Run para convertir páginas con JavaScript a markdown, y AI Gateway para llamadas LLM observables y cacheables.

Información para entrega:

- Equipo: Scalers 6 — Carlos Cervantes, Eduardo García, Sebastián García-Moreno.
- Presentación: viernes 15 de mayo, 9:50 AM, T216.
- Duración requerida: 20 minutos.
- Repositorio: https://github.com/LaloLalo1999/competitor-pulse-lite
- Endpoint funcional desplegado: https://competitor-pulse.eduardo-lalo1999.workers.dev
- Health check público: https://competitor-pulse.eduardo-lalo1999.workers.dev/health
- URL de dashboard/frontend: https://competitor-pulse.pages.dev

# 2. Problema y objetivo

Los equipos que compiten en mercados SaaS necesitan detectar cambios públicos de competidores sin revisar manualmente decenas de páginas. Los cambios más útiles suelen ser pequeños: un precio nuevo, una oferta, un texto de posicionamiento, una feature movida de plan, o un claim legal/comercial actualizado.

Objetivo del MVP:

1. Registrar URLs públicas de competidores.
2. Ejecutar rondas programadas o manuales de scraping.
3. Guardar snapshot histórico de cada URL.
4. Detectar cambios mediante hash y diff.
5. Generar un resumen breve en español con enfoque de inteligencia competitiva.
6. Exponer API y dashboard para demo.

Fuera de alcance para MVP:

- Login a sitios privados de competidores.
- Scraping con interacción compleja tipo checkout.
- Alertas por email/Slack en producción.
- Multi-tenant real con usuarios y roles.
- Análisis semántico histórico con vector database.

# 3. Solución general

El flujo de la solución es:

1. El usuario registra una URL por API o dashboard.
2. El Worker valida autenticación, payload y SSRF.
3. El Worker delega al OrchestratorAgent, que persiste metadata en SQLite del Durable Object.
4. Cada 30 minutos, o con un botón manual, el orquestador ejecuta una ronda.
5. Para cada URL activa, el orquestador llama Browser Run `/markdown` para renderizar la página y obtener markdown limpio.
6. El sistema calcula SHA-256 del markdown. Si el hash es igual al último, se marca como sin cambio.
7. Si cambió, se guarda el snapshot en R2, se crea diff contra el snapshot anterior y se llama AI Gateway -> OpenRouter para resumir.
8. El evento se guarda en `change_events` y queda disponible para el dashboard/API.

La solución demuestra escalabilidad porque usa componentes administrados, stateless donde conviene, estado coordinado en Durable Objects, object storage barato para datos históricos y paralelismo explícito con `Promise.all`.

# 4. Arquitectura

![Diagrama de arquitectura](assets/architecture-diagram.png)

Componentes principales:

| Componente | Responsabilidad | Tecnología |
|---|---|---|
| Frontend | Dashboard de demo: URLs, stats, eventos y botón Run Now | React/Vite en Cloudflare Pages (`https://competitor-pulse.pages.dev`) |
| Worker API | Entrada HTTP, validación, auth, routing | Cloudflare Workers + Hono + Zod |
| OrchestratorAgent | Coordinación, estado autoritativo, cron, fan-out | Cloudflare Agents SDK + Durable Object SQLite |
| Browser Run | Renderizar páginas con JavaScript y convertir a markdown | Cloudflare Browser Rendering Quick Actions |
| R2 | Almacenar snapshots históricos | Cloudflare R2 |
| AI Gateway | Observabilidad, caching y routing de LLM | Cloudflare AI Gateway -> OpenRouter |
| Secrets Store | Gestión de tokens | Cloudflare Worker secrets |

Endpoints implementados o documentados:

- `GET /health`: público, health check sin secretos.
- `GET /api/urls`: lista URLs monitoreadas y stats; requiere `X-Auth-Token`.
- `POST /api/urls`: registra URL validada; requiere `X-Auth-Token`.
- `GET /api/events?limit=25`: lista eventos recientes; requiere `X-Auth-Token`.
- `GET /api/events/:eventId`: devuelve detalle de evento con URLs para diff/snapshots; requiere `X-Auth-Token`.
- `GET /api/events/:eventId/diff`: devuelve diff `text/plain` desde snapshots R2; requiere `X-Auth-Token`.
- `GET /api/snapshots?key=...`: devuelve snapshot markdown autenticado y valida prefijo `snapshots/`.
- `POST /api/run-round`: ejecuta una ronda manual; requiere `X-Auth-Token`.

# 5. Decisiones de diseño y arquitectura

## ADR-01: Cloudflare Workers como entrada HTTP

Decisión: usar Workers en lugar de un servidor Node/Express en VM.

Justificación: Workers ofrece despliegue global, cold start bajo, HTTPS automático, escala horizontal y costo bajo para un MVP. La API es stateless y se adapta bien al modelo edge.

Trade-off: vendor lock-in hacia Cloudflare. Mitigación: el dominio del problema está encapsulado en TypeScript; las entidades y contratos HTTP se pueden migrar.

## ADR-02: Durable Object como coordinador con SQLite

Decisión: usar `OrchestratorAgent` como Durable Object singleton con SQLite local.

Justificación: el orquestador necesita estado consistente para URLs, hashes, stats y eventos. Durable Objects proporcionan compute + storage co-localizados, transacciones SQLite y un punto natural de coordinación.

Trade-off: un singleton puede ser cuello de botella. Plan de crecimiento: sharding por hash de URL (`shard-${hash(url)%N}`) y, si crece, D1 para metadata cross-shard.

## ADR-03: R2 para snapshots completos

Decisión: guardar snapshots markdown completos en R2 y metadata/resumen en SQLite.

Justificación: R2 es más barato y adecuado para objetos históricos que SQLite. Permite auditoría, replay y reconstrucción de diffs sin inflar la base del Durable Object.

Trade-off: leer diff histórico requiere consultar SQLite + R2. Para MVP es aceptable.

## ADR-04: Browser Run REST Quick Actions en vez de Puppeteer propio

Decisión: llamar el endpoint REST `/browser-rendering/markdown`.

Justificación: evita manejar lifecycle de browsers, reduce código, renderiza JavaScript y devuelve markdown más estable que HTML para diff.

Trade-off: menos control fino sobre clicks/logins. Aceptable porque el MVP monitorea páginas públicas.

## ADR-05: Diff sobre markdown y no sobre HTML

Decisión: comparar markdown normalizado.

Justificación: reduce ruido de tags, atributos y whitespace. El resumen de negocio se enfoca en texto y contenido, no styling.

Trade-off: se pierde información visual. Para pricing/changelog/landing copy, el contenido textual es suficiente.

## ADR-06: AI Gateway entre Worker y OpenRouter

Decisión: no llamar OpenRouter directo desde el Worker.

Justificación: AI Gateway da logs, observabilidad, cache, control de rate limits y opción de routing/fallback.

Trade-off: una capa adicional de configuración. Se justifica por trazabilidad y demo académica de arquitectura escalable.

## ADR-07: Token compartido para demo

Decisión: proteger endpoints `/api/*` con `X-Auth-Token` en Secrets Store.

Justificación: suficiente para una demo controlada, simple de explicar y no expone tokens en cliente si se usa input manual.

Trade-off: no hay usuarios reales ni MFA. Producción debería usar Cloudflare Access o OAuth.

# 6. Evaluación de seguridad

Amenazas principales:

1. Uso no autorizado de endpoints públicos.
2. SSRF por registrar URLs internas o metadata services.
3. Consumo abusivo de Browser Run/OpenRouter.
4. XSS al mostrar contenido scrapeado o diffs.
5. Prompt injection dentro del texto de competidores.
6. Exposición accidental de tokens.

Mitigaciones implementadas o diseñadas:

- Autenticación: middleware `requireAuth` valida `X-Auth-Token` contra secret configurado.
- Comparación constante: implementación propia evita salida temprana por byte salvo longitud.
- Validación Zod: URL máxima 2048 chars y label limitado a 80 chars con regex seguro.
- SSRF: solo HTTPS, bloqueo de localhost, metadata hosts, `.local`, `.internal`, IPs privadas, link-local, loopback e IP literal.
- Secrets: valores sensibles en Cloudflare Worker secrets y `.dev.vars` local ignorado por git; no se imprimen en deliverables.
- Transporte: HTTPS/WSS por defecto en Cloudflare.
- Hashes: SHA-256 para detectar cambios e integridad de snapshots.
- SQL injection: consultas con template literals parametrizados del storage del Durable Object.
- XSS: el dashboard debe renderizar diff como texto (`<pre><code>`) y no como HTML sin sanitizar.
- Prompt injection: el LLM solo recibe diff delimitado y su salida se muestra como texto; no tiene tools.
- Logging: AI Gateway y Workers dan trazabilidad sin exponer headers/secrets.

Riesgos residuales:

- El token compartido no distingue usuarios; producción requiere Access/OAuth.
- SSRF robusto contra DNS rebinding requeriría resolver IP final y validar redirects.
- OpenRouter free puede cambiar modelos o fallar por cuota.
- Si se renderiza markdown como HTML en UI, debe añadirse DOMPurify.

# 7. Evaluación de escalabilidad

La arquitectura escala en cuatro niveles:

1. **Workers/Pages en edge global**: la entrada HTTP y assets estáticos escalan horizontalmente en la red de Cloudflare.
2. **Fan-out scraping**: `Promise.all` procesa N URLs en paralelo; el tiempo se acerca a `max(t_i)` en vez de `sum(t_i)` hasta llegar a rate limits.
3. **Fan-out de resúmenes IA**: los diffs cambiados se resumen concurrentemente.
4. **Aislamiento por storage**: snapshots grandes van a R2; SQLite conserva metadata compacta.

Cuellos de botella y mitigaciones:

| Bottleneck | Impacto | Mitigación |
|---|---|---|
| Orchestrator singleton | Puede saturarse con miles de URLs | Sharding por hash, D1 para metadata global |
| Browser Run quota | Límite de requests por segundo | Queue con consumer y concurrency limit; upgrade plan |
| OpenRouter free | 20 req/min o cuota diaria | AI Gateway cache, Workers AI fallback, provider paid |
| WebSocket connections | DO no debe manejar miles de sockets | RoomAgent/PartyKit pattern o polling para MVP |
| SQLite size | Historial puede llenar storage | Retention, archivar events viejos a R2, D1 analytics |
| Cron overlap | Rondas simultáneas si una tarda demasiado | Lock en SQLite y timeout de round |

Plan de crecimiento:

- Demo: 5 URLs, 1 usuario, arquitectura actual.
- Producción inicial: 100 URLs, 10 usuarios, mismo diseño + alertas.
- Escala media: 1k URLs, 10 shards, Queues y Cloudflare Access.
- Escala grande: Workflows para retries durables, Vectorize para búsqueda semántica, OpenRouter paid/fallback.

# 8. Demo propuesta para 20 minutos

Distribución sugerida:

| Minuto | Sección | Responsable sugerido |
|---:|---|---|
| 0:00–1:30 | Problema, objetivo y demo URL | Eduardo |
| 1:30–4:00 | Solución general y arquitectura | Sebastián |
| 4:00–7:00 | Worker API + Durable Object + datos | Carlos |
| 7:00–10:30 | Demo funcional: health, dashboard/API, add URL, run round, events | Eduardo |
| 10:30–13:30 | Decisiones técnicas y trade-offs | Sebastián |
| 13:30–16:30 | Seguridad: auth, SSRF, secrets, prompt injection | Carlos |
| 16:30–18:30 | Escalabilidad: fan-out, edge, cuellos, roadmap | Eduardo |
| 18:30–20:00 | Lecciones aprendidas y cierre | Todos |

Script breve de apertura:

“CompetitorPulse Lite resuelve un problema real de inteligencia competitiva: detectar cambios públicos en páginas de competidores sin revisar manualmente. La arquitectura combina Workers, Durable Objects, R2, Browser Run y AI Gateway para convertir páginas a markdown, detectar cambios por hash, guardar snapshots y resumir el impacto con IA. El foco del proyecto no es solo que funcione, sino que sea defendible como sistema escalable: stateless donde se puede, stateful donde se necesita, y con fan-out explícito para procesar varias URLs en paralelo.”

# 9. Lecciones aprendidas

1. Cloudflare Workers simplifica mucho el despliegue de APIs pequeñas, pero obliga a diseñar con cuidado el estado.
2. Durable Objects son muy útiles para coordinación, pero un singleton debe tener plan de sharding desde el diseño.
3. Browser Run `/markdown` reduce ruido técnico y hace más fácil detectar cambios relevantes.
4. Separar metadata en SQLite y snapshots en R2 evita que la base crezca con contenido pesado.
5. AI Gateway aporta valor más allá de llamar un modelo: observabilidad, cache y fallback son parte de la arquitectura.
6. La seguridad más importante del proyecto es SSRF, porque el usuario controla URLs que el sistema va a visitar.
7. Para una demo académica, un endpoint funcional validado vale más que una interfaz compleja sin estabilidad.
8. Documentar ADRs ayuda a responder preguntas del profesor sobre alternativas y trade-offs.

# 10. Checklist de entrega Canvas

Archivos generados bajo `deliverables/`:

- `final-project-document.md`: fuente editable de este documento.
- `final-project-document.pdf`: PDF listo para Canvas.
- `presentation.md`: fuente de la presentación.
- `competitor-pulse-final-deck.pptx`: presentación editable.
- `competitor-pulse-final-deck.pdf`: PDF de respaldo para la presentación.
- `architecture-diagram.html`: diagrama HTML standalone.
- `assets/architecture-diagram.svg`: diagrama vectorial.
- `assets/architecture-diagram.png`: diagrama raster para Canvas/slides.
- `canvas-upload-checklist.md`: lista exacta de upload, URLs públicas y evidencia QA.

Validaciones recomendadas antes de subir:

1. Abrir `final-project-document.pdf`.
2. Abrir `competitor-pulse-final-deck.pptx` en PowerPoint/Keynote.
3. Probar `GET /health` del Worker público.
4. Confirmar en browser que `https://competitor-pulse.pages.dev` carga el dashboard antes de presentar.
5. No subir `.dev.vars` ni imprimir tokens.

# 11. Apéndice: comandos seguros de verificación

```bash
npm run typecheck
curl -sS https://competitor-pulse.eduardo-lalo1999.workers.dev/health
```

Para endpoints protegidos, usar el token local sin imprimirlo:

```bash
AUTH_TOKEN=$(awk -F= '$1=="DEMO_TOKEN"{print $2}' .dev.vars)
curl -sS https://competitor-pulse.eduardo-lalo1999.workers.dev/api/urls \
  -H "X-Auth-Token: $AUTH_TOKEN"
```
