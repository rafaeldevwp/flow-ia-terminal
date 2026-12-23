/* ---------- Posições manuais (posição real cadastrada pelo usuário) ----------
   Cadastro e resultado aberto estilo Profit, mas sem corretora e sem
   ordem real: a posição é digitada pelo usuário e fica SOMENTE neste
   aparelho (localStorage). Nada da posição pessoal entra no código ou
   no repositório público. Preço Yahoo com delay ~15 min pela mesma
   cascata de proxies do gráfico — nunca chamado de tempo real. */
/*POSICOES-CORE-START*/
const PositionsCore=(()=>{
  const TZ='America/Sao_Paulo';
  const dayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',
    month:'2-digit',day:'2-digit'});
  function dayKey(ms){
    if(ms==null||!isFinite(ms))return'';
    const p={};dayFmt.formatToParts(new Date(ms)).forEach(x=>{
      if(x.type!=='literal')p[x.type]=x.value;});
    return p.year+'-'+p.month+'-'+p.day;
  }
  const spFmt=new Intl.DateTimeFormat('en-US',{timeZone:TZ,year:'numeric',
    month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',
    second:'2-digit',hourCycle:'h23'});
  function spParts(ms){const o={};spFmt.formatToParts(new Date(ms))
    .forEach(x=>{if(x.type!=='literal')o[x.type]=+x.value;});
    return{y:o.year,m:o.month,d:o.day,h:o.hour%24,min:o.minute,s:o.second};}
  function tzOff(ms){const q=spParts(ms);
    return Date.UTC(q.y,q.m-1,q.d,q.h,q.min,q.s)-Math.floor(ms/1000)*1000;}
  /* valor de <input datetime-local> é hora de parede de São Paulo,
     independente do fuso do aparelho */
  function spLocalInput(ms){
    const q=spParts(ms==null?Date.now():ms),pad=n=>String(n).padStart(2,'0');
    return q.y+'-'+pad(q.m)+'-'+pad(q.d)+'T'+pad(q.h)+':'+pad(q.min);
  }
  function parseSpLocal(str){
    const m=String(str||'').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if(!m)return null;
    const g=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5]);
    return g-tzOff(g-tzOff(g));
  }
  function parseNumber(v){
    if(v==null||v==='')return null;
    if(typeof v==='number')return isFinite(v)?v:null;
    let s=String(v).trim().replace(/\s+/g,'').replace(/^R\$/i,'');
    if(!s)return null;
    if(s.includes(',')&&s.includes('.'))
      s=s.replace(/\./g,'').replace(',','.');
    else if(s.includes(','))s=s.replace(',','.');
    const n=Number(s);
    return isFinite(n)?n:null;
  }
  function normalizeTicker(t){
    return String(t||'').trim().toUpperCase().replace(/\.SA$/,'')
      .replace(/[^A-Z0-9]/g,'');
  }
  function cleanId(id){
    const s=String(id||'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,64);
    return s||('pos-'+Date.now().toString(36)+'-'+
      Math.random().toString(36).slice(2,8));
  }
  function sanitizePosition(raw){
    if(!raw||typeof raw!=='object')return null;
    const ticker=normalizeTicker(raw.ticker);
    const side=raw.side==='short'?'short':'long';
    const qty=parseNumber(raw.qty),avgPrice=parseNumber(raw.avgPrice);
    if(!/^[A-Z0-9]{4,7}$/.test(ticker)||!(qty>0)||!(avgPrice>0))return null;
    const opt=v=>{const n=parseNumber(v);return n!=null&&n>0?n:null;};
    const costs=parseNumber(raw.costs);
    const status=raw.status==='closed'?'closed':'open';
    const exitPrice=opt(raw.exitPrice);
    return{
      id:cleanId(raw.id),ticker,side,
      qty:Math.round(qty*1000000)/1000000,avgPrice,
      openedAt:raw.openedAt&&isFinite(Date.parse(raw.openedAt))
        ?new Date(raw.openedAt).toISOString():'',
      stop:opt(raw.stop),target:opt(raw.target),
      costs:costs!=null&&costs>0?costs:0,
      status:status==='closed'&&exitPrice?'closed':'open',
      exitPrice:status==='closed'?exitPrice:null,
      exitAt:raw.exitAt&&isFinite(Date.parse(raw.exitAt))
        ?new Date(raw.exitAt).toISOString():'',
      createdAt:raw.createdAt&&isFinite(Date.parse(raw.createdAt))
        ?new Date(raw.createdAt).toISOString():new Date().toISOString(),
      updatedAt:raw.updatedAt&&isFinite(Date.parse(raw.updatedAt))
        ?new Date(raw.updatedAt).toISOString():new Date().toISOString()
    };
  }
  function validatePosition(raw,nowMs){
    const errors=[];
    const ticker=normalizeTicker(raw&&raw.ticker);
    if(!/^[A-Z0-9]{4,7}$/.test(ticker))
      errors.push('Informe um ativo válido (ex.: PETR4).');
    const qty=parseNumber(raw&&raw.qty);
    if(!(qty>0))errors.push('Quantidade precisa ser maior que zero.');
    const avg=parseNumber(raw&&raw.avgPrice);
    if(!(avg>0))errors.push('Preço médio precisa ser maior que zero.');
    [['stop','Stop'],['target','Alvo']].forEach(([k,label])=>{
      if(raw&&raw[k]!==''&&raw[k]!=null&&!(parseNumber(raw[k])>0))
        errors.push(label+' precisa ser maior que zero ou ficar vazio.');
    });
    if(raw&&raw.costs!==''&&raw.costs!=null){
      const c=parseNumber(raw.costs);
      if(c==null||c<0)errors.push('Custos não podem ser negativos.');
    }
    if(raw&&raw.openedAt){
      const t=Date.parse(raw.openedAt);
      if(!isFinite(t))errors.push('Data/hora de entrada inválida.');
      else if(t>(nowMs==null?Date.now():nowMs)+5*60000)
        errors.push('Data/hora de entrada está no futuro.');
    }
    return errors;
  }
  /* Stop acima do médio (comprado) é stop móvel/trailing legítimo:
     permitido, mas com aviso para não passar como erro de digitação. */
  function validateWarnings(raw){
    const warnings=[];
    const avg=parseNumber(raw&&raw.avgPrice);
    if(!(avg>0))return warnings;
    const stop=parseNumber(raw&&raw.stop),target=parseNumber(raw&&raw.target);
    const side=raw&&raw.side==='short'?'short':'long';
    if(side==='long'){
      if(stop&&stop>=avg)warnings.push('Stop acima do preço médio (comprado): '+
        'permitido como stop móvel para proteger lucro — confira se é intencional.');
      if(target&&target<=avg)warnings.push('Alvo abaixo do preço médio (comprado): '+
        'se bater, o resultado é negativo — confira se é intencional.');
    }else{
      if(stop&&stop<=avg)warnings.push('Stop abaixo do preço médio (vendido): '+
        'permitido como stop móvel para proteger lucro — confira se é intencional.');
      if(target&&target>=avg)warnings.push('Alvo acima do preço médio (vendido): '+
        'se bater, o resultado é negativo — confira se é intencional.');
    }
    return warnings;
  }
  function duplicateOpen(items,raw,excludeId){
    const ticker=normalizeTicker(raw&&raw.ticker);
    const side=raw&&raw.side==='short'?'short':'long';
    return(items||[]).filter(p=>p.status!=='closed'&&p.ticker===ticker&&
      p.side===side&&p.id!==excludeId);
  }
  const signOf=pos=>pos&&pos.side==='short'?-1:1;
  function resultAt(pos,price){
    if(!pos||price==null||!isFinite(price))return null;
    return signOf(pos)*pos.qty*(price-pos.avgPrice)-(pos.costs||0);
  }
  function metrics(pos,quote,nowMs){
    if(!pos)return null;
    const now=nowMs==null?Date.now():nowMs;
    const invested=pos.qty*pos.avgPrice+(pos.costs||0);
    const price=quote&&isFinite(quote.price)?quote.price:null;
    const currentValue=price==null?null:pos.qty*price;
    const openResult=price==null?null:resultAt(pos,price);
    const openPct=openResult==null||!invested?null:openResult/invested*100;
    let dayResult=null,dayBase=null;
    const staleDay=!!(quote&&quote.staleDay);
    if(!staleDay&&price!=null&&quote&&isFinite(quote.prevClose)&&quote.prevClose>0){
      const openedToday=pos.openedAt&&
        dayKey(Date.parse(pos.openedAt))===dayKey(now);
      dayBase=openedToday?pos.avgPrice:quote.prevClose;
      dayResult=signOf(pos)*pos.qty*(price-dayBase);
    }
    const level=(value)=>{
      if(value==null||!isFinite(value))return null;
      return{price:value,
        distance:price==null?null:value-price,
        distancePct:price==null||!price?null:(value/price-1)*100,
        fromCurrent:price==null?null:signOf(pos)*pos.qty*(value-price),
        result:resultAt(pos,value)};
    };
    return{invested,price,currentValue,openResult,openPct,
      /* snapshot de pregão anterior: variação/result. do dia NÃO é
         de hoje (nem zero enganoso) — vai rotulada com a data */
      dayChangePct:!staleDay&&quote&&isFinite(quote.dayChangePct)
        ?quote.dayChangePct:null,
      lastSessionChangePct:staleDay&&quote&&isFinite(quote.dayChangePct)
        ?quote.dayChangePct:null,
      staleDay,quoteDay:quote&&quote.candleDay?quote.candleDay:'',
      dayResult,dayBase,stop:level(pos.stop),target:level(pos.target),
      realized:pos.status==='closed'?resultAt(pos,pos.exitPrice):null};
  }
  function summary(items,quotes,nowMs){
    const open=(items||[]).filter(p=>p.status!=='closed');
    const closed=(items||[]).filter(p=>p.status==='closed');
    let invested=0,investedKnown=0,currentValue=0,openResult=0,known=0;
    open.forEach(p=>{
      const m=metrics(p,quotes&&quotes[p.ticker],nowMs);
      invested+=m.invested;
      if(m.price!=null){known++;investedKnown+=m.invested;
        currentValue+=m.currentValue;openResult+=m.openResult;}
    });
    const realized=closed.reduce((a,p)=>a+(resultAt(p,p.exitPrice)||0),0);
    return{openCount:open.length,closedCount:closed.length,known,
      invested,investedKnown,currentValue:known?currentValue:null,
      openResult:known?openResult:null,
      openPct:known&&investedKnown?openResult/investedKnown*100:null,
      realized};
  }
  function quoteFromBars(intraday,daily,nowMs,source){
    const now=nowMs==null?Date.now():nowMs;
    const clean=rows=>(rows||[]).filter(b=>b&&isFinite(b.t)&&isFinite(b.c)&&b.c>0)
      .slice().sort((a,b)=>a.t-b.t);
    const intra=clean(intraday),day=clean(daily);
    const lastIntra=intra[intra.length-1]||null;
    const lastDaily=day[day.length-1]||null;
    const price=lastIntra?lastIntra.c:(lastDaily?lastDaily.c:null);
    if(price==null)return null;
    let prevClose=null;
    if(lastDaily){
      if(dayKey(lastDaily.t*1000)===dayKey(now)){
        const prev=day[day.length-2];
        prevClose=prev?prev.c:(isFinite(lastDaily.o)?lastDaily.o:null);
      }else{
        /* último diário é de pregão anterior: a base da variação
           dele é o fechamento antes dele, não ele mesmo (senão a
           variação vira 0,00% enganoso com snapshot velho) */
        const prev=day[day.length-2];
        prevClose=prev?prev.c:null;
        if(lastIntra&&dayKey(lastIntra.t*1000)===dayKey(now))
          prevClose=lastDaily.c; /* intradiário de hoje vs fech. anterior */
      }
    }
    const candleT=lastIntra?lastIntra.t:(lastDaily?lastDaily.t:null);
    const candleDay=candleT?dayKey(candleT*1000):'';
    return{price,prevClose,
      dayChangePct:prevClose?(price/prevClose-1)*100:null,
      candleT,candleDay,staleDay:!!candleDay&&candleDay!==dayKey(now),
      updatedAt:now,source:source||'Yahoo · delay ~15 min',error:''};
  }
  function closePosition(pos,exitPrice,exitAt){
    const p=sanitizePosition(pos);if(!p)return null;
    const price=parseNumber(exitPrice);
    if(!(price>0))return null;
    return{...p,status:'closed',exitPrice:price,
      exitAt:exitAt&&isFinite(Date.parse(exitAt))
        ?new Date(exitAt).toISOString():new Date().toISOString(),
      updatedAt:new Date().toISOString()};
  }
  function reopenPosition(pos){
    const p=sanitizePosition(pos);if(!p)return null;
    return{...p,status:'open',exitPrice:null,exitAt:'',
      updatedAt:new Date().toISOString()};
  }
  function serializeStore(store){
    return JSON.stringify({version:1,
      showLines:!store||store.showLines!==false,
      labelOffsets:(store&&store.labelOffsets)||{},
      items:((store&&store.items)||[]).map(sanitizePosition).filter(Boolean)});
  }
  function parseStore(raw){
    let o=null;
    try{o=typeof raw==='string'?JSON.parse(raw):raw;}catch(e){}
    if(!o||typeof o!=='object')o={};
    const offsets={};
    if(o.labelOffsets&&typeof o.labelOffsets==='object')
      Object.entries(o.labelOffsets).slice(0,200).forEach(([k,v])=>{
        if(v&&isFinite(v.x)&&isFinite(v.y))
          offsets[String(k).slice(0,100)]={x:+v.x,y:+v.y};});
    return{version:1,showLines:o.showLines!==false,labelOffsets:offsets,
      items:(Array.isArray(o.items)?o.items:[])
        .map(sanitizePosition).filter(Boolean)};
  }
  return{dayKey,spLocalInput,parseSpLocal,parseNumber,normalizeTicker,
    sanitizePosition,validatePosition,validateWarnings,duplicateOpen,
    signOf,resultAt,metrics,summary,quoteFromBars,
    closePosition,reopenPosition,serializeStore,parseStore};
})();
/*POSICOES-CORE-END*/

const POS_STORE_KEY='flowia:posicoes:v1';
const POS_QUOTES_KEY='flowia:posicoes:quotes:v1';
const positionsState={
  store:PositionsCore.parseStore(null),quotes:{},loaded:false,
  editingId:'',side:'long',closingId:'',deleteId:'',noticeSig:'',
  refreshing:false,lastRefreshAt:0,timer:null
};
function loadPositions(){
  if(positionsState.loaded)return positionsState.store;
  positionsState.loaded=true;
  try{positionsState.store=PositionsCore.parseStore(
    localStorage.getItem(POS_STORE_KEY));}catch(e){}
  try{
    const q=JSON.parse(localStorage.getItem(POS_QUOTES_KEY)||'{}');
    if(q&&typeof q==='object')Object.entries(q).forEach(([t,v])=>{
      const ticker=PositionsCore.normalizeTicker(t);
      if(ticker&&v&&isFinite(v.price)&&v.price>0)
        positionsState.quotes[ticker]={...v,price:+v.price,
          prevClose:isFinite(v.prevClose)?+v.prevClose:null,
          dayChangePct:isFinite(v.dayChangePct)?+v.dayChangePct:null,
          candleDay:v.candleDay||(v.candleT
            ?PositionsCore.dayKey(v.candleT*1000):''),
          staleDay:!!(v.candleT&&PositionsCore.dayKey(v.candleT*1000)!==
            PositionsCore.dayKey(Date.now())),
          error:v.error?friendlyError(v.error):''};
    });
  }catch(e){}
  return positionsState.store;
}
function savePositions(){
  try{localStorage.setItem(POS_STORE_KEY,
    PositionsCore.serializeStore(positionsState.store));}catch(e){}
}
function savePositionQuotes(){
  try{localStorage.setItem(POS_QUOTES_KEY,
    JSON.stringify(positionsState.quotes));}catch(e){}
}
function positionsOpen(){
  loadPositions();
  return positionsState.store.items.filter(p=>p.status!=='closed');
}
function positionsForChart(){
  loadPositions();
  if(!positionsState.store.showLines)return[];
  return positionsOpen().filter(p=>p.ticker===state.ticker);
}
function positionPriceLevels(){
  const out=[];
  positionsForChart().forEach(p=>{
    [p.avgPrice,p.stop,p.target].forEach(v=>{
      if(v!=null&&isFinite(v)&&v>0)out.push(v);});});
  return out;
}
const posMoney=v=>v==null||!isFinite(v)?'—':
  (v<0?'−R$ ':'R$ ')+fmt(Math.abs(v));
const posSignedMoney=v=>v==null||!isFinite(v)?'—':
  (v>0?'+':v<0?'−':'')+'R$ '+fmt(Math.abs(v));
const posSignedPct=v=>v==null||!isFinite(v)?'—':
  (v>0?'+':v<0?'−':'')+fmt(Math.abs(v))+'%';
const posQtyFmt=v=>Number.isInteger(v)?fmt(v,0):String(v).replace('.',',');
const posCls=v=>v==null||!isFinite(v)?'':v>0?'pos-up':v<0?'pos-down':'';
function posDateTime(v){
  if(!v)return'—';
  const d=new Date(v);
  return isFinite(d.getTime())?d.toLocaleString('pt-BR',
    {timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',
     year:'numeric',hour:'2-digit',minute:'2-digit'}):'—';
}
function posLocalInput(v){
  const ms=v?Date.parse(v):Date.now();
  return isFinite(ms)?PositionsCore.spLocalInput(ms):'';
}
function posDayShort(dayKeyStr){
  const m=String(dayKeyStr||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m?m[3]+'/'+m[2]:'';
}
function posQuote(ticker){
  loadPositions();
  return positionsState.quotes[PositionsCore.normalizeTicker(ticker)]||null;
}
function posSeedQuoteFromChart(){
  loadPositions();
  if(!state.ticker||!state.bars||!state.bars.length)return;
  const daily=state.data&&state.data.series&&state.data.series['1d']
    ?state.data.series['1d'].map(r=>({t:r[0],o:r[1],h:r[2],l:r[3],c:r[4],v:r[5]||0}))
    :[];
  const q=PositionsCore.quoteFromBars(state.bars,daily,Date.now(),
    state.live&&state.live.mode==='live'
      ?'Yahoo via '+(state.live.proxy||'proxy')+' · delay ~15 min'
      :'snapshot Yahoo · delay ~15 min');
  if(!q)return;
  const old=positionsState.quotes[state.ticker];
  if(!old||!old.candleT||q.candleT>=old.candleT){
    positionsState.quotes[state.ticker]={...old,...q,
      error:old&&old.error&&state.live&&state.live.mode!=='live'?old.error:''};
    savePositionQuotes();
  }
}
function positionsOnLiveBars(ticker,bars){
  loadPositions();
  ticker=PositionsCore.normalizeTicker(ticker);
  if(!positionsOpen().some(p=>p.ticker===ticker))return;
  if(ticker===state.ticker)posSeedQuoteFromChart();
  renderPositionsModule();renderPositionBoletaSummary();
  if(ticker===state.ticker)draw();
}
function posPopulateTickerList(){
  const dl=$('posTickerList');if(!dl||!state.index)return;
  const tickers=(state.index.tickers||[]).slice().sort();
  const key=tickers.length+':'+(tickers[0]||'');
  if(dl.dataset.key===key)return;
  dl.dataset.key=key;
  dl.innerHTML=tickers.map(t=>{
    const c=state.index.coverage&&state.index.coverage[t];
    return'<option value="'+escHtml(t)+'">'+
      escHtml(c&&(c.name||c.sector)||'')+'</option>';}).join('');
}
function posSetSide(side){
  positionsState.side=side==='short'?'short':'long';
  document.querySelectorAll('[data-pos-side]').forEach(b=>{
    b.classList.toggle('on',b.dataset.posSide===positionsState.side);
    b.setAttribute('aria-pressed',String(b.dataset.posSide===positionsState.side));
  });
}
function posShowForm(pos){
  const form=$('posForm');if(!form)return;
  posPopulateTickerList();
  positionsState.editingId=pos?pos.id:'';
  $('posFormTitle').textContent=pos?'Editar posição':'Nova posição';
  $('posId').value=pos?pos.id:'';
  $('posTicker').value=pos?pos.ticker:state.ticker;
  posSetSide(pos?pos.side:'long');
  $('posQty').value=pos?pos.qty:'';
  $('posAvg').value=pos?fmt(pos.avgPrice):'';
  $('posOpenedAt').value=pos&&pos.openedAt?posLocalInput(pos.openedAt):'';
  $('posStop').value=pos&&pos.stop!=null?fmt(pos.stop):'';
  $('posTarget').value=pos&&pos.target!=null?fmt(pos.target):'';
  $('posCosts').value=pos&&pos.costs?fmt(pos.costs):'';
  $('posSave').textContent=pos?'Salvar alterações':'Salvar posição';
  const err=$('posFormError');err.hidden=true;err.textContent='';
  positionsState.noticeSig='';
  form.hidden=false;
  setTimeout(()=>{const el=pos?$('posQty'):$('posTicker');
    if(el)el.focus();},30);
}
function posHideForm(){
  const form=$('posForm');if(form)form.hidden=true;
  positionsState.editingId='';
}
function posReadForm(){
  return{id:$('posId').value||undefined,
    ticker:$('posTicker').value,side:positionsState.side,
    qty:$('posQty').value,avgPrice:$('posAvg').value,
    openedAt:$('posOpenedAt').value&&PositionsCore.parseSpLocal($('posOpenedAt').value)!=null
      ?new Date(PositionsCore.parseSpLocal($('posOpenedAt').value)).toISOString():'',
    stop:$('posStop').value,target:$('posTarget').value,
    costs:$('posCosts').value};
}
function posSaveFromForm(e){
  e.preventDefault();loadPositions();
  const raw=posReadForm();
  const errors=PositionsCore.validatePosition(raw);
  const err=$('posFormError');
  if(errors.length){
    err.innerHTML=errors.map(escHtml).join('<br>');err.hidden=false;return;
  }
  /* avisos que não bloqueiam (stop móvel, duplicada): mostra uma vez
     e só salva no segundo toque, com os mesmos dados */
  const notices=PositionsCore.validateWarnings(raw);
  const dups=raw.id?[]:PositionsCore.duplicateOpen(
    positionsState.store.items,raw,'');
  if(dups.length)notices.push('Já existe posição aberta em '+
    dups[0].ticker+' ('+(dups[0].side==='short'?'vendido':'comprado')+' '+
    posQtyFmt(dups[0].qty)+' a R$ '+fmt(dups[0].avgPrice)+'). '+
    'Cadastrar outra mesmo assim?');
  const sig=JSON.stringify(raw);
  if(notices.length&&positionsState.noticeSig!==sig){
    positionsState.noticeSig=sig;
    err.innerHTML=notices.map(escHtml).join('<br>')+
      '<br><b>Toque em salvar de novo para confirmar.</b>';
    err.hidden=false;return;
  }
  positionsState.noticeSig='';
  const existing=positionsState.store.items.find(p=>p.id===raw.id);
  const clean=PositionsCore.sanitizePosition({...existing,...raw,
    status:existing?existing.status:'open',
    exitPrice:existing?existing.exitPrice:null,
    exitAt:existing?existing.exitAt:'',
    createdAt:existing?existing.createdAt:new Date().toISOString(),
    updatedAt:new Date().toISOString()});
  if(!clean){err.textContent='Confira os dados da posição.';err.hidden=false;return;}
  if(existing)positionsState.store.items=
    positionsState.store.items.map(p=>p.id===clean.id?clean:p);
  else positionsState.store.items.unshift(clean);
  savePositions();posHideForm();renderPositionsModule();
  renderPositionBoletaSummary();draw();
  refreshPositionQuotes(true);
}
function posSummaryHtml(){
  loadPositions();
  const s=PositionsCore.summary(positionsState.store.items,
    positionsState.quotes);
  if(!s.openCount&&!s.closedCount)
    return'<div class="pos-empty"><b>Nenhuma posição cadastrada.</b><br>'+
      'Toque em <b>Nova posição</b>, informe ativo, quantidade e preço médio. '+
      'O resultado aberto aparece aqui e a linha do preço médio entra no gráfico.</div>';
  return'<div class="pos-summary">'+
    '<div><span>Investido aberto</span><b>'+posMoney(s.invested)+'</b></div>'+
    '<div><span>Valor atual</span><b>'+posMoney(s.currentValue)+'</b></div>'+
    '<div><span>Resultado aberto</span><b class="'+posCls(s.openResult)+'">'+
      posSignedMoney(s.openResult)+
      (s.openPct==null?'':' <small>'+posSignedPct(s.openPct)+'</small>')+'</b></div>'+
    '<div><span>Realizado</span><b class="'+posCls(s.realized)+'">'+
      posSignedMoney(s.realized)+'</b></div></div>'+
    (s.openCount&&s.known<s.openCount
      ?'<div class="pos-warn">'+(s.openCount-s.known)+
        ' posição(ões) ainda sem preço atual — resultado parcial.</div>':'')+
    (()=>{const seen={},dups=[];
      positionsState.store.items.filter(x=>x.status!=='closed').forEach(x=>{
        const k=x.ticker+'|'+x.side;
        if(seen[k])dups.push(x.ticker);seen[k]=1;});
      return dups.length?'<div class="pos-warn">Posições duplicadas abertas: '+
        [...new Set(dups)].join(', ')+
        ' — confira se não foi cadastro repetido.</div>':'';})();
}
function posLevelHtml(label,level,current){
  if(!level)return'';
  const dist=level.distance==null?'—':
    (level.distance>0?'+':'')+fmt(level.distance)+' ('+
    posSignedPct(level.distancePct)+')';
  return'<div class="pos-kv"><span>'+label+' R$ '+fmt(level.price)+'</span>'+
    '<b>dist. '+dist+' · se bater '+posSignedMoney(level.result)+'</b></div>';
}
function posCardHtml(p){
  const q=posQuote(p.ticker),m=PositionsCore.metrics(p,q);
  const side=p.side==='short'?'Vendido':'Comprado';
  const closed=p.status==='closed';
  const result=closed?m.realized:m.openResult;
  const pct=closed?(m.realized==null?null:m.realized/m.invested*100):m.openPct;
  const updated=q&&q.updatedAt?new Date(q.updatedAt).toLocaleTimeString('pt-BR',
    {timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—';
  let html='<article class="pos-card'+(closed?' closed':'')+
    (p.ticker===state.ticker?' on':'')+'" data-pos-card="'+escHtml(p.id)+'">'+
    '<button class="pos-card-main" data-pos-open-chart="'+escHtml(p.id)+
      '" title="Abrir '+escHtml(p.ticker)+' no gráfico">'+
      '<span class="pos-r1"><b>'+escHtml(p.ticker)+'</b>'+
      '<span class="pos-side-badge '+p.side+'">'+side+' '+posQtyFmt(p.qty)+'</span>'+
      '<span class="pos-result '+posCls(result)+'">'+posSignedMoney(result)+
      '<small>'+posSignedPct(pct)+'</small></span></span>'+
      '<span class="pos-r2">Médio R$ '+fmt(p.avgPrice)+' · '+
      (closed?'Saída R$ '+fmt(p.exitPrice):'Atual '+(m.price==null?'—':'R$ '+fmt(m.price)+
        (m.staleDay&&m.quoteDay?' ('+posDayShort(m.quoteDay)+')':'')))+
      ' · '+(closed?'Investido ':'Total atual ')+
      posMoney(closed?m.invested:m.currentValue)+'</span></button>'+
    '<div class="pos-details">'+
      '<div class="pos-kv"><span>Investido</span><b>'+posMoney(m.invested)+'</b></div>'+
      (closed
        ?'<div class="pos-kv"><span>Encerrada</span><b>'+posDateTime(p.exitAt)+'</b></div>'
        :(m.staleDay
          ?'<div class="pos-kv"><span>Variação do último pregão'+
            (m.quoteDay?' ('+posDayShort(m.quoteDay)+')':'')+
            ' — snapshot, não é hoje</span><b class="'+
            posCls(m.lastSessionChangePct)+'">'+
            posSignedPct(m.lastSessionChangePct)+'</b></div>'+
            '<div class="pos-kv"><span>Resultado do dia da posição</span>'+
            '<b>— (sem preço de hoje)</b></div>'
          :'<div class="pos-kv"><span>Variação do ativo no dia</span><b class="'+
            posCls(m.dayChangePct)+'">'+posSignedPct(m.dayChangePct)+'</b></div>'+
            '<div class="pos-kv"><span>Resultado do dia da posição</span><b class="'+
            posCls(m.dayResult)+'">'+posSignedMoney(m.dayResult)+'</b></div>'))+
      posLevelHtml('Stop',m.stop,m.price)+posLevelHtml('Alvo',m.target,m.price)+
      (p.costs?'<div class="pos-kv"><span>Custos informados</span><b>'+
        posMoney(p.costs)+'</b></div>':'')+
      (p.openedAt?'<div class="pos-kv"><span>Entrada</span><b>'+
        posDateTime(p.openedAt)+'</b></div>':'')+
      (!closed?'<div class="pos-source">'+
        (q?escHtml(q.source||'Yahoo · delay ~15 min')+
          ' · atualizado '+updated+
          (q.candleT?' · candle '+fmtFull(q.candleT):'')
          :'Buscando preço atual…')+
        (q&&q.error?'<br><span class="pos-error-text">Última busca falhou: '+
          escHtml(q.error.slice(0,180))+' — mantido o último preço.</span>':'')+
        '</div>':'')+
    '</div>';
  if(positionsState.closingId===p.id){
    html+='<form class="pos-close-form" data-pos-close-form="'+escHtml(p.id)+'">'+
      '<label>Preço de saída (R$)<input name="exitPrice" type="text" '+
        'inputmode="decimal" value="'+(m.price==null?'':fmt(m.price))+'" required></label>'+
      '<label>Data/hora da saída<input name="exitAt" type="datetime-local" value="'+
        posLocalInput()+'"></label>'+
      '<div class="pos-card-actions"><button class="pos-primary" type="submit">Confirmar encerramento</button>'+
      '<button type="button" data-pos-close-cancel>Cancelar</button></div></form>';
  }else if(positionsState.deleteId===p.id){
    html+='<div class="pos-confirm">Excluir esta posição do aparelho? '+
      '<div class="pos-card-actions"><button class="pos-danger" data-pos-delete-confirm="'+
      escHtml(p.id)+'">Excluir</button><button data-pos-delete-cancel>Cancelar</button></div></div>';
  }else{
    html+='<div class="pos-card-actions">'+
      '<button data-pos-edit="'+escHtml(p.id)+'">Editar</button>'+
      (closed?'<button data-pos-reopen="'+escHtml(p.id)+'">Reabrir</button>'
        :'<button data-pos-close="'+escHtml(p.id)+'">Encerrar / zerar</button>')+
      '<button data-pos-delete="'+escHtml(p.id)+'">Excluir</button></div>';
  }
  return html+'</article>';
}
function renderPositionsModule(){
  loadPositions();posPopulateTickerList();
  const summary=$('posSummary'),list=$('posList'),meta=$('posMeta');
  if(!summary||!list)return;
  summary.innerHTML=posSummaryHtml();
  const open=positionsState.store.items.filter(p=>p.status!=='closed');
  const closed=positionsState.store.items.filter(p=>p.status==='closed');
  list.innerHTML=
    (open.length?'<div class="radar-sec">Abertas · '+open.length+'</div>'+
      open.map(posCardHtml).join(''):'')+
    (closed.length?'<div class="radar-sec">Encerradas · '+closed.length+'</div>'+
      closed.map(posCardHtml).join(''):'');
  if(meta){
    const last=positionsState.lastRefreshAt
      ?new Date(positionsState.lastRefreshAt).toLocaleTimeString('pt-BR',
        {timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',second:'2-digit'})
      :'—';
    meta.textContent='Salvo só neste aparelho · Yahoo delay ~15 min (não é tempo real)'+
      (positionsState.refreshing?' · atualizando preços…':
        open.length?' · última atualização '+last:'');
  }
  const toggle=$('posToggleLines');
  if(toggle){
    toggle.classList.toggle('on',positionsState.store.showLines);
    toggle.setAttribute('aria-pressed',String(positionsState.store.showLines));
    toggle.textContent=positionsState.store.showLines?'👁 Linhas':'🚫 Linhas';
  }
}
function renderPositionBoletaSummary(){
  loadPositions();
  const box=$('posBoletaSummary');if(!box)return;
  const s=PositionsCore.summary(positionsState.store.items,
    positionsState.quotes);
  if(!s.openCount&&!s.closedCount){
    box.innerHTML='<p>Nenhuma posição manual cadastrada.</p>';return;
  }
  box.innerHTML=
    '<div class="kv"><span class="k">Abertas</span><span class="v">'+s.openCount+'</span></div>'+
    '<div class="kv"><span class="k">Investido</span><span class="v">'+posMoney(s.invested)+'</span></div>'+
    '<div class="kv"><span class="k">Valor atual</span><span class="v">'+posMoney(s.currentValue)+'</span></div>'+
    '<div class="kv"><span class="k">Resultado aberto</span><span class="v '+posCls(s.openResult)+'">'+
      posSignedMoney(s.openResult)+' ('+posSignedPct(s.openPct)+')</span></div>'+
    '<div class="kv"><span class="k">Realizado</span><span class="v '+posCls(s.realized)+'">'+
      posSignedMoney(s.realized)+'</span></div>'+
    '<p>Preço com delay ~15 min. Cadastro manual, sem ordem real.</p>';
}
async function posFetchQuote(ticker){
  ticker=PositionsCore.normalizeTicker(ticker);
  const old=positionsState.quotes[ticker]||null;
  let intra=null,daily=null,proxy='',errors=[];
  /* 1 TF só (diário): preço do dia + fechamento anterior, sem martelar */
  const jobs=[
    fetchYahooViaProxies(ticker,'1d',null,{wide:false,background:true})
      .then(r=>{daily=r.parsed.bars;if(!proxy)proxy=r.proxy;
        acceptLiveBars(ticker,'1d',r.parsed,r.proxy,r.sourceSymbol,'');})
      .catch(e=>errors.push('1D: '+friendlyError(e)))
  ];
  await Promise.all(jobs);
  let q=PositionsCore.quoteFromBars(intra,daily,Date.now(),
    'Yahoo via '+(proxy||'proxy')+' · delay ~15 min');
  if(!q){
    /* snapshot como último recurso declarado, sem inventar preço */
    try{
      const data=await loadTicker(ticker);
      const rows=(data.series&&data.series['1d']||[])
        .map(r=>({t:r[0],o:r[1],h:r[2],l:r[3],c:r[4],v:r[5]||0}));
      q=PositionsCore.quoteFromBars(null,rows,Date.now(),
        'snapshot Yahoo · delay ~15 min');
    }catch(e){errors.push('snapshot: '+friendlyError(e));}
  }
  if(!q&&state.index&&state.index.coverage&&state.index.coverage[ticker]&&
      isFinite(state.index.coverage[ticker].price)){
    const c=state.index.coverage[ticker];
    q={price:c.price,prevClose:c.changePct!=null
        ?c.price/(1+c.changePct/100):null,
      dayChangePct:c.changePct,candleT:null,updatedAt:Date.now(),
      source:'snapshot Yahoo · delay ~15 min',error:''};
  }
  if(q&&old&&old.candleT&&q.candleT&&old.candleT>q.candleT&&
      isFinite(old.price)){
    /* preço do gráfico (candle mais novo) manda: o diário/snapshot
       mais velho só completa a base, sem regredir o preço exibido */
    positionsState.quotes[ticker]={...q,...old,
      prevClose:old.prevClose!=null?old.prevClose:q.prevClose,
      dayChangePct:old.dayChangePct!=null?old.dayChangePct:q.dayChangePct,
      error:errors.length&&!daily?errors.join(' · '):(old.error||'')};
  }else if(q){
    positionsState.quotes[ticker]={...q,
      error:errors.length&&!daily?errors.join(' · '):''};
  }else if(old){
    positionsState.quotes[ticker]={...old,
      error:errors.join(' · ')||'falha ao atualizar'};
  }else{
    positionsState.quotes[ticker]={price:null,prevClose:null,
      dayChangePct:null,candleT:null,updatedAt:Date.now(),
      source:'Yahoo · delay ~15 min',
      error:errors.join(' · ')||'sem preço na fonte'};
  }
  savePositionQuotes();
}
async function refreshPositionQuotes(force){
  loadPositions();
  const tickers=[...new Set(positionsOpen().map(p=>p.ticker))];
  if(!tickers.length){renderPositionsModule();return;}
  if(positionsState.refreshing)return;
  if(!force&&positionsState.lastRefreshAt&&
      Date.now()-positionsState.lastRefreshAt<240000)return; /* auto ≥4min */
  positionsState.refreshing=true;renderPositionsModule();
  posSeedQuoteFromChart();
  /* preço do snapshot/gráfico aparece na hora, sem esperar a busca */
  renderPositionsModule();renderPositionBoletaSummary();
  let idx=0;
  const workers=Array.from({length:Math.min(3,tickers.length)},async()=>{
    while(idx<tickers.length){
      const ticker=tickers[idx++];
      try{await posFetchQuote(ticker);}catch(e){
        const old=positionsState.quotes[ticker];
        positionsState.quotes[ticker]={...(old||{price:null}),
          updatedAt:Date.now(),source:'Yahoo · delay ~15 min',
          error:friendlyError(e)};
      }
      renderPositionsModule();renderPositionBoletaSummary();
      if(ticker===state.ticker)draw();
    }
  });
  try{await Promise.all(workers);}
  finally{
    positionsState.refreshing=false;
    positionsState.lastRefreshAt=Date.now();
    savePositionQuotes();renderPositionsModule();
    renderPositionBoletaSummary();draw();
  }
}
function drawPositionLines(){
  loadPositions();
  if(!geom||!positionsState.store.showLines)return;
  const list=positionsForChart();
  geom.positionLabelHits=[];
  if(!list.length)return;
  const labels=[],axisTags=[];
  ctx.save();ctx.beginPath();ctx.rect(0,0,geom.plotW,geom.priceH);ctx.clip();
  list.forEach(p=>{
    const q=posQuote(p.ticker),m=PositionsCore.metrics(p,q);
    const resultColor=m.openResult==null?'#94A3B8':
      m.openResult>0?'#16C784':m.openResult<0?'#FF3B5C':'#E2E8F0';
    const lines=[
      {role:'avg',price:p.avgPrice,color:resultColor,width:2.2,dash:[],
       text:(p.side==='short'?'Vendido ':'Comprado ')+posQtyFmt(p.qty)+' · '+
         (m.openResult==null?'médio R$ '+fmt(p.avgPrice)
           :posSignedMoney(m.openResult)+' ('+posSignedPct(m.openPct)+')')},
      p.stop!=null?{role:'stop',price:p.stop,color:'#FF3B5C',width:1.7,
        dash:[7,5],text:'Stop R$ '+fmt(p.stop)+' · '+
          posSignedMoney(m.stop&&m.stop.result)}:null,
      p.target!=null?{role:'target',price:p.target,color:'#16C784',width:1.7,
        dash:[7,5],text:'Alvo R$ '+fmt(p.target)+' · '+
          posSignedMoney(m.target&&m.target.result)}:null
    ].filter(Boolean);
    lines.forEach(line=>{
      const y=geom.Y(line.price);
      /* fora da escala (zoom manual): etiqueta na borda com seta e
         preço real — nível nunca some em silêncio */
      const offScale=y<0||y>geom.priceH;
      const yClamped=Math.max(11,Math.min(geom.priceH-11,y));
      if(!offScale){
        ctx.strokeStyle=line.color;ctx.lineWidth=line.width;
        ctx.setLineDash(line.dash);
        ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(geom.plotW,y);ctx.stroke();
        ctx.setLineDash([]);
      }else{
        ctx.strokeStyle=line.color;ctx.lineWidth=line.width;
        ctx.setLineDash([2,4]);
        ctx.beginPath();ctx.moveTo(0,yClamped);
        ctx.lineTo(geom.plotW,yClamped);ctx.stroke();ctx.setLineDash([]);
      }
      axisTags.push({y:yClamped,price:line.price,color:line.color,
        arrow:offScale?(y<0?'▲':'▼'):'',role:line.role});
      ctx.font='700 11px JetBrains Mono,monospace';
      let text=offScale?((y<0?'▲ ':'▼ ')+line.text+' (fora da escala)'):line.text;
      const maxW=Math.max(90,geom.plotW-16);
      while(text.length>8&&ctx.measureText(text).width+16>maxW)
        text=text.slice(0,-2);
      if(text!==line.text)text=text.trimEnd()+'…';
      const w=Math.min(maxW,ctx.measureText(text).width+16),h=23;
      const off=positionsState.store.labelOffsets[p.id+':'+line.role]||{x:0,y:0};
      labels.push({id:p.id+':'+line.role,posId:p.id,role:line.role,
        text,x:8+off.x,y:yClamped-h-4+off.y,w,h,color:line.color,
        prio:line.role==='avg'?0:line.role==='stop'?1:2});
    });
  });
  const ordered=labels.sort((a,b)=>a.prio-b.prio);
  const placed=DragCore.placeLabels(ordered,
    {x:4,y:4,w:Math.max(40,geom.plotW-8),h:Math.max(40,geom.priceH-8)},5);
  placed.forEach((r,i)=>{
    const sp=ordered[i];
    geom.positionLabelHits.push({kind:'position',id:sp.posId,role:sp.role,
      x:r.x,y:r.y,w:r.w,h:r.h});
    ctx.font='700 11px JetBrains Mono,monospace';
    ctx.fillStyle=sp.color;ctx.strokeStyle='#0B1220';ctx.lineWidth=1;
    ctx.beginPath();ctx.roundRect(r.x,r.y,r.w,r.h,5);ctx.fill();ctx.stroke();
    ctx.fillStyle='#fff';ctx.textAlign='left';
    ctx.fillText(sp.text,r.x+8,r.y+15.5);
  });
  ctx.restore();
  /* etiquetas de preço na escala (estilo Profit): FORA do clip do
     plot (antes o clip cortava a etiqueta inteira) e sem sobrepor
     uma à outra nem à tag do último preço */
  const lastBar=state.bars&&state.bars[state.bars.length-1];
  const taken=lastBar&&state.showLastPrice?[geom.Y(lastBar.c)]:[];
  axisTags.sort((a,b)=>a.y-b.y).forEach(tag=>{
    let y=tag.y;
    for(let guard=0;guard<40;guard++){
      const hit=taken.find(t=>Math.abs(t-y)<21);
      if(hit==null)break;
      y=hit+21;
      if(y>geom.priceH-11){y=tag.y-21*(guard+1);
        if(y<11){y=Math.max(11,Math.min(geom.priceH-11,tag.y));break;}}
    }
    y=Math.max(11,Math.min(geom.priceH-11,y));
    taken.push(y);
    ctx.fillStyle=tag.color;
    ctx.beginPath();
    ctx.moveTo(geom.plotW+1,y);ctx.lineTo(geom.plotW+9,y-10);
    ctx.lineTo(W-1,y-10);ctx.lineTo(W-1,y+10);
    ctx.lineTo(geom.plotW+9,y+10);ctx.closePath();ctx.fill();
    ctx.fillStyle='#fff';ctx.font='700 11px JetBrains Mono,monospace';
    ctx.textAlign='center';
    ctx.fillText((tag.arrow?tag.arrow+' ':'')+fmt(tag.price),
      geom.plotW+9+(geom.axisW-10)/2,y+4);
  });
  ctx.lineWidth=1;ctx.setLineDash([]);
}
function openPositionsModule(){
  if(typeof setRightModule==='function')setRightModule('posicoes');
}
function bindPositionsModule(){
  loadPositions();
  const form=$('posForm');
  if(form)form.addEventListener('submit',posSaveFromForm);
  document.querySelectorAll('[data-pos-side]').forEach(b=>{
    b.onclick=()=>posSetSide(b.dataset.posSide);});
  const tickerInput=$('posTicker');
  if(tickerInput)tickerInput.addEventListener('input',()=>{
    tickerInput.value=tickerInput.value.toUpperCase()
      .replace(/[^A-Z0-9]/g,'');});
  const newBtn=$('posNew');
  if(newBtn)newBtn.onclick=()=>posShowForm(null);
  const cancel=$('posCancel');
  if(cancel)cancel.onclick=()=>posHideForm();
  const refresh=$('posRefresh');
  if(refresh)refresh.onclick=()=>refreshPositionQuotes(true);
  const toggle=$('posToggleLines');
  if(toggle)toggle.onclick=()=>{
    positionsState.store.showLines=!positionsState.store.showLines;
    savePositions();renderPositionsModule();draw();};
  const fromBoleta=$('posOpenFromBoleta');
  if(fromBoleta)fromBoleta.onclick=()=>openPositionsModule();
  const list=$('posList');
  if(list){
    list.addEventListener('click',e=>{
      const find=sel=>e.target.closest(sel);
      let b;
      if(b=find('[data-pos-open-chart]')){
        const p=positionsState.store.items.find(x=>x.id===b.dataset.posOpenChart);
        if(p)selectTicker(p.ticker);return;}
      if(b=find('[data-pos-edit]')){
        const p=positionsState.store.items.find(x=>x.id===b.dataset.posEdit);
        if(p)posShowForm(p);return;}
      if(b=find('[data-pos-close]')){
        positionsState.closingId=b.dataset.posClose;
        positionsState.deleteId='';renderPositionsModule();return;}
      if(find('[data-pos-close-cancel]')){
        positionsState.closingId='';renderPositionsModule();return;}
      if(b=find('[data-pos-reopen]')){
        positionsState.store.items=positionsState.store.items.map(p=>
          p.id===b.dataset.posReopen?PositionsCore.reopenPosition(p):p);
        savePositions();renderPositionsModule();
        renderPositionBoletaSummary();draw();refreshPositionQuotes(true);return;}
      if(b=find('[data-pos-delete]')){
        positionsState.deleteId=b.dataset.posDelete;
        positionsState.closingId='';renderPositionsModule();return;}
      if(find('[data-pos-delete-cancel]')){
        positionsState.deleteId='';renderPositionsModule();return;}
      if(b=find('[data-pos-delete-confirm]')){
        const gone=positionsState.store.items
          .find(p=>p.id===b.dataset.posDeleteConfirm);
        positionsState.store.items=positionsState.store.items
          .filter(p=>p.id!==b.dataset.posDeleteConfirm);
        Object.keys(positionsState.store.labelOffsets).forEach(k=>{
          if(k.startsWith(b.dataset.posDeleteConfirm+':'))
            delete positionsState.store.labelOffsets[k];});
        if(gone&&!positionsState.store.items.some(
            p=>p.ticker===gone.ticker)){
          delete positionsState.quotes[gone.ticker];
          savePositionQuotes();}
        positionsState.deleteId='';savePositions();
        renderPositionsModule();renderPositionBoletaSummary();draw();return;}
    });
    list.addEventListener('submit',e=>{
      const form=e.target.closest('[data-pos-close-form]');
      if(!form)return;
      e.preventDefault();
      const fd=new FormData(form);
      const exitPrice=PositionsCore.parseNumber(fd.get('exitPrice'));
      if(!(exitPrice>0)){
        const input=form.querySelector('[name="exitPrice"]');
        if(input){input.focus();input.setCustomValidity('Informe o preço de saída.');
          input.reportValidity();input.setCustomValidity('');}
        return;
      }
      const exitAtRaw=fd.get('exitAt');
      positionsState.store.items=positionsState.store.items.map(p=>
        p.id===form.dataset.posCloseForm
          ?PositionsCore.closePosition(p,exitPrice,
            exitAtRaw&&PositionsCore.parseSpLocal(exitAtRaw)!=null
              ?new Date(PositionsCore.parseSpLocal(exitAtRaw)).toISOString():''):p);
      positionsState.closingId='';savePositions();
      renderPositionsModule();renderPositionBoletaSummary();draw();
    });
  }
  renderPositionsModule();renderPositionBoletaSummary();
  if(positionsOpen().length)setTimeout(()=>refreshPositionQuotes(true),700);
  if(positionsState.timer)clearInterval(positionsState.timer);
  positionsState.timer=setInterval(()=>{
    if(!document.hidden&&positionsOpen().length)refreshPositionQuotes(false);
  },300000); /* 5 min: delay da fonte é ~15 min */
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&positionsOpen().length)refreshPositionQuotes(false);
  });
}
