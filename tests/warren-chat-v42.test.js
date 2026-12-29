import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const warrenSrc = read('js/modules/13-warren.js');
const core = warrenSrc.split('/*WARREN-CORE-START*/')[1]
  .split('/*WARREN-CORE-END*/')[0];
const WarrenCore = new Function(core + ';return WarrenCore;')();
await import('../js/modules/31-warren-chat.js');
const Chat = globalThis.WarrenChatCore;

function bars(n, fn) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = fn(i);
    out.push({ t: 1700000000 + i * 86400, o: c * 0.999, h: c * 1.004,
      l: c * 0.996, c, v: 1000000 + (i % 7) * 120000 });
  }
  return out;
}
const upBars = bars(220, (i) => 20 * Math.pow(1.004, i) *
  (1 + 0.01 * Math.sin(i / 6)));
const downBars = bars(220, (i) => 60 * Math.pow(0.996, i) *
  (1 + 0.01 * Math.sin(i / 6)));
const aUp = WarrenCore.analyze(upBars,
  { ticker: 'PETR4', tf: '1d', tfLabel: 'Diário' });
const aDown = WarrenCore.analyze(downBars,
  { ticker: 'VALE3', tf: '1d', tfLabel: 'Diário' });
const ctx = (extra = {}) => ({ ticker: 'PETR4', tf: '1d', bars: upBars,
  analysis: aUp, multiTf: null, fundamentals: null, drawing: null,
  position: null, backtest: null, paper: null, ...extra });

test('v42: chat no painel oficial, versão e shell', () => {
  const idx = read('index.html'), sw = read('sw.js');
  assert.match(idx, /appVersion">v45</);
  assert.equal(JSON.parse(read('version.json')).version, 'v45');
  assert.match(sw, /flow-ia-terminal-v45/);
  assert.ok(idx.includes('js/modules/31-warren-chat.js'));
  assert.ok(idx.includes('js/modules/00-migracao-v42.js'));
  assert.ok(sw.includes('js/modules/31-warren-chat.js'));
  assert.ok(sw.includes('js/modules/00-migracao-v42.js'));
  assert.ok(idx.indexOf('00-migracao-v42') < idx.indexOf('01-core'),
    'migração roda antes do app');
  const proto = read('prototipo-warren-chat.html');
  assert.ok(proto.includes("q.set('module','warren')"), 'redirect abre Warren');
  const src = read('js/modules/31-warren-chat.js');
  assert.ok(src.includes("q.get('module') === 'warren'"));
  assert.ok(warrenSrc.includes('warrenChatAnswer'), 'pergunta usa o chat');
  assert.ok(warrenSrc.includes('flowgraph:warren-chat:msgs:'),
    'histórico no endereço oficial');
  assert.ok(warrenSrc.includes('warren-ev'), 'evidência clicável');
  assert.ok(warrenSrc.includes('warren-copy-msg'), 'copiar por resposta');
  const layout = read('js/modules/23-layout-faixas.js');
  assert.ok(layout.includes('origPush(role, title, fixed, evidence)'),
    'wrapper preserva evidências');
});

test('intenções e respostas do protótipo preservadas', () => {
  assert.equal(Chat.intentOf('Por que esse viés?', ctx()), 'porque');
  assert.equal(Chat.intentOf('explica meu desenho', ctx()), 'desenho');
  assert.equal(Chat.intentOf('como está minha posição?', ctx()), 'posicao');
  assert.equal(Chat.intentOf('e o último backtest salvo?', ctx()), 'backtest');
  assert.equal(Chat.intentOf('como está o paper MACD?', ctx()), 'paper');
  assert.equal(Chat.intentOf('compara PETR4 com VALE3', ctx()), 'comparar');
  const r = Chat.answer('Por que esse viés?', ctx());
  assert.match(r.lines.join(' '), /concordância ponderada/);
  assert.ok(r.evidence.length >= 1 &&
    r.evidence.every(e => e.price > 0 && e.label));
  const buy = Chat.answer('Vale comprar agora?', ctx());
  assert.match(buy.lines.join(' '), /Não recomendo/);
  assert.match(buy.lines.join(' '), /reprovou como/);
  const no = Chat.answer('qual o preço-alvo dos analistas?', ctx());
  assert.match(no.lines[0], /Não tenho esse dado/);
  const cmp = Chat.answer('compara PETR4 com VALE3',
    ctx({ compareAnalysis: aDown }));
  assert.match(cmp.lines.join(' '), /VALE3/);
  const draw = Chat.answer('Explica meu desenho', ctx({
    drawing: { type: 'hline', pts: [{ t: 1700000000, p: 39.10 }] } }));
  assert.match(draw.lines.join(' '), /linha horizontal/);
  assert.equal(draw.evidence[0].kind, 'desenho');
  const pos = Chat.answer('Como está minha posição?', ctx({
    position: { ticker: 'PETR4', side: 'long', qty: 300, avgPrice: 38.5,
      stop: 36.9, target: 43, costs: 12, status: 'open' } }));
  assert.match(pos.lines.join(' '), /resultado aberto/);
  assert.ok(pos.evidence.some(e => e.kind === 'stop'));
  const bt = Chat.answer('E o último backtest salvo?', ctx({
    backtest: { name: 'MACD × Varredura SM · PETR4 1d', ticker: 'PETR4',
      tf: '1d', at: Date.now(), hash: 'abc123',
      period: [1700000000, 1766000000],
      metrics: { trades: 24, net: 6721.49, netPct: 6.72, winRate: 54.2,
        profitFactor: 1.78, expectancyR: 0.479, maxDD: -3773.67,
        maxDDPct: -3.49 } } }));
  assert.match(bt.lines.join(' '), /24 trades/);
  const paper = Chat.answer('Como está o paper MACD?', ctx({
    paper: { savedAt: Date.now(), summary: [
      { ticker: 'ITSA4', pending: true, open: false, closed: 0 }] } }));
  assert.match(paper.lines.join(' '), /ITSA4/);
  assert.match(paper.lines.join(' '), /b625b696/);
});

function fakeStorage(init) {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.has(k) ? m.get(k) : null,
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    _m: m,
  };
}
function loadMigration() {
  const sandbox = { console };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.runInNewContext(read('js/modules/00-migracao-v42.js'), sandbox,
    { filename: '00-migracao-v42.js' });
  return sandbox.FlowMigracaoV42;
}

test('migração v42: histórico união sem duplicar, sem ressuscitar', () => {
  const M = loadMigration();
  const msgA = { role: 'user', text: 'Por que esse viés?' };
  const msgB = { role: 'bot', title: 'Viés', lines: ['x'] };
  const st = fakeStorage({
    'proto-warren-chat:msgs:PETR4': JSON.stringify([msgA, msgB]),
    'flowgraph:warren-chat:msgs:PETR4': JSON.stringify([msgA]),
    'proto-warren-chat:drawing:PETR4:1d': '{"type":"hline"}',
    'proto-warren-chat:posicao-exemplo': '{"items":[]}',
  });
  const r = M.migrate(st);
  assert.equal(r.migrated, 1);
  assert.deepEqual(
    JSON.parse(st.getItem('flowgraph:warren-chat:msgs:PETR4')),
    [msgA, msgB], 'união oficial primeiro, sem duplicar');
  assert.equal(st.getItem('proto-warren-chat:msgs:PETR4'), null,
    'chave do protótipo apagada');
  assert.ok(st.getItem('proto-warren-chat:drawing:PETR4:1d'),
    'exemplo do protótipo não migra');
  /* usuário limpa a conversa depois: marcador impede ressuscitar */
  st.setItem('flowgraph:warren-chat:msgs:PETR4', '[]');
  st.setItem('proto-warren-chat:msgs:PETR4', JSON.stringify([msgA]));
  const r2 = M.migrate(st);
  assert.equal(r2.skipped, true);
  assert.equal(st.getItem('flowgraph:warren-chat:msgs:PETR4'), '[]');
});
