/* Teste de fluxo da v46 (alarme de paper novo) com DOM stub em Node:
   som/vibração/notificação são stubs contados (aparelho real e som
   real NÃO testados); telas/temas conferidos só no CSS. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let falhas = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (!ok) falhas++;
  console.log(`${ok ? '✔' : '✘ FALHA'} ${n}${d ? ' — ' + d : ''}`); };

let bannersCriados = 0;
function makeEl(id = '') {
  const el = { id, children: [], style: {}, dataset: {}, hidden: false,
    textContent: '', value: '', checked: false, disabled: false,
    _html: '', _handlers: {}, _qs: new Map(), parentNode: null,
    classList: { _s: new Set(),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, f) { f ? this._s.add(c) : this._s.delete(c); },
      contains(c) { return this._s.has(c); } },
    setAttribute() {}, getAttribute() { return null; },
    addEventListener(ev, fn) { (this._handlers[ev] ||= []).push(fn); },
    appendChild(c) { c.parentNode = el; el.children.push(c);
      if (c.id === 'fgPaperAlarme') bannersCriados++; return c; },
    insertBefore(c) { c.parentNode = el; el.children.push(c); return c; },
    remove() { el.removed = true; },
    querySelector(sel) {
      if (!el._qs.has(sel)) el._qs.set(sel, makeEl(sel));
      return el._qs.get(sel); },
    querySelectorAll(sel) {
      if (!el._qs.has(sel)) {
        const b = makeEl(sel); b.dataset.ticker = 'PRIO3';
        el._qs.set(sel, [b]); }
      return el._qs.get(sel); },
    click() { if (el.onclick) el.onclick();
      (el._handlers.click || []).forEach(f => f({ target: el })); },
    fire(ev) { (el._handlers[ev] || []).forEach(f => f({ target: el })); } };
  Object.defineProperty(el, 'innerHTML', {
    get() { return el._html; },
    set(v) { el._html = String(v); el._qs.clear(); } });
  return el;
}
const els = new Map();
const body = makeEl('body');
const main = makeEl('pm-main');
const documentStub = {
  readyState: 'complete', body, hidden: false,
  createElement: () => makeEl(),
  getElementById: id => els.get(id) || null,
  querySelector: sel => sel === '#pmView .pm-main' ? main : null,
  querySelectorAll: () => [],
  addEventListener: () => {} };
const store = new Map();
let osciladores = 0; const vibracoes = [];
class AudioStub {
  constructor() { this.state = 'running'; this.currentTime = 0;
    this.destination = {}; }
  resume() { this.state = 'running'; }
  createOscillator() { osciladores++;
    return { type: '', frequency: { value: 0 },
      connect() {}, start() {}, stop() {} }; }
  createGain() { return { gain: { setValueAtTime() {},
    exponentialRampToValueAtTime() {} }, connect() {} }; }
}
let tickerAberto = null, refreshes = 0;
const sandbox = { console, Intl, setTimeout, setInterval, clearTimeout,
  clearInterval, document: documentStub,
  localStorage: { getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k) },
  navigator: { vibrate: p => { vibracoes.push(p); return true; } },
  AudioContext: AudioStub,
  Notification: Object.assign(function () {},
    { permission: 'denied',
      requestPermission: async () => 'denied' }),
  selectTicker: t => { tickerAberto = t; },
  PaperMacdCore: { RULE: { universe: ['ITSA4', 'GGBR4'] },
    close() {}, refresh() { refreshes++; } } };
['pmAlert','pmAlarmeOn','pmAlarmeTest','pmAlarmeNotif','pmAlarmeStatus']
  .forEach(id => els.set(id, makeEl(id)));
els.get('pmAlert').parentNode = main;
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.runInNewContext(
  fs.readFileSync(path.join(ROOT, 'js/modules/34-paper-alarme.js'),
    'utf8'), sandbox);
const A = sandbox.FGPaperAlarme;
const pend = t => ({ ticker: t, closed: [], open: null,
  pending: { signalDate: '2026-12-28', signalClose: 24.93, atr: 0.76 } });
const aberta = t => ({ ticker: t, closed: [], pending: null,
  open: { signalDate: '2026-12-23', entryDate: '2026-12-28',
    entry: 57.91, stop: 55.03, target: 63.61 } });

check('controles montados no Paper (interruptor/testar/notificações)',
  main.children.length === 1 &&
  main.children[0].innerHTML.includes('pmAlarmeOn') &&
  main.children[0].innerHTML.includes('Testar alarme'));
A.onResults([pend('ITSA4')]);
check('primeiro carregamento: base silenciosa, sem banner/som',
  bannersCriados === 0 && osciladores === 0 &&
  store.has('flowgraph:paper-alarme:seen'));
A.onResults([pend('ITSA4'), pend('GGBR4')]);
check('pendente novo: banner + som + vibração',
  bannersCriados === 1 && osciladores > 0 && vibracoes.length > 0);
const banner1 = body.children[body.children.length - 1];
check('banner mostra papel, oficial e próxima abertura',
  banner1.innerHTML.includes('GGBR4') &&
  banner1.innerHTML.includes('OFICIAL') &&
  banner1.innerHTML.includes('próxima abertura'));
banner1.querySelector('[data-act="dismiss"]').click();
check('dispensar fecha o banner', banner1.removed === true);
A.onResults([pend('ITSA4'), pend('GGBR4')]);
check('mesmo evento não alarma de novo', bannersCriados === 1);
A.onResults([pend('ITSA4'), pend('GGBR4'), aberta('PRIO3')]);
const banner2 = body.children[body.children.length - 1];
check('aberta nova: banner com entrada/stop/alvo',
  bannersCriados === 2 && banner2.innerHTML.includes('PRIO3') &&
  banner2.innerHTML.includes('57,91') &&
  banner2.innerHTML.includes('55,03') &&
  banner2.innerHTML.includes('63,61'));
banner2.querySelector('[data-act="mute"]').click();
check('silenciar para vibração/som',
  vibracoes[vibracoes.length - 1] === 0);
banner2.querySelector('[data-act="open"]').click();
check('abrir gráfico vai para o papel e fecha banner',
  tickerAberto === 'PRIO3' && banner2.removed === true);

const toggle = els.get('pmAlarmeOn');
toggle.checked = false; toggle.fire('change');
A.onResults([pend('ITSA4'), aberta('VLID3')]);
check('desligado: evento novo não alarma', bannersCriados === 2);
toggle.checked = true; toggle.fire('change');
A.onResults([pend('ITSA4'), aberta('VLID3')]);
check('religar não dispara evento velho', bannersCriados === 2);
els.get('pmAlarmeTest').click();
const banner3 = body.children[body.children.length - 1];
check('testar alarme: banner de teste com som',
  bannersCriados === 3 && banner3.innerHTML.includes('TESTE'));
banner3.querySelector('[data-act="dismiss"]').click();
await els.get('pmAlarmeNotif').onclick();
check('notificação negada: status claro, sem quebrar',
  els.get('pmAlarmeStatus').textContent.includes('não permitida'));
const css = fs.readFileSync(path.join(ROOT, 'css/app.css'), 'utf8');
check('CSS: banner cabe em qualquer tela + tema claro',
  css.includes('width:min(560px,calc(100vw - 20px))') &&
  css.includes('body.chart-light #fgPaperAlarme') &&
  css.includes('safe-area-inset-top'));
console.log(`\n${total - falhas}/${total} checks`);
process.exit(falhas ? 1 : 0);
