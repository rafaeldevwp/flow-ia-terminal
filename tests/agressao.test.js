import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const js = fs.readFileSync(path.join(root, 'js/modules/21-agressao.js'), 'utf8');
const proto = fs.readFileSync(path.join(root, 'prototipo-agressao.html'), 'utf8');
const official = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const version = fs.readFileSync(path.join(root, 'version.json'), 'utf8');

function loadCore() {
  const ctx = { console };
  vm.createContext(ctx);
  vm.runInContext(js, ctx);
  return ctx.AggressionCore;
}
const flat = (n, price = 100, vol = 1000) =>
  Array.from({ length: n }, (_, i) => ({
    t: 1767225600 + i * 3600, o: price, h: price + 0.3,
    l: price - 0.3, c: price, v: vol }));
const withEvent = ev => {
  const bars = flat(60);
  bars.push({ t: bars.at(-1).t + 3600, ...ev });
  bars.push(...flat(10).map((b, i) => ({
    ...b, t: bars.at(-1).t + (i + 1) * 3600 })));
  return bars;
};

test('Agressão: compra e venda por volume + deslocamento', () => {
  const core = loadCore();
  const buy = core.detect(withEvent(
    { o: 100, h: 103.2, l: 99.9, c: 103, v: 4000 }));
  assert.ok(buy.some(e => e.kind === 'agressao' && e.side === 'compra' &&
    e.relVol >= 3.9 && e.breakout), 'agressão compradora com rompimento');
  const sell = core.detect(withEvent(
    { o: 100, h: 100.1, l: 96.8, c: 97, v: 4000 }));
  assert.ok(sell.some(e => e.kind === 'agressao' && e.side === 'venda' &&
    e.relVol >= 3.9 && e.breakout), 'agressão vendedora com rompimento');
  /* deslocamento sem volume não é marca de grande player */
  const quiet = core.detect(withEvent(
    { o: 100, h: 103.2, l: 99.9, c: 103, v: 1100 }));
  assert.equal(quiet.length, 0, 'sem volume relativo, sem marca');
  /* sem volume na fonte, nada é inventado */
  const noVol = withEvent({ o: 100, h: 103.2, l: 99.9, c: 103, v: 0 })
    .map(b => ({ ...b, v: 0 }));
  assert.equal(core.detect(noVol).length, 0, 'sem volume, sem marca');
});

test('Agressão: absorção é o lado que absorve', () => {
  const core = loadCore();
  const buyAbs = core.detect(withEvent(
    { o: 100, h: 100.4, l: 97, c: 100.2, v: 4000 }));
  assert.ok(buyAbs.some(e => e.kind === 'absorcao' &&
    e.side === 'compra'), 'pavio inferior rejeitado = absorção compra');
  const sellAbs = core.detect(withEvent(
    { o: 100, h: 103, l: 99.6, c: 99.8, v: 4000 }));
  assert.ok(sellAbs.some(e => e.kind === 'absorcao' &&
    e.side === 'venda'), 'pavio superior rejeitado = absorção venda');
});

test('Agressão: teto por lado e sem look-ahead', () => {
  const core = loadCore();
  const bars = flat(40);
  let price = 100;
  for (let r = 0; r < 8; r++) {
    bars.push({ t: bars.at(-1).t + 3600, o: price, h: price + 3.2,
      l: price - 0.1, c: price + 3, v: 4000 });
    price += 3;
    bars.push(...flat(9, price).map((b, i) => ({
      ...b, t: bars.at(-1).t + (i + 1) * 3600 })));
  }
  const enxuta = core.compute(bars, { density: 'enxuta' });
  assert.ok(enxuta.events.filter(e => e.side === 'compra').length <= 1,
    'teto enxuto de 1 por lado');
  const completa = core.compute(bars, { density: 'completa' });
  assert.ok(completa.events.filter(e => e.side === 'compra').length <= 3,
    'teto completo de 3 por lado');
  /* detecção até um corte não muda com candles futuros */
  const cut = 90;
  const full = core.detect(bars).filter(e => e.idx < cut)
    .map(e => [e.kind, e.side, e.idx, e.price]);
  const trunc = core.detect(bars.slice(0, cut))
    .map(e => [e.kind, e.side, e.idx, e.price]);
  assert.deepEqual(trunc, full, 'sem look-ahead na detecção');
  assert.equal(core.compute(flat(20), {}).events.length, 0,
    'poucos candles: nenhuma marca inventada');
});

test('Agressão: oficial v39, protótipo redireciona sem remendo', () => {
  assert.match(official, /js\/modules\/21-agressao\.js/,
    'oficial carrega o módulo de agressão');
  assert.match(sw, /21-agressao\.js/, 'módulo no precache do SW');
  assert.match(sw, /flow-ia-terminal-v40/, 'cache bump v40');
  assert.match(version, /"v40"/, 'oficial v40');
  assert.match(proto, /location\.replace\('\.\/'\+location\.search\)/,
    'protótipo redireciona preservando a query');
  assert.doesNotMatch(official, /prototipo-agressao/,
    'oficial sem referência ao protótipo');
  assert.match(js, /#22D3EE/, 'compra em ciano elétrico');
  assert.match(js, /#FB923C/, 'venda em laranja');
  assert.doesNotMatch(js, /#22C55E|#FB7185/,
    'sem o verde/rosa da liquidez');
  assert.match(js, /aggRailBtn/, 'ferramenta no menu lateral');
  assert.match(js, /min-height:44px/, 'alvo de toque de 44px');
  assert.match(js, /Não é leitura real de agressão/,
    'legenda honesta sobre a inferência');
  assert.match(js, /tick a tick/, 'ressalva do feed negócio a negócio');
  assert.match(js, /grafico-pro:agressao/, 'preferência salva oficial');
  assert.match(js, /on: false, density: 'enxuta'/,
    'começa desligada, padrão enxuto');
  assert.match(js, /TickByTickVariableIncome/,
    'botão abre o Tick by tick da B3');
});

test('Ponte Profit: protótipo consome localhost e rotula real vs inferência', () => {
  assert.match(js, /127\.0\.0\.1:8766\/agressao\.json/);
  assert.match(js, /'· Profit'/, 'selo curto da ponte no cabeçalho');
  assert.match(js, /Importar JSON/);
  assert.match(js, /aggBridgeEntry/);
  const coletor = fs.readFileSync(
    path.join(root, 'ponte-profit/coletor.py'), 'utf8');
  assert.match(coletor, /RTDTrading\.RTDServer/);
  assert.match(coletor, /127\.0\.0\.1/);
  assert.doesNotMatch(coletor, /0\.0\.0\.0/);
});

/* Fixture SINTÉTICA no layout oficial NEGOCIOSAVISTA — dados
   inventados só para teste, nunca dados reais da B3. */
const B3_HEADER = 'DataReferencia;CodigoInstrumento;AcaoAtualizacao;' +
  'PrecoNegocio;QuantidadeNegociada;HoraFechamento;' +
  'CodigoIdentificadorNegocio;TipoSessaoPregao;DataNegocio;' +
  'CodigoParticipanteComprador;CodigoParticipanteVendedor';
const b3Line = (tick, price, qty, time, buyer, seller, action = 0) =>
  ['2026-12-22', tick, action, String(price).replace('.', ','),
    qty, time, '1', '1', '2026-12-22', buyer, seller].join(';');
function loadB3() {
  const ctx = { console, TextDecoder, Blob, Response,
    DecompressionStream };
  vm.createContext(ctx);
  vm.runInContext(js, ctx);
  return ctx.B3Core;
}

test('B3: parser, tick rule, filtro por papel e saldo por corretora', () => {
  const core = loadB3();
  const text = [B3_HEADER,
    b3Line('PETR4', 40.00, 1000, '100000000', '10', '20'),
    b3Line('PETR4', 40.10, 2000, '100100000', '10', '20'),
    b3Line('PETR4', 40.10, 500, '100200000', '30', '20'),
    b3Line('PETR4', 40.00, 3000, '100300000', '10', '40'),
    b3Line('VALE3', 55.00, 9999, '100400000', '10', '20'),
    b3Line('PETR4', 41.00, 777, '100500000', '10', '20', 2)
  ].join('\n');
  const r = core.parseText(text, 'PETR4');
  assert.equal(r.trades, 4, 'só PETR4, sem o excluído');
  assert.equal(r.skipped, 1);
  assert.equal(r.buyQty, 2500, 'subiu + manteve = compra');
  assert.equal(r.sellQty, 3000, 'caiu = venda');
  assert.equal(r.unknownQty, 1000, 'primeiro negócio sem lado');
  assert.ok(r.saldoFin < 0);
  assert.equal(r.date.br, '22/12');
  assert.equal(r.topBuyer.code, '10');
  assert.ok(r.topSeller.saldo < 0);
  assert.ok(r.zones.length >= 1);
  assert.ok(r.peak && r.peak.startMin === 600);
});

test('B3: zonas por saldo financeiro x persistência e absorção', () => {
  const core = loadB3();
  const lines = [B3_HEADER];
  /* zona compradora persistente em 40,1x ao longo do pregão */
  let id = 0;
  for (let h = 10; h < 17; h++) {
    lines.push(b3Line('PETR4', 40.00, 100,
      String(h).padStart(2, '0') + '0000000', '10', '20'));
    lines.push(b3Line('PETR4', 40.10, 5000,
      String(h).padStart(2, '0') + '0500000', '10', '20'));
    lines.push(b3Line('PETR4', 40.00, 100,
      String(h).padStart(2, '0') + '1000000', '10', '20'));
    id++;
  }
  /* absorção: venda forte às 15h, preço não anda */
  for (let i = 0; i < 20; i++) {
    const sellTick = i % 2 === 0;
    lines.push(b3Line('PETR4', sellTick ? 40.00 : 40.01,
      sellTick ? 6000 : 200,
      '15' + String(20 + i).padStart(2, '0') + '00000', '30', '40'));
  }
  const r = core.parseText(lines.join('\n'), 'PETR4');
  const buy = r.zones.find(z => z.side === 'compra');
  assert.ok(buy && buy.persistence > 0.5,
    'zona persistente reconhecida');
  assert.ok(r.absorption.length >= 1, 'absorção detectada');
  assert.ok(['compra', 'venda'].includes(r.absorption[0].side));
});

test('B3: arquivo inválido e zip sintético', async () => {
  const core = loadB3();
  assert.throws(() => core.parseText('foo;bar\n1;2', 'PETR4'),
    /layout/, 'layout inválido rejeitado');
  const { deflateRawSync } = await import('node:zlib');
  const name = Buffer.from('22-12-2026_NEGOCIOSAVISTA.txt');
  const data = Buffer.from([B3_HEADER,
    b3Line('PETR4', 40.00, 100, '100000000', '10', '20'),
    b3Line('PETR4', 40.10, 200, '100100000', '10', '20')
  ].join('\n'), 'latin1');
  const comp = deflateRawSync(data);
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8);
  head.writeUInt32LE(comp.length, 18);
  head.writeUInt32LE(data.length, 22);
  head.writeUInt16LE(name.length, 26);
  const zip = Buffer.concat([head, name, comp]);
  const out = await core.unzipFirstText(
    zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.length));
  const r = core.parseText(new TextDecoder('iso-8859-1').decode(out),
    'PETR4');
  assert.equal(r.trades, 2, 'zip lido sem biblioteca');
  assert.equal(r.buyQty, 200);
});

test('B3: CSV do BDI com preâmbulo e cabeçalho em português', () => {
  const core = loadB3();
  /* fixture SINTÉTICA no formato do CSV exportado do BDI:
     preâmbulo, cabeçalho ';', números pt-BR, data dd/mm/aaaa */
  const text = [
    'Boletim Diário do Mercado',
    'Negócio a negócio;descrição da tabela',
    'Glossário;https://www.b3.com.br/glossario',
    'Data do Pregão;Código do Instrumento;Preço do Negócio;' +
      'Quantidade Negociada;Hora do Negócio;' +
      'Participante Comprador;Participante Vendedor',
    '22/12/2026;PETR4;40,00;1.000;10:00:00;10;20',
    '22/12/2026;PETR4;40,10;2.000;10:01:00;10;20',
    '22/12/2026;PETR4;40,00;3.000;10:02:00;30;20',
    '22/12/2026;VALE3;55,00;9.999;10:03:00;10;20'
  ].join('\n');
  const r = core.parseText(text, 'PETR4');
  assert.equal(r.trades, 3, 'preâmbulo ignorado, só PETR4');
  assert.equal(r.buyQty, 2000);
  assert.equal(r.sellQty, 3000);
  assert.equal(r.date.br, '22/12');
  assert.equal(r.date.iso, '2026-12-22');
  assert.equal(r.topBuyer.code, '10');
});

test('B3: PDF do boletim é recusado com erro claro', async () => {
  const core = loadB3();
  await assert.rejects(
    core.parseFile({ name: 'BDI_00_20261222.pdf', size: 10 },
      'PETR4'), /pdf/);
  assert.match(js, /PDF do Boletim Diário — ele não serve/);
  assert.match(js, /History of the last 20 business/);
});

test('B3: importação local, rotina e selos no protótipo', () => {
  assert.match(js, /Importar arquivo da B3/);
  assert.match(js, /Abrir Tick by tick na B3/);
  assert.match(js, /arquivos\.b3\.com\.br\/bdi\/tabelas\//);
  assert.match(js, /TickByTickVariableIncome/);
  assert.match(js, /classification=7b1adb82-a8be-4d9d-8fcf-335da462fc25/);
  assert.match(js, /Equities<\/b> \(Renda variável\)/);
  assert.match(js, /Summary of equities<\/b> \(Resumo de ações\)/);
  assert.match(js, /Table<\/b> \(Tabela\) = <b>Tick by tick<\/b>/);
  assert.match(js, /History of the last 20 business days/);
  assert.match(js, /Initial Date/);
  assert.doesNotMatch(js, /_NEGOCIOSAVISTA|Dados Públicos \//,
    'sem o caminho antigo como principal');
  assert.match(js, /download é ' \+\s*\n?\s*'manual por regra da B3|manual por regra da B3/);
  assert.match(js, /arraste o \.csv/);
  assert.match(js, /proto-agressao-b3/, 'memória da última importação');
  assert.match(js, /arquivo desatualizado/);
  assert.match(js, /baixar → importar → conferir zonas/);
  assert.match(js, /'· B3 '/, 'selo curto B3 no cabeçalho');
  assert.match(js, /tick rule/, 'lado estimado declarado');
  assert.doesNotMatch(js, /◆/, 'sem enfeite de confluência');
  assert.doesNotMatch(js, /arquivos\.b3\.com\.br\/api|rapinegocios/,
    'sem download automatizado da B3');
});

test('B3: CSV Tick by tick com cabeçalho em inglês', () => {
  const core = loadB3();
  /* fixture SINTÉTICA nas colunas reais da tabela Tick by tick:
     Symbol, Trade Quantity, Price, Trade Identification,
     Trade Date, Entry Time, Entry Buyer, Entry Seller */
  const text = [
    'Daily Bulletin',
    'Tick by tick;table description',
    'Symbol;Trade Quantity;Price;Trade Identification;' +
      'Trade Date;Entry Time;Entry Buyer;Entry Seller',
    'PETR4;1,000;40.00;1;22/12/2026;10:00:00;10;20',
    'PETR4;2,000;40.10;2;22/12/2026;10:01:00;10;20',
    'PETR4;3,000;40.00;3;22/12/2026;10:02:00;30;20',
    'VALE3;9,999;55.00;4;22/12/2026;10:03:00;10;20'
  ].join('\n');
  const r = core.parseText(text, 'PETR4');
  assert.equal(r.trades, 3, 'preâmbulo ignorado, só PETR4');
  assert.equal(r.buyQty, 2000, 'milhar en-US 2,000 = 2000');
  assert.equal(r.sellQty, 3000);
  assert.equal(r.unknownQty, 1000);
  assert.equal(r.date.iso, '2026-12-22');
  assert.equal(r.topBuyer.code, '10');
  assert.ok(r.topSeller.saldo < 0);
  assert.equal(core.parseNumber('1,234.56'), 1234.56);
  assert.equal(core.parseNumber('1.234,56'), 1234.56);
});

test('B3: URL direta da tabela Tick by tick', () => {
  const core = loadB3();
  assert.equal(core.tableUrl('2026-12-22'),
    'https://arquivos.b3.com.br/bdi/tabelas/22-12-2026' +
    '?classification=7b1adb82-a8be-4d9d-8fcf-335da462fc25' +
    '&table=TickByTickVariableIncome&lang=en-US');
  assert.match(js, /b3PortalUrl\(\)/,
    'botão abre direto a tabela com a data do pregão esperado');
  assert.match(js, /tickercsv\/<dd-mm-yyyy>/,
    'padrão do CSV documentado no código');
});

test('B3: layout real NEGOCIOSAVISTA_RV (preço 3 casas, leilão)', () => {
  const core = loadB3();
  /* fixture SINTÉTICA no layout exato do arquivo real de
     22/12/2026: cabeçalho com TipoDoCanal, preço 31,570,
     quantidade com milhar e print do leilão às 18h05 */
  const head = B3_HEADER + ';TipoDoCanal';
  const line = (price, qty, time, buyer, seller) =>
    ['2026-12-22', 'UGPA3', 0, price, qty, time, '1', '1',
      '2026-12-22', buyer, seller, '2'].join(';');
  const text = [head,
    line('31,570', '1.000', '100000004', '90', '90'),
    line('31,600', '2.000', '100100000', '10', '20'),
    line('31,570', '3.000', '100200000', '30', '20'),
    line('31,570', '2.500.000', '165845601', '127', '127'),
    line('32,280', '571.500', '180544910', '85', '238')
  ].join('\n');
  const r = core.parseText(text, 'UGPA3');
  assert.equal(r.firstPrice, 31.57, '31,570 é preço, não milhar');
  assert.equal(r.buyQty, 2000);
  assert.equal(r.sellQty, 3000);
  assert.equal(r.auctionQty, 571500, 'leilão contado à parte');
  assert.equal(r.directQty, 2501000, 'direto contado à parte');
  assert.equal(r.auctionTrades, 1);
  assert.equal(r.lastPrice, 32.28, 'fechamento do leilão mantido');
  assert.ok(r.saldoFin < 0, 'leilão não distorce o saldo');
  assert.ok(r.zones.every(z => z.price < 32),
    'zona do leilão fora das zonas de agressão');
  assert.equal(core.parseNumber('31,570', true), 31.57);
  assert.equal(core.parseNumber('571.500'), 571500);
});

test('B3: zonas não fundem o pregão inteiro', () => {
  const core = loadB3();
  const lines = [B3_HEADER];
  /* sobe de 40,00 a 41,00 em degraus: cada nível vizinho está
     dentro da faixa, mas a zona tem largura máxima */
  for (let i = 0; i <= 50; i++) {
    const price = (40 + i * 0.02).toFixed(2).replace('.', ',');
    lines.push(b3Line('PETR4', price, 1000,
      '10' + String(i).padStart(2, '0') + '00000', '10', '20'));
  }
  const r = core.parseText(lines.join('\n'), 'PETR4');
  assert.ok(r.zones.length > 2, 'várias zonas, não uma só');
  assert.ok(r.zones.every(z => z.hi - z.lo <= 41 * 0.0025 + 0.021),
    'largura da zona limitada a ~0,25%');
});

test('B3: zip grande lido em fluxo pelo parseFile', async () => {
  const core = loadB3();
  const { deflateRawSync } = await import('node:zlib');
  const name = Buffer.from('22-12-2026_NEGOCIOSAVISTA_RV.txt');
  const data = Buffer.from([B3_HEADER,
    b3Line('UGPA3', 31.57, 1000, '100000000', '10', '20'),
    b3Line('UGPA3', 31.60, 2000, '100100000', '10', '20')
  ].join('\n'), 'latin1');
  const comp = deflateRawSync(data);
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8);
  head.writeUInt32LE(comp.length, 18);
  head.writeUInt32LE(data.length, 22);
  head.writeUInt16LE(name.length, 26);
  const zip = Buffer.concat([head, name, comp]);
  const file = new Blob([zip]);
  Object.defineProperty(file, 'name',
    { value: '22-12-2026_NEGOCIOSAVISTA_RV.zip' });
  const r = await core.parseFile(file, 'UGPA3');
  assert.equal(r.trades, 2, 'zip via fluxo, sem montar tudo');
  assert.equal(r.buyQty, 2000);
});

test('Agressão: visão limpa — enxuto, bloco fino, etiqueta mínima', () => {
  assert.match(js, /\{ enxuta: 1, normal: 2, completa: 3 \}/,
    'padrão enxuto de 1 zona por lado');
  assert.match(js, /absCap = \{ enxuta: 0/,
    'absorção fora do padrão enxuto');
  assert.match(js, /Math\.max\(14, Math\.min\(20/,
    'bloco fino de 14–20px');
  assert.doesNotMatch(js, /ponto no candle do evento|ctx\.arc\(/,
    'sem pontinho no candle');
  assert.match(js, /text: fmt\(z\.price\) \+ ' · ' \+ fmtBRL\(z\.saldoFin\)/,
    'etiqueta B3 só preço e saldo curto');
  assert.doesNotMatch(js, /B3 ' \+ z\.side|% do financeiro'\) \}\);/,
    'sem texto longo na etiqueta da zona');
  assert.match(js, /aggPanelOpen = false/,
    'painel recolhido por padrão');
  assert.match(js, /<details class="agg-details"><summary>O que é<\/summary>/,
    'legenda escondida atrás de toque');
  assert.match(js, /<details class="agg-details"><summary>Como importar<\/summary>/,
    'passos de importação atrás de toque');
  assert.match(js, /<summary>Detalhes<\/summary>/,
    'resumo longo atrás de toque');
  assert.doesNotMatch(js, /<span class="agg-buy">compra<\/span>/,
    'cabeçalho sem palavras compra/venda');
});
