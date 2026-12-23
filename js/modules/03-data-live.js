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
async function selectTicker(ticker,keepTf){
  state.ticker=ticker;$('search').value=ticker;hideResults();
  state.recents=[ticker,...state.recents.filter(t=>t!==ticker)].slice(0,6);
  document.body.dataset.mobile='grafico';syncMobileTabs();
  const cov=state.index&&state.index.coverage[ticker];
  if(cov&&!Object.values(cov.tfs).some(n=>n>0)){
    state.bars=[];state.patternScan=null;showMsg('<div><b style="color:var(--amber);font-size:18px">'+ticker+' — sem dados neste protótipo</b><br><br>A fonte (Yahoo Finance) não retornou candles para este ticker, provavelmente renomeado na B3.<br>Nenhum dado foi inventado. Busque outro papel.</div>');
    state.live.mode='snapshot';state.live.error='';scheduleLive();updateStatus();buildControls();draw();return;
  }
  try{
    state.data=await loadTicker(ticker);state.generatedAt=state.data.generatedAt;
    applyTf(keepTf?state.tf:state.tf);
  }catch(e){
    /* papel fora do snapshot de 64 (ex.: vindo do Radar B3): abre vazio
       e a atualizacao ao vivo (Yahoo delay) preenche os candles reais */
    state.data={ticker,series:{'15m':[],'30m':[],'60m':[],'1d':[]},generatedAt:null};
    state.generatedAt=null;applyTf(state.tf);
    showMsg('<div>Buscando candles reais de '+ticker+' (Yahoo, delay ~15 min)…</div>');
  }
}
function applyTf(tf){
  state.tf=tf;document.querySelectorAll('#tfs button').forEach(b=>b.classList.toggle('on',b.dataset.tf===tf));
  if(!state.data)return;
  const rows=state.data.series[tf==='1wk'?'1d':tf]||[];
  const liveCached=state.liveCache[state.ticker+'|'+tf];
  state.bars=liveCached?liveCached.slice():(tf==='1wk'?toWeekly(rows):rows.map(r=>{
    const b={t:r[0],o:r[1],h:r[2],l:r[3],c:r[4],v:r[5]||0};
    if(isFinite(r[6]))b.n=r[6];return b;}));
  state.volumeHover=null;{const vt=$('volumeTooltip');if(vt)vt.hidden=true;}
  state.view={end:state.bars.length,count:Math.min(120,state.bars.length)};
  state.priceScale={zoom:1,center:null};
  state.cross=-1;state.pending=null;state.freehand=null;stopReplay();loadDrawings();computeIndicators();computeStrategies();refreshPatternScan();buildControls();
  if(state.compare)setCompare(state.compare.ticker,state.compare.mode);
  if(!state.bars.length)showMsg('<div>Sem candles reais de '+state.ticker+' neste tempo gráfico.</div>');else hideMsg();
  updateStatus();renderRangeBar();draw();updateCountdown();refreshLive('tf');
}
/*LIVE-CORE-START*/
/* Atualização automática (delay ~15 min): núcleo puro e testável.
   Para trocar os proxies públicos por um Worker próprio (Cloudflare),
   basta preencher LIVE_WORKER_URL com a URL do Worker que recebe
   ?url=<url do Yahoo codificada> e devolve o JSON com CORS liberado;
   ele passa a ser a primeira (e preferida) rota da cascata. */
const LIVE_WORKER_URL='';
const LIVE_TF_PARAMS={'15m':{interval:'15m',range:'5d'},
  '30m':{interval:'30m',range:'1mo'},'60m':{interval:'60m',range:'3mo'},
  '1d':{interval:'1d',range:'2y'},'1wk':{interval:'1d',range:'2y'}};
function yahooChartUrl(ticker,tf){
  const p=LIVE_TF_PARAMS[tf]||LIVE_TF_PARAMS['60m'];
  return 'https://query1.finance.yahoo.com/v8/finance/chart/'+
    encodeURIComponent(ticker+'.SA')+'?interval='+p.interval+'&range='+p.range+
    '&includePrePost=false';
}
function liveProxyUrls(inner,workerUrl){
  const enc=encodeURIComponent(inner),out=[];
  if(workerUrl)out.push({name:'worker',kind:'yahoo',url:workerUrl+(workerUrl.includes('?')?'&':'?')+'url='+enc});
  /* testado em 22/12/2026 com Origin do Pages: corsproxy.link responde
     200 com ACAO:* em ~1s; allorigins estava em timeout/522, codetabs
     521 e corsproxy.io 401 (exige chave) — rotas mortas removidas. */
  out.push({name:'corsproxy.link',kind:'yahoo',url:'https://corsproxy.link/?'+enc});
  out.push({name:'allorigins',kind:'yahoo',url:'https://api.allorigins.win/raw?url='+enc});
  out.push({name:'allorigins-get',kind:'yahoo',url:'https://api.allorigins.win/get?url='+enc});
  return out;
}
/* brapi: CORS aberto, mas sem token só libera estes papéis */
const BRAPI_FREE=['PETR4','VALE3','ITUB4','MGLU3'];
function liveRoutes(ticker,tf,workerUrl){
  const routes=liveProxyUrls(yahooChartUrl(ticker,tf),workerUrl);
  if(BRAPI_FREE.includes(ticker)){
    const p=LIVE_TF_PARAMS[tf]||LIVE_TF_PARAMS['60m'];
    routes.push({name:'brapi',kind:'brapi',
      url:'https://brapi.dev/api/quote/'+ticker+'?range='+p.range+'&interval='+p.interval});
  }
  return routes;
}
function parseBrapi(json){
  const r=json&&json.results&&json.results[0];
  if(!r||!Array.isArray(r.historicalDataPrice))return null;
  const bars=[],seen=new Set();
  r.historicalDataPrice.forEach(x=>{
    if(!x||![x.date,x.open,x.high,x.low,x.close].every(v=>v!=null&&isFinite(v)))return;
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
    if(![t,o,h,l,c].every(x=>x!=null&&isFinite(x)))return;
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
  return{bars,added,updated,viewEnd:Math.max(0,Math.min(bars.length,end))};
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
    if(L.inFlight){badge.textContent='ATUALIZANDO… · DELAY ~15 MIN';badge.className='badge';}
    else if(L.mode==='live'){badge.textContent='AO VIVO · DELAY ~15 MIN';badge.className='badge live';}
    else{badge.textContent='SNAPSHOT · DELAY ~15 MIN';badge.className='badge snap';}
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
async function fetchYahooViaProxies(ticker,tf,gen){
  const routes=liveRoutes(ticker,tf,LIVE_WORKER_URL);
  const last=state.live.proxy;
  routes.sort((a,b)=>(b.name===last)-(a.name===last));
  /* corrida paralela: a primeira rota válida vence e cancela as outras.
     A cascata sequencial antiga travava ~40s quando um proxy pendurava
     (allorigins em timeout) e o usuário nunca via atualização. */
  async function raceOnce(){
    const ctrls=routes.map(()=>new AbortController());
    liveAbort={abort:()=>ctrls.forEach(c=>c.abort())};
    const errors=[];
    const attempts=routes.map((route,i)=>new Promise((resolve,reject)=>{
      const killer=setTimeout(()=>ctrls[i].abort(),15000);
      fetch(route.url,{signal:ctrls[i].signal,cache:'no-store'})
        .then(async r=>{
          if(!r.ok)throw new Error('HTTP '+r.status);
          const json=await r.json();
          const parsed=route.kind==='brapi'?parseBrapi(json):parseYahooChart(json);
          if(!parsed)throw new Error('sem candles');
          if(parsed.symbol&&!parsed.symbol.startsWith(ticker))
            throw new Error('símbolo divergente '+parsed.symbol);
          resolve({parsed,proxy:route.name});
        })
        .catch(e=>{
          const msg=e&&e.name==='AbortError'?'timeout 15s':String(e&&e.message||e);
          errors.push(route.name+': '+msg);reject(e);
        })
        .finally(()=>clearTimeout(killer));
    }));
    try{
      const winner=await Promise.any(attempts);
      ctrls.forEach(c=>c.abort());
      return winner;
    }catch(e){
      if(gen!==liveGen)throw new Error('cancelado');
      throw new Error(errors.join(' · ')||'sem rota');
    }
  }
  try{return await raceOnce();}
  catch(e){
    if(gen!==liveGen)throw e;
    await new Promise(r=>setTimeout(r,2500)); /* retry paciente */
    if(gen!==liveGen)throw new Error('cancelado');
    return raceOnce();
  }
}
async function refreshLive(reason){
  const L=state.live;
  if(!state.data)return;
  const key=liveKey();
  if(L.inFlight&&L.key===key)return; /* uma requisição por vez */
  const gen=++liveGen;
  if(L.inFlight&&liveAbort)liveAbort.abort(); /* trocou papel/TF: cancela a anterior */
  L.inFlight=true;L.key=key;syncLiveUi();
  const ticker=state.ticker,tf=state.tf;
  try{
    const{parsed,proxy}=await fetchYahooViaProxies(ticker,tf,gen);
    if(gen!==liveGen||liveKey()!==key)return;
    const fresh=tf==='1wk'?toWeekly(parsed.bars.map(b=>[b.t,b.o,b.h,b.l,b.c,b.v])):parsed.bars;
    const merged=mergeBars(state.bars,fresh,state.view.end);
    state.bars=merged.bars;
    state.view.end=merged.viewEnd;
    if(state.cross>=state.bars.length)state.cross=state.bars.length-1;
    state.liveCache[key]=state.bars;
    if(tf!=='1wk'&&state.data&&state.data.series)
      state.data.series[tf]=state.bars.map(b=>[b.t,b.o,b.h,b.l,b.c,b.v]);
    L.mode='live';L.source='yahoo';L.proxy=proxy;L.error='';
    L.updatedAt=Date.now();
    /* recalcula sem resetar zoom/desenhos/painéis; estratégias armadas
       registram evento uma única vez por sinal (stratSeen persistido) */
    computeIndicators();computeStrategies();
    if(state.panel==='patterns'){
      const prev=selectedPattern(),prevKey=prev?patternKey(prev):null;
      computePatternScan();
      if(prevKey){
        const idx=state.patternScan.patterns.findIndex(p=>patternKey(p)===prevKey);
        if(idx>=0)state.patternSel=idx;
      }
    }
    updateStatus();buildControls();draw();
  }catch(e){
    if(gen!==liveGen)return;
    L.mode='snapshot';L.error=String(e&&e.message||e);
    updateStatus();
  }finally{
    if(gen===liveGen){L.inFlight=false;scheduleLive();}
  }
}
function bindLiveUi(){
  try{const v=parseInt(localStorage.getItem('grafico-pro:live-interval'),10);
    if([0,30,60,300].includes(v))state.live.intervalSec=v;}catch(e){}
  const btn=$('liveRefreshBtn'),sel=$('liveInterval');
  if(btn)btn.onclick=()=>{if(state.live.inFlight)return;state.live.error='';const st=$('liveStatus');if(st)st.textContent='atualizando…';refreshLive('manual');};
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
    'snapshot gerado em '+(state.generatedAt?fmtFull(Date.parse(state.generatedAt)/1000):'—')+
    ' · cobertura do protótipo: '+ok+'/'+total+' papéis com dados reais'+
    (state.tf==='1wk'?' · semanal derivado do diário':'')+' · desenhos salvos neste aparelho';
  renderTabs();renderWatchlist();renderRightPanel();
}
function showMsg(html){const m=$('msg');m.innerHTML=html;m.style.display='flex';}
function hideMsg(){$('msg').style.display='none';}

