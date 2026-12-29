/* Teste de fluxo da v45 (Paper 259) com DOM stub em Node:
   Chromium headless não sobe neste ambiente (política WebGL),
   então a UI roda contra elementos falsos e fetch simulado com
   payload no formato real do Yahoo (snapshot data-pro + ITSA4
   23/28-12 + candle null de feriado). Telas/temas/aparelho real
   NÃO são testados aqui. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let falhas = 0, total = 0;
const check = (n, ok, d='') => { total++; if (!ok) falhas++;
  console.log(`${ok?'✔':'✘ FALHA'} ${n}${d?' — '+d:''}`); };

function makeEl(id='') {
  const el = { id, children: [], style: {}, dataset: {}, hidden: false,
    textContent: '', value: '', disabled: false, clientWidth: 800,
    _html: '', _handlers: {},
    classList: { _s: new Set(),
      add(c){this._s.add(c)}, remove(c){this._s.delete(c)},
      toggle(c,f){ f?this._s.add(c):this._s.delete(c) },
      contains(c){return this._s.has(c)} },
    setAttribute(){}, getAttribute(){ return null },
    addEventListener(ev,fn){ (this._handlers[ev] ||= []).push(fn) },
    appendChild(c){ this.children.push(c); return c },
    insertBefore(c){ this.children.push(c); return c },
    querySelector(){ return makeEl() },
    querySelectorAll(){ return [] },
    getContext(){ return new Proxy({}, { get: () => () => {} }) },
    click(){ if (this.onclick) this.onclick();
      (this._handlers.click||[]).forEach(f=>f({target:this})) },
    fire(ev){ (this._handlers[ev]||[]).forEach(f=>f({target:this})) } };
  Object.defineProperty(el, 'innerHTML', {
    get(){ return this._html }, set(v){ this._html = String(v) } });
  return el;
}
const els = new Map();
const body = makeEl('body');
const documentStub = {
  readyState: 'complete', body,
  createElement: () => makeEl(),
  getElementById: id => { if (!els.has(id)) els.set(id, makeEl(id));
    return els.get(id) },
  querySelectorAll: () => [], querySelector: () => null,
  addEventListener: () => {} };
const store = new Map();
const localStorageStub = {
  getItem: k => store.get(k) ?? null,
  setItem: (k,v) => store.set(k,String(v)),
  removeItem: k => store.delete(k) };
Object.defineProperty(localStorageStub, 'x', { value: 1 });

let redeOk = true;
function payload(ticker) {
  const f = path.join(ROOT, 'data-pro', ticker + '.json');
  let rows;
  if (fs.existsSync(f)) {
    const d = JSON.parse(fs.readFileSync(f,'utf8'));
    rows = (d.series['1d'] || []).slice();
  } else {
    rows = []; const t0 = Date.UTC(2024,0,2,13)/1000;
    for (let i=0;i<500;i++)
      rows.push([t0+i*86400,20,20.2,19.8,20.05,1000000]);
  }
  if (ticker === 'ITSA4') {
    const day=(m,d)=>Date.UTC(2026,m-1,d,13)/1000;
    rows.push([day(12,23),12.70,12.95,12.65,12.90,20000000]);
    rows.push([day(12,25),null,null,null,null,null]);
    rows.push([day(12,28),12.79,13.05,12.70,13.00,20000000]);
  }
  return { chart: { result: [{ timestamp: rows.map(r=>r[0]),
    indicators: { quote: [{ open: rows.map(r=>r[1]),
      high: rows.map(r=>r[2]), low: rows.map(r=>r[3]),
      close: rows.map(r=>r[4]), volume: rows.map(r=>r[5]) }] } }],
    error: null } };
}
async function fetchStub(url) {
  if (!redeOk) throw new Error('sem rede');
  const dec = decodeURIComponent(url);
  const m = dec.match(/chart\/([A-Z0-9]+)\.SA/);
  if (!m) throw new Error('url inesperada');
  return { ok: true, json: async () => payload(m[1]) };
}
const sandbox = { console, Intl, URLSearchParams, setTimeout, clearTimeout,
  document: documentStub, localStorage: localStorageStub,
  location: { search: '?module=paper-macd' }, innerWidth: 1440,
  fetch: fetchStub, AbortController, Blob: class {}, URL };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
sandbox.addEventListener = () => {};
vm.runInNewContext(fs.readFileSync(
  path.join(ROOT,'js/modules/32-paper-universo.js'),'utf8'), sandbox);
vm.runInNewContext(fs.readFileSync(
  path.join(ROOT,'js/modules/29-paper-macd.js'),'utf8'), sandbox);
const $ = id => documentStub.getElementById(id);
const sleep = ms => new Promise(r=>setTimeout(r,ms));
async function esperar(fn, rotulo, ms=60000) {
  const fim = Date.now()+ms;
  while (Date.now()<fim) { if (fn()) return true; await sleep(200); }
  check('esperar: '+rotulo, false); return false;
}
/* ?module=paper-macd abre e carrega sozinho */
await esperar(() => /259\/259 papéis/.test($('pmStatus').innerHTML),
  'carregou 259/259');
check('status 259/259', /259\/259/.test($('pmStatus').innerHTML),
  $('pmStatus').innerHTML.slice(0,100));
check('contagem universo 259', /259 de 259/.test($('pmUniverseCount').textContent),
  $('pmUniverseCount').textContent);
const nRows = ($('pmUniverseBody').innerHTML.match(/pm-rowlink/g)||[]).length;
check('259 linhas no universo', nRows===259, String(nRows));
check('aba exploração ativa', $('pmTabExpl').classList.contains('on'));
check('métricas exploração rotuladas',
  /exploração \(259\)/.test($('pmMetricsTitle').textContent));
check('hash congelado', sandbox.PaperMacdCore.RULE_HASH==='b625b696');
/* busca */
$('pmSearch').value='VLID3'; $('pmSearch').fire('input');
check('busca VLID3', /1 de 259/.test($('pmUniverseCount').textContent) &&
  /VLID3/.test($('pmUniverseBody').innerHTML));
$('pmSearch').value='ZZZZ9'; $('pmSearch').fire('input');
check('busca inválida avisa', /Nenhum papel/.test($('pmUniverseBody').innerHTML));
$('pmSearch').value=''; $('pmSearch').fire('input');
/* filtro BDR */
$('pmStateFilter').value='bdr'; $('pmStateFilter').fire('change');
check('filtro BDR 64', /64 de 259/.test($('pmUniverseCount').textContent),
  $('pmUniverseCount').textContent);
check('BDR câmbio rotulado', /câmbio/.test($('pmUniverseBody').innerHTML));
$('pmStateFilter').value='todos'; $('pmStateFilter').fire('change');
/* aba oficial */
$('pmTabOfic').click();
check('oficial 20', /20 de 20/.test($('pmUniverseCount').textContent),
  $('pmUniverseCount').textContent);
check('métricas oficial validação',
  /oficial \(20\) — validação/.test($('pmMetricsTitle').textContent));
check('ITSA4 aberta oficial c/ parcial %',
  /ITSA4/.test($('pmOpenBody').innerHTML) && /%/.test($('pmOpenBody').innerHTML),
  $('pmOpenBody').innerHTML.replace(/<[^>]+>/g,' ').slice(0,110));
/* chaves separadas */
check('chave oficial só 20',
  JSON.parse(store.get('flowgraph:paper-macd:state')).summary.length===20);
check('cache exploração separado 259',
  JSON.parse(store.get('flowgraph:paper-exploracao:cache')).results.length===259);
/* risco inválido e vírgula */
$('pmRisk').value='abc'; $('pmRisk').fire('change');
check('risco inválido erro visível', /digite um número/.test($('pmRiskError').textContent));
$('pmRisk').value='1.234,56'; $('pmRisk').fire('change');
check('risco vírgula pt-BR aceito', $('pmRiskError').textContent==='' &&
  /1\.234,56/.test($('pmRisk').value), $('pmRisk').value);
/* falha de rede total */
redeOk = false;
$('pmRefresh').click();
await esperar(() => /sem dados/.test($('pmStatus').innerHTML) &&
  $('pmProgress').hidden, 'falha declarada', 90000);
check('falha total declarada', /259 de 259/.test($('pmStatus').innerHTML),
  $('pmStatus').innerHTML.slice(0,110));
check('tela segue de pé', $('pmUniverseBody').innerHTML.length>0);
redeOk = true;
console.log(`\n${total-falhas}/${total} checks ok`);
process.exit(falhas?1:0);
