/* ---------- dados ---------- */
function toWeekly(rows){const out=[];let cur=null,key=null;
  for(const r of rows){const k=Math.floor((r[0]+3*86400)/(7*86400));
    if(k!==key){key=k;cur={t:r[0],o:r[1],h:r[2],l:r[3],c:r[4],v:r[5]||0};
      if(isFinite(r[6]))cur.n=r[6];out.push(cur);}
    else{cur.h=Math.max(cur.h,r[2]);cur.l=Math.min(cur.l,r[3]);cur.c=r[4];cur.v+=r[5]||0;
      if(isFinite(r[6]))cur.n=(cur.n||0)+r[6];}}
  return out;}
async function loadTicker(ticker){
  if(!state.cache[ticker]){
    const r=await fetch('data-pro/'+ticker+'.json');
    if(!r.ok)throw new Error('sem dados');
    state.cache[ticker]=await r.json();
  }
  return state.cache[ticker];
}
function inSnapshot(ticker){
  const cov=state.index&&state.index.coverage[ticker];
  return !!(cov&&Object.values(cov.tfs||{}).some(n=>n>0));
}
/* cache local do papel importado sob demanda (Radar/universo fora do
   snapshot): reabrir o papel mostra os candles na hora e a busca ao
   vivo atualiza por cima. Teto de barras p/ não estourar a cota. */
const IMPORT_CACHE_PREFIX='flowia:import:';
const IMPORT_CACHE_MAX_BARS=900;
const IMPORT_CACHE_TTL_MS=7*24*3600*1000; /* idade máxima do cache */
const IMPORT_CACHE_MAX_ENTRIES=24; /* LRU */
function importCacheKey(ticker,tf){return IMPORT_CACHE_PREFIX+ticker+':'+tf;}
function loadImportedCache(ticker,tf){
  try{
    const raw=localStorage.getItem(importCacheKey(ticker,tf));
    if(!raw)return null;
    const o=JSON.parse(raw);
    if(!o||!Array.isArray(o.bars)||!o.bars.length)return null;
    if(!o.at||Date.now()-o.at>IMPORT_CACHE_TTL_MS){
      try{localStorage.removeItem(importCacheKey(ticker,tf));}catch(e){}
      return null;}
    o.bars=o.bars.filter(b=>b&&isFinite(b.t)&&b.o>0&&b.h>0&&b.l>0&&b.c>0);
    if(!o.bars.length)return null;
    try{o.usedAt=Date.now();localStorage.setItem(importCacheKey(ticker,tf),JSON.stringify(o));}catch(e){}
    return o;
  }catch(e){return null;}
}
function saveImportedCache(ticker,tf,bars,meta){
  try{
    const payload=JSON.stringify({at:Date.now(),usedAt:Date.now(),
      sourceSymbol:(meta&&meta.sourceSymbol)||ticker,
      fallback:(meta&&meta.fallback)||'',
      bars:(bars||[]).slice(-IMPORT_CACHE_MAX_BARS)});
    try{localStorage.setItem(importCacheKey(ticker,tf),payload);}
    catch(e){ /* cota cheia: limpa importações antigas e tenta de novo */
      Object.keys(localStorage)
        .filter(k=>k.startsWith(IMPORT_CACHE_PREFIX)&&k!==importCacheKey(ticker,tf))
        .forEach(k=>localStorage.removeItem(k));
      localStorage.setItem(importCacheKey(ticker,tf),payload);
    }
  }catch(e){safeSet(importCacheKey(ticker,tf),payload,'o cache de importação');}
  /* LRU: mantém só as entradas usadas mais recentemente */
  try{const keys=Object.keys(localStorage).filter(k=>k.startsWith(IMPORT_CACHE_PREFIX));
    if(keys.length>IMPORT_CACHE_MAX_ENTRIES){
      const aged=keys.map(k=>{let u=0;try{const o=JSON.parse(localStorage.getItem(k)||'{}');u=o.usedAt||o.at||0;}catch(e){}
        return{k,u};}).sort((a,b)=>a.u-b.u);
      aged.slice(0,keys.length-IMPORT_CACHE_MAX_ENTRIES)
        .forEach(x=>localStorage.removeItem(x.k));}}catch(e){}
}
function showImportLoading(ticker,tf){
  showMsg('<div>Importando candles reais de <b>'+escHtml(ticker)+'</b> ('+
    escHtml((TFS.find(x=>x[0]===tf)||[])[1]||tf)+
    ', Yahoo, delay ~15 min)…<br><span style="font-size:12px">Papel fora do snapshot: busca sob demanda em todos os tempos gráficos.</span></div>');
}
function showImportError(ticker,tf,error){
  const prev=state.prevTicker&&state.prevTicker!==ticker?state.prevTicker:'';
  showMsg('<div><b style="color:var(--amber);font-size:17px">'+escHtml(ticker)+
    ' — sem candles encontrados</b><br><br>'+
    'Não achei dados reais deste papel neste tempo gráfico (ticker pode não existir, estar renomeado ou a fonte falhou). Nenhum preço foi inventado.'+
    (error?'<br><span style="font-size:12px">'+escHtml(String(error).slice(0,220))+'</span>':'')+
    '<br><br><button class="pbtn" id="importRetryBtn" style="min-height:44px;padding:10px 18px">Tentar novamente</button>'+
    (prev?' <button class="pbtn" id="importBackBtn" style="min-height:44px;padding:10px 18px">Voltar para '+escHtml(prev)+'</button>':'')+
    '</div>');
  const b=$('importRetryBtn');
  if(b)b.onclick=()=>{state.live.error='';showImportLoading(ticker,tf);refreshLive('retry');};
  const bk=$('importBackBtn');
  if(bk)bk.onclick=()=>selectTicker(prev);
}
let selectGen=0;
async function selectTicker(ticker,keepTf){
  ticker=String(ticker||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(!ticker)return;
  const gen=++selectGen;
  if(state.ticker&&state.ticker!==ticker&&state.bars.length)state.prevTicker=state.ticker;
  state.ticker=ticker;$('search').value=ticker;hideResults();
  state.recents=[ticker,...state.recents.filter(t=>t!==ticker)].slice(0,6);
  document.body.dataset.mobile='grafico';syncMobileTabs();
  state.live.fallback='';state.live.sourceSymbol='';state.live.notice='';state.live.error='';
  /* Sem o bloqueio antigo: papel do índice sem snapshot (renomeado) e
     papel do Radar fora do snapshot seguem o mesmo caminho de
     importação sob demanda — alias de renomeado é resolvido na busca. */
  try{
    state.data=await loadTicker(ticker);state.generatedAt=state.data.generatedAt;
    if(gen!==selectGen)return;
    applyTf(state.tf);
  }catch(e){
    if(gen!==selectGen)return;
    state.data={ticker,series:{'15m':[],'30m':[],'60m':[],'1d':[]},generatedAt:null};
    state.generatedAt=null;
    /* cache local da importação anterior entra antes da rede */
    const cached=loadImportedCache(ticker,state.tf);
    if(cached)state.liveCache[ticker+'|'+state.tf]=cached.bars;
    applyTf(state.tf);
    if(!state.bars.length)showImportLoading(ticker,state.tf);
    importAllTfs(ticker);
  }
}
function applyTf(tf){
  state.tf=tf;document.querySelectorAll('#tfs button').forEach(b=>b.classList.toggle('on',b.dataset.tf===tf));
  if(!state.data)return;
  const rows=state.data.series[tf==='1wk'?'1d':tf]||[];
  let liveCached=state.liveCache[state.ticker+'|'+tf];
  if(!liveCached&&!rows.length){
    const cached=loadImportedCache(state.ticker,tf);
    if(cached){liveCached=cached.bars;state.liveCache[state.ticker+'|'+tf]=cached.bars;
      state.live.sourceSymbol=cached.sourceSymbol||'';state.live.fallback=cached.fallback||'';}
  }
  state.bars=liveCached?liveCached.slice():(tf==='1wk'?toWeekly(rows):rows.map(r=>{
    const b={t:r[0],o:r[1],h:r[2],l:r[3],c:r[4],v:r[5]||0};
    if(isFinite(r[6]))b.n=r[6];return b;}));
  state.volumeHover=null;{const vt=$('volumeTooltip');if(vt)vt.hidden=true;}
  state.view={end:state.bars.length,count:Math.min(120,state.bars.length)};
  state.priceScale={zoom:1,center:null};
  state.cross=-1;state.pending=null;state.freehand=null;stopReplay();loadDrawings();computeIndicators();computeStrategies();refreshPatternScan();buildControls();
  if(state.compare)setCompare(state.compare.ticker,state.compare.mode);
  if(state.bars.length)hideMsg();
  else if(!inSnapshot(state.ticker))showImportLoading(state.ticker,tf);
  else showMsg('<div>Sem candles reais de '+escHtml(state.ticker)+' neste tempo gráfico.</div>');
  state.live.notice=(state.bars.length&&state.bars.length<30&&tf!=='1d'&&tf!=='1wk')
    ?'Poucos candles intradiários ('+state.bars.length+') neste TF — indicadores podem ficar sem warmup. O 1D tem o histórico completo.':'';
  updateStatus();renderRangeBar();draw();updateCountdown();refreshLive('tf');
  if(!inSnapshot(state.ticker))importAllTfs(state.ticker);
}
/*LIVE-CORE-START*/
/* Atualização automática (delay ~15 min): núcleo puro e testável.
   Proxy próprio: o Worker em worker/ (Cloudflare, gratuito, allowlist
   de origem/URL + cache) vira a rota primária ao preencher
   LIVE_WORKER_URL com a URL pública dele (sem barra final); os
   proxies públicos ficam só como fallback. Ver worker/README.md. */
const LIVE_WORKER_URL='https://flow-ia-dados.rafadibike.workers.dev';
/*IMPORT-CORE-START*/
/* Mapeamento B3 -> Yahoo (núcleo puro, testável):
   - ação/unit/BDR/FII/ETF: ticker + ".SA" (ex.: CYRE3.SA, M2ST34.SA,
     ABCP11.SA, FNAM11.SA) — confirmado com fetch real em 23/12/2026;
   - fracionário (PETR4F): intradiário tem série própria no Yahoo,
     mas o diário só traz 1 candle — no diário/semanal o papel-base
     (PETR4) vem primeiro;
   - renomeados: o código novo vem primeiro e a tela declara a troca
     (ELET3->AXIA3, ELET6 convertido em AXIA3, EMBR3->EMBJ3,
     CCRO3->MOTV3). AURO3 não tem sucessor confirmado: tenta o
     próprio código e, se falhar, mostra erro com tentar novamente. */
const RENAMED_ALIASES={ELET3:'AXIA3',ELET6:'AXIA3',EMBR3:'EMBJ3',CCRO3:'MOTV3'};
function normalizeTicker(ticker){
  return String(ticker||'').toUpperCase().replace(/\.SA$/,'').replace(/[^A-Z0-9]/g,'');
}
function yahooCandidates(ticker,tf){
  const t=normalizeTicker(ticker),out=[];
  const push=x=>{if(x&&!out.includes(x))out.push(x);};
  if(RENAMED_ALIASES[t])push(RENAMED_ALIASES[t]);
  const frac=t.match(/^([A-Z0-9]{4}\d{1,2})F$/);
  if(frac&&(tf==='1d'||tf==='1wk')){push(frac[1]);push(t);}
  else{push(t);if(frac)push(frac[1]);}
  return out;
}
/* importação (papel sem barras) usa janela larga p/ papel ilíquido
   ainda trazer histórico; polling de atualização usa janela curta.
   Limites do Yahoo testados: 15m/30m até 1mo (3mo dá HTTP 422). */
const LIVE_TF_PARAMS={'15m':{interval:'15m',range:'1mo'},
  '30m':{interval:'30m',range:'1mo'},'60m':{interval:'60m',range:'1y'},
  '1d':{interval:'1d',range:'5y'},'1wk':{interval:'1d',range:'5y'}};
const LIVE_TF_PARAMS_SHORT={'15m':{interval:'15m',range:'5d'},
  '30m':{interval:'30m',range:'1mo'},'60m':{interval:'60m',range:'3mo'},
  '1d':{interval:'1d',range:'2y'},'1wk':{interval:'1d',range:'2y'}};
function yahooChartUrl(symbol,tf,wide){
  const table=wide?LIVE_TF_PARAMS:LIVE_TF_PARAMS_SHORT;
  const p=table[tf]||table['60m'];
  return 'https://query1.finance.yahoo.com/v8/finance/chart/'+
    encodeURIComponent(normalizeTicker(symbol)+'.SA')+'?interval='+p.interval+'&range='+p.range+
    '&includePrePost=false';
}
function liveProxyUrls(inner,workerUrl){
  const enc=encodeURIComponent(inner),out=[];
  if(workerUrl)out.push({name:'worker',kind:'yahoo',
    url:workerUrl.replace(/\/+$/,'')+'/?url='+enc});
  /* testado em 22-23/12/2026 com Origin do Pages: corsproxy.link
     responde 200 com ACAO:* em ~1s; allorigins responde devagar
     (raw ~16s, get ~4s); codetabs 521 e corsproxy.io 401 — fora. */
  out.push({name:'corsproxy.link',kind:'yahoo',url:'https://corsproxy.link/?'+enc});
  out.push({name:'allorigins-get',kind:'yahoo',url:'https://api.allorigins.win/get?url='+enc});
  out.push({name:'allorigins',kind:'yahoo',url:'https://api.allorigins.win/raw?url='+enc});
  return out;
}
/* brapi: CORS aberto, mas sem token só libera estes papéis */
const BRAPI_FREE=['PETR4','VALE3','ITUB4','MGLU3'];
function liveRoutes(ticker,tf,workerUrl,symbol,wide){
  const sym=normalizeTicker(symbol||ticker);
  const routes=liveProxyUrls(yahooChartUrl(sym,tf,wide),workerUrl);
  if(BRAPI_FREE.includes(sym)){
    const table=wide?LIVE_TF_PARAMS:LIVE_TF_PARAMS_SHORT;
    const p=table[tf]||table['60m'];
    routes.push({name:'brapi',kind:'brapi',
      url:'https://brapi.dev/api/quote/'+sym+'?range='+p.range+'&interval='+p.interval});
  }
  return routes;
}
/*IMPORT-CORE-END*/
function parseBrapi(json){
  const r=json&&json.results&&json.results[0];
  if(!r||!Array.isArray(r.historicalDataPrice))return null;
  const bars=[],seen=new Set();
  r.historicalDataPrice.forEach(x=>{
    if(!x||![x.date,x.open,x.high,x.low,x.close].every(v=>v!=null&&isFinite(v))||x.date<=0||x.open<=0||x.high<=0||x.low<=0||x.close<=0)return;
    if(seen.has(x.date))return;seen.add(x.date);
    const r4=v=>Math.round(v*10000)/10000;
    const bar={t:x.date,o:r4(x.open),h:r4(Math.max(x.high,x.open,x.close)),
      l:r4(Math.min(x.low,x.open,x.close)),c:r4(x.close),v:isFinite(x.volume)?x.volume:0};
    const nTrades=VolumeTooltip.tradesOf(x);if(nTrades!=null)bar.n=nTrades;
    bars.push(bar);
  });
  bars.sort((a,b)=>a.t-b.t);
  if(!bars.length)return null;
  return{bars,symbol:r.symbol||'',regularMarketPrice:r.regularMarketPrice||null};
}
/* aceita o JSON do Yahoo direto ou embrulhado (allorigins /get) */
function unwrapYahooJson(json){
  if(json&&typeof json.contents==='string'){
    try{return JSON.parse(json.contents);}catch(e){return null;}
  }
  if(json&&json.contents&&typeof json.contents==='object')return json.contents;
  return json;
}
function parseYahooChart(json){
  const root=unwrapYahooJson(json);
  const res=root&&root.chart&&root.chart.result&&root.chart.result[0];
  if(!res||!Array.isArray(res.timestamp))return null;
  const q=(res.indicators&&res.indicators.quote&&res.indicators.quote[0])||{};
  const bars=[],seen=new Set();
  res.timestamp.forEach((t,i)=>{
    const o=q.open&&q.open[i],h=q.high&&q.high[i],l=q.low&&q.low[i],
      c=q.close&&q.close[i],v=(q.volume&&q.volume[i])||0;
    if(![t,o,h,l,c].every(x=>x!=null&&isFinite(x))||t<=0||o<=0||h<=0||l<=0||c<=0)return;
    if(h<l||seen.has(t))return;
    seen.add(t);
    const r4=x=>Math.round(x*10000)/10000;
    bars.push({t,o:r4(o),h:r4(Math.max(h,o,c)),l:r4(Math.min(l,o,c)),c:r4(c),v:isFinite(v)?v:0});
  });
  bars.sort((a,b)=>a.t-b.t);
  if(!bars.length)return null;
  return{bars,symbol:(res.meta&&res.meta.symbol)||'',
    regularMarketPrice:res.meta?res.meta.regularMarketPrice:null,
    regularMarketTime:res.meta?res.meta.regularMarketTime:null};
}
/* mescla sem duplicar: candle de mesmo t é atualizado (último candle
   parcial), novos entram ordenados. viewEnd (fracionário) é deslocado
   só pelos candles inseridos antes dele, para o zoom não pular;
   se a vista estava no fim, acompanha os candles novos. */
function mergeBars(oldBars,newBars,viewEnd){
  const map=new Map();
  (oldBars||[]).forEach(b=>map.set(b.t,b));
  /* split/ajuste: se a janela nova reescreve o passado com fator
     consistente, corrige também os candles antigos fora da janela */
  let corrected=0;
  if(oldBars&&oldBars.length&&newBars&&newBars.length){
    const ratios=[];
    newBars.forEach(b=>{const p=map.get(b.t);
      if(p&&p.c>0&&b.c>0&&Math.abs(p.c/b.c-1)>0.001)ratios.push(p.c/b.c);});
    if(ratios.length>=3){
      ratios.sort((a,b)=>a-b);
      const med=ratios[Math.floor(ratios.length/2)];
      if(med>0&&ratios.every(r=>Math.abs(r/med-1)<0.02)){
        const minNew=Math.min(...newBars.map(b=>b.t));
        oldBars.forEach(b=>{if(b.t<minNew){const r4=v=>Math.round(v*10000)/10000;
          map.set(b.t,{...b,o:r4(b.o/med),h:r4(b.h/med),l:r4(b.l/med),
            c:r4(b.c/med),v:Math.round((b.v||0)*med)});corrected++;}});
      }
    }
  }
  let added=0,updated=0,insertedBeforeView=0;
  const oldLen=(oldBars||[]).length;
  const atEnd=viewEnd==null||viewEnd>=oldLen-0.5;
  (newBars||[]).forEach(b=>{
    const prev=map.get(b.t);
    if(prev){
      if(prev.o!==b.o||prev.h!==b.h||prev.l!==b.l||prev.c!==b.c||prev.v!==b.v||prev.n!==b.n)updated++;
      map.set(b.t,b);
    }else{
      added++;map.set(b.t,b);
      const idx=(oldBars||[]).findIndex(x=>x.t>b.t);
      if(!atEnd&&idx>=0&&idx<viewEnd)insertedBeforeView++;
    }
  });
  const bars=[...map.values()].sort((a,b)=>a.t-b.t);
  let end=viewEnd==null?bars.length:viewEnd+insertedBeforeView;
  if(atEnd)end=bars.length;
  return{bars,added,updated,corrected,viewEnd:Math.max(0,Math.min(bars.length,end))};
}
/*LIVE-CORE-END*/

/* ---------- atualização automática (polling com delay) ---------- */
let liveGen=0,liveAbort=null,liveTimer=null;
const liveKey=()=>state.ticker+'|'+state.tf;
function fmtClock(ms){const d=new Date(ms);
  return String(d.getHours()).padStart(2,'0')+':'+
    String(d.getMinutes()).padStart(2,'0')+':'+
    String(d.getSeconds()).padStart(2,'0');}
function syncLiveUi(){
  const L=state.live,badge=$('delayBadge'),st=$('liveStatus'),btn=$('liveRefreshBtn');
  if(btn){btn.innerHTML=icon('refresh');btn.classList.toggle('spin',L.inFlight);}
  const sel=$('liveInterval');if(sel&&+sel.value!==L.intervalSec)sel.value=String(L.intervalSec);
  if(badge){
    const short=innerWidth<=640;
    if(L.inFlight){badge.textContent=short?'ATUALIZANDO ~15min':'ATUALIZANDO… · DELAY ~15 MIN';badge.className='badge';}
    else if(L.mode==='live'){badge.textContent=short?'AO VIVO ~15min':'AO VIVO · DELAY ~15 MIN';badge.className='badge live';}
    else{badge.textContent=short?'SNAPSHOT ~15min':'SNAPSHOT · DELAY ~15 MIN';badge.className='badge snap';}
    badge.title='Dados reais do Yahoo Finance com delay de ~15 minutos. Não é tempo real.';
  }
  if(st){
    let txt;
    if(L.inFlight)txt='atualizando…';
    else if(L.mode==='live')txt='atualizado '+fmtClock(L.updatedAt)+' · via '+L.proxy;
    else txt='snapshot'+(L.error?' · falhou: '+L.error.slice(0,90):'');
    if(!L.inFlight&&L.intervalSec>0&&L.nextAt)
      txt+=' · próxima em '+Math.max(0,Math.ceil((L.nextAt-Date.now())/1000))+'s';
    if(L.intervalSec===0)txt+=' · auto desligado';
    st.textContent=txt;st.title=L.error?('Erro da busca ao vivo: '+L.error):txt;
    st.className=L.mode==='live'?'live':(L.error?'err':'');
    st.id='liveStatus';
  }
}
function scheduleLive(){
  clearTimeout(liveTimer);liveTimer=null;
  const L=state.live;
  if(L.intervalSec<=0){L.nextAt=null;syncLiveUi();return;}
  L.nextAt=Date.now()+L.intervalSec*1000;
  liveTimer=setTimeout(()=>{
    if(document.hidden){scheduleLive();return;} /* aba oculta: pausa */
    refreshLive('poll');
  },L.intervalSec*1000);
  syncLiveUi();
}
async function fetchYahooViaProxies(ticker,tf,gen,opts){
  opts=opts||{};
  const wide=!!opts.wide;
  const candidates=yahooCandidates(ticker,tf);
  const errors=[];
  /* candidatos em sequência (renomeado/fracionário), proxies em
     corrida paralela dentro de cada candidato: a primeira rota
     válida vence e cancela as outras. */
  for(const symbol of candidates){
    const routes=liveRoutes(ticker,tf,LIVE_WORKER_URL,symbol,wide);
    const last=state.live.proxy;
    /* Worker próprio é sempre a rota primária; entre os fallbacks,
       o último que funcionou vai na frente. */
    routes.sort((a,b)=>(a.name!=='worker')-(b.name!=='worker')||
      (b.name===last)-(a.name===last));
    async function raceOnce(){
      const ctrls=routes.map(()=>new AbortController());
      const timers=[];
      /* Cancelar precisa encerrar TODAS as tentativas, inclusive as
         rotas ainda esperando o escalonamento: antes o abort só
         limpava os timers e essas promessas nunca resolviam nem
         rejeitavam — a busca ficava pendurada, inFlight travado e
         aquele TF parava de receber candles novos. */
      const pendingRejects=new Set();
      if(!opts.background)liveAbort={abort:()=>{timers.forEach(clearTimeout);
        ctrls.forEach(c=>c.abort());
        pendingRejects.forEach(r=>r(new Error('cancelado')));
        pendingRejects.clear();}};
      const errs=[];
      const attempts=routes.map((route,i)=>new Promise((resolve,reject)=>{
        /* escalonado: 1ª rota já, demais só se ela demorar (não martela) */
        const delay=[0,1200,3000,6000][i]||6000;
        if(delay)pendingRejects.add(reject);
        const start=()=>{pendingRejects.delete(reject);
        if(ctrls[i].signal.aborted){reject(new Error('cancelado'));return;}
        if(opts.onProgress)opts.onProgress(route.name);
        const killer=setTimeout(()=>ctrls[i].abort(),15000);timers.push(killer);
        fetch(route.url,{signal:ctrls[i].signal,cache:'no-store'})
          .then(async r=>{
            if(!r.ok)throw new Error('HTTP '+r.status);
            const json=await r.json();
            const parsed=route.kind==='brapi'?parseBrapi(json):parseYahooChart(json);
            if(!parsed||!parsed.bars.length)throw new Error('sem candles');
            const got=normalizeTicker(parsed.symbol||symbol);
            if(got!==symbol)throw new Error('símbolo divergente '+parsed.symbol);
            resolve({parsed,proxy:route.name,sourceSymbol:symbol});
          })
          .catch(e=>{
            const msg=e&&e.name==='AbortError'?'timeout 15s':String(e&&e.message||e);
            const retryable=e&&e.name==='AbortError'||/HTTP 5\d\d|Failed to fetch|NetworkError|Load failed/i.test(msg);
            errs.push({txt:route.name+': '+msg,retryable});reject(e);
          })
          .finally(()=>clearTimeout(killer));};
        if(delay)timers.push(setTimeout(start,delay));else start();
      }));
      try{
        const winner=await Promise.race([Promise.any(attempts),
          new Promise((_,rej)=>timers.push(setTimeout(()=>{
            ctrls.forEach(c=>c.abort());
            const er=new Error('tempo total esgotado (20s)');er.retryable=true;rej(er);},20000)))]);
        timers.forEach(clearTimeout);ctrls.forEach(c=>c.abort());
        return winner;
      }catch(e){
        timers.forEach(clearTimeout);
        if(gen!=null&&gen!==liveGen)throw new Error('cancelado');
        const er=new Error(errs.map(x=>x.txt).join(' · ')||(e&&e.message)||'sem rota');
        er.retryable=!!(e&&e.retryable)||errs.some(x=>x.retryable);
        throw er;
      }
    }
    try{return await raceOnce();}
    catch(e){
      if(gen!=null&&gen!==liveGen)throw e;
      errors.push(symbol+': '+(e&&e.message||e));
      if(!e.retryable)continue; /* 404/sem candles: retry não ajuda */
      /* retry paciente uma vez por candidato, só falha de rede/5xx */
      await new Promise(r=>setTimeout(r,2000));
      if(gen!=null&&gen!==liveGen)throw new Error('cancelado');
      try{return await raceOnce();}
      catch(e2){
        if(gen!=null&&gen!==liveGen)throw e2;
        errors.push(symbol+' (retry): '+(e2&&e2.message||e2));
      }
    }
  }
  throw new Error(errors.join(' · ')||'sem rota');
}
/* aviso não-bloqueante sobre o gráfico (fallback diário, alias) */
function syncDataNotice(){
  const el=$('dataNotice');if(!el)return;
  const L=state.live,parts=[];
  if(L.sourceSymbol&&L.sourceSymbol!==state.ticker)
    parts.push(state.ticker+' → dados de '+L.sourceSymbol+' (ticker renomeado/convertido)');
  if(L.fallback==='1d'&&state.tf!=='1d'&&state.tf!=='1wk')
    parts.push('Sem histórico intradiário na fonte: mostrando candles diários (1D) neste TF');
  if(L.notice)parts.push(L.notice);
  if(parts.length){el.textContent=parts.join(' · ');el.hidden=false;}
  else{el.textContent='';el.hidden=true;}
}
function acceptLiveBars(ticker,tf,parsed,proxy,sourceSymbol,fallback){
  const key=ticker+'|'+tf;
  const fresh=tf==='1wk'?toWeekly(parsed.bars.map(b=>[b.t,b.o,b.h,b.l,b.c,b.v])):parsed.bars;
  const isCurrent=state.ticker===ticker&&state.tf===tf;
  const base=isCurrent?state.bars:(state.liveCache[key]||[]);
  const merged=mergeBars(base,fresh,isCurrent?state.view.end:null);
  state.liveCache[key]=merged.bars;
  saveImportedCache(ticker,tf,merged.bars,{sourceSymbol,fallback:fallback||''});
  if(state.data&&state.ticker===ticker&&state.data.series&&tf!=='1wk')
    state.data.series[tf]=merged.bars.map(b=>[b.t,b.o,b.h,b.l,b.c,b.v]);
  if(isCurrent){
    state.bars=merged.bars;state.view.end=merged.viewEnd;
    if(!state.view.count||state.view.count>merged.bars.length)
      state.view.count=Math.min(120,merged.bars.length);
    if(state.cross>=state.bars.length)state.cross=state.bars.length-1;
    state.live.mode='live';state.live.source='yahoo';state.live.proxy=proxy;
    state.live.error='';state.live.updatedAt=Date.now();
    state.live.sourceSymbol=sourceSymbol||ticker;
    state.live.fallback=fallback||'';
    /* CAUSA do bug do Radar: a tela "Buscando candles…" nunca era
       escondida quando a importação terminava. Agora some aqui. */
    if(state.bars.length)hideMsg();
    computeIndicators();computeStrategies();
    if(state.panel==='patterns'){
      const prev=selectedPattern(),prevKey=prev?patternKey(prev):null;
      computePatternScan();
      if(prevKey){
        const idx=state.patternScan.patterns.findIndex(p=>patternKey(p)===prevKey);
        if(idx>=0)state.patternSel=idx;
      }
    }
    syncDataNotice();updateStatus();buildControls();draw();
    if(typeof positionsOnLiveBars==='function')positionsOnLiveBars(ticker,merged.bars);
  }
  return merged.bars;
}
async function refreshLive(reason){
  const L=state.live;
  if(!state.data)return;
  /* replay oficial: futuro escondido — polling/atualização pausados
     para não restaurar a série inteira por cima do cursor */
  if(document.body.classList.contains('pp-replaying')){
    scheduleLive();return;
  }
  const key=liveKey();
  /* uma requisição por vez — mas busca pendurada há mais de 50s não
     pode travar o TF para sempre: ela é cancelada e refeita. */
  if(L.inFlight&&L.key===key&&Date.now()-(L.startedAt||0)<50000)return;
  const gen=++liveGen;
  if(L.inFlight&&liveAbort)liveAbort.abort(); /* trocou papel/TF: cancela a anterior */
  L.inFlight=true;L.key=key;L.startedAt=Date.now();syncLiveUi();
  const ticker=state.ticker,tf=state.tf;
  const wide=!state.bars.length||!inSnapshot(ticker);
  try{
    let result;
    try{
      result=await fetchYahooViaProxies(ticker,tf,gen,{wide,onProgress:r=>{const st=$('liveStatus');if(st&&state.live.inFlight)st.textContent='atualizando via '+r+'…';}});
      result.fallback='';
    }catch(e){
      if(gen!==liveGen)throw e;
      /* fallback diário declarado: papel ilíquido sem intradiário
         ainda abre com candles 1D reais em vez de tela vazia.
         Só sem nenhum candle: com série intradiária na tela, uma
         falha transitória não pode misturar candle diário nela. */
      if(tf==='1d'||tf==='1wk'||state.bars.length)throw e;
      result=await fetchYahooViaProxies(ticker,'1d',gen,{wide:true});
      result.fallback='1d';
    }
    if(gen!==liveGen||liveKey()!==key)return;
    /* busca que começou antes do replay não pode vazar futuro */
    if(document.body.classList.contains('pp-replaying'))return;
    acceptLiveBars(ticker,tf,result.parsed,result.proxy,result.sourceSymbol,result.fallback);
    if(!inSnapshot(ticker))importAllTfs(ticker);
    else refreshOtherTfs(ticker);
  }catch(e){
    if(gen!==liveGen)return;
    L.mode=state.bars.length?'snapshot':'snapshot';L.error=String(e&&e.message||e);
    if(!state.bars.length)showImportError(ticker,tf,L.error);
    syncDataNotice();updateStatus();
  }finally{
    if(gen===liveGen){L.inFlight=false;scheduleLive();}
  }
}
/* Os TFs fora da tela também recebem candles novos: depois que o TF
   aberto atualiza, os demais são buscados em segundo plano (no
   máximo a cada 4 min por papel). Antes só o TF aberto atualizava e
   os outros ficavam no snapshot antigo até serem abertos — era o
   "novos candles pararam de aparecer em alguns TFs". */
const otherTfsAt={};let otherTfsBusy=false;
async function refreshOtherTfs(ticker){
  ticker=normalizeTicker(ticker);
  if(!ticker||otherTfsBusy||document.hidden)return;
  if(Date.now()-(otherTfsAt[ticker]||0)<4*60000)return;
  otherTfsAt[ticker]=Date.now();otherTfsBusy=true;
  try{
    for(const tf of['15m','30m','60m','1d']){
      if(ticker===state.ticker&&tf===state.tf)continue;
      try{
        const r=await fetchYahooViaProxies(ticker,tf,null,{wide:false,background:true});
        /* base da mescla: cache ao vivo ou snapshot do papel */
        if(!state.liveCache[ticker+'|'+tf]&&state.data&&state.ticker===ticker){
          const rows=state.data.series[tf]||[];
          if(rows.length)state.liveCache[ticker+'|'+tf]=rows.map(x=>{
            const b={t:x[0],o:x[1],h:x[2],l:x[3],c:x[4],v:x[5]||0};
            if(isFinite(x[6]))b.n=x[6];return b;});
        }
        acceptLiveBars(ticker,tf,r.parsed,r.proxy,r.sourceSymbol,'');
      }catch(e){/* TF em segundo plano falhou: tenta no próximo ciclo */}
    }
    const daily=state.liveCache[ticker+'|1d'];
    if(daily&&daily.length)
      state.liveCache[ticker+'|1wk']=toWeekly(daily.map(b=>[b.t,b.o,b.h,b.l,b.c,b.v]));
  }finally{otherTfsBusy=false;}
}
/* importa os demais TFs em segundo plano (sequencial, sem travar a
   tela) para trocar de TF sem esperar nova busca. */
const importInFlight=new Set();
async function importAllTfs(ticker){
  ticker=normalizeTicker(ticker);
  if(!ticker||inSnapshot(ticker)||importInFlight.has(ticker))return;
  importInFlight.add(ticker);
  try{
    for(const tf of['15m','30m','60m','1d']){
      if(ticker===state.ticker&&tf===state.tf&&state.live.inFlight)continue;
      if(state.liveCache[ticker+'|'+tf]&&state.liveCache[ticker+'|'+tf].length)continue;
      const cached=loadImportedCache(ticker,tf);
      if(cached){state.liveCache[ticker+'|'+tf]=cached.bars;continue;}
      try{
        const r=await fetchYahooViaProxies(ticker,tf,null,{wide:true,background:true});
        acceptLiveBars(ticker,tf,r.parsed,r.proxy,r.sourceSymbol,'');
      }catch(e){
        if(tf!=='1d'){
          try{
            const r=await fetchYahooViaProxies(ticker,'1d',null,{wide:true,background:true});
            acceptLiveBars(ticker,tf,r.parsed,r.proxy,r.sourceSymbol,'1d');
          }catch(e2){}
        }
      }
    }
    /* semanal deriva do diário importado */
    const daily=state.liveCache[ticker+'|1d'];
    if(daily&&daily.length&&!state.liveCache[ticker+'|1wk'])
      state.liveCache[ticker+'|1wk']=toWeekly(daily.map(b=>[b.t,b.o,b.h,b.l,b.c,b.v]));
  }finally{importInFlight.delete(ticker);}
}
function bindLiveUi(){
  try{const v=parseInt(localStorage.getItem('grafico-pro:live-interval'),10);
    if([0,30,60,300].includes(v))state.live.intervalSec=v;}catch(e){}
  const btn=$('liveRefreshBtn'),sel=$('liveInterval');
  if(btn)btn.onclick=()=>{if(state.live.inFlight){ /* botão nunca morto: cancela */
      liveGen++;if(liveAbort)liveAbort.abort();state.live.inFlight=false;
      state.live.error='atualização cancelada';scheduleLive();syncLiveUi();updateStatus();return;}
    state.live.error='';const st=$('liveStatus');if(st)st.textContent='atualizando…';refreshLive('manual');};
  if(btn)btn.title='Atualizar agora (delay ~15 min). Durante a busca, clique para cancelar.';
  if(sel){sel.value=String(state.live.intervalSec);
    sel.onchange=()=>{state.live.intervalSec=+sel.value;
      try{localStorage.setItem('grafico-pro:live-interval',String(sel.value));}catch(e){}
      if(state.live.intervalSec>0)refreshLive('intervalo');else scheduleLive();};}
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){clearTimeout(liveTimer);liveTimer=null;state.live.nextAt=null;syncLiveUi();}
    else if(state.live.intervalSec>0){
      /* voltou para a aba: atualiza se já passou do intervalo */
      if(!state.live.updatedAt||Date.now()-state.live.updatedAt>=state.live.intervalSec*1000)
        refreshLive('visivel');
      else scheduleLive();
    }
  });
  setInterval(()=>{if(state.live.nextAt&&!state.live.inFlight)syncLiveUi();},1000);
  /* watchdog: busca pendurada não pode matar o polling */
  setInterval(()=>{const L=state.live;
    if(L.inFlight&&Date.now()-(L.startedAt||0)>=50000&&!document.hidden)
      refreshLive('watchdog');},15000);
  syncLiveUi();
}

function updateStatus(){
  const b=state.bars,last=b[b.length-1];
  if(last){const dq=(typeof quoteOf==='function')?quoteOf(state.ticker):null;
    const chg=dq&&dq.chg!=null?dq.chg:(last.c/last.o-1)*100;
    $('quote').innerHTML='<span class="qt">'+state.ticker+'</span><span class="qp">R$ '+fmt(last.c)+'</span><span class="qc" style="color:'+(chg>=0?'#16C784':'#FF3B5C')+'">'+(chg>=0?'+':'')+fmt(chg)+'%</span>';}
  else $('quote').innerHTML='<span class="qt">'+state.ticker+'</span>';
  const ok=state.index?state.index.withData.length:0,total=state.index?state.index.tickers.length:0;
  const L=state.live;
  $('status').innerHTML='<b>'+state.ticker+' · '+(TFS.find(x=>x[0]===state.tf)||[])[1]+'</b> · Fonte: Yahoo Finance, <b>delay ~15 min</b> (não é tempo real) · '+
    (L.mode==='live'?'atualizado às <b>'+fmtClock(L.updatedAt)+'</b> via '+L.proxy+
      (L.intervalSec>0?' · auto a cada '+(L.intervalSec>=60?(L.intervalSec/60)+'min':L.intervalSec+'s'):' · auto desligado')+' · '
      :'snapshot gravado'+(L.error?' (busca ao vivo falhou: '+escHtml(L.error)+')':'')+' · ')+
    (last?'último candle: <b>'+fmtFull(last.t)+'</b> · '+b.length+' candles · ':'sem candles · ')+
    (L.sourceSymbol&&L.sourceSymbol!==state.ticker?'dados importados de <b>'+escHtml(L.sourceSymbol)+'</b> (ticker renomeado/convertido) · ':'')+
    (L.fallback==='1d'&&state.tf!=='1d'&&state.tf!=='1wk'?'<b>fallback diário</b>: sem intradiário na fonte, candles 1D neste TF · ':'')+
    (!inSnapshot(state.ticker)?'papel importado sob demanda (fora do snapshot) · ':'')+
    'snapshot gerado em '+(state.generatedAt?fmtFull(Date.parse(state.generatedAt)/1000):'—')+
    ' · cobertura do protótipo: '+ok+'/'+total+' papéis com dados reais'+
    (state.tf==='1wk'?' · semanal derivado do diário':'')+' · desenhos salvos neste aparelho';
  syncDataNotice();renderTabs();renderWatchlist();renderRightPanel();
}
function showMsg(html){const m=$('msg');m.innerHTML=html;m.style.display='flex';}
function hideMsg(){$('msg').style.display='none';}

