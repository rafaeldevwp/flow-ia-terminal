/* Teste como usuário da v44 (linhas do paper no gráfico oficial)
   em Chromium headless via CDP, sem dependências:
     CHROME=/opt/meta-chromium/chrome node tests/paper-grafico-v44-cdp.mjs
   Rede externa interceptada: Yahoo responde payload no formato real
   montado do snapshot local data-pro/ (+ pregões 23 e 28/12/2026 da
   ITSA4 e candle null de feriado); o resto falha como sem rede.
   Yahoo ao vivo e aparelho real NÃO são testados aqui. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = process.env.CHROME || '/opt/meta-chromium/chrome';
const SHOTS = process.env.SHOTS || '/tmp/paper-v44-shots';
fs.mkdirSync(SHOTS, { recursive: true });
let redeOk = true; /* alterna p/ testar falha de rede */

const MIME = { '.html': 'text/html', '.js': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) ||
      fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('nf'); return;
  }
  res.writeHead(200, { 'Content-Type':
    MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

/* payload Yahoo a partir do snapshot real local */
function yahooPayload(ticker, interval) {
  const f = path.join(ROOT, 'data-pro', ticker + '.json');
  let rows;
  if (fs.existsSync(f)) {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    rows = (d.series[interval] || d.series['1d'] || []).slice();
  } else {
    /* papel fora do snapshot (ex.: CYRE3): série plana realista */
    rows = [];
    const t0 = Date.UTC(2024, 0, 2, 13) / 1000;
    for (let i = 0; i < 500; i++)
      rows.push([t0 + i * 86400, 20, 20.2, 19.8, 20.05, 1000000]);
  }
  if (ticker === 'ITSA4' && interval === '1d') {
    const day = (m, d) => Date.UTC(2026, m - 1, d, 13) / 1000;
    rows.push([day(12, 23), 12.70, 12.95, 12.65, 12.90, 20000000]);
    rows.push([day(12, 25), null, null, null, null, null]); /* feriado */
    rows.push([day(12, 28), 12.79, 13.05, 12.70, 13.00, 20000000]);
  }
  return { chart: { result: [{ timestamp: rows.map((r) => r[0]),
    indicators: { quote: [{ open: rows.map((r) => r[1]),
      high: rows.map((r) => r[2]), low: rows.map((r) => r[3]),
      close: rows.map((r) => r[4]), volume: rows.map((r) => r[5]) }] } }],
    error: null } };
}

let falhas = 0, total = 0;
function check(nome, ok, detalhe = '') {
  total++;
  if (!ok) falhas++;
  console.log(`${ok ? '✔' : '✘ FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function abrirChrome(perfil) {
  const porta = 9400 + Math.floor(Math.random() * 400);
  const proc = spawn(CHROME, ['--headless=new', '--no-sandbox',
    '--disable-gpu', '--disable-dev-shm-usage',
    `--remote-debugging-port=${porta}`,
    `--user-data-dir=${perfil}`, 'about:blank'], { stdio: 'ignore' });
  let alvo = null;
  for (let i = 0; i < 60 && !alvo; i++) {
    try {
      const lista = await (await fetch(
        `http://127.0.0.1:${porta}/json/list`)).json();
      alvo = lista.find((t) => t.type === 'page');
    } catch { await sleep(250); }
  }
  if (!alvo) throw new Error('chrome não subiu');
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pendentes = new Map();
  const errosPagina = [];
  function enviar(method, params = {}) {
    return new Promise((resolve, reject) => {
      const meu = ++id;
      pendentes.set(meu, { resolve, reject });
      ws.send(JSON.stringify({ id: meu, method, params }));
    });
  }
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pendentes.has(msg.id)) {
      const { resolve, reject } = pendentes.get(msg.id);
      pendentes.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error)))
        : resolve(msg.result);
    } else if (msg.method === 'Fetch.requestPaused') {
      const url = msg.params.request.url;
      const dec = (() => { try { return decodeURIComponent(url); }
        catch { return url; } })();
      const m = dec.match(/chart\/([A-Z0-9]+)\.SA\?interval=([0-9a-z]+)/);
      if (url.startsWith(BASE) || url.startsWith('data:') ||
          url.startsWith('blob:')) {
        enviar('Fetch.continueRequest',
          { requestId: msg.params.requestId }).catch(() => {});
      } else if (m && redeOk) {
        const body = Buffer.from(JSON.stringify(
          yahooPayload(m[1], m[2]))).toString('base64');
        enviar('Fetch.fulfillRequest', { requestId: msg.params.requestId,
          responseCode: 200,
          responseHeaders: [{ name: 'Content-Type',
            value: 'application/json' },
            { name: 'Access-Control-Allow-Origin', value: '*' }],
          body }).catch(() => {});
      } else {
        enviar('Fetch.failRequest', { requestId: msg.params.requestId,
          errorReason: 'BlockedByClient' }).catch(() => {});
      }
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errosPagina.push(msg.params.exceptionDetails.text + ' ' +
        (msg.params.exceptionDetails.exception?.description || ''));
    }
  };
  await enviar('Page.enable');
  await enviar('Runtime.enable');
  await enviar('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  const api = {
    errosPagina,
    async eval(expr) {
      const r = await enviar('Runtime.evaluate', {
        expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails)
        throw new Error('eval: ' + expr.slice(0, 80) + ' → ' +
          (r.exceptionDetails.exception?.description ||
           r.exceptionDetails.text));
      return r.result.value;
    },
    async ir(url) { await enviar('Page.navigate', { url }); await sleep(400); },
    async esperar(expr, rotulo, ms = 30000) {
      const fim = Date.now() + ms;
      while (Date.now() < fim) {
        try { if (await api.eval(`!!(${expr})`)) return true; }
        catch { /* página trocando */ }
        await sleep(300);
      }
      check('esperar: ' + rotulo, false, expr.slice(0, 90));
      return false;
    },
    async viewport(w, h, touch) {
      await enviar('Emulation.setDeviceMetricsOverride', {
        width: w, height: h, deviceScaleFactor: 1, mobile: !!touch });
      await enviar('Emulation.setTouchEmulationEnabled',
        { enabled: !!touch });
      await sleep(350);
    },
    async foto(nome) {
      const r = await enviar('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, nome + '.png'),
        Buffer.from(r.data, 'base64'));
    },
    fechar() { try { ws.close(); } catch {} proc.kill('SIGKILL'); }
  };
  return api;
}

const pg = await abrirChrome('/tmp/paper-v44-perfil-' + Date.now());
try {
  /* ---------- desktop escuro: ITSA4 com posição aberta ---------- */
  await pg.viewport(1440, 900, false);
  await pg.ir(`${BASE}/?ticker=ITSA4`);
  await pg.esperar(`typeof state !== 'undefined' && state.bars.length > 50`,
    'gráfico com candles');
  await pg.esperar(
    `document.getElementById('paperChip') && ` +
    `!document.getElementById('paperChip').hidden && ` +
    `/Paper ITSA4/.test(document.getElementById('paperChip').textContent) && ` +
    `!/carregando/.test(document.getElementById('paperChip').textContent)`,
    'chip do paper na ITSA4');
  const chip = await pg.eval(
    `document.getElementById('paperChip').textContent`);
  check('chip mostra parcial em R e %', /[+−]\d+,\d+R/.test(chip) &&
    /%/.test(chip), chip.trim().slice(0, 80));
  const paperState = await pg.eval(`(() => {
    const s = PaperGrafico.state();
    return { ticker: s.ticker, open: !!s.paper?.open,
      entry: s.paper?.open?.entry, stop: s.paper?.open?.stop,
      target: s.paper?.open?.target, error: s.error }; })()`);
  check('motor: posição aberta ITSA4 entrada ~12,79',
    paperState.open && Math.abs(paperState.entry - 12.79) < 0.05,
    JSON.stringify(paperState));
  check('versão v44 na ajuda', await pg.eval(
    `document.getElementById('appVersion').textContent === 'v44'`));
  /* expandir chip: parcial R$ 10 mil + delay + oficial */
  await pg.eval(`document.getElementById('paperChipHead').click()`);
  await sleep(300);
  const chipBody = await pg.eval(
    `document.getElementById('paperChip').textContent`);
  check('chip expandido: R$ 10 mil, delay, universo oficial',
    /R\$ 10 mil/.test(chipBody) && /Delay ~15 min/.test(chipBody) &&
    /oficial de 20/.test(chipBody), chipBody.trim().slice(0, 120));
  await pg.foto('desktop-escuro-itsa4');

  /* trocar TF e zoom/arrasto não quebram nem somem com o chip */
  await pg.eval(`(() => { const b = [...document.querySelectorAll('#tfs button')]
    .find(x => x.textContent.trim() === '1D'); b && b.click(); })()`);
  await sleep(1200);
  check('TF 1D mantém chip', await pg.eval(
    `!document.getElementById('paperChip').hidden`));
  await pg.eval(`(() => { const c = document.getElementById('chart');
    const r = c.getBoundingClientRect();
    c.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, bubbles: true,
      cancelable: true, clientX: r.x + r.width / 2,
      clientY: r.y + r.height / 2 })); })()`);
  await sleep(400);
  check('zoom mantém gráfico e chip', await pg.eval(
    `state.bars.length > 50 && !document.getElementById('paperChip').hidden`));

  /* ---------- busca: BDR e exploração, inválido ---------- */
  await pg.eval(`(() => { const s = document.getElementById('search');
    s.focus(); s.value = 'NVDC34';
    s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(600);
  const buscaBdr = await pg.eval(
    `document.getElementById('results').textContent`);
  check('busca NVDC34 rotula BDR exploração + câmbio',
    /NVDC34/.test(buscaBdr) && /exploração/.test(buscaBdr) &&
    /câmbio/.test(buscaBdr), buscaBdr.trim().slice(0, 110));
  await pg.eval(`document.querySelector('#results button[data-t="NVDC34"]')
    ?.click()`);
  await pg.esperar(`state.ticker === 'NVDC34'`, 'abriu NVDC34');
  await pg.esperar(
    `/Paper NVDC34/.test(document.getElementById('paperChip')?.textContent || '')` +
    ` && !/carregando/.test(document.getElementById('paperChip').textContent)`,
    'chip NVDC34');
  await pg.eval(`(() => { if (!document.getElementById('paperChipBody'))
    document.getElementById('paperChipHead').click(); })()`);
  await sleep(300);
  const chipBdr = await pg.eval(
    `document.getElementById('paperChip').textContent`);
  check('chip BDR: modo exploração + cambial',
    /exploração/.test(chipBdr) && /cambial/.test(chipBdr),
    chipBdr.trim().slice(0, 110));
  await pg.foto('desktop-escuro-nvdc34');

  /* papel fora do snapshot mas nos 259 (CYRE3) via busca */
  await pg.eval(`(() => { const s = document.getElementById('search');
    s.focus(); s.value = 'CYRE3';
    s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(600);
  check('busca CYRE3 (259, fora do snapshot) aparece', await pg.eval(
    `!!document.querySelector('#results button[data-t="CYRE3"]')`));


  /* papéis novos da v44 (corte R$ 1 mi): VLID3, EXXO34, SANB3 */
  for (const t of ['VLID3', 'EXXO34', 'SANB3']) {
    await pg.eval(`(() => { const s = document.getElementById('search');
      s.focus(); s.value = '${t}';
      s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(600);
    const txt = await pg.eval(
      `document.querySelector('#results button[data-t="${t}"]')` +
      `?.textContent || ''`);
    check('busca ' + t + ' (novo v44) rotula exploração',
      txt.includes(t) && /exploração/.test(txt) &&
      (t !== 'EXXO34' || /câmbio embutido/.test(txt)),
      txt.trim().slice(0, 110));
  }
  await pg.eval(`document.querySelector('#results button[data-t="SANB3"]')` +
    `.click()`);
  await pg.esperar(`state.ticker === 'SANB3'`, 'abriu SANB3');
  await pg.esperar(
    `/Paper SANB3/.test(document.getElementById('paperChip')?.textContent || '')`,
    'chip SANB3', 30000);
  const chipSanb = await pg.eval(
    `document.getElementById('paperChip').textContent`);
  check('chip SANB3: exploração 259', /exploração/.test(chipSanb),
    chipSanb.trim().slice(0, 110));
  await pg.foto('desktop-escuro-sanb3');

  /* inválido: Enter com lixo não quebra */
  await pg.eval(`(() => { const s = document.getElementById('search');
    s.focus(); s.value = '!!!';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    s.dispatchEvent(new KeyboardEvent('keydown',
      { key: 'Enter', bubbles: true })); })()`);
  await sleep(500);
  check('busca inválida não quebra a tela', await pg.eval(
    `state.bars.length > 0 && !!document.getElementById('chart')`));

  /* ---------- falha de rede: chip com Tentar de novo ---------- */
  redeOk = false;
  await pg.eval(`selectTicker('VALE3')`); /* sem cache do paper */
  await pg.esperar(
    `/sem dados|Tentar de novo/.test(` +
    `document.getElementById('paperChip')?.textContent || '')`,
    'chip de erro sem rede', 60000);
  check('sem rede: gráfico segue e chip oferece retry', await pg.eval(
    `state.bars.length > 0 && !!document.getElementById('paperChipRetry')`));
  redeOk = true;
  await pg.eval(`document.getElementById('paperChipRetry')?.click()`);
  await pg.esperar(
    `!/sem dados/.test(document.getElementById('paperChip')?.textContent || '')`,
    'retry recupera o chip', 30000);

  /* ---------- regressão rápida de módulos ---------- */
  const modulos = await pg.eval(`(() => ({
    warren: !!document.getElementById('warrenTopBtn'),
    radar: !!document.getElementById('radarTopBtn'),
    noticias: !!document.getElementById('newsTopBtn'),
    paperCore: typeof PaperMacdCore !== 'undefined' &&
      PaperMacdCore.RULE_HASH === 'b625b696',
    universo: (globalThis.FG_PAPER_UNIVERSO || []).length }))()`);
  check('regressão: Warren/Radar/Notícias/hash/universo',
    modulos.warren && modulos.radar && modulos.noticias &&
    modulos.paperCore && modulos.universo === 259,
    JSON.stringify(modulos));

  /* ---------- telas e temas ---------- */
  const telas = [
    ['notebook', 1280, 720, false], ['celular', 390, 844, true],
    ['paisagem', 844, 390, true], ['desktop', 1440, 900, false]];
  for (const [nome, w, h, touch] of telas) {
    await pg.viewport(w, h, touch);
    await pg.ir(`${BASE}/?ticker=ITSA4`);
    await pg.esperar(`typeof state !== 'undefined' && state.bars.length > 50`,
      nome + ' candles');
    await pg.esperar(
      `!document.getElementById('paperChip')?.hidden && ` +
      `!/carregando/.test(document.getElementById('paperChip').textContent)`,
      nome + ' chip');
    const m = await pg.eval(`(() => {
      const c = document.getElementById('paperChip')
        .getBoundingClientRect();
      return { sw: document.documentElement.scrollWidth, iw: innerWidth,
        chipOk: c.left >= 0 && c.right <= innerWidth &&
          c.bottom <= innerHeight && c.width > 0 }; })()`);
    check(nome + ': sem rolagem horizontal e chip dentro da tela',
      m.sw <= m.iw + 1 && m.chipOk, JSON.stringify(m));
    await pg.foto(nome + '-escuro');
  }
  /* tema claro via Aparência (desktop) */
  await pg.viewport(1440, 900, false);
  await pg.ir(`${BASE}/?ticker=ITSA4`);
  await pg.esperar(`state.bars.length > 50`, 'claro candles');
  await pg.eval(`document.getElementById('appearanceBtn')?.click()`);
  await sleep(600);
  const claroOk = await pg.eval(`(() => {
    const b = document.querySelector('[data-theme-preset="claro"]');
    if (b) { b.click(); return true; } return false; })()`);
  await sleep(500);
  check('tema claro aplicado', claroOk && await pg.eval(
    `document.body.classList.contains('chart-light')`));
  await pg.eval(`document.getElementById('panelClose')?.click()`);
  await pg.esperar(
    `!document.getElementById('paperChip')?.hidden`, 'chip no claro');
  await pg.foto('desktop-claro-itsa4');

  check('sem exceções de página', pg.errosPagina.length === 0,
    pg.errosPagina.slice(0, 3).join(' | '));
} finally {
  pg.fechar();
  server.close();
}
console.log(`\n${total - falhas}/${total} checks ok; capturas em ${SHOTS}`);
process.exit(falhas ? 1 : 0);
