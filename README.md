# CompetitorPulse Lite

Sistema multi-agente para monitoreo de cambios en sitios web de competidores. Construido sobre Cloudflare Workers, Durable Objects, Browser Run, R2 y OpenRouter (vía Cloudflare AI Gateway).

**Equipo:** Scalers 6 — Carlos Cervantes, Eduardo García, Sebastián García-Moreno
**Materia:** Diseño de Sistemas Escalables — ITESO
**Demo:** Viernes 15 de mayo 2026, 9:50 AM (T216)

## Índice de documentación

| Documento | Propósito |
|---|---|
| [docs/00-PRD.md](docs/00-PRD.md) | Product Requirements Document — qué construimos y por qué |
| [docs/01-ARCHITECTURE.md](docs/01-ARCHITECTURE.md) | Arquitectura técnica detallada con diagramas |
| [docs/02-DATA-MODEL.md](docs/02-DATA-MODEL.md) | Schema SQLite, R2 layout, contratos de datos |
| [docs/03-API-SPEC.md](docs/03-API-SPEC.md) | Endpoints HTTP + protocolo WebSocket |
| [docs/04-IMPLEMENTATION-PHASES.md](docs/04-IMPLEMENTATION-PHASES.md) | Plan de implementación por fases secuenciales |
| [docs/05-SECURITY.md](docs/05-SECURITY.md) | Evaluación de seguridad (OWASP, SSRF, secrets) |
| [docs/06-SCALABILITY.md](docs/06-SCALABILITY.md) | Evaluación de escalabilidad + cuellos de botella |
| [docs/07-VALIDATION-NOTES.md](docs/07-VALIDATION-NOTES.md) | Notas de investigación validadas contra documentación oficial |
| [docs/08-HANDOFF.md](docs/08-HANDOFF.md) | Estado actual, comandos y siguientes pasos |

## Stack tecnológico

- **Cloudflare Workers** — runtime serverless edge
- **Cloudflare Agents SDK** — orquestación multi-agente sobre Durable Objects
- **Cloudflare Durable Objects** — estado + SQLite por agente
- **Cloudflare Browser Run (Quick Actions REST)** — scraping con render JS
- **Cloudflare R2** — snapshots históricos markdown
- **Cloudflare AI Gateway** — observabilidad + caché + auth para LLM calls
- **OpenRouter** — inferencia LLM gratuita (modelos `:free`)
- **Cloudflare Pages** — frontend React dashboard
- **Cloudflare Secrets Store** — gestión segura de tokens API
