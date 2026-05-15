---
title: "CompetitorPulse Lite"
subtitle: "Sistema escalable multi-agente para monitoreo de competidores"
author: "Scalers 6 — Carlos Cervantes · Eduardo García · Sebastián García-Moreno"
date: "ITESO · Diseño de Sistemas Escalables · 15 mayo 2026"
lang: es-MX
theme: Madrid
colortheme: seahorse
aspectratio: 169
---

# 1. Overview: problema y objetivo

- Problema: detectar cambios públicos en páginas de competidores sin revisión manual.
- MVP: registrar URLs, ejecutar scraping, guardar snapshots, detectar cambios y resumirlos con IA.
- Entrega funcional: Worker desplegado + API + dashboard en Cloudflare Pages.
- Worker/API: `https://competitor-pulse.eduardo-lalo1999.workers.dev`
- Dashboard: `https://competitor-pulse.pages.dev`

# 2. Solución general

1. Usuario registra una URL.
2. Worker valida auth, payload y SSRF.
3. OrchestratorAgent coordina estado y rondas.
4. Browser Run convierte página a markdown.
5. SHA-256 detecta cambios.
6. R2 guarda snapshots.
7. AI Gateway + OpenRouter resumen el diff.
8. Dashboard/API muestran eventos.

# 3. Arquitectura end-to-end

![](assets/architecture-diagram.png){width=92%}

# 4. Componentes clave

- Worker API: Hono + TypeScript, entrada stateless.
- Durable Object: OrchestratorAgent con SQLite para URLs/stats/eventos.
- R2: snapshots markdown históricos.
- Browser Run: render JS y markdown limpio.
- AI Gateway: logs, cache y routing a OpenRouter.
- Frontend: React/Vite para demo operativa.

# 5. Demo plan

- Abrir health check público.
- Mostrar dashboard en `https://competitor-pulse.pages.dev` con URLs monitoreadas y stats.
- Agregar una URL HTTPS válida.
- Ejecutar `Run Round`.
- Mostrar evento reciente con resumen IA.
- Explicar diff/snapshot como evidencia histórica (`/api/events/:id/diff`, `/api/snapshots`).

# 6. Decisiones arquitectónicas

- Workers vs servidor: menos ops, cold starts bajos, edge global.
- DO SQLite vs D1: coordinación local y transaccional en el agente.
- R2 vs SQLite para snapshots: objetos grandes fuera de la DB.
- Browser Run REST vs Puppeteer propio: menos código y browsers gestionados.
- Markdown diff vs HTML diff: menos ruido y más señal semántica.

# 7. Paralelismo y escalabilidad

- Fan-out scraping: `Promise.all(urls.map(scrapeOne))`.
- Fan-out IA: resúmenes concurrentes para cambios detectados.
- Edge global: Workers/Pages cercanos al usuario.
- Storage separado: SQLite para metadata, R2 para objetos grandes.
- Siguiente escala: sharding de Orchestrator + Queue para backpressure.

# 8. Seguridad

- `X-Auth-Token` en secrets, no en git.
- SSRF filter: solo HTTPS, bloqueo localhost, IPs privadas, `.local`, `.internal`.
- Zod valida URL y label.
- SHA-256 para integridad/detección.
- Diffs como texto para evitar XSS.
- Prompt injection mitigado: LLM solo resume diff, sin tools.

# 9. Evaluación de riesgos

| Riesgo | Estado | Mitigación |
|---|---|---|
| Token compartido | aceptado demo | Cloudflare Access en producción |
| DO singleton | aceptado MVP | sharding por URL hash |
| Browser Run quota | controlado | Queue + upgrade plan |
| OpenRouter free | controlado | AI Gateway cache/fallback |
| DNS rebinding SSRF | residual | validación DNS/redirect post-MVP |

# 10. Lessons learned

- Diseñar estado primero evita problemas de escalabilidad.
- El mayor riesgo técnico no fue IA: fue SSRF por URLs arbitrarias.
- Markdown snapshots simplifican diff y resúmenes.
- Cloudflare da muchas piezas administradas, pero aumenta vendor lock-in.
- ADRs ayudan a defender el proyecto ante preguntas de arquitectura.

# 11. Entregables Canvas

- Presentación: `competitor-pulse-final-deck.pptx` + PDF.
- Documento: `final-project-document.pdf` + fuente Markdown.
- App/endpoint: Worker desplegado, dashboard Pages y health check.
- Diagrama: HTML + SVG + PNG.
- Checklist: `canvas-upload-checklist.md`.
