const pptxgen = require('pptxgenjs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'competitor-pulse-final-deck.pptx');
const archPng = path.join(root, 'assets', 'architecture-diagram.png');

const pptx = new pptxgen();
pptx.layout = 'LAYOUT_WIDE';
pptx.author = 'Scalers 6';
pptx.company = 'ITESO';
pptx.subject = 'CompetitorPulse Lite final project';
pptx.title = 'CompetitorPulse Lite — Final Presentation';
pptx.lang = 'es-MX';
pptx.theme = {
  headFontFace: 'Aptos Display',
  bodyFontFace: 'Aptos',
  lang: 'es-MX'
};
pptx.defineLayout({ name: 'LAYOUT_16X9', width: 13.333, height: 7.5 });
pptx.layout = 'LAYOUT_16X9';
pptx.margin = 0;
pptx.slideWidth = 13.333;
pptx.slideHeight = 7.5;

const C = {
  navy: '0B1026',
  ink: '111827',
  slate: '1F2937',
  muted: '64748B',
  light: 'F8FAFC',
  off: 'EEF2FF',
  cyan: '22D3EE',
  teal: '14B8A6',
  emerald: '34D399',
  amber: 'FBBF24',
  violet: 'A78BFA',
  rose: 'FB7185',
  white: 'FFFFFF'
};

const S = pptx.ShapeType;
function bg(slide, color=C.navy) { slide.background = { color }; }
function footer(slide, idx) {
  slide.addText('CompetitorPulse Lite · Scalers 6 · Diseño de Sistemas Escalables', { x: 0.55, y: 7.08, w: 8.6, h: 0.22, fontSize: 8.5, color: '94A3B8', margin: 0 });
  slide.addText(String(idx).padStart(2,'0'), { x: 12.2, y: 7.02, w: 0.55, h: 0.3, fontSize: 10, bold: true, color: C.cyan, align: 'right', margin: 0 });
}
function title(slide, t, sub, light=false) {
  slide.addText(t, { x: 0.6, y: 0.35, w: 7.9, h: 0.55, fontSize: 27, bold: true, color: light ? C.ink : C.white, margin: 0 });
  if (sub) slide.addText(sub, { x: 0.62, y: 0.93, w: 10.4, h: 0.28, fontSize: 10.5, color: light ? C.muted : 'CBD5E1', margin: 0 });
}
function chip(slide, text, x, y, color=C.cyan, w=1.55) {
  slide.addShape(S.roundRect, { x, y, w, h: 0.34, rectRadius: 0.06, fill: { color, transparency: 8 }, line: { color, transparency: 0, width: 0.8 } });
  slide.addText(text, { x: x+0.08, y: y+0.075, w: w-0.16, h: 0.14, fontSize: 7.8, bold: true, color: color === C.amber ? C.ink : C.white, align: 'center', margin: 0 });
}
function card(slide, x, y, w, h, head, body, accent=C.cyan, dark=true) {
  slide.addShape(S.roundRect, { x, y, w, h, rectRadius: 0.08, fill: { color: dark ? '111827' : C.white, transparency: dark ? 0 : 0 }, line: { color: dark ? '334155' : 'E2E8F0', width: 1 }, shadow: { type: 'outer', color: '000000', opacity: 0.14, blur: 2, angle: 45, offset: 1 } });
  slide.addShape(S.rect, { x, y, w: 0.08, h, fill: { color: accent }, line: { color: accent, transparency: 100 } });
  slide.addText(head, { x: x+0.22, y: y+0.18, w: w-0.4, h: 0.28, fontSize: 12, bold: true, color: dark ? C.white : C.ink, margin: 0 });
  slide.addText(body, { x: x+0.22, y: y+0.55, w: w-0.42, h: h-0.7, fontSize: 8.8, color: dark ? 'CBD5E1' : '475569', fit: 'shrink', breakLine: false, margin: 0.02, valign: 'mid' });
}
function stat(slide, num, label, x, y, color=C.cyan) {
  slide.addText(num, { x, y, w: 1.65, h: 0.55, fontSize: 28, bold: true, color, align: 'center', margin: 0 });
  slide.addText(label, { x: x-0.05, y: y+0.62, w: 1.75, h: 0.35, fontSize: 8.5, color: 'CBD5E1', align: 'center', margin: 0 });
}
function bullets(slide, items, x, y, w, h, color=C.white) {
  const runs = [];
  items.forEach((item, i) => runs.push({ text: item, options: { bullet: true, breakLine: i !== items.length-1 } }));
  slide.addText(runs, { x, y, w, h, fontSize: 11.5, color, fit: 'shrink', breakLine: false, paraSpaceAfterPt: 7, margin: 0.04 });
}
function addNotes(slide, notes) { if (slide.addNotes) slide.addNotes(notes); }

let s, idx=1;

s = pptx.addSlide(); bg(s, C.navy);
s.addShape(S.rect, { x: 0, y: 0, w: 13.333, h: 7.5, fill: { color: C.navy }, line: { color: C.navy } });
s.addShape(S.arc, { x: 8.8, y: -0.6, w: 5.2, h: 5.2, line: { color: C.cyan, transparency: 80, width: 1.2 }, adjustPoint: 0.35 });
s.addText('CompetitorPulse Lite', { x: 0.75, y: 1.35, w: 8.3, h: 0.75, fontSize: 36, bold: true, color: C.white, margin: 0 });
s.addText('Sistema multi-agente escalable para monitoreo de competidores', { x: 0.8, y: 2.18, w: 8.5, h: 0.35, fontSize: 16, color: 'CBD5E1', margin: 0 });
chip(s, 'Cloudflare Workers', 0.82, 2.85, C.cyan, 1.75); chip(s, 'Durable Objects', 2.75, 2.85, C.emerald, 1.78); chip(s, 'R2 + AI Gateway', 4.7, 2.85, C.violet, 1.78); chip(s, 'Browser Run', 6.65, 2.85, C.amber, 1.45);
s.addShape(S.roundRect, { x: 0.78, y: 4.9, w: 7.5, h: 0.85, fill: { color: '111827', transparency: 5 }, line: { color: '334155', width: 1 }, rectRadius: 0.08 });
s.addText('Scalers 6 — Carlos Cervantes · Eduardo García · Sebastián García-Moreno', { x: 1.05, y: 5.18, w: 7, h: 0.22, fontSize: 11.5, color: C.white, margin: 0 });
s.addText('ITESO · Diseño de Sistemas Escalables · Demo 20 min', { x: 1.05, y: 5.48, w: 7, h: 0.2, fontSize: 9.5, color: '94A3B8', margin: 0 });
stat(s, '20', 'min presentación', 9.2, 4.6, C.cyan); stat(s, '3', 'entregables Canvas', 10.8, 4.6, C.amber); footer(s, idx++);
addNotes(s, 'Apertura: problema real de inteligencia competitiva; explicar que se entrega endpoint funcional, documento y presentación.');

s = pptx.addSlide(); bg(s, 'F8FAFC'); title(s, '1. Overview: el problema', 'Detectar cambios públicos importantes sin revisar manualmente cada sitio.', true);
card(s, 0.75, 1.7, 3.65, 3.55, 'Dolor del usuario', 'Pricing, features, changelogs y copy cambian sin aviso. Revisar manualmente no escala.', C.rose, false);
card(s, 4.85, 1.7, 3.65, 3.55, 'Objetivo del MVP', 'Registrar URLs, hacer scraping programado/manual, guardar snapshots y resumir cambios con IA.', C.cyan, false);
card(s, 8.95, 1.7, 3.65, 3.55, 'Valor académico', 'Defender un diseño escalable: edge, estado coordinado, paralelismo y evaluación de riesgos.', C.emerald, false);
s.addShape(S.chevron, { x: 4.38, y: 3.0, w: 0.36, h: 0.48, fill: { color: C.cyan }, line: { color: C.cyan } });
s.addShape(S.chevron, { x: 8.48, y: 3.0, w: 0.36, h: 0.48, fill: { color: C.emerald }, line: { color: C.emerald } });
footer(s, idx++); addNotes(s, '1.5 minutos. Presentar problema y alcance, no entrar todavía en detalles de implementación.');

s = pptx.addSlide(); bg(s); title(s, '2. Solución general', 'Pipeline desde URL registrada hasta evento resumido.');
const steps = [['1','Registrar URL',C.cyan],['2','Scrape markdown',C.amber],['3','Hash + diff',C.violet],['4','Resumen IA',C.emerald],['5','Dashboard/API',C.rose]];
steps.forEach((st,i)=>{ const x=0.75+i*2.5; s.addShape(S.ellipse,{x,y:2.0,w:0.72,h:0.72,fill:{color:st[2]},line:{color:st[2]}}); s.addText(st[0],{x:x+0.23,y:2.18,w:0.25,h:0.2,fontSize:13,bold:true,color:C.ink,align:'center',margin:0}); s.addText(st[1],{x:x-0.35,y:2.95,w:1.45,h:0.36,fontSize:11,bold:true,color:C.white,align:'center',margin:0}); if(i<steps.length-1) s.addShape(S.line,{x:x+0.8,y:2.36,w:1.55,h:0,line:{color:'64748B',width:2,beginArrowType:'none',endArrowType:'triangle'}}); });
bullets(s, ['Worker valida auth + payload + SSRF.', 'OrchestratorAgent concentra coordinación y SQLite.', 'R2 guarda evidencia histórica; AI Gateway resume cambios.', 'El endpoint funcional ya está desplegado para demo.'], 1.05, 4.4, 11.2, 1.35, 'E2E8F0'); footer(s, idx++); addNotes(s, '2 minutos. Esta es la vista más simple de la solución antes del diagrama completo.');

s = pptx.addSlide(); bg(s); title(s, '3. Arquitectura end-to-end', 'Cloudflare edge + Durable Objects + R2 + AI Gateway.');
s.addImage({ path: archPng, x: 0.42, y: 1.2, w: 12.45, h: 5.65 }); footer(s, idx++); addNotes(s, '3 minutos. Recorrer izquierda a derecha: usuario, frontend, Worker, Orchestrator, Browser Run, R2, AI Gateway y seguridad.');

s = pptx.addSlide(); bg(s, 'F8FAFC'); title(s, '4. Componentes clave', 'Cada servicio tiene una responsabilidad clara.', true);
card(s, 0.65, 1.45, 3.8, 1.35, 'Worker API', 'Entrada stateless con Hono, endpoints REST y validación Zod.', C.cyan, false);
card(s, 4.75, 1.45, 3.8, 1.35, 'OrchestratorAgent', 'Durable Object con SQLite: URLs, stats, cron y eventos.', C.emerald, false);
card(s, 8.85, 1.45, 3.8, 1.35, 'Browser Run', 'Render JS y salida markdown para diffs limpios.', C.amber, false);
card(s, 0.65, 3.35, 3.8, 1.35, 'R2 Snapshots', 'Historial markdown barato y auditable fuera de SQLite.', C.violet, false);
card(s, 4.75, 3.35, 3.8, 1.35, 'AI Gateway', 'Observabilidad, cache y routing hacia OpenRouter.', C.rose, false);
card(s, 8.85, 3.35, 3.8, 1.35, 'Frontend', 'Dashboard React/Vite: stats, eventos, run-now y forms.', C.teal, false);
footer(s, idx++); addNotes(s, '2 minutos. Enfatizar responsabilidad única y separación de storage pesado vs metadata.');

s = pptx.addSlide(); bg(s); title(s, '5. Demo funcional', 'Plan para mostrar que no es solo documentación.');
card(s, 0.75, 1.35, 3.75, 4.7, 'Secuencia demo', '1. Abrir /health público\n2. Mostrar dashboard/API\n3. Agregar URL HTTPS\n4. Ejecutar run-round\n5. Mostrar evento + summary\n6. Explicar snapshot R2', C.cyan, true);
card(s, 4.9, 1.35, 3.75, 4.7, 'Endpoint', 'Worker/API:\nhttps://competitor-pulse.eduardo-lalo1999.workers.dev\n\nHealth:\n/health\n\nProtegidos:\n/api/urls\n/api/events\n/api/run-round', C.emerald, true);
card(s, 9.05, 1.35, 3.35, 4.7, 'Nota Canvas', 'Dashboard público: competitor-pulse.pages.dev. El Worker API queda como endpoint funcional de respaldo.', C.amber, true);
footer(s, idx++); addNotes(s, '3.5 minutos. Durante la presentación real usar el token local sin mostrarlo.');

s = pptx.addSlide(); bg(s, 'F8FAFC'); title(s, '6. Decisiones arquitectónicas', 'Trade-offs defendibles ante preguntas del profesor.', true);
const adr = [['Workers','No VM/Express: edge, scale-to-zero, cold start bajo',C.cyan],['DO SQLite','Estado cerca del coordinador; transaccional',C.emerald],['R2','Snapshots grandes fuera de SQLite',C.violet],['Browser Run','Browsers gestionados; markdown limpio',C.amber],['AI Gateway','Observabilidad, cache, fallback',C.rose]];
adr.forEach((a,i)=> card(s, 0.75+(i%2)*6.1, 1.35+Math.floor(i/2)*1.55, 5.55, 1.07, a[0], a[1], a[2], false));
footer(s, idx++); addNotes(s, '3 minutos. Para cada ADR decir decisión, razón y trade-off principal.');

s = pptx.addSlide(); bg(s); title(s, '7. Escalabilidad', 'Paralelismo explícito + servicios administrados.');
stat(s, 'N', 'URLs en paralelo', 0.95, 1.45, C.cyan); stat(s, 'M', 'summaries simultáneos', 3.05, 1.45, C.emerald); stat(s, '300+', 'POPs Cloudflare', 5.25, 1.45, C.amber); stat(s, 'R2', 'histórico barato', 7.45, 1.45, C.violet); stat(s, 'Shard', 'plan 1k+ URLs', 9.65, 1.45, C.rose);
card(s, 0.85, 3.45, 3.85, 1.65, 'Hoy (MVP)', 'Un Orchestrator singleton, 5–100 URLs, cron cada 30 min, costo bajo.', C.cyan, true);
card(s, 4.95, 3.45, 3.85, 1.65, 'Escala media', 'Sharding por hash + Queue con concurrency limit + Access.', C.emerald, true);
card(s, 9.05, 3.45, 3.1, 1.65, 'Enterprise', 'Workflows, Vectorize, R2 analytics, LLM paid/fallback.', C.amber, true);
footer(s, idx++); addNotes(s, '2 minutos. Explicar O(max ti) vs O(sum ti), luego límites y mitigaciones.');

s = pptx.addSlide(); bg(s, 'F8FAFC'); title(s, '8. Seguridad', 'Amenazas concretas y mitigaciones del diseño.', true);
card(s, 0.75, 1.35, 3.8, 1.35, 'Auth demo', 'X-Auth-Token desde Secrets Store; endpoints /api protegidos.', C.cyan, false);
card(s, 4.85, 1.35, 3.8, 1.35, 'SSRF', 'Solo HTTPS; bloquea localhost, privadas, IP literal y sufijos internos.', C.rose, false);
card(s, 8.95, 1.35, 3.8, 1.35, 'Validación', 'Zod para URL/label y queries parametrizadas en SQLite.', C.emerald, false);
card(s, 0.75, 3.25, 3.8, 1.35, 'XSS', 'Diffs como texto; DOMPurify si se renderiza HTML.', C.amber, false);
card(s, 4.85, 3.25, 3.8, 1.35, 'Prompt injection', 'LLM solo resume diff; salida no ejecutable.', C.violet, false);
card(s, 8.95, 3.25, 3.8, 1.35, 'Observabilidad', 'AI Gateway y Workers logs sin imprimir secretos.', C.teal, false);
footer(s, idx++); addNotes(s, '2.5 minutos. Subrayar que SSRF es el riesgo principal porque el usuario controla URLs.');

s = pptx.addSlide(); bg(s); title(s, '9. Riesgos y mitigaciones', 'Qué puede fallar y cómo crece el diseño.');
const rows = [['Token compartido','Cloudflare Access / OAuth'],['Orchestrator singleton','Sharding por hash de URL'],['Browser Run quota','Queue + concurrency limit'],['OpenRouter free quota','AI Gateway cache + fallback'],['DNS rebinding SSRF','Validación DNS/redirect post-MVP']];
s.addShape(S.roundRect,{x:1.05,y:1.45,w:11.2,h:4.55,fill:{color:'111827'},line:{color:'334155',width:1},rectRadius:0.08});
s.addText('Riesgo', {x:1.3,y:1.72,w:4,h:0.3,fontSize:13,bold:true,color:C.cyan,margin:0}); s.addText('Mitigación', {x:6.45,y:1.72,w:4,h:0.3,fontSize:13,bold:true,color:C.emerald,margin:0});
rows.forEach((r,i)=>{const y=2.2+i*0.67; s.addShape(S.line,{x:1.25,y:y-0.12,w:10.75,h:0,line:{color:'334155',width:0.7}}); s.addText(r[0],{x:1.3,y,w:4.5,h:0.22,fontSize:10.5,color:C.white,margin:0}); s.addText(r[1],{x:6.45,y,w:4.9,h:0.22,fontSize:10.5,color:'CBD5E1',margin:0});});
footer(s, idx++); addNotes(s, '1.5 minutos. Mostrar madurez: no ocultar límites, explicar mitigaciones.');

s = pptx.addSlide(); bg(s, 'F8FAFC'); title(s, '10. Lecciones aprendidas', 'Qué nos dejó construir el sistema.', true);
card(s, 0.75, 1.4, 5.75, 1.15, 'Estado primero', 'Diseñar dónde vive cada dato evita problemas de escalabilidad.', C.emerald, false);
card(s, 6.85, 1.4, 5.75, 1.15, 'SSRF > IA', 'El riesgo principal fue permitir URLs arbitrarias, no llamar al LLM.', C.rose, false);
card(s, 0.75, 3.0, 5.75, 1.15, 'Markdown gana', 'Reduce ruido frente a HTML y facilita summaries útiles.', C.amber, false);
card(s, 6.85, 3.0, 5.75, 1.15, 'Servicios administrados', 'Aceleran el MVP, pero hay vendor lock-in que hay que reconocer.', C.cyan, false);
card(s, 3.8, 4.6, 5.75, 1.15, 'ADRs importan', 'Documentar trade-offs prepara respuestas sólidas para evaluación.', C.violet, false);
footer(s, idx++); addNotes(s, '1.5 minutos. Esta sección puede repartirse entre los tres integrantes.');

s = pptx.addSlide(); bg(s, C.navy);
s.addText('Entregables Canvas', { x: 0.8, y: 0.85, w: 7.4, h: 0.58, fontSize: 32, bold: true, color: C.white, margin: 0 });
card(s, 0.9, 2.05, 3.6, 2.2, '1. Presentación', 'PPTX editable + PDF de respaldo\n20 minutos exactos con guion por sección.', C.cyan, true);
card(s, 4.85, 2.05, 3.6, 2.2, '2. App/endpoint', 'Worker público:\ncompetitor-pulse.eduardo-lalo1999.workers.dev\nFrontend:\ncompetitor-pulse.pages.dev', C.emerald, true);
card(s, 8.8, 2.05, 3.6, 2.2, '3. Documento', 'PDF final + Markdown fuente con arquitectura, decisiones, seguridad y escalabilidad.', C.amber, true);
s.addText('Repositorio: https://github.com/LaloLalo1999/competitor-pulse-lite', { x: 1.0, y: 5.35, w: 10.8, h: 0.28, fontSize: 12, color: 'CBD5E1', align: 'center', margin: 0 });
s.addText('Gracias', { x: 4.85, y: 6.0, w: 3.6, h: 0.48, fontSize: 25, bold: true, color: C.cyan, align: 'center', margin: 0 });
footer(s, idx++); addNotes(s, 'Cierre: confirmar archivos y URL. Invitar preguntas.');

pptx.writeFile({ fileName: out });
console.log(out);
