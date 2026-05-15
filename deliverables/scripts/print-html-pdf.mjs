import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const root = path.resolve(import.meta.dirname, '..');
const html = 'file://' + path.join(root, 'competitor-pulse-final-deck.html');
const out = path.join(root, 'competitor-pulse-final-deck.pdf');
const port = 9333;
const userDataDir = path.join(root, '.chrome-pdf-profile');

const proc = spawn(chrome, [
  `--remote-debugging-port=${port}`,
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  `--user-data-dir=${userDataDir}`,
  'about:blank'
], { stdio: ['ignore','ignore','pipe'] });

async function sleep(ms){ return new Promise(r=>setTimeout(r,ms)); }
async function getJson(url){ const r=await fetch(url); if(!r.ok) throw new Error(`${url} ${r.status}`); return r.json(); }
try {
  let version;
  for (let i=0;i<60;i++) {
    try { version = await getJson(`http://127.0.0.1:${port}/json/version`); break; }
    catch { await sleep(250); }
  }
  if (!version) throw new Error('Chrome did not start');
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ ws.onopen=resolve; ws.onerror=reject; });
  let id=0;
  const pending = new Map();
  ws.onmessage = ev => {
    const msg=JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const {resolve,reject}=pending.get(msg.id); pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    }
  };
  function send(method, params={}) {
    const mid=++id; ws.send(JSON.stringify({id:mid,method,params}));
    return new Promise((resolve,reject)=>pending.set(mid,{resolve,reject}));
  }
  await send('Target.createTarget', { url: html });
  const targets = await getJson(`http://127.0.0.1:${port}/json/list`);
  const target = targets.find(t => t.url === html) || targets[0];
  const pageWs = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ pageWs.onopen=resolve; pageWs.onerror=reject; });
  let pid=0; const pp=new Map();
  pageWs.onmessage = ev => { const msg=JSON.parse(ev.data); if(msg.id && pp.has(msg.id)){const {resolve,reject}=pp.get(msg.id); pp.delete(msg.id); msg.error?reject(new Error(JSON.stringify(msg.error))):resolve(msg.result);} };
  function psend(method, params={}) { const mid=++pid; pageWs.send(JSON.stringify({id:mid,method,params})); return new Promise((resolve,reject)=>pp.set(mid,{resolve,reject})); }
  await psend('Page.enable');
  await psend('Page.navigate', { url: html });
  await sleep(1200);
  const pdf = await psend('Page.printToPDF', {
    landscape: true,
    printBackground: true,
    preferCSSPageSize: true,
    paperWidth: 13.333,
    paperHeight: 7.5,
    marginTop: 0,
    marginBottom: 0,
    marginLeft: 0,
    marginRight: 0,
    displayHeaderFooter: false
  });
  await fs.writeFile(out, Buffer.from(pdf.data, 'base64'));
  console.log(out);
  pageWs.close(); ws.close();
} finally {
  proc.kill('SIGTERM');
}
