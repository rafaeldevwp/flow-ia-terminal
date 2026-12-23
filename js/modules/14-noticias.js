/* ---------- Radar de Notícias — Calendário Econômico ----------
   Módulo do bloco direito igual ao Radar: agenda Brasil (IBGE + BCB
   oficiais) e mundo (feed semanal público ForexFactory), com o
   movimento OBSERVADO do Ibovespa depois de cada divulgação
   (+15 min, +60 min e fechamento). Movimento observado não é prova
   causal isolada: outros fatores movem a bolsa na mesma janela. */
/*NOTICIAS-CORE-START*/
const NoticiasCore=(()=>{
  const COUNTRY={USD:'Estados Unidos',EUR:'Zona do euro',GBP:'Reino Unido',
    JPY:'Japão',CNY:'China',CAD:'Canadá',AUD:'Austrália',NZD:'Nova Zelândia',
    CHF:'Suíça',BRL:'Brasil'};
  const IMPACT={High:'alto',Medium:'medio',Low:'baixo',Holiday:'feriado'};
  const BCB_LISTS=[['Atas e Comunicados do Copom','medio'],['Focus','medio'],
    ['Estatísticas fiscais','medio'],['Estatísticas do setor externo','medio'],
    ['Estatísticas monetárias e de crédito','medio'],
    ['Índice de atividade econômica (IBC-Br)','medio'],
    ['Índice de Commodities – Brasil (IC-Br)','baixo'],
    ['Relatório de Política Monetária','medio'],['Reuniões do Copom','alto']];
  const BCB_TITLES={'Focus':'Relatório Focus (expectativas de mercado)',
    'Estatísticas fiscais':'Estatísticas fiscais do BCB',
    'Estatísticas do setor externo':'Setor externo do BCB (transações correntes/IDP)',
    'Estatísticas monetárias e de crédito':'Crédito e agregados monetários do BCB'};
  const IBGE_PRODUCTS={9256:['IPCA (inflação oficial)','alto'],
    9260:['IPCA-15 (prévia da inflação)','alto'],
    9262:['IPCA-E (trimestral do IPCA-15)','medio'],
    9300:['PIB trimestral (Contas Nacionais)','alto'],
    9171:['PNAD Contínua mensal (desemprego)','alto'],
    9173:['PNAD Contínua trimestral (desemprego)','medio'],
    9294:['Produção industrial (PIM-PF)','medio'],
    9227:['Vendas no varejo (PMC)','medio'],9229:['Serviços (PMS)','medio'],
    9259:['INPC','medio']};
  const slug=s=>String(s||'').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-')
    .replace(/^-|-$/g,'').slice(0,60);
  const evId=(src,ts,title,country)=>src+':'+country+':'+ts+':'+slug(title);

  /* ---- relógio de São Paulo / pregão B3 simplificado declarado ---- */
  const dtf=new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',
    year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',
    minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  function spParts(ms){const o={};dtf.formatToParts(new Date(ms))
    .forEach(x=>{if(x.type!=='literal')o[x.type]=+x.value;});
    return{y:o.year,m:o.month,d:o.day,h:o.hour%24,min:o.minute,s:o.second};}
  function tzOff(ms){const p=spParts(ms);
    return Date.UTC(p.y,p.m-1,p.d,p.h,p.min,p.s)-Math.floor(ms/1000)*1000;}
  function epochSp(y,m,d,h,min){const g=Date.UTC(y,m-1,d,h||0,min||0);
    return Math.floor((g-tzOff(g-tzOff(g)))/1000);}
  const addDays=(dt,n)=>{const t=new Date(Date.UTC(dt.y,dt.m-1,dt.d+n));
    return{y:t.getUTCFullYear(),m:t.getUTCMonth()+1,d:t.getUTCDate()};};
  const dow=dt=>new Date(Date.UTC(dt.y,dt.m-1,dt.d)).getUTCDay();
  function easter(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),
    e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),
    h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,
    l=(32+2*e+2*i-h-k)%7,mm=Math.floor((a+11*h+22*l)/451);
    return{y,m:Math.floor((h+l-7*mm+114)/31),d:((h+l-7*mm+114)%31)+1};}
  const sameDay=(a,b)=>a.y===b.y&&a.m===b.m&&a.d===b.d;
  function isHoliday(dt){
    if(['1-1','4-21','5-1','9-7','10-12','11-2','11-15','11-20',
        '12-24','12-25','12-31'].includes(dt.m+'-'+dt.d))return true;
    const e=easter(dt.y);
    return[-48,-47,-2,60].some(n=>sameDay(dt,addDays(e,n)));}
  const isTradingDay=dt=>{const w=dow(dt);return w>=1&&w<=5&&!isHoliday(dt);};
  const openHour=dt=>sameDay(dt,addDays(easter(dt.y),-46))?13:10;
  const openAt=dt=>epochSp(dt.y,dt.m,dt.d,openHour(dt),0);
  const closeAt=dt=>epochSp(dt.y,dt.m,dt.d,17,0);
  function nextTradingDay(dt){let d=addDays(dt,1);
    while(!isTradingDay(d))d=addDays(d,1);return d;}
  function prevTradingDay(dt){let d=addDays(dt,-1);
    while(!isTradingDay(d))d=addDays(d,-1);return d;}

  /* ---- normalização das fontes ---- */
  function parseForexFactory(raw){
    if(!Array.isArray(raw))return[];
    return raw.map(x=>{
      const ts=Math.floor(Date.parse(x.date)/1000);
      if(!isFinite(ts))return null;
      return{id:evId('ff',ts,x.title,x.country),ts,title:x.title,
        country:x.country,countryLabel:COUNTRY[x.country]||x.country,
        currency:x.country,scope:'mundo',
        impact:IMPACT[x.impact]||'baixo',
        forecast:x.forecast||'',previous:x.previous||'',actual:x.actual||'',
        source:'ForexFactory (feed semanal público)',
        sourceUrl:x.url||'https://www.forexfactory.com/calendar',reference:''};
    }).filter(Boolean);
  }
  function parseIbge(data){
    const items=(data&&data.items)||[],out=[];
    items.forEach(x=>{
      if(x.tipo_id!==1)return;
      let title,impact;
      if(IBGE_PRODUCTS[x.produto_id]){title=IBGE_PRODUCTS[x.produto_id][0];
        impact=IBGE_PRODUCTS[x.produto_id][1];}
      else{
        const t=(x.titulo||'').toLowerCase();
        const kw=[['índice nacional de preços ao consumidor amplo','alto'],
          ['produto interno bruto','alto'],['contas nacionais','alto'],
          ['pnad','medio'],['produção industrial','medio'],
          ['comércio varejista','medio'],['serviços','baixo']]
          .find(([k])=>t.includes(k));
        if(!kw)return;title=x.titulo;impact=kw[1];
      }
      const m=String(x.data_divulgacao||'')
        .match(/(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})/);
      if(!m)return;
      /* IBGE publica o horário em UTC sem declarar (12:00 = 09:00 BRT) */
      const ts=Math.floor(Date.UTC(+m[3],+m[2]-1,+m[1],+m[4],+m[5],+m[6])/1000);
      let ref='';
      if(x.mes_referencia_inicio){
        ref=String(x.mes_referencia_inicio).padStart(2,'0')+'/'+x.ano_referencia_inicio;
        if(x.mes_referencia_fim)ref+='–'+String(x.mes_referencia_fim)
          .padStart(2,'0')+'/'+x.ano_referencia_fim;}
      out.push({id:evId('ibge',ts,title,'BRL'),ts,title,country:'BRL',
        countryLabel:'Brasil',currency:'BRL',scope:'brasil',impact,
        forecast:'',previous:'',actual:'',
        source:'IBGE (calendário oficial de divulgações)',
        sourceUrl:x.link||'https://www.ibge.gov.br/calendario.html',
        reference:ref?('referência '+ref):''});
    });
    return out;
  }
  function parseBcbIcs(text,lista,impact){
    const clean=String(text||'').replace(/\r\n /g,'').replace(/\n /g,'');
    const out=[];let cur=null;
    clean.split(/\r?\n/).forEach(line=>{
      if(line==='BEGIN:VEVENT')cur={};
      else if(line==='END:VEVENT'&&cur){
        const raw=Object.keys(cur).find(k=>k.startsWith('DTSTART'));
        const v=raw?cur[raw]:'';
        const m=v.match(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
        if(m){
          const ts=epochSp(+m[1],+m[2],+m[3],+m[4],+m[5]);
          const allDay=+m[4]===0&&+m[5]===0;
          const title=lista==='Reuniões do Copom'
            ?'Copom — decisão da Selic (2º dia da reunião)'
            :(BCB_TITLES[lista]||cur.SUMMARY||lista);
          out.push({id:evId('bcb',ts,title,'BRL'),ts,title,country:'BRL',
            countryLabel:'Brasil',currency:'BRL',scope:'brasil',impact,
            forecast:'',previous:'',actual:'',
            source:'Banco Central do Brasil (agenda oficial ICS)',
            sourceUrl:'https://www.bcb.gov.br/acessoinformacao/calendariobc',
            reference:allDay?'dia da reunião; comunicado após o fechamento':'',
            allDay});
        }
        cur=null;
      }else if(cur&&line.includes(':')){
        const i=line.indexOf(':');cur[line.slice(0,i)]=line.slice(i+1).trim();}
    });
    return out;
  }
  function dedupeCopom(events){
    const days=events.filter(e=>e.title.startsWith('Copom')).map(e=>e.ts);
    return events.filter(e=>!(e.title.startsWith('Copom')&&days.includes(e.ts+86400)));
  }
  function mergeEvents(base,incoming,replacePrefix){
    const keep=(base||[]).filter(e=>!replacePrefix||!e.id.startsWith(replacePrefix));
    const map=new Map();
    keep.concat(incoming||[]).forEach(e=>{
      const old=map.get(e.id);
      /* preserva link específico já conhecido se o novo veio genérico */
      if(old&&old.sourceUrl&&old.sourceUrl.includes('/calendar/')
         &&!(e.sourceUrl||'').includes('/calendar/'))e=Object.assign({},e,{sourceUrl:old.sourceUrl});
      map.set(e.id,e);});
    return dedupeCopom([...map.values()].sort((a,b)=>a.ts-b.ts));
  }

  /* ---- filtros ---- */
  function dayKey(ts){const p=spParts(ts*1000);
    return p.y+'-'+String(p.m).padStart(2,'0')+'-'+String(p.d).padStart(2,'0');}
  function filterEvents(events,f,nowSec){
    f=f||{};const now=nowSec||Math.floor(Date.now()/1000);
    const p=spParts(now*1000),today={y:p.y,m:p.m,d:p.d};
    const monday=addDays(today,-((dow(today)+6)%7)),sunday=addDays(monday,6);
    const range=f.period==='amanha'
      ?[epochSp(...Object.values(addDays(today,1))),epochSp(...Object.values(addDays(today,2)))]
      :f.period==='semana'
      ?[epochSp(monday.y,monday.m,monday.d),epochSp(sunday.y,sunday.m,sunday.d)+86400]
      :f.period==='todos'?[0,Infinity]
      :[epochSp(today.y,today.m,today.d),epochSp(today.y,today.m,today.d)+86400];
    const q=slug(f.q||'');
    return(events||[]).filter(e=>
      e.ts>=range[0]&&e.ts<range[1]&&
      (!f.scope||f.scope==='todos'||e.scope===f.scope)&&
      (!f.impact||f.impact==='todos'||e.impact===f.impact||
       (f.impact==='alto-medio'&&(e.impact==='alto'||e.impact==='medio')))&&
      (!q||slug(e.title+' '+e.country+' '+e.countryLabel).includes(q)))
      .sort((a,b)=>a.ts-b.ts);
  }

  /* ---- impacto observado depois da divulgação ---- */
  function normBars(bars){
    return(bars||[]).map(b=>Array.isArray(b)
      ?{t:b[0],o:b[1],h:b[2],l:b[3],c:b[4]}
      :{t:b.t,o:b.o,h:b.h,l:b.l,c:b.c})
      .filter(b=>isFinite(b.t)&&isFinite(b.c)).sort((a,b)=>a.t-b.t);
  }
  function impactObserved(event,bars,nowSec){
    const B=normBars(bars),now=nowSec||Math.floor(Date.now()/1000);
    const ev=event.ts;
    if(now<ev)return{status:'aguardando',windows:[],
      note:'aguardando divulgação'};
    if(!B.length)return{status:'sem-dados',windows:[],
      note:'sem candles do Ibovespa na fonte'};
    const p=spParts(ev*1000),day={y:p.y,m:p.m,d:p.d};
    const trading=isTradingDay(day),open=openAt(day),close=closeAt(day);
    const inSession=trading&&ev>=open&&ev<close&&!event.allDay;
    /* sessão de referência e baseline */
    let sessDay,baseBar,mode;
    if(inSession){sessDay=day;mode='pregao';
      /* último candle de 15m já fechado antes/no horário do evento */
      baseBar=[...B].reverse().find(b=>b.t+900<=ev+1&&b.t>=open-900)
        ||[...B].reverse().find(b=>b.t<ev);
    }else{
      mode='fora';
      sessDay=(trading&&ev<open&&!event.allDay)?day:nextTradingDay(day);
      const sOpen=openAt(sessDay);
      baseBar=[...B].reverse().find(b=>b.t<sOpen);
    }
    if(!baseBar)return{status:'sem-dados',windows:[],
      note:'sem candle anterior ao evento na janela da fonte'};
    const base=baseBar.c,sOpen=openAt(sessDay),sClose=closeAt(sessDay);
    const pct=price=>isFinite(price)&&base?((price/base)-1)*100:null;
    const barEndingAtOrAfter=target=>B.find(b=>b.t+900>=target&&b.t<sClose);
    const lastOfSession=[...B].reverse().find(b=>b.t>=sOpen&&b.t<sClose);
    const win=(id,label,target,priceAt)=>{
      if(now<target)return{id,label,state:'em-andamento',pct:null,
        note:'janela em andamento'};
      const bar=priceAt();
      if(!bar)return{id,label,state:'sem-dados',pct:null,
        note:'candle ainda não chegou (delay ~15 min)'};
      return{id,label,state:'ok',pct:pct(bar.price),price:bar.price,at:bar.t};
    };
    let windows;
    if(mode==='pregao'){
      windows=[
        win('m15','+15 min',ev+900,()=>{const b=barEndingAtOrAfter(ev+900);
          return b?{price:b.c,t:b.t+900}:null;}),
        win('m60','+60 min',Math.min(ev+3600,sClose),()=>{
          if(ev+3600>sClose)return lastOfSession
            ?{price:lastOfSession.c,t:sClose}:null;
          const b=barEndingAtOrAfter(ev+3600);
          return b?{price:b.c,t:b.t+900}:null;}),
        win('close','Fechamento',sClose,()=>lastOfSession
          ?{price:lastOfSession.c,t:sClose}:null)];
      if(ev+3600>sClose)windows[1].label='+60 min (fecha antes)';
    }else{
      windows=[
        win('open','Abertura seguinte',sOpen,()=>{
          const b=B.find(x=>x.t>=sOpen&&x.t<sClose);
          return b?{price:b.o,t:b.t}:null;}),
        win('m60','+60 min do pregão',sOpen+3600,()=>{
          const b=barEndingAtOrAfter(sOpen+3600);
          return b?{price:b.c,t:b.t+900}:null;}),
        win('close','Fechamento seguinte',sClose,()=>lastOfSession
          ?{price:lastOfSession.c,t:sClose}:null)];
    }
    const done=windows.some(w=>w.state==='ok');
    return{status:done?'divulgado':'em-andamento',mode,baseline:base,
      baselineAt:baseBar.t,sessionDay:dayKey(sOpen),windows,
      note:mode==='fora'
        ?'evento fora do pregão: gap da abertura seguinte vs fechamento anterior'
        :'vs último candle de 15m fechado antes da divulgação'};
  }

  /* ---- surpresa vs consenso e explicação genérica ---- */
  function parseNum(s){
    if(s==null||s==='')return null;
    const m=String(s).replace(',','.').match(/-?\d+(?:\.\d+)?/);
    if(!m)return null;
    let v=parseFloat(m[0]);
    if(/K\b/i.test(s))v*=1e3;else if(/M\b/i.test(s))v*=1e6;
    else if(/B\b/i.test(s))v*=1e9;
    return v;
  }
  function surprise(actual,forecast){
    const a=parseNum(actual),f=parseNum(forecast);
    if(a==null||f==null)return null;
    const isPct=String(actual).includes('%')||String(forecast).includes('%');
    return{diff:a-f,unit:isPct?'p.p.':'',
      label:(a-f>0?'+':'')+(a-f).toFixed(2).replace('.',',')+(isPct?' p.p.':'')};
  }
  function explain(event){
    const t=slug(event.title);
    const rules=[
      [/ipca|inpc|cpi|pce|infla|price-index|import-prices|sppi/,
       'Mede a inflação. Acima do esperado tende a pressionar juros futuros e o dólar; abaixo alivia a curva e pode ajudar a bolsa.'],
      [/copom|selic|fomc|rate|juros|monetary-policy|boj|boc|ecb|boe/,
       'Decisão/comunicação de política monetária: mexe direto em juros, dólar e no custo de capital das empresas listadas.'],
      [/focus|expectativas/,
       'Expectativas do mercado para inflação, Selic, câmbio e PIB. Revisão para cima na inflação/Selic costuma pesar na curva de juros.'],
      [/gdp|pib|ibc|atividade|contas-nacionais/,
       'Mede o ritmo da economia. Crescimento forte ajuda lucros, mas pode adiar cortes de juros; fraco faz o inverso.'],
      [/pnad|desemprego|unemployment|payroll|employment|claims|jobs/,
       'Mercado de trabalho: emprego forte sustenta consumo, mas pode manter juros altos por mais tempo.'],
      [/retail|varejo|comercio|personal-spending|consumer/,
       'Consumo das famílias: sinal de demanda interna e de receita de varejo/serviços.'],
      [/industrial|pim|manufacturing|durable|producao|housing|home|construction/,
       'Atividade/indústria: ajuda a ler o ciclo econômico e a demanda por commodities e crédito.'],
      [/fiscal|public-sector|net-borrowing|tesouro/,
       'Contas públicas: piora fiscal tende a elevar prêmio de risco, juros longos e dólar.'],
      [/setor-externo|current-account|trade|foreign-direct|transacoes/,
       'Contas externas: entrada de dólares e investimento estrangeiro afetam câmbio e financiamento do país.'],
      [/credito|credit|monetar/,
       'Crédito e moeda: expansão forte pode pressionar inflação; contração sinaliza aperto financeiro.'],
      [/oil|petroleo|inventories|natural-gas|commodit|ic-br/,
       'Commodities/estoques: afeta Petrobras, mineradoras, inflação de combustíveis e termos de troca.'],
      [/confidence|sentiment|expectations|sondagem/,
       'Confiança/expectativas: antecedente de consumo e investimento; surpresa muda o humor do pregão.'],
      [/speaks|fala|discurso|minutes|ata|summary|deliberations|relatorio|report/,
       'Comunicação oficial: o mercado lê o tom (mais duro ou mais brando) em busca de sinal sobre juros.'],
      [/holiday|feriado/,
       'Feriado: liquidez menor no país afetado; pode reduzir volume e ampliar oscilações.']];
    const hit=rules.find(([re])=>re.test(t));
    return hit?hit[1]
      :'Indicador econômico agendado; o peso no pregão depende da surpresa vs consenso e do impacto esperado.';
  }
  function countdown(ev,nowSec){
    const now=nowSec||Math.floor(Date.now()/1000),diff=ev-now;
    if(diff<=0)return'divulgado';
    const d=Math.floor(diff/86400),h=Math.floor(diff%86400/3600),
      m=Math.floor(diff%3600/60);
    if(d>0)return'em '+d+'d '+h+'h';
    if(h>0)return'em '+h+'h '+String(m).padStart(2,'0')+'min';
    if(m>0)return'em '+m+' min';
    return'agora';
  }
  return{COUNTRY,BCB_LISTS,parseForexFactory,parseIbge,parseBcbIcs,
    mergeEvents,dedupeCopom,filterEvents,impactObserved,parseNum,surprise,
    explain,countdown,dayKey,spParts,epochSp,isTradingDay,slug};
})();
/*NOTICIAS-CORE-END*/

/* ---------- UI do módulo ---------- */
const NEWS_CACHE_KEY='flowia:noticias:v1';
const NEWS_ALERT_KEY='flowia:noticias:alertas';
function newsState(){
  if(!state.noticias){
    let alerts={on:false,sound:false};
    try{alerts=Object.assign(alerts,
      JSON.parse(localStorage.getItem(NEWS_ALERT_KEY)||'{}'));}catch(e){}
    state.noticias={events:[],market:{ibov:[],usd:[]},generatedAt:null,
      coverage:null,sources:[],loading:false,error:'',lastAt:0,
      period:'hoje',scope:'todos',impact:'todos',q:'',selected:null,
      alerts,alerted:{},full:false,bcbAt:0,marketAt:0,calAt:0};
  }
  return state.noticias;
}
const newsFmtPct=v=>v==null||!isFinite(v)?'—'
  :(v>0?'+':'')+v.toFixed(2).replace('.',',')+'%';
const newsPctCls=v=>v==null?'':v>0.005?'up':v<-0.005?'down':'flat';
function newsTime(ts){
  return new Date(ts*1000).toLocaleTimeString('pt-BR',
    {timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'});
}
function newsDayLabel(ts){
  const today=NoticiasCore.dayKey(Math.floor(Date.now()/1000));
  const key=NoticiasCore.dayKey(ts);
  const label=new Date(ts*1000).toLocaleDateString('pt-BR',
    {timeZone:'America/Sao_Paulo',weekday:'short',day:'2-digit',month:'2-digit'});
  return key===today?('Hoje · '+label):label;
}
function newsImpactOf(ev){
  const N=newsState(),now=Math.floor(Date.now()/1000);
  return{ibov:NoticiasCore.impactObserved(ev,N.market.ibov,now),
         usd:NoticiasCore.impactObserved(ev,N.market.usd,now)};
}
function newsChipsHtml(imp){
  if(imp.status==='aguardando')
    return '<span class="news-chip wait">Ibov: aguardando divulgação</span>';
  if(!imp.windows.length)
    return '<span class="news-chip wait">Ibov: '+escHtml(imp.note)+'</span>';
  return imp.windows.map(w=>{
    if(w.state==='ok')return '<span class="news-chip '+newsPctCls(w.pct)+
      '" title="Ibovespa '+escHtml(w.label)+' vs baseline">Ibov '+escHtml(w.label)+
      ' <b>'+newsFmtPct(w.pct)+'</b></span>';
    return '<span class="news-chip wait">Ibov '+escHtml(w.label)+': '+
      escHtml(w.note||'em andamento')+'</span>';
  }).join('');
}
function newsDetailHtml(ev){
  const N=newsState(),imp=newsImpactOf(ev);
  const sur=NoticiasCore.surprise(ev.actual,ev.forecast);
  const vals=[['Anterior',ev.previous],['Previsão/consenso',ev.forecast],
    ['Resultado',ev.actual]].map(([k,v])=>
    '<div><span>'+k+'</span><b>'+escHtml(v||'não trazido pela fonte')+'</b></div>').join('');
  const usdChips=imp.usd.windows&&imp.usd.windows.length
    ?imp.usd.windows.map(w=>w.state==='ok'
      ?'<span class="news-chip '+newsPctCls(w.pct)+'">Dólar '+escHtml(w.label)+
       ' <b>'+newsFmtPct(w.pct)+'</b></span>'
      :'<span class="news-chip wait">Dólar '+escHtml(w.label)+': em andamento</span>').join('')
    :'';
  return '<div class="news-detail">'+
    '<p><b>O que é / por que importa</b> <span class="news-gen">(explicação genérica do indicador)</span><br>'+
    escHtml(NoticiasCore.explain(ev))+'</p>'+
    '<div class="news-vals">'+vals+'</div>'+
    (sur?'<p>Surpresa vs consenso: <b>'+escHtml(sur.label)+'</b></p>':'')+
    '<p><b>Impacto observado na bolsa</b> — movimento do Ibovespa depois da agenda, '+
    'não prova causal isolada. '+escHtml(imp.ibov.note||'')+
    (imp.ibov.baseline?' Baseline '+imp.ibov.baseline.toLocaleString('pt-BR',
      {maximumFractionDigits:0})+' pts.':'')+'</p>'+
    '<div class="news-chips">'+newsChipsHtml(imp.ibov)+usdChips+'</div>'+
    '<p class="news-src">Fonte: '+escHtml(ev.source)+
    (ev.reference?' · '+escHtml(ev.reference):'')+
    ' · <a href="'+escHtml(ev.sourceUrl)+'" target="_blank" rel="noopener">abrir fonte</a>'+
    ' · candles Yahoo delay ~15 min</p></div>';
}
function renderNoticias(){
  const N=newsState(),list=$('newsList'),meta=$('newsMeta'),sum=$('newsSummary');
  if(!list)return;
  const now=Math.floor(Date.now()/1000);
  document.querySelectorAll('[data-news-period]').forEach(b=>
    b.classList.toggle('on',b.dataset.newsPeriod===N.period));
  document.querySelectorAll('[data-news-scope]').forEach(b=>
    b.classList.toggle('on',b.dataset.newsScope===N.scope));
  const impSel=$('newsImpact');if(impSel)impSel.value=N.impact;
  const al=$('newsAlertBtn');
  if(al){al.classList.toggle('on',N.alerts.on);
    al.textContent=N.alerts.on?'🔔 Alertas ligados':'🔕 Alertas';}
  const so=$('newsSoundBtn');
  if(so){so.classList.toggle('on',N.alerts.sound);
    so.textContent=N.alerts.sound?'🔊 Som ligado':'🔇 Som';}
  if(meta){
    const upd=N.lastAt?new Date(N.lastAt).toLocaleTimeString('pt-BR',
      {hour:'2-digit',minute:'2-digit'}):'—';
    meta.textContent=(N.loading?'Atualizando agenda… ':'')+
      N.events.length+' eventos na base · atualizado '+upd+
      (N.coverage?' · cobertura '+N.coverage.from+' a '+N.coverage.to:'')+
      ' · Brasil IBGE/BCB + mundo ForexFactory · Ibov/dólar Yahoo delay ~15 min'+
      (N.error?' · erro: '+N.error:'');
  }
  /* resumo: próximo alto impacto + maior movimento de hoje + linha do dia */
  if(sum){
    const nextHigh=N.events.find(e=>e.ts>now&&e.impact==='alto');
    const today=NoticiasCore.filterEvents(N.events,{period:'hoje'},now);
    let biggest=null;
    today.forEach(e=>{
      const imp=NoticiasCore.impactObserved(e,N.market.ibov,now);
      const w=(imp.windows||[]).find(x=>x.id==='m60'&&x.state==='ok');
      if(w&&(!biggest||Math.abs(w.pct)>Math.abs(biggest.pct)))
        biggest={ev:e,pct:w.pct};});
    const nextToday=today.find(e=>e.ts>now);
    sum.innerHTML=
      '<div class="news-sum-card"><span>Próximo alto impacto</span><b>'+
      (nextHigh?escHtml(nextHigh.title)+' · '+newsDayLabel(nextHigh.ts)+' '+
        (nextHigh.allDay?'':newsTime(nextHigh.ts))+' ('+
        NoticiasCore.countdown(nextHigh.ts,now)+')':'nenhum na base')+'</b></div>'+
      '<div class="news-sum-card"><span>Maior movimento hoje (+60 min)</span><b>'+
      (biggest?escHtml(biggest.ev.title)+' · <span class="'+newsPctCls(biggest.pct)+
        '">'+newsFmtPct(biggest.pct)+'</span> no Ibov':'ainda sem janela completa hoje')+
      '</b></div>'+
      '<div class="news-sum-card"><span>Linha do tempo de hoje</span><b>'+
      today.length+' eventos'+(nextToday?' · próximo '+newsTime(nextToday.ts)+
        ' '+escHtml(nextToday.title):' · agenda do dia encerrada')+'</b></div>';
  }
  const rows=NoticiasCore.filterEvents(N.events,
    {period:N.period,scope:N.scope,impact:N.impact,q:N.q},now);
  if(!rows.length){
    list.innerHTML='<div class="radar-empty">'+(N.loading
      ?'Carregando calendário econômico real…'
      :'Nenhum evento neste filtro. '+(N.error
        ?'A fonte falhou ('+escHtml(N.error)+').<br><button class="pbtn" id="newsRetry" style="margin-top:8px;min-height:44px">Tentar novamente</button>'
        :'Troque período/impacto ou busque outro termo.'))+'</div>';
    const rt=$('newsRetry');if(rt)rt.onclick=()=>refreshNoticias(true);
    return;
  }
  let html='',lastDay='';
  rows.forEach(ev=>{
    const day=NoticiasCore.dayKey(ev.ts);
    if(day!==lastDay){lastDay=day;
      html+='<div class="radar-sec">'+escHtml(newsDayLabel(ev.ts))+'</div>';}
    const imp=newsImpactOf(ev);
    const status=ev.ts>now
      ?'<span class="news-status next">'+NoticiasCore.countdown(ev.ts,now)+'</span>'
      :(now-ev.ts<900?'<span class="news-status now">agora</span>'
        :'<span class="news-status done">divulgado</span>');
    const vals=[ev.previous?'ant. '+ev.previous:'',ev.forecast?'prev. '+ev.forecast:'',
      ev.actual?'res. '+ev.actual:''].filter(Boolean).join(' · ');
    html+='<div class="news-item'+(N.selected===ev.id?' open':'')+'">'+
      '<button class="news-row" data-news-id="'+escHtml(ev.id)+'" aria-expanded="'+
      String(N.selected===ev.id)+'">'+
      '<span class="news-r1"><span class="news-time">'+(ev.allDay?'dia':newsTime(ev.ts))+
      '</span><span class="news-cc">'+escHtml(ev.country)+'</span>'+
      '<span class="news-dot '+ev.impact+'" title="Impacto esperado: '+ev.impact+'"></span>'+
      '<span class="news-title">'+escHtml(ev.title)+'</span>'+status+'</span>'+
      '<span class="news-r2">'+escHtml(ev.countryLabel)+' · impacto '+ev.impact+
      (vals?' · '+escHtml(vals):' · sem consenso/resultado na fonte')+'</span>'+
      '<span class="news-chips">'+newsChipsHtml(imp.ibov)+'</span></button>'+
      (N.selected===ev.id?newsDetailHtml(ev):'')+'</div>';
  });
  list.innerHTML=html;
  list.querySelectorAll('[data-news-id]').forEach(b=>b.onclick=()=>{
    N.selected=N.selected===b.dataset.newsId?null:b.dataset.newsId;
    renderNoticias();});
}
function newsSaveCache(){
  const N=newsState();
  try{localStorage.setItem(NEWS_CACHE_KEY,JSON.stringify({
    at:Date.now(),events:N.events,market:N.market,coverage:N.coverage,
    generatedAt:N.generatedAt}));}catch(e){}
}
function newsLoadCache(){
  const N=newsState();
  try{
    const o=JSON.parse(localStorage.getItem(NEWS_CACHE_KEY)||'null');
    if(o&&Array.isArray(o.events)&&o.events.length){
      N.events=o.events;N.market=o.market||N.market;
      N.coverage=o.coverage;N.generatedAt=o.generatedAt;N.lastAt=o.at||0;
      return true;}
  }catch(e){}
  return false;
}
async function newsFetchJson(url,timeoutMs){
  const ctl=new AbortController();
  const t=setTimeout(()=>ctl.abort(),timeoutMs||15000);
  try{
    const r=await fetch(url,{signal:ctl.signal});
    if(!r.ok)throw new Error('HTTP '+r.status);
    return await r.json();
  }finally{clearTimeout(t);}
}
async function newsFetchText(url,timeoutMs){
  const ctl=new AbortController();
  const t=setTimeout(()=>ctl.abort(),timeoutMs||15000);
  try{
    const r=await fetch(url,{signal:ctl.signal});
    if(!r.ok)throw new Error('HTTP '+r.status);
    return await r.text();
  }finally{clearTimeout(t);}
}
/* primeira rota de proxy que responder (mesma cascata do gráfico) */
async function newsFetchViaProxy(innerUrl){
  const routes=liveProxyUrls(innerUrl,LIVE_WORKER_URL);
  return await Promise.any(routes.map(async route=>{
    const json=await newsFetchJson(route.url,18000);
    const out=unwrapYahooJson(json);
    if(out==null)throw new Error(route.name+' sem dados');
    return out;
  }));
}
async function refreshNoticias(force){
  const N=newsState();
  if(N.loading)return;
  N.loading=true;renderNoticias();
  const errors=[];
  const nowD=new Date(),fmt=d=>d.toISOString().slice(0,10);
  const from=fmt(new Date(nowD-14*86400000)),to=fmt(new Date(nowD.getTime()+21*86400000));
  const jobs=[];
  /* mundo: feed semanal via proxy (sem CORS direto) */
  jobs.push((async()=>{
    const raw=await newsFetchViaProxy('https://nfs.faireconomy.media/ff_calendar_thisweek.json');
    N.events=NoticiasCore.mergeEvents(N.events,
      NoticiasCore.parseForexFactory(raw),'ff:');
    N.calAt=Date.now();
  })().catch(e=>errors.push('mundo: '+(e.message||e))));
  /* Brasil IBGE: API oficial com CORS */
  jobs.push((async()=>{
    const data=await newsFetchJson('https://servicodados.ibge.gov.br/api/v3/calendario/?qtd=200&de='+from+'&ate='+to);
    N.events=NoticiasCore.mergeEvents(N.events,NoticiasCore.parseIbge(data),'ibge:');
  })().catch(e=>errors.push('IBGE: '+(e.message||e))));
  /* Brasil BCB: ICS oficial com CORS; pesado, no máx. a cada 6h */
  if(force||Date.now()-N.bcbAt>6*3600000){
    jobs.push((async()=>{
      const all=[];
      await Promise.all(NoticiasCore.BCB_LISTS.map(async([lista,impact])=>{
        const txt=await newsFetchText('https://www.bcb.gov.br/api/exportarics/sitebcb/agendaics?lista='+encodeURIComponent(lista),20000);
        all.push(...NoticiasCore.parseBcbIcs(txt,lista,impact)
          .filter(e=>e.ts>=Date.now()/1000-14*86400&&e.ts<=Date.now()/1000+21*86400));
      }));
      N.events=NoticiasCore.mergeEvents(N.events,all,'bcb:');
      N.bcbAt=Date.now();
    })().catch(e=>errors.push('BCB: '+(e.message||e))));
  }
  /* mercado: Ibovespa + dólar 15m via proxy */
  jobs.push((async()=>{
    const [ibov,usd]=await Promise.all([
      newsFetchViaProxy('https://query1.finance.yahoo.com/v8/finance/chart/%5EBVSP?interval=15m&range=1mo&includePrePost=false'),
      newsFetchViaProxy('https://query1.finance.yahoo.com/v8/finance/chart/BRL%3DX?interval=15m&range=1mo&includePrePost=false')]);
    const a=parseYahooChart(ibov),b=parseYahooChart(usd);
    if(a&&a.bars.length)N.market.ibov=a.bars;
    if(b&&b.bars.length)N.market.usd=b.bars;
    N.marketAt=Date.now();
  })().catch(e=>errors.push('mercado: '+(e.message||e))));
  await Promise.all(jobs);
  N.loading=false;N.lastAt=Date.now();
  N.error=errors.join(' · ');
  newsSaveCache();renderNoticias();newsCheckAlerts();
}
async function ensureNoticiasData(){
  const N=newsState();
  if(N.events.length){renderNoticias();
    if(Date.now()-N.lastAt>15*60000)refreshNoticias(false);return;}
  if(newsLoadCache()){renderNoticias();
    if(Date.now()-N.lastAt>15*60000)refreshNoticias(false);return;}
  N.loading=true;renderNoticias();
  try{
    const snap=await newsFetchJson('data-noticias/noticias.json',15000);
    N.events=snap.events||[];
    N.market={ibov:((snap.market||{}).ibov||{}).bars15m||[],
              usd:((snap.market||{}).usd||{}).bars15m||[]};
    N.coverage=snap.coverage;N.sources=snap.sources||[];
    N.generatedAt=snap.generatedAt;N.lastAt=Date.now();
    newsSaveCache();
  }catch(e){N.error='snapshot: '+(e.message||e);}
  N.loading=false;renderNoticias();
  refreshNoticias(false);
}
function newsBeep(){
  try{
    const AC=window.AudioContext||window.webkitAudioContext;
    if(!AC)return;
    const ctx=new AC(),o=ctx.createOscillator(),g=ctx.createGain();
    o.frequency.value=880;g.gain.value=0.08;
    o.connect(g);g.connect(ctx.destination);o.start();
    setTimeout(()=>{o.stop();ctx.close();},350);
  }catch(e){}
}
function newsToast(msg){
  const t=$('newsToast');if(!t)return;
  t.textContent=msg;t.hidden=false;
  clearTimeout(newsToast._t);
  newsToast._t=setTimeout(()=>{t.hidden=true;},9000);
}
function newsCheckAlerts(){
  const N=newsState();
  if(!N.alerts.on)return;
  const now=Math.floor(Date.now()/1000);
  N.events.forEach(ev=>{
    if(ev.impact!=='alto')return;
    const soon=ev.ts>now&&ev.ts-now<=900;
    const just=now>=ev.ts&&now-ev.ts<=180;
    const key=ev.id+(soon?':soon':':just');
    if((soon||just)&&!N.alerted[key]){
      N.alerted[key]=1;
      newsToast((soon?'⏰ Alto impacto em '+NoticiasCore.countdown(ev.ts,now)+': '
        :'📰 Divulgado agora: ')+ev.title+' ('+ev.countryLabel+')');
      if(N.alerts.sound)newsBeep();
    }
  });
}
let newsTimer=null;
function bindNoticiasModule(){
  const N=newsState();
  document.querySelectorAll('[data-news-period]').forEach(b=>b.onclick=()=>{
    N.period=b.dataset.newsPeriod;renderNoticias();});
  document.querySelectorAll('[data-news-scope]').forEach(b=>b.onclick=()=>{
    N.scope=b.dataset.newsScope;renderNoticias();});
  const imp=$('newsImpact');
  if(imp)imp.onchange=e=>{N.impact=e.target.value;renderNoticias();};
  const q=$('newsSearch');
  if(q)q.addEventListener('input',e=>{N.q=e.target.value;renderNoticias();});
  const rf=$('newsRefresh');
  if(rf)rf.onclick=()=>refreshNoticias(true);
  const full=$('newsFull');
  if(full)full.onclick=()=>{
    N.full=!N.full;
    document.body.classList.toggle('news-full',N.full);
    full.textContent=N.full?'⛶ Voltar ao gráfico':'⛶ Tela cheia';
    resize();};
  const saveAlerts=()=>{try{localStorage.setItem(NEWS_ALERT_KEY,
    JSON.stringify(N.alerts));}catch(e){}renderNoticias();};
  const al=$('newsAlertBtn');
  if(al)al.onclick=()=>{N.alerts.on=!N.alerts.on;saveAlerts();
    if(N.alerts.on)newsToast('Alertas de alto impacto ligados (15 min antes e na divulgação).');};
  const so=$('newsSoundBtn');
  if(so)so.onclick=()=>{N.alerts.sound=!N.alerts.sound;
    if(N.alerts.sound){N.alerts.on=true;newsBeep();}saveAlerts();};
  const top=$('newsTopBtn');
  if(top)top.onclick=()=>setRightModule(
    state.rpModule==='noticias'?'ordens':'noticias');
  if(newsTimer)clearInterval(newsTimer);
  newsTimer=setInterval(()=>{
    if(state.rpModule!=='noticias')return;
    renderNoticias();newsCheckAlerts();
    if(Date.now()-N.lastAt>15*60000&&!document.hidden)refreshNoticias(false);
  },60000);
}
