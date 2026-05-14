# Handoff — CompetitorPulse Lite

## Estado actual

Proyecto inicializado, versionado y desplegado.

- Repo GitHub: `https://github.com/LaloLalo1999/competitor-pulse-lite`
- Branch: `main`
- Worker prod: `https://competitor-pulse.eduardo-lalo1999.workers.dev`
- R2 bucket: `competitor-pulse-snapshots`
- AI Gateway slug: `competitor-pulse`
- Cron: `*/30 * * * *`
- Último commit relevante: `3ed03a0 Add scraping run pipeline`

## Lo que ya funciona

- `GET /health` sin auth.
- Auth demo vía header `X-Auth-Token`.
- `POST /api/urls` registra URLs con filtro SSRF.
- `GET /api/urls` lista URLs y stats.
- `POST /api/run-round` ejecuta una ronda síncrona:
  - Browser Run `/browser-rendering/markdown`
  - snapshot markdown en R2
  - hash SHA-256
  - diff contra snapshot previo
  - summary con OpenRouter vía Cloudflare AI Gateway
  - evento persistido en SQLite del Durable Object
- `GET /api/events?limit=25` lista eventos recientes.
- Worker deployado y validado contra producción.

## Secrets configurados

Los valores no están en git. Están en Cloudflare Worker secrets y en `.dev.vars` local, que está ignorado por git.

- `DEMO_TOKEN`
- `BROWSER_RUN_TOKEN`
- `OPENROUTER_TOKEN`
- `CF_AIG_TOKEN`

No imprimir ni commitear valores. Para verificar presencia local:

```bash
awk -F= '{print $1"="(($2==""||$2~/^dev-/)?"MISSING_OR_DUMMY":"SET")}' .dev.vars
```

## Comandos útiles

```bash
npm run typecheck
npx wrangler deploy
npx wrangler whoami
```

Health:

```bash
curl -sS https://competitor-pulse.eduardo-lalo1999.workers.dev/health
```

Ronda manual:

```bash
AUTH_TOKEN=$(awk -F= '$1=="DEMO_TOKEN"{print $2}' .dev.vars)
curl -sS -X POST \
  "https://competitor-pulse.eduardo-lalo1999.workers.dev/api/run-round" \
  -H "X-Auth-Token: $AUTH_TOKEN"
```

Eventos:

```bash
curl -sS \
  "https://competitor-pulse.eduardo-lalo1999.workers.dev/api/events?limit=5" \
  -H "X-Auth-Token: $AUTH_TOKEN"
```

## Siguientes pasos recomendados

1. Construir dashboard React/Vite para demo.
   - Pantalla única operativa, no landing.
   - Mostrar URLs monitoreadas, stats, botón "Run now", eventos recientes y resumen.
   - Usar `DEMO_TOKEN` como env local o input simple para demo.

2. Agregar WebSocket/SSE o polling simple.
   - Para llegar rápido a demo, polling cada 5-10s sobre `/api/events` es suficiente.
   - WebSocket puede quedar como enhancement si hay tiempo.

3. Añadir endpoint de snapshot/diff.
   - `GET /api/snapshots/*` o `GET /api/events/:id/diff`.
   - Necesario si el dashboard quiere mostrar antes/después o diff completo.

4. Mejorar estabilidad de detección.
   - Vercel pricing cambia en cada render por contenido dinámico, así que genera cambios frecuentes.
   - Agregar 1 URL más estable para demostrar `unchanged`.
   - Opcional: normalizar markdown removiendo timestamps/scripts/ruido antes de hash.

5. Preparar datos demo.
   - Mantener `https://vercel.com/pricing` para mostrar cambios.
   - Agregar una página estable, por ejemplo `https://example.com`, para contraste.
   - Ejecutar una ronda antes de la presentación para poblar eventos.

6. Preparar slides finales.
   - Usar docs existentes para arquitectura, seguridad y escalabilidad.
   - Enfatizar cuatro paralelismos: fan-out scraping, fan-out summaries, edge POPs, I/O async.

## Gotchas

- `compatibility_flags: ["nodejs_compat"]` es obligatorio para este setup.
- El DO guarda estado en SQLite; cambios de schema requieren migration nueva.
- OpenRouter `openrouter/free` puede escoger modelos distintos por request.
- Browser Run token requiere permiso `Browser Rendering:Edit`.
- `.dev.vars` contiene secretos reales y no debe compartirse.
- `wrangler r2 object list` no está disponible en Wrangler actual; validar R2 indirectamente vía eventos o dashboard.

## Criterios de cierre MVP

- Dashboard deployado en Cloudflare Pages o servido local para demo.
- Botón de ronda manual dispara `POST /api/run-round` y refresca resultados.
- Evento reciente visible con summary LLM.
- Al menos una URL muestra cambio y una URL muestra sin cambio.
- Presentación incluye URL pública del Worker y repo GitHub.
