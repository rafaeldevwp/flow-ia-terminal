import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
/* WarrenCore real do oficial, extraído como nos testes do Warren */
const warrenSrc = read('js/modules/13-warren.js');
const core = warrenSrc.split('/*WARREN-CORE-START*/')[1]
  .split('/*WARREN-CORE-END*/')[0];
const WarrenCore = new Function(core + ';return WarrenCore;')();
await import('../js/prototipo-warren-chat.js');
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

test('intenções em português com/sem acento e sinônimos', () => {
  assert.equal(Chat.intentOf('Por que esse viés?', ctx()), 'porque');
  assert.equal(Chat.intentOf('porque a confianca e essa', ctx()), 'porque');
  assert.equal(Chat.intentOf('onde estão suporte e resistência', ctx()), 'niveis');
  assert.equal(Chat.intentOf('qual o padrao e a invalidacao', ctx()), 'padrao');
  assert.equal(Chat.intentOf('monte o plano paper', ctx()), 'plano');
  assert.equal(Chat.intentOf('compare os tempos gráficos', ctx()), 'multitf');
  assert.equal(Chat.intentOf('fundamentos e eventos?', ctx()), 'fundamentos');
  assert.equal(Chat.intentOf('explica meu desenho', ctx()), 'desenho');
  assert.equal(Chat.intentOf('como está minha posição?', ctx()), 'posicao');
  assert.equal(Chat.intentOf('e o último backtest salvo?', ctx()), 'backtest');
  assert.equal(Chat.intentOf('como está o paper MACD?', ctx()), 'paper');
  assert.equal(Chat.intentOf('o que mudou na semana?', ctx()), 'mudou');
  assert.equal(Chat.intentOf('vale comprar agora?', ctx()), 'comprar');
  assert.equal(Chat.intentOf('compara PETR4 com VALE3', ctx()), 'comparar');
  assert.equal(Chat.intentOf('qual o preço-alvo dos analistas?', ctx()), 'sem-dado');
  assert.equal(Chat.intentOf('me conta uma piada', ctx()), 'desconhecida');
});

test('por que esse viés: evidências com peso e chips clicáveis', () => {
  const r = Chat.answer('Por que esse viés?', ctx());
  assert.match(r.lines.join(' '), /concordância ponderada/);
  assert.match(r.lines.join(' '), /peso \d/);
  assert.match(r.lines.join(' '), /não probabilidade/);
  assert.ok(r.evidence.length >= 1);
  assert.ok(r.evidence.every(e => e.price > 0 && e.label));
});

test('vale comprar: leitura + risco, sem recomendação, com veredito', () => {
  const r = Chat.answer('Vale comprar agora?', ctx());
  const txt = r.lines.join(' ');
  assert.match(txt, /Não recomendo/);
  assert.match(txt, /reprovou como/);
  assert.doesNotMatch(txt, /compre agora|pode comprar/i);
});

test('sem dado: preço-alvo e pergunta desconhecida não inventam', () => {
  const r1 = Chat.answer('qual o preço-alvo?', ctx());
  assert.match(r1.lines[0], /Não tenho esse dado/);
  assert.ok(r1.suggestions.length >= 3);
  const r2 = Chat.answer('qual será o fechamento amanhã?', ctx());
  assert.match(r2.lines.join(' '), /Não tenho esse dado/);
});

test('desenho: explica geometria e invalidação; sem desenho diz não tenho', () => {
  const d = { type: 'hline', pts: [{ t: 1700000000, p: aUp.price * 0.95 }] };
  const r = Chat.answer('explica meu desenho', ctx({ drawing: d }));
  assert.match(r.lines.join(' '), /linha horizontal/);
  assert.match(r.lines.join(' '), /invalida/);
  assert.equal(r.evidence[0].kind, 'desenho');
  const r2 = Chat.answer('explica meu desenho', ctx());
  assert.match(r2.lines.join(' '), /Não tenho esse dado/);
  const fib = { type: 'fib', pts: [{ t: 1, p: 50 }, { t: 2, p: 40 }] };
  const ex = Chat.explainDrawing(fib, 45);
  assert.match(ex.lines.join(' '), /Retração 61,8%/);
});

test('posição: resultado, R, distâncias — só leitura', () => {
  const pos = { ticker: 'PETR4', side: 'long', qty: 300,
    avgPrice: aUp.price * 0.9, stop: aUp.price * 0.85,
    target: aUp.price * 1.1, costs: 10, status: 'open' };
  const r = Chat.answer('como está minha posição?', ctx({ position: pos }));
  const txt = r.lines.join(' ');
  assert.match(txt, /resultado aberto/);
  assert.match(txt, /Em R do seu stop/);
  assert.match(txt, /não é ordem na corretora/);
  assert.ok(r.evidence.some(e => e.kind === 'stop'));
  const r2 = Chat.answer('como está minha posição?', ctx());
  assert.match(r2.lines.join(' '), /Não tenho esse dado/);
});

test('backtest salvo e paper: resumo real ou não tenho', () => {
  const run = { name: 'MACD × Varredura SM · PETR4 1d', ticker: 'PETR4',
    tf: '1d', at: 1766700000000, hash: 'abc123',
    period: [1700000000, 1766000000],
    metrics: { trades: 24, net: 6721.49, netPct: 6.72, winRate: 54.2,
      profitFactor: 1.78, expectancyR: 0.479, maxDD: -3773.67,
      maxDDPct: -3.49 } };
  const r = Chat.answer('e o último backtest salvo?', ctx({ backtest: run }));
  assert.match(r.lines.join(' '), /24 trades/);
  assert.match(r.lines.join(' '), /não prova/);
  const r2 = Chat.answer('e o último backtest salvo?', ctx());
  assert.match(r2.lines.join(' '), /Não tenho esse dado/);
  const paper = { savedAt: 1766700000000, summary: [
    { ticker: 'ITSA4', pending: true, open: false, closed: 0 },
    { ticker: 'PETR4', pending: false, open: false, closed: 0 }] };
  const r3 = Chat.answer('como está o paper MACD?', ctx({ paper }));
  assert.match(r3.lines.join(' '), /hash b625b696/);
  assert.match(r3.lines.join(' '), /ITSA4/);
  assert.match(r3.lines.join(' '), /nenhum trade fechado/);
  const r4 = Chat.answer('como está o paper MACD?', ctx());
  assert.match(r4.lines.join(' '), /Não tenho esse dado/);
});

test('comparar, mudou, multi-TF e fundamentos sem dado', () => {
  const r = Chat.answer('compara PETR4 com VALE3',
    ctx({ compareAnalysis: aDown }));
  assert.match(r.lines.join(' '), /PETR4/);
  assert.match(r.lines.join(' '), /VALE3/);
  assert.match(r.lines.join(' '), /não é recomendação/);
  const r2 = Chat.answer('o que mudou na semana?', ctx());
  assert.match(r2.lines.join(' '), /Em 5 candles/);
  const r3 = Chat.answer('compare os tempos gráficos', ctx());
  assert.match(r3.lines.join(' '), /Não tenho esse dado ainda/);
  const r4 = Chat.answer('fundamentos e eventos?', ctx());
  assert.match(r4.lines.join(' '), /Não tenho esse dado ainda/);
  const fd = { rec: { empresa: 'Petróleo Brasileiro S.A.',
      balancoRef: '2026-09-30' }, generatedAt: '2026-12-24T11:51:03Z',
    news: [{ title: 'Petrobras anuncia dividendo', at: 1766000000000 }],
    newsError: '', sem: { level: 'verde',
      alerts: [{ level: 'verde', text: 'Sem alerta nas regras.' }],
      metrics: { roe: 18.5, margem: 22.1, plRatio: 5.2, pvp: 1.1,
        divPl: 0.6 } } };
  const r5 = Chat.answer('fundamentos e eventos?', ctx({ fundamentals: fd }));
  assert.match(r5.lines.join(' '), /Semáforo.*VERDE/);
  assert.match(r5.lines.join(' '), /ROE 18,5%/);
  assert.match(r5.lines.join(' '), /Sem preço-alvo/);
});

test('determinístico: mesma pergunta, mesma resposta', () => {
  const q = 'Por que esse viés?';
  assert.deepEqual(Chat.answer(q, ctx()), Chat.answer(q, ctx()));
  assert.deepEqual(Chat.answer('vale comprar?', ctx()),
    Chat.answer('vale comprar?', ctx()));
});

test('protótipo isolado: storage próprio, sem LLM/chave, oficial intacta', () => {
  const html = read('prototipo-warren-chat.html');
  const js = read('js/prototipo-warren-chat.js');
  assert.match(html, /prototipo-warren-chat\.css\?v=1/);
  assert.match(html, /13-warren\.js/);
  assert.match(js, /proto-warren-chat:/);
  assert.doesNotMatch(js, /api\.openai|anthropic|api[_-]?key/i);
  /* leitura dos dados oficiais, escrita só no prefixo do protótipo */
  const writes = [...js.matchAll(/localStorage\.setItem\(([^,]+)/g)]
    .map(m => m[1]);
  assert.ok(writes.length >= 3);
  assert.ok(writes.every(w => w.includes('LS +')),
    'toda escrita usa o prefixo isolado: ' + writes.join(' | '));
});
