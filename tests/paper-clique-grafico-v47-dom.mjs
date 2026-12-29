/* Teste de fluxo da v47 (clique no papel do Paper → gráfico) com
   DOM stub em Node, payload no formato real do Yahoo (snapshot
   data-pro + ITSA4 23/28-12 + candle null de feriado). Chromium
   headless não sobe neste ambiente: telas/temas/aparelho real
   NÃO são testados aqui, só o fluxo e o CSS por leitura. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let falhas = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (!ok) falhas++;
  console.log(`${ok ? '✔' : '✘ FALHA'} ${n}${d ? ' — ' + d : ''}`); };

function makeEl(id = '') {
  const el = { id, children: [], style: {}, dataset: {}, hidden: false,
    textContent: '', value: '', disabled: false, clientWidth: 800,
    _html: '', _handlers: {}, _attrs: {},
    classList: { _s: new Set(),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, f) { f ? this._s.add(c) : this._s.delete(c); },
      contains(c) { return this._s.has(c); } },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] ?? null; },
    addEventListener(ev, fn) { (this._handlers[ev] ||= []).push(fn); },
    appendChild(c) { this.children.push(c); return c; },
    insertBefore(c) { this.children.push(c); return c; },
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    getContext() { return new Proxy({}, { get: () => () => {} }); },
    click() { if (this.onclick) this.onclick();
      (this._handlers.click || []).forEach(f => f({ target: this })); },
    fire(ev) { (this._handlers[ev] || []).forEach(f => f({ target: this })); } };
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._html; }, set(v) { this._html = String(v); } });
  return el;
}
const els = new Map();
const body = makeEl('body');
const documentStub = {
  readyState: 'complete', body,
  createElement: () => makeEl(),
  getElementById: id => { if (!els.has(id)) els.set(id, makeEl(id));
    return els.get(id); },
  querySelectorAll: () => [], querySelector: () => null,
  addEventListener: () => {} };
const store = new Map();
const localStorageStub = {
  getItem: k => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k) };

function payload(ticker) {
  const f = path.join(ROOT, 'data-pro', ticker + '.json');
  let rows;
  if (fs.existsSync(f)) {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    rows = (d.series['1d'] || []).slice();
  } else {
    rows = []; const t0 = Date.UTC(2024, 0, 2, 13) / 1000;
    for (let i = 0; i < 500; i++)
      rows.push([t0 + i * 86400, 20, 20.2, 19.8, 20.05, 1000000]);
  }
  if (ticker === 'ITSA4') {
    const day = (m, d) => Date.UTC(2026, m - 1, d, 13) / 1000;
    rows.push([day(12, 23), 12.70, 12.95, 12.65, 12.90, 20000000]);
    rows.push([day(12, 25), null, null, null, null, null]);
    rows.push([day(12, 28), 12.79, 13.05, 12.70, 13.00, 20000000]);
  }
  return { chart: { result: [{ timestamp: rows.map(r => r[0]),
    indicators: { quote: [{ open: rows.map(r => r[1]),
      high: rows.map(r => r[2]), low: rows.map(r => r[3]),
      close: rows.map(r => r[4]), volume: rows.map(r => r[5]) }] } }],
    error: null } };
}
async function fetchStub(url) {
  const m = decodeURIComponent(url).match(/chart\/([A-Z0-9]+)\.SA/);
  if (!m) throw new Error('url inesperada');
  return { ok: true, json: async () => payload(m[1]) };
}
const abertos = [];
const sandbox = { console, Intl, URLSearchParams, setTimeout, clearTimeout,
  document: documentStub, localStorage: localStorageStub,
  location: { search: '?module=paper-macd' }, innerWidth: 390,
  fetch: fetchStub, AbortController, Blob: class {}, URL,
  state: { tf: '60m', ticker: 'PETR4' },
  selectTicker: t => { abertos.push(t); } };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
sandbox.addEventListener = () => {};
vm.runInNewContext(fs.readFileSync(
  path.join(ROOT, 'js/modules/32-paper-universo.js'), 'utf8'), sandbox);
vm.runInNewContext(fs.readFileSync(
  path.join(ROOT, 'js/modules/29-paper-macd.js'), 'utf8'), sandbox);
const $ = id => documentStub.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function esperar(fn, rotulo, ms = 60000) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) { if (fn()) return true; await sleep(200); }
  check('esperar: ' + rotulo, false); return false;
}
await esperar(() => /259\/259 papéis/.test($('pmStatus').innerHTML),
  'carregou 259/259');
check('hash congelado', sandbox.PaperMacdCore.RULE_HASH === 'b625b696');
check('aberta ITSA4 clicável na lista de abertas',
  /pm-rowlink" data-ticker="ITSA4"/.test($('pmOpenBody').innerHTML) &&
  /data-pm-chart="ITSA4"/.test($('pmOpenBody').innerHTML));
check('universo 259 linhas clicáveis',
  ($('pmUniverseBody').innerHTML.match(/pm-rowlink/g) || []).length === 259);
check('universo tem botão de detalhe separado',
  /data-pm-detail/.test($('pmUniverseBody').innerHTML));

const root = $('main').children[0];
const clickRoot = target =>
  (root._handlers.click || []).forEach(f => f({ target }));
const keyRoot = (target, key) =>
  (root._handlers.keydown || []).forEach(f =>
    f({ target, key, preventDefault() {} }));
function fakeRow(ticker) {
  const row = { _ticker: ticker,
    classList: { contains: c => c === 'pm-rowlink' },
    getAttribute: k => k === 'data-ticker' ? ticker : null,
    closest: sel => sel === '.pm-rowlink' || sel === 'tr' ? row : null };
  return row;
}
const fakeTd = row => ({ closest: sel =>
  sel === '.pm-rowlink' ? row : null });

/* clique na linha de aberta (exploração) → gráfico no diário */
sandbox.state.tf = '60m';
clickRoot(fakeTd(fakeRow('VLID3')));
check('clique na linha abre VLID3', abertos.at(-1) === 'VLID3');
check('abre no diário', sandbox.state.tf === '1d');
check('módulo Paper fecha ao navegar', root.hidden === true &&
  !body.classList.contains('pm-open'));
sandbox.PaperMacdCore.open();
check('voltar ao Paper reabre', root.hidden === false);

/* clique no botão do ticker (pendente oficial e BDR exploração) */
for (const t of ['GGBR4', 'EXXO34', 'ITSA4']) {
  const btn = { getAttribute: k => k === 'data-pm-chart' ? t : null,
    closest: sel => sel === '[data-pm-chart]' ? btn : null };
  clickRoot(btn);
  check('botão do ticker abre ' + t, abertos.at(-1) === t);
  sandbox.PaperMacdCore.open();
}

/* Enter/Espaço na linha focada; outra tecla não navega */
const antes = abertos.length;
keyRoot(fakeRow('PRIO3'), 'Enter');
check('Enter na linha abre PRIO3', abertos.at(-1) === 'PRIO3');
sandbox.PaperMacdCore.open();
keyRoot(fakeRow('PRIO3'), ' ');
check('Espaço na linha abre PRIO3', abertos.length === antes + 2);
sandbox.PaperMacdCore.open();
keyRoot(fakeRow('PRIO3'), 'a');
check('tecla comum não navega', abertos.length === antes + 2);

/* botão ⓘ alterna detalhe sem navegar */
const detailRow = { hidden: true };
const urow = fakeRow('SANB3'); urow.nextElementSibling = detailRow;
const detailBtn = { _attrs: {},
  setAttribute(k, v) { this._attrs[k] = v; },
  closest: sel => sel === '[data-pm-detail]' ? detailBtn
    : sel === 'tr' ? urow : null };
clickRoot(detailBtn);
check('ⓘ mostra detalhe sem navegar',
  detailRow.hidden === false && abertos.length === antes + 2 &&
  detailBtn._attrs['aria-expanded'] === 'true');
clickRoot(detailBtn);
check('ⓘ esconde detalhe', detailRow.hidden === true &&
  detailBtn._attrs['aria-expanded'] === 'false');

/* botão genérico dentro da linha não navega duas vezes */
const generic = { closest: sel =>
  sel.startsWith('button') ? generic
    : sel === '.pm-rowlink' ? fakeRow('VALE3') : null };
clickRoot(generic);
check('botão genérico não navega', abertos.length === antes + 2);

/* aba oficial: ITSA4 aberta clicável também lá */
$('pmTabOfic').click();
check('aba oficial com ITSA4 clicável',
  /data-pm-chart="ITSA4"/.test($('pmOpenBody').innerHTML) &&
  ($('pmUniverseBody').innerHTML.match(/pm-rowlink/g) || []).length === 20);
$('pmTabExpl').click();

console.log(`\n${total - falhas}/${total} checks`);
process.exit(falhas ? 1 : 0);
