import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const live = read('js/modules/03-data-live.js');
const core = read('js/modules/01-core.js');
const m = live.match(/\/\*LIVE-CORE-START\*\/([\s\S]*?)\/\*LIVE-CORE-END\*\//);
assert.ok(m, 'núcleo live presente');
const api = new Function('VolumeTooltip', m[1] +
  ';return {mergeBars,parseYahooChart,parseBrapi};')({tradesOf:()=>null});
const bar=(t,c)=>({t,o:c,h:c,l:c,c,v:100});

test('lote2: merge corrige passado em split com fator consistente', () => {
  const old=[bar(1,20),bar(2,20),bar(3,20),bar(4,20),bar(5,20)];
  const fresh=[bar(3,10),bar(4,10),bar(5,10),bar(6,11)];
  const r=api.mergeBars(old,fresh,5);
  assert.equal(r.corrected,2);
  assert.equal(r.bars[0].c,10); assert.equal(r.bars[0].v,200);
  assert.equal(r.bars.at(-1).c,11);
});
test('lote2: merge sem split não reescreve passado', () => {
  const r=api.mergeBars([bar(1,10),bar(2,10)],[bar(2,10.5),bar(3,11)],2);
  assert.equal(r.corrected,0); assert.equal(r.bars[0].c,10);
});
test('lote2: parse rejeita zero/negativo', () => {
  const y={chart:{result:[{timestamp:[1,2,3],meta:{symbol:'PETR4.SA'},
    indicators:{quote:[{open:[10,0,-1],high:[10,10,10],low:[10,10,10],
    close:[10,10,10],volume:[1,1,1]}]}}]}};
  assert.equal(api.parseYahooChart(y).bars.length,1);
  const b={results:[{symbol:'PETR4',historicalDataPrice:[
    {date:1,open:10,high:10,low:10,close:10,volume:1},
    {date:2,open:0,high:10,low:10,close:10,volume:1}]}]};
  assert.equal(api.parseBrapi(b).bars.length,1);
});
test('lote2: ticker plausível só importa código B3', () => {
  const fn=core.match(/function plausibleTicker\(t\)\{[\s\S]*?\n\}/)[0];
  const plausibleTicker=new Function(fn+';return plausibleTicker;')();
  for(const t of ['PETR4','ABCP11','M1TA34','03BK11','PETR4F'])assert.ok(plausibleTicker(t),t);
  for(const t of ['ABCDEFG','123456','PETR','PETROBRAS',''])assert.ok(!plausibleTicker(t),t);
});
test('lote2: SW offline query, sem addAll, SKIP_WAITING, teto, erro não cacheia', () => {
  const sw=read('sw.js');
  assert.match(sw,/flow-ia-terminal-v35/);
  assert.ok(!sw.includes('.addAll('),'sem addAll frágil');
  for(const s of ['ignoreSearch','SKIP_WAITING','RUNTIME_MAX','resp.ok',
    "cache.match('index.html'"])assert.ok(sw.includes(s),'sw: '+s);
  assert.ok(!sw.includes('data-radar/radar.json'),'radar pesado fora do precache');
});
test('lote2: busca foco/Enter/voltar, replay janela, RSI 0-100, badge armadas', () => {
  const search=read('js/modules/11-search-desk.js');
  assert.ok(search.includes('e.target.select()'),'foco seleciona texto');
  assert.ok(search.includes("curResults.find(x=>x.t===q)"),'Enter exato');
  const upd=read('js/modules/17-update.js');
  assert.ok(upd.includes('hadController'),'sem reload 1ª visita');
  assert.ok(upd.includes('5*60*1000'),'update SW periódico');
  assert.ok(live.includes('importBackBtn'),'erro com voltar');
  assert.ok(live.includes('IMPORT_CACHE_TTL_MS')&&live.includes('IMPORT_CACHE_MAX_ENTRIES'),'TTL/LRU import');
  assert.ok(live.includes('retryable'),'retry só rede');
  const inv=read('js/modules/10-investing.js');
  assert.ok(inv.includes('state.view.end=rp.idx+1'),'replay na janela visível');
  assert.ok(inv.includes('applyTf(l.tf)'),'layout aplica TF');
  const render=read('js/modules/04-drawings-render.js');
  assert.ok(render.includes('lo=type.range[0];hi=type.range[1]'),'RSI eixo fixo');
  const strat=read('js/modules/08-strategies.js');
  assert.ok(strat.includes("x.armed&&x.mode==='exec'"),'badge só armadas');
  const ind=read('js/modules/02-indicators.js');
  assert.ok(ind.includes('if(Array.isArray(raw)){'),'indicadores [] persiste');
  const boot=read('js/modules/12-radar-boot.js');
  assert.ok(boot.includes('restorePrefs')&&boot.includes('indexRetryBtn'),'prefs + índice retry');
  assert.ok(boot.includes('snapshot enxuto traz'),'radar honesto');
  const warren=read('js/modules/13-warren.js');
  assert.ok(warren.includes('slice(-40)')&&warren.includes('Nova análise'),'warren LRU/40/nova');
  assert.ok(!read('radar.html').includes('build_radar.py'),'scripts citados existem');
});
test('lote2: sintaxe de todos os módulos e sw', async () => {
  const {execFileSync}=await import('node:child_process');
  for(let i=1;i<=15;i++){
    const f=fs.readdirSync(path.join(root,'js/modules'))
      .find(x=>x.startsWith(String(i).padStart(2,'0')+'-'));
    execFileSync(process.execPath,['--check',path.join(root,'js/modules',f)]);
  }
  execFileSync(process.execPath,['--check',path.join(root,'sw.js')]);
});
