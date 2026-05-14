# PRD — CompetitorPulse Lite

**Versión:** 1.0
**Fecha:** 2026-05-14
**Estado:** Aprobado para implementación

---

## 1. Resumen ejecutivo

CompetitorPulse Lite es un sistema multi-agente que monitorea automáticamente sitios web de competidores, detecta cambios, los resume con IA y notifica a los usuarios en tiempo real vía dashboard web. El sistema corre 100% sobre la plataforma Cloudflare, usa Browser Run para scraping (sin operar Puppeteer manualmente), y usa OpenRouter (modelos gratuitos) vía AI Gateway para inferencia.

El proyecto demuestra patrones reales de sistemas escalables: paralelismo en múltiples niveles, separación entre orquestador y workers, persistencia distribuida (SQLite-per-agent + R2), comunicación realtime (WebSockets), y observabilidad de IA (AI Gateway).

## 2. Problema

Las empresas B2B necesitan saber cuándo sus competidores cambian:

- Páginas de precios (cambios estratégicos)
- Blog / sala de prensa (lanzamientos, anuncios)
- Página de carreras (señales de inversión / contratación)
- Páginas de producto (features nuevas)

Soluciones existentes (Visualping, Wachete) son caras (~$25–100/mes), no resumen con IA, y no permiten dashboards colaborativos. Equipos pequeños revisan manualmente — proceso lento y propenso a olvidos.

## 3. Solución

Aplicación web donde el usuario:

1. **Registra URLs** de páginas de competidores que quiere monitorear
2. **Sistema scrappa periódicamente** cada URL (cron cada 30 min)
3. **Detecta cambios** comparando con snapshot anterior (hash + diff)
4. **Resume el cambio con IA** en lenguaje natural (2–3 oraciones)
5. **Notifica en dashboard live** vía WebSocket
6. **Muestra historial** de cambios + diff visual

## 4. Objetivos del proyecto

### Objetivos académicos (materia)

- O1. Demostrar arquitectura distribuida con **paralelismo explícito en ≥3 niveles**
- O2. Usar **≥5 servicios Cloudflare** justificados por necesidad real
- O3. Defender decisiones arquitectónicas ante preguntas del profesor
- O4. Evaluar **seguridad** (OWASP, SSRF, secrets) y **escalabilidad** (cuellos de botella, plan de crecimiento)
- O5. Entregar **demo funcional con URL pública** + presentación 20 min + documento

### Objetivos producto

- P1. Detectar cambios en ≤30 min después de que ocurran
- P2. Resumen IA debe ser comprensible sin abrir el sitio original
- P3. Dashboard refleja cambios en <2 segundos vía WebSocket
- P4. Soportar al menos 10 URLs simultáneas en demo

### Objetivos no buscados (out of scope MVP)

- Multi-tenancy / autenticación robusta (usamos token compartido para demo)
- Notificaciones por email/Slack/Telegram (mockeado en UI)
- Detección semántica avanzada (solo diff textual + resumen)
- Soporte para sitios con login / paywall
- Histórico mayor a 7 días

## 5. Usuarios

**Usuario primario:** Equipo de Product Marketing / Competitive Intelligence en empresa B2B (5–50 empleados). Persona: "Sofía, PMM en startup SaaS, monitorea 15 competidores manualmente, gasta 3 h/semana revisando sitios."

**Para demo en clase:** un solo usuario (token compartido), 3–5 URLs sembradas.

## 6. Casos de uso principales

### UC-1: Registrar URL para monitoreo

**Actor:** Usuario
**Flujo:**
1. Usuario abre dashboard
2. Click "Add URL", pega URL + etiqueta opcional
3. Sistema valida URL (formato + filtro SSRF)
4. Sistema dispara scrape inicial inmediato
5. URL aparece en lista con snapshot baseline

### UC-2: Detectar y resumir cambio automático

**Actor:** Cron Trigger (sistema)
**Flujo:**
1. Cron dispara cada 30 minutos
2. Orchestrator lista todas las URLs registradas
3. Para cada URL en paralelo → ScraperAgent
4. ScraperAgent llama Browser Run `/markdown` → markdown limpio
5. Hash sha256 markdown, comparar con último snapshot
6. Si hash cambió → guardar snapshot en R2 + row en SQLite
7. Generar diff line-based vs snapshot anterior
8. Si diff > umbral → SummarizerAgent llama OpenRouter
9. SummarizerAgent recibe resumen IA del cambio
10. Sistema broadcast WebSocket a clientes conectados
11. UI muestra notificación + actualiza lista

### UC-3: Ver historial de cambios

**Actor:** Usuario
**Flujo:**
1. Usuario click en URL en dashboard
2. Vista detalle muestra timeline de snapshots
3. Click en snapshot → diff side-by-side (antes / después)
4. Click en "AI Summary" → resumen IA del cambio
5. Botón "Open in source" abre URL real en nueva pestaña

### UC-4: Disparar scrape manual (demo)

**Actor:** Usuario / Presentador
**Flujo:**
1. Click botón "Run Now" en dashboard
2. Sistema dispara ciclo completo de scraping fuera del cron
3. UI muestra spinners por URL
4. Resultados aparecen incrementalmente

## 7. Requisitos funcionales

| ID | Requisito | Prioridad |
|---|---|---|
| RF-01 | Sistema permite agregar URLs HTTPS válidas (filtro SSRF) | P0 |
| RF-02 | Sistema scrapea cada URL registrada cada 30 min vía cron | P0 |
| RF-03 | Sistema usa Browser Run REST `/markdown` para obtener contenido | P0 |
| RF-04 | Sistema almacena snapshot markdown en R2 + metadata en DO SQLite | P0 |
| RF-05 | Sistema detecta cambios comparando hash sha256 de markdown | P0 |
| RF-06 | Sistema genera diff line-based entre snapshot actual y anterior | P0 |
| RF-07 | Sistema llama LLM vía OpenRouter (modelos `:free`) a través de AI Gateway para resumir cambios | P0 |
| RF-08 | Dashboard muestra lista URLs con estado (verde = sin cambios, naranja = cambio reciente) | P0 |
| RF-09 | Dashboard muestra resumen IA del cambio inline | P0 |
| RF-10 | Dashboard recibe updates vía WebSocket sin recargar | P0 |
| RF-11 | Sistema soporta "Run Now" manual para demo | P0 |
| RF-12 | Sistema retiene snapshots por 7 días (cleanup automático) | P1 |
| RF-13 | Vista detalle muestra diff side-by-side | P1 |
| RF-14 | Sistema usa token de demo compartido (header `X-Auth-Token`) | P0 |
| RF-15 | Sistema expone endpoint `/health` para verificación | P1 |

## 8. Requisitos no funcionales

| ID | Requisito | Métrica objetivo |
|---|---|---|
| RNF-01 | Latencia detección cambio (cron a notificación UI) | < 30 min (limitado por cron) |
| RNF-02 | Latencia notificación UI tras detección | < 2 s |
| RNF-03 | Scraping paralelo de N URLs | tiempo ≈ tiempo de 1 URL (limitado por rate Browser Run) |
| RNF-04 | Sistema tolerante a fallos individuales de URLs | Falla 1 URL no detiene las demás |
| RNF-05 | Costos cloud mensuales (demo) | < $5 USD (Free tier + Workers Paid mínimo) |
| RNF-06 | URL dashboard pública y accesible | HTTPS, sin VPN |
| RNF-07 | Código en repo git con README claro | GitHub público |
| RNF-08 | Tokens API no commiteados | Wrangler Secrets Store |
| RNF-09 | Resistente a SSRF en URLs registradas por usuario | Bloquear IPs privadas + lista negra |

## 9. Restricciones técnicas

- **Plataforma única:** todo debe correr en Cloudflare (sin AWS/GCP/Vercel)
- **Inferencia gratuita:** usar OpenRouter modelos `:free` (sin costo por token)
- **Demo time:** sistema debe estar funcional para viernes 15 mayo 9:50 AM
- **Tiempo build:** 4–6 horas de implementación efectiva
- **Browser Run:** plan free permite ~3 req/s, paid 10 req/s. Demo usa free tier
- **OpenRouter free:** ~20 req/min, ~200 req/día por API key

## 10. Criterios de éxito

### Demo

- [ ] Dashboard accesible vía URL pública (`*.pages.dev`)
- [ ] 3–5 URLs sembradas con historial visible
- [ ] Demo en vivo de "Run Now" muestra resultados < 30 s
- [ ] Detección de cambio simulada (modificar HTML fuente preparada) genera notificación WebSocket
- [ ] Resumen IA visible y comprensible para audiencia

### Académico

- [ ] Diagrama de arquitectura defendible
- [ ] Documento explica decisiones arquitectónicas
- [ ] Sección seguridad cubre ≥5 vectores
- [ ] Sección escalabilidad identifica ≥3 cuellos de botella + mitigación
- [ ] Presentación 20 min cumple agenda

## 11. Riesgos y mitigaciones

| Riesgo | Probabilidad | Impacto | Mitigación |
|---|---|---|---|
| Rate limit Browser Run free | Media | Alto | Limitar demo a 5 URLs, plan upgrade $5 si necesario |
| OpenRouter free model down | Media | Medio | Fallback a `openrouter/free` router (multi-model) o Workers AI |
| Sitio competidor bloquea scraping | Media | Medio | Seleccionar sitios B2B "amigables" (Vercel, Netlify, Render) |
| Demo en vivo falla (WiFi T216) | Baja | Alto | Grabar video backup del demo |
| Bug crítico last-minute | Media | Alto | Feature freeze 12h antes, solo bugfixes |
| Diff trivial (cambios CSS/timestamps) | Alta | Medio | Filtro: ignorar cambios <3 líneas, normalizar timestamps |

## 12. Métricas a tracker en demo

Visible en dashboard para impresionar al profesor:

- Número de URLs monitoreadas
- Número total de scrapes ejecutados
- Cambios detectados última semana
- Latencia promedio scrape (ms)
- Tokens LLM consumidos (vía AI Gateway logs)

## 13. Dependencias externas

| Dependencia | Tipo | Riesgo |
|---|---|---|
| Cloudflare Workers Paid Plan ($5/mes) | Servicio | Bajo — necesario para Browser Run y crons frecuentes |
| OpenRouter API key | Credencial | Bajo — registro gratuito |
| Browser Run API token | Credencial | Bajo — generado desde dashboard |
| GitHub repo público | Hosting código | Bajo |
| Cuenta Cloudflare con dominio asignado | Infra | Medio — usar workers.dev y pages.dev evita zona DNS propia |

## 14. Glosario

- **Snapshot:** versión congelada de la URL en formato markdown + metadata
- **Diff:** diferencia textual entre dos snapshots
- **Quick Actions:** endpoints REST de Browser Run que abstraen Puppeteer
- **Sub-agent:** agente hijo dentro del mismo Durable Object (facet)
- **AI Gateway:** proxy de Cloudflare para LLMs con caché + observabilidad
- **Hash content:** sha256 del markdown normalizado, usado como huella única
