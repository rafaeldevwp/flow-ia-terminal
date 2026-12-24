import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const src = read('js/modules/22-fundamentos.js');
const core = src.split('/*FUND-CORE-START*/')[1].split('/*FUND-CORE-END*/')[0];
const FundCore = new Function(core + ';return FundCore;')();
const snap = JSON.parse(read('data-fundamentos/fundamentos.json'));
const NOW = Date.UTC(2026, 11, 24); // 24/12/2026

test('snapshot CVM: cobertura declarada e exemplo real UGPA3', () => {
  assert.match(snap.source, /CVM/);
  assert.ok(Object.keys(snap.tickers).length >= 100, 'cobertura ampla');
  const ugpa = snap.tickers.UGPA3;
  assert.ok(ugpa && ugpa.lucro12m > 0 && ugpa.pl > 0 && ugpa.acoes > 1e9);
  assert.equal(ugpa.balancoRef, '2026-09-30');
  // BDR fora da CVM: sem dados honesto, não inventado
  assert.equal(snap.tickers.AAPL34, undefined);
});

test('semáforo verde: lucro, ROE e dívida sem alerta', () => {
  const rec = { balancoRef: '2026-09-30', lucro12m: 5e9, lucroYtd: 4e9,
    lucroYtdAnterior: 3e9, receita12m: 1e11, pl: 2e10,
    dividaLiquida: 1e10, acoes: 1e9 };
  const s = FundCore.semaforo(rec, 32, [], NOW);
  assert.equal(s.level, 'verde');
  assert.ok(s.metrics.roe > 20 && s.metrics.plRatio > 0);
});

test('semáforo amarelo: qualidade fraca e preço esticado', () => {
  const rec = { balancoRef: '2026-09-30', lucro12m: 1e8, lucroYtd: 5e7,
    lucroYtdAnterior: 2e8, receita12m: 1e10, pl: 1e10,
    dividaLiquida: 3e10, acoes: 1e9 };
  const s = FundCore.semaforo(rec, 50, [], NOW);
  assert.equal(s.level, 'amarelo');
  assert.ok(s.alerts.some((a) => a.kind === 'qualidade'));
  assert.ok(s.alerts.some((a) => a.kind === 'preco'));
});

test('semáforo amarelo: janela de balanço perto (regra CVM)', () => {
  const rec = { balancoRef: '2026-09-30', lucro12m: 5e9, lucroYtd: 4e9,
    lucroYtdAnterior: 3e9, receita12m: 1e11, pl: 2e10,
    dividaLiquida: 1e10, acoes: 1e9 };
  // DFP do ano até ~31/03/2027; em 28/03/2027 está dentro da janela
  const s = FundCore.semaforo(rec, 32, [], Date.UTC(2027, 2, 28));
  assert.equal(s.level, 'amarelo');
  assert.ok(s.alerts.some((a) => a.kind === 'evento'));
  const w = FundCore.nextEarningsWindow('2026-09-30', NOW);
  assert.equal(w.quarterEnd, '2026-12-31');
  assert.equal(w.annual, true);
});

test('semáforo vermelho: só manchete grave recente', () => {
  const rec = { balancoRef: '2026-09-30', lucro12m: 5e9, lucroYtd: 4e9,
    lucroYtdAnterior: 3e9, receita12m: 1e11, pl: 2e10,
    dividaLiquida: 1e10, acoes: 1e9 };
  const grave = [{ title: 'Empresa pede recuperação judicial', at: NOW - 864e5 }];
  assert.equal(FundCore.semaforo(rec, 32, grave, NOW).level, 'vermelho');
  const velha = [{ title: 'Empresa pede recuperação judicial', at: NOW - 60 * 864e5 }];
  assert.notEqual(FundCore.semaforo(rec, 32, velha, NOW).level, 'vermelho');
  const normal = [{ title: 'Lucro cai no trimestre', at: NOW - 864e5 }];
  assert.notEqual(FundCore.semaforo(rec, 32, normal, NOW).level, 'vermelho');
});

test('sem dados: cinza honesto, sem inventar', () => {
  const s = FundCore.semaforo(null, 100, [], NOW);
  assert.equal(s.level, 'cinza');
  assert.match(s.alerts[0].text, /Sem fundamentos/);
});

test('RSS do Google Notícias: parse de manchetes', () => {
  const xml = '<rss><channel><item><title>Ultrapar &amp; UGPA3 sobe</title>' +
    '<link>https://example.com/a</link><pubDate>Wed, 23 Dec 2026 12:00:00 GMT</pubDate></item>' +
    '<item><title>Sem link</title></item></channel></rss>';
  const items = FundCore.parseRss(xml);
  assert.equal(items.length, 2);
  assert.equal(items[0].title, 'Ultrapar & UGPA3 sobe');
  assert.ok(items[0].at > 0);
});

test('integração Warren v34 sem regressão de desenho', () => {
  const warren = read('js/modules/13-warren.js');
  assert.match(warren, /warrenFund/);
  assert.match(warren, /Fundamentos e eventos\?/);
  assert.match(warren, /fundLoad/);
  assert.ok(!/Sem base fundamentalista/.test(warren));
  const index = read('index.html');
  assert.match(index, /22-fundamentos\.js/);
  const sw = read('sw.js');
  assert.match(sw, /flow-ia-terminal-v34/);
  assert.match(sw, /22-fundamentos\.js/);
  assert.equal(JSON.parse(read('version.json')).version, 'v34');
  // desenho do Warren continua sem objeto de fundamento (não polui)
  assert.ok(!/fundamento/.test(warren.split('buildDrawings')[1].split('drawSelection')[0]));
});
