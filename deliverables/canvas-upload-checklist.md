# Canvas Upload Checklist — CompetitorPulse Lite

## Entrega requerida por Canvas

- [x] Presentación para 20 minutos.
- [x] URL/endpoint funcional desplegado.
- [x] Documento/PDF final.
- [x] Zip listo para Canvas: `deliverables/competitor-pulse-canvas-upload.zip`.

## Archivos a subir o tener listos

1. Documento final:
   - `deliverables/final-project-document.pdf`
   - Fuente editable: `deliverables/final-project-document.md`

2. Presentación:
   - `deliverables/competitor-pulse-final-deck.pptx`
   - Designed PDF: `deliverables/competitor-pulse-final-deck.pdf`
   - HTML/PDF source: `deliverables/competitor-pulse-final-deck.html`
   - Markdown source: `deliverables/presentation.md`

3. Arquitectura:
   - `deliverables/assets/architecture-diagram.png`
   - `deliverables/assets/architecture-diagram.svg`
   - `deliverables/architecture-diagram.html`

4. URL funcional:
   - Worker/API: `https://competitor-pulse.eduardo-lalo1999.workers.dev`
   - Health check: `https://competitor-pulse.eduardo-lalo1999.workers.dev/health`
   - Frontend Pages URL: `https://competitor-pulse.pages.dev`

5. Evidencia QA:
   - `deliverables/final-qa-evidence.md` matriz pass/fail final, comandos, URLs, riesgos y plan de demo/recording.
   - `deliverables/screenshots/pages-dashboard-public.png` screenshot del dashboard desplegado.
   - `deliverables/screenshots/worker-health-public.png` screenshot del health endpoint público.
   - `deliverables/screenshots/pages-dashboard-default-worker-url.png` screenshot final del dashboard con Worker URL por defecto.
   - `deliverables/screenshots/pages-dashboard-after-cors-fix.png` screenshot después de corregir CORS.
   - `deliverables/screenshots/worker-health-after-cors-fix.png` screenshot final del health endpoint.
   - `deliverables/screenshots/pages-dashboard-initial.png` screenshot previo del dashboard desplegado.
   - `deliverables/qa-slides/contact-sheet.jpg` para revisar el PDF de presentación.

6. Paquete recomendado para subir a Canvas:
   - `deliverables/competitor-pulse-canvas-upload.zip`

## No subir

- `.dev.vars`
- Tokens/API keys
- `node_modules/`
- `.wrangler/state/`
- Cualquier screenshot que muestre secretos

## Comandos de regeneración

```bash
# Desde la raíz del proyecto
pandoc deliverables/final-project-document.md \
  -o deliverables/final-project-document.pdf \
  --pdf-engine=xelatex \
  --resource-path=deliverables

node deliverables/scripts/build-deck.cjs
node deliverables/scripts/print-html-pdf.mjs
# If Chrome creates two blank overflow pages, trim to the 12 slide pages:
gs -q -dNOPAUSE -dBATCH -sDEVICE=pdfwrite \
  -sPageList=1,2,4-8,10-14 \
  -sOutputFile=deliverables/competitor-pulse-final-deck.trimmed.pdf \
  deliverables/competitor-pulse-final-deck.pdf && \
  mv deliverables/competitor-pulse-final-deck.trimmed.pdf deliverables/competitor-pulse-final-deck.pdf
```

## Guion operativo para demo

1. Abrir `/health` público.
2. Mostrar dashboard en `https://competitor-pulse.pages.dev`; el Backend URL ya debe aparecer como `https://competitor-pulse.eduardo-lalo1999.workers.dev`.
3. Pegar el token de demo sin proyectarlo más tiempo del necesario.
4. Registrar o mostrar URLs existentes.
5. Ejecutar `run-round`.
6. Mostrar eventos recientes con summary.
7. Conectar resultado con arquitectura, seguridad y escalabilidad.
