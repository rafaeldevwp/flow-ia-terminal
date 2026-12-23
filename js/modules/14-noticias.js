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
const NEWS_FILTER_KEY='flowia:noticias:filtros';
const NEWS_DOW=['dom','seg','ter','qua','qui','sex','sáb'];
const NEWS_MONTHS=['janeiro','fevereiro','março','abril','maio','junho',
  'julho','agosto','setembro','outubro','novembro','dezembro'];
const newsTodaySp=()=>{const p=NoticiasCore.spParts(Date.now());
  return{y:p.y,m:p.m,d:p.d};};
const newsDayKeyOf=dt=>dt.y+'-'+String(dt.m).padStart(2,'0')+'-'+
  String(dt.d).padStart(2,'0');
function newsParseKey(k){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(k||'');
  return m?{y:+m[1],m:+m[2],d:+m[3]}:null;}
function newsAddDays(dt,n){const t=new Date(Date.UTC(dt.y,dt.m-1,dt.d+n));
  return{y:t.getUTCFullYear(),m:t.getUTCMonth()+1,d:t.getUTCDate()};}
const newsDowOf=dt=>new Date(Date.UTC(dt.y,dt.m-1,dt.d)).getUTCDay();
const newsSameDay=(a,b)=>!!a&&!!b&&a.y===b.y&&a.m===b.m&&a.d===b.d;
/* Migração dos filtros salvos da UI antiga (período hoje/amanhã/
   semana/todos) para o datepicker: hoje→dia de hoje, amanhã→dia de
   amanhã, semana/todos→visão semana/todos. Escopo, impacto e busca
   continuam valendo; o dia escolhido só é restaurado no mesmo dia
   em que foi escolhido (não abre preso num dia velho amanhã). */
function newsLoadFilters(){
  const today=newsTodaySp();
  const out={view:'dia',day:today,scope:'todos',impact:'todos',q:''};
  try{const o=JSON.parse(localStorage.getItem(NEWS_FILTER_KEY)||'{}');
    if(['dia','semana','todos'].includes(o.view))out.view=o.view;
    else if(o.period==='amanha')out.day=newsAddDays(today,1);
    else if(o.period==='semana')out.view='semana';
    else if(o.period==='todos')out.view='todos';
    const savedDay=newsParseKey(o.day);
    if(savedDay&&o.daySavedOn===newsDayKeyOf(today))out.day=savedDay;
    if(['todos','brasil','mundo'].includes(o.scope))out.scope=o.scope;
    if(['todos','alto','alto-medio','medio','baixo','feriado'].includes(o.impact))
      out.impact=o.impact;
    if(typeof o.q==='string')out.q=o.q.slice(0,80);}catch(e){}
  return out;
}
function newsSaveFilters(){
  const N=newsState();
  try{localStorage.setItem(NEWS_FILTER_KEY,JSON.stringify(
    {view:N.view,day:newsDayKeyOf(N.day),
     daySavedOn:newsDayKeyOf(newsTodaySp()),
     scope:N.scope,impact:N.impact,q:N.q}));}catch(e){}
}
function newsState(){
  if(!state.noticias){
    let alerts={on:false,sound:false};
    try{alerts=Object.assign(alerts,
      JSON.parse(localStorage.getItem(NEWS_ALERT_KEY)||'{}'));}catch(e){}
    const f=newsLoadFilters();
    state.noticias={events:[],market:{ibov:[],usd:[]},generatedAt:null,
      coverage:null,sources:[],loading:false,error:'',lastAt:0,
      dataAt:0,refreshFailedAt:0,bcbPartial:'',
      view:f.view,day:f.day,scope:f.scope,impact:f.impact,q:f.q,
      openIds:{},calMonth:null,calOpen:false,stripScroll:true,
      alerts,alerted:{},full:false,bcbAt:0,marketAt:0,calAt:0};
  }
  return state.noticias;
}
const newsFmtPct=v=>v==null||!isFinite(v)?'—'
  :(v>0?'+':'')+v.toFixed(2).replace('.',',')+'%';
const newsPctCls=v=>v==null?'':v>0.005?'up':v<-0.005?'down':'flat';

/* Bandeiras SVG próprias (iguais em Windows/Android/iOS, sem emoji) */
function newsStar(cx,cy,r,fill){
  let pts='';
  for(let i=0;i<10;i++){
    const ang=-Math.PI/2+i*Math.PI/5, rad=i%2?r*0.45:r;
    pts+=(cx+rad*Math.cos(ang)).toFixed(2)+','+(cy+rad*Math.sin(ang)).toFixed(2)+' ';
  }
  return '<polygon points="'+pts.trim()+'" fill="'+fill+'"/>';
}
function newsFlagSvg(code){
  const F={
    BR:'<rect width="24" height="16" fill="#009739"/><polygon points="12,1.6 22.2,8 12,14.4 1.8,8" fill="#FEDD00"/><circle cx="12" cy="8" r="3.4" fill="#012169"/><path d="M8.9 6.7 Q12.4 9.6 15.3 8.9" stroke="#fff" stroke-width="0.85" fill="none"/>',
    US:'<rect width="24" height="16" fill="#fff"/>'+[0,2,4,6,8,10,12].map(i=>'<rect y="'+(i*16/13).toFixed(2)+'" width="24" height="'+(16/13).toFixed(2)+'" fill="#B22234"/>').join('')+'<rect width="10.5" height="8.6" fill="#3C3B6E"/>'+[1.8,4.2,6.6,9].map(x=>[1.7,4.1,6.5].map(y=>'<circle cx="'+x+'" cy="'+y+'" r="0.62" fill="#fff"/>').join('')).join(''),
    EU:'<rect width="24" height="16" fill="#003399"/>'+Array.from({length:12},(_,i)=>{const a=i*Math.PI/6;return newsStar(12+4.6*Math.cos(a),8+4.6*Math.sin(a),1.05,'#FFCC00');}).join(''),
    GB:'<rect width="24" height="16" fill="#012169"/><path d="M0 0L24 16M24 0L0 16" stroke="#fff" stroke-width="3.2"/><path d="M0 0L24 16M24 0L0 16" stroke="#C8102E" stroke-width="1.25"/><path d="M12 0V16M0 8H24" stroke="#fff" stroke-width="5.2"/><path d="M12 0V16M0 8H24" stroke="#C8102E" stroke-width="3"/>',
    JP:'<rect width="24" height="16" fill="#fff"/><circle cx="12" cy="8" r="4" fill="#BC002D"/>',
    CN:'<rect width="24" height="16" fill="#DE2910"/>'+newsStar(5,4.6,2.5,'#FFDE00')+newsStar(9.6,2.1,0.85,'#FFDE00')+newsStar(11,4.1,0.85,'#FFDE00')+newsStar(11,6.6,0.85,'#FFDE00')+newsStar(9.6,8.6,0.85,'#FFDE00'),
    CA:'<rect width="24" height="16" fill="#fff"/><rect width="5.5" height="16" fill="#FF0000"/><rect x="18.5" width="5.5" height="16" fill="#FF0000"/><path d="M12 2.4l1.1 2.3 1.9-1-.6 2.2 2-.4-1.5 1.9 1.7.8-2.3.7.5 2-1.8-1.1v2.8h-2V9.8L9.2 10.9l.5-2-2.3-.7 1.7-.8L7.6 5.5l2 .4L9 3.7l1.9 1z" fill="#FF0000"/>',
    AU:'<rect width="24" height="16" fill="#00247D"/><g><rect width="11" height="8" fill="#012169"/><path d="M0 0L11 8M11 0L0 8" stroke="#fff" stroke-width="1.6"/><path d="M5.5 0V8M0 4H11" stroke="#fff" stroke-width="2.5"/><path d="M5.5 0V8M0 4H11" stroke="#C8102E" stroke-width="1.4"/></g>'+newsStar(5.5,12,1.8,'#fff')+newsStar(17.5,3.2,1,'#fff')+newsStar(19.8,6.4,0.9,'#fff')+newsStar(16.8,9.4,0.9,'#fff')+newsStar(19.4,12.6,1,'#fff')+newsStar(15.6,6.6,0.65,'#fff'),
    NZ:'<rect width="24" height="16" fill="#00247D"/><g><rect width="11" height="8" fill="#012169"/><path d="M0 0L11 8M11 0L0 8" stroke="#fff" stroke-width="1.6"/><path d="M5.5 0V8M0 4H11" stroke="#fff" stroke-width="2.5"/><path d="M5.5 0V8M0 4H11" stroke="#C8102E" stroke-width="1.4"/></g>'+newsStar(17.6,3.4,1.05,'#CC142B')+newsStar(19.6,6.6,0.95,'#CC142B')+newsStar(16.9,9.6,0.95,'#CC142B')+newsStar(18.8,12.8,1.05,'#CC142B'),
    CH:'<rect width="24" height="16" fill="#FF0000"/><path d="M10.2 3.4h3.6v3.2h3.4v3h-3.4v3.2h-3.6V9.6H6.8v-3h3.4z" fill="#fff"/>'
  };
  const inner=F[code];
  if(!inner)return '<svg class="globe-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9.2" fill="#0B4F8A"/><g fill="none" stroke="#BFE3FF" stroke-width="1.25"><circle cx="12" cy="12" r="9.2"/><ellipse cx="12" cy="12" rx="4.4" ry="9.2"/><path d="M2.8 12h18.4M4.6 6.2h14.8M4.6 17.8h14.8"/></g></svg>';
  return '<svg class="flag-icon" viewBox="0 0 24 16" aria-hidden="true" focusable="false"><g clip-path="url(#flagClip)">'+inner+'</g></svg>';
}
const NEWS_FLAG_BY_CURRENCY={BRL:'BR',USD:'US',EUR:'EU',GBP:'GB',JPY:'JP',
  CNY:'CN',CAD:'CA',AUD:'AU',NZD:'NZ',CHF:'CH',
  BR:'BR',US:'US',EU:'EU',GB:'GB',JP:'JP',CN:'CN',CA:'CA',AU:'AU',NZ:'NZ',CH:'CH'};
function newsFlagFor(ev){
  const code=NEWS_FLAG_BY_CURRENCY[String((ev&&(ev.currency||ev.country))||'').toUpperCase()];
  return newsFlagSvg(code||'');
}

function newsTime(ts){
  return new Date(ts*1000).toLocaleTimeString('pt-BR',
    {timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'});
}
function newsImpactOf(ev){
  const N=newsState(),now=Math.floor(Date.now()/1000);
  return{ibov:NoticiasCore.impactObserved(ev,N.market.ibov,now),
         usd:NoticiasCore.impactObserved(ev,N.market.usd,now)};
}
/* chips de impacto: na lista só número que já existe (compacto);
   no detalhe, todas as janelas com o estado honesto */
function newsChipsHtml(imp,label,compact){
  label=label||'Ibov';
  const ok=(imp.windows||[]).filter(w=>w.state==='ok');
  if(compact){
    if(ok.length)return ok.map(w=>'<span class="news-chip '+newsPctCls(w.pct)+
      '" title="'+label+' '+escHtml(w.label)+' vs baseline">'+label+' '+
      escHtml(w.label)+' <b>'+newsFmtPct(w.pct)+'</b></span>').join('');
    if(imp.status==='aguardando')return '';
    return '<span class="news-chip wait">'+label+': janela em andamento</span>';
  }
  if(imp.status==='aguardando')
    return '<span class="news-chip wait">'+label+': aguardando divulgação</span>';
  if(!imp.windows.length)
    return '<span class="news-chip wait">'+label+': '+escHtml(imp.note)+'</span>';
  return imp.windows.map(w=>{
    if(w.state==='ok')return '<span class="news-chip '+newsPctCls(w.pct)+
      '">'+label+' '+escHtml(w.label)+' <b>'+newsFmtPct(w.pct)+'</b></span>';
    return '<span class="news-chip wait">'+label+' '+escHtml(w.label)+': '+
      escHtml(w.state==='sem-dados'?'sem candle ainda (delay ~15 min)'
        :(w.note||'em andamento'))+'</span>';
  }).join('');
}
function newsImpactDots(ev){
  const filled={alto:3,medio:2,baixo:1,feriado:0}[ev.impact]||0;
  let dots='';
  for(let i=0;i<3;i++)dots+='<i class="'+(i<filled?'on':'')+'"></i>';
  return '<span class="news-impact-dots '+ev.impact+
    '" title="Impacto esperado: '+ev.impact+'">'+dots+'</span>';
}
function newsDetailHtml(ev){
  const now=Math.floor(Date.now()/1000),imp=newsImpactOf(ev);
  const sur=NoticiasCore.surprise(ev.actual,ev.forecast);
  const val=(k,v)=>'<div><span>'+k+'</span><b class="'+(v?'':'na')+'">'+
    escHtml(v||'não trazido')+'</b></div>';
  const usdChips=imp.usd.windows&&imp.usd.windows.length
    ?newsChipsHtml(imp.usd,'Dólar'):'';
  return '<div class="news-detail-box">'+
    '<div class="news-detail-country">'+newsFlagFor(ev)+'<b>'+
    escHtml(ev.countryLabel)+'</b><span>'+escHtml(ev.currency||ev.country)+
    ' · impacto esperado '+ev.impact+
    (ev.ts>now?' · '+NoticiasCore.countdown(ev.ts,now):'')+'</span></div>'+
    '<p class="news-detail-desc">'+escHtml(NoticiasCore.explain(ev))+
    ' <span class="news-gen">(explicação genérica do indicador)</span></p>'+
    '<div class="news-vals">'+val('Anterior',ev.previous)+
    val('Previsão',ev.forecast)+val('Resultado',ev.actual)+
    '<div><span>Surpresa</span><b class="'+(sur?'':'na')+'">'+
    escHtml(sur?sur.label:'sem base')+'</b></div></div>'+
    '<p class="news-impact-title">Impacto observado na bolsa</p>'+
    '<div class="news-chips">'+newsChipsHtml(imp.ibov,'Ibov')+usdChips+'</div>'+
    '<p class="news-impact-note">Movimento observado depois da agenda — '+
    'não é prova causal isolada. '+escHtml(imp.ibov.note||'')+
    (imp.ibov.baseline?' Baseline de '+imp.ibov.baseline.toLocaleString('pt-BR',
      {maximumFractionDigits:0})+' pts.':'')+'</p>'+
    '<p class="news-src">Fonte: '+escHtml(ev.source)+
    (ev.reference?' · '+escHtml(ev.reference):'')+
    ' · <a href="'+escHtml(ev.sourceUrl)+'" target="_blank" rel="noopener">abrir fonte ↗</a>'+
    ' · candles Yahoo delay ~15 min</p></div>';
}
function newsEventHtml(ev,now){
  const N=newsState(),open=!!N.openIds[ev.id];
  const imp=newsImpactOf(ev);
  const status=ev.ts>now
    ?'<span class="news-status next">'+NoticiasCore.countdown(ev.ts,now)+'</span>'
    :(now-ev.ts<900?'<span class="news-status now">agora</span>'
      :'<span class="news-status done">divulgado</span>');
  const vals=[];
  if(ev.previous)vals.push('anterior '+escHtml(ev.previous));
  if(ev.forecast)vals.push('previsão '+escHtml(ev.forecast));
  if(ev.actual)vals.push('resultado '+escHtml(ev.actual));
  const meta=newsImpactDots(ev)+escHtml(ev.countryLabel)+
    (vals.length?' · '+vals.join('<span class="news-arrow"> → </span>')
      :' · sem consenso/resultado na fonte');
  return '<article class="news-ev'+(open?' open':'')+(ev.ts<=now?' past':'')+'">'+
    '<button class="news-row" data-news-id="'+escHtml(ev.id)+
    '" aria-expanded="'+open+'">'+
    '<span class="news-ev-time">'+(ev.allDay?'dia todo':newsTime(ev.ts))+'</span>'+
    '<span class="news-ev-flag">'+newsFlagFor(ev)+'</span>'+
    '<span class="news-ev-main"><span class="news-title">'+escHtml(ev.title)+
    '</span><span class="news-ev-meta">'+meta+'</span>'+
    '<span class="news-chips">'+newsChipsHtml(imp.ibov,'Ibov',true)+
    '</span></span>'+
    '<span class="news-ev-side">'+status+
    '<span class="news-chev" aria-hidden="true">▾</span></span></button>'+
    (open?'<div class="news-detail">'+newsDetailHtml(ev)+'</div>':'')+
    '</article>';
}
/* ---------- datepicker: faixa de dias + calendário do mês ---------- */
function newsEventsByDay(){
  const N=newsState(),map={};
  N.events.forEach(ev=>{
    if(N.scope!=='todos'&&ev.scope!==N.scope)return;
    const k=NoticiasCore.dayKey(ev.ts);
    (map[k]=map[k]||[]).push(ev);});
  return map;
}
function newsDayDots(evs){
  if(!evs||!evs.length)return '<span class="news-day-dots"></span>';
  const kinds=['alto','medio','baixo','feriado']
    .filter(k=>evs.some(e=>e.impact===k));
  return '<span class="news-day-dots">'+kinds.slice(0,3)
    .map(k=>'<i class="'+k+'"></i>').join('')+'</span>';
}
function renderNewsStrip(){
  const N=newsState(),strip=$('newsDaystrip');
  if(!strip)return;
  const byDay=newsEventsByDay(),today=newsTodaySp();
  const from=N.coverage?newsParseKey(N.coverage.from):newsAddDays(today,-14);
  const to=N.coverage?newsParseKey(N.coverage.to):newsAddDays(today,21);
  /* folga nas pontas e garante o dia escolhido dentro da faixa */
  let start=newsAddDays(from||today,-3),end=newsAddDays(to||today,3);
  if(newsDayKeyOf(N.day)<newsDayKeyOf(start))start=newsAddDays(N.day,-3);
  if(newsDayKeyOf(N.day)>newsDayKeyOf(end))end=newsAddDays(N.day,3);
  const prevScroll=strip.scrollLeft;
  let html='',cur=start,guard=0;
  while(newsDayKeyOf(cur)<=newsDayKeyOf(end)&&guard++<220){
    const k=newsDayKeyOf(cur),evs=byDay[k];
    html+='<button class="news-day'+(newsSameDay(cur,N.day)?' sel':'')+
      (newsSameDay(cur,today)?' today':'')+(!evs?' empty-day':'')+
      '" data-news-day="'+k+'" role="option" aria-selected="'+
      newsSameDay(cur,N.day)+'" aria-label="'+cur.d+' de '+
      NEWS_MONTHS[cur.m-1]+'"><span class="news-day-dow">'+
      NEWS_DOW[newsDowOf(cur)]+'</span><span class="news-day-num">'+cur.d+
      '</span>'+newsDayDots(evs)+'</button>';
    cur=newsAddDays(cur,1);
  }
  strip.innerHTML=html;
  strip.querySelectorAll('[data-news-day]').forEach(b=>b.onclick=()=>{
    newsSelectDay(newsParseKey(b.dataset.newsDay),false);});
  if(N.stripScroll&&strip.clientWidth>0){
    /* só consome o pedido com a faixa visível (render com o módulo
       escondido não pode gastar a centralização do dia) */
    N.stripScroll=false;
    const sel=strip.querySelector('.news-day.sel');
    if(sel)strip.scrollLeft=Math.max(0,
      sel.offsetLeft-strip.clientWidth/2+sel.offsetWidth/2);
  }else if(!N.stripScroll)strip.scrollLeft=prevScroll;
}
function newsSelectDay(dt,scroll){
  const N=newsState();
  if(!dt)return;
  N.day=dt;N.view='dia';N.stripScroll=scroll!==false;
  newsSaveFilters();renderNoticias();
}
function renderNewsCal(){
  const N=newsState(),grid=$('newsCalGrid'),title=$('newsCalTitle');
  if(!grid||!N.calMonth)return;
  const cm=N.calMonth,byDay=newsEventsByDay(),today=newsTodaySp();
  if(title)title.textContent=NEWS_MONTHS[cm.m-1]+' de '+cm.y;
  const start=newsAddDays({y:cm.y,m:cm.m,d:1},
    -newsDowOf({y:cm.y,m:cm.m,d:1}));
  let html=NEWS_DOW.map(d=>'<span class="news-cal-wd">'+d+'</span>').join('');
  for(let i=0;i<42;i++){
    const cur=newsAddDays(start,i),k=newsDayKeyOf(cur);
    html+='<button class="news-cal-day'+(cur.m!==cm.m?' out':'')+
      (newsSameDay(cur,today)?' today':'')+
      (newsSameDay(cur,N.day)?' sel':'')+'" data-news-cal-day="'+k+
      '" aria-label="'+cur.d+' de '+NEWS_MONTHS[cur.m-1]+'">'+cur.d+
      newsDayDots(byDay[k])+'</button>';
  }
  grid.innerHTML=html;
  grid.querySelectorAll('[data-news-cal-day]').forEach(b=>b.onclick=()=>{
    newsCloseCal();newsSelectDay(newsParseKey(b.dataset.newsCalDay),true);});
}
function newsOpenCal(){
  const N=newsState(),cal=$('newsCal');
  N.calMonth={y:N.day.y,m:N.day.m};N.calOpen=true;
  renderNewsCal();
  if(cal){cal.hidden=false;cal.classList.add('open');}
  const close=$('newsCalClose');if(close)close.focus();
}
function newsCloseCal(){
  const N=newsState(),cal=$('newsCal');
  N.calOpen=false;
  if(cal){cal.hidden=true;cal.classList.remove('open');}
  const btn=$('newsCalBtn');if(btn&&document.activeElement&&
    cal&&cal.contains(document.activeElement))btn.focus();
}
function newsPassFilters(ev){
  const N=newsState();
  if(N.scope!=='todos'&&ev.scope!==N.scope)return false;
  if(N.impact!=='todos'){
    if(N.impact==='alto-medio'){
      if(ev.impact!=='alto'&&ev.impact!=='medio')return false;
    }else if(ev.impact!==N.impact)return false;
  }
  return true;
}
function newsDaySummary(evs,now){
  const high=evs.filter(e=>e.impact==='alto');
  const next=evs.find(e=>e.ts>now);
  let biggest=null;
  evs.forEach(e=>{
    const imp=NoticiasCore.impactObserved(e,newsState().market.ibov,now);
    const w=(imp.windows||[]).find(x=>x.id==='m60'&&x.state==='ok');
    if(w&&(!biggest||Math.abs(w.pct)>Math.abs(biggest.pct)))
      biggest={ev:e,pct:w.pct};});
  const parts=[evs.length+(evs.length===1?' evento':' eventos')+
    (high.length?' · '+high.length+' de alto impacto':'')];
  if(next)parts.push('próximo às <b>'+(next.allDay?'dia todo':newsTime(next.ts))+
    '</b> ('+NoticiasCore.countdown(next.ts,now)+'): '+escHtml(next.title));
  if(biggest)parts.push('maior movimento em +60 min: <b>'+
    escHtml(biggest.ev.title)+'</b> <span class="'+newsPctCls(biggest.pct)+
    '">'+newsFmtPct(biggest.pct)+'</span> no Ibov');
  return parts.join(' · ');
}
function renderNoticias(){
  const N=newsState(),list=$('newsList'),meta=$('newsMeta'),sum=$('newsSummary');
  if(!list)return;
  const now=Math.floor(Date.now()/1000);
  document.querySelectorAll('[data-news-view]').forEach(b=>{
    b.classList.toggle('on',b.dataset.newsView===N.view);
    b.setAttribute('aria-selected',String(b.dataset.newsView===N.view));});
  document.querySelectorAll('[data-news-scope]').forEach(b=>{
    b.classList.toggle('on',b.dataset.newsScope===N.scope);
    b.setAttribute('aria-selected',String(b.dataset.newsScope===N.scope));});
  const impSel=$('newsImpact');if(impSel)impSel.value=N.impact;
  const al=$('newsAlertBtn');
  if(al){al.classList.toggle('on',N.alerts.on);
    al.textContent=N.alerts.on?'🔔 Alertas ligados':'🔕 Alertas';}
  const so=$('newsSoundBtn');
  if(so){so.classList.toggle('on',N.alerts.sound);
    so.textContent=N.alerts.sound?'🔊 Som ligado':'🔇 Som';}
  const qIn=$('newsSearch');
  if(qIn&&document.activeElement!==qIn&&qIn.value!==N.q)qIn.value=N.q;
  if(typeof syncCtlIndicators==='function')syncCtlIndicators();
  renderNewsStrip();
  if(N.calOpen)renderNewsCal();
  if(meta){
    /* "atualizado" é a data DO DADO (snapshot generatedAt ou última
       busca que trouxe dado novo), nunca a hora da tentativa */
    const dataMs=N.dataAt||(N.generatedAt?Date.parse(N.generatedAt):0)||N.lastAt;
    const upd=dataMs?new Date(dataMs).toLocaleString('pt-BR',
      {timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',
       hour:'2-digit',minute:'2-digit'}):'—';
    meta.textContent=(N.loading?'Atualizando agenda… ':'')+
      N.events.length+' eventos reais na base · dado de '+upd+
      (N.coverage?' · cobertura '+N.coverage.from+' a '+N.coverage.to:'')+
      (N.bcbPartial?' · '+N.bcbPartial:'')+
      (N.error?' · última atualização falhou: '+N.error+
        ' (mostrando o dado anterior, sem fingir que é novo)':'');
  }
  const q=NoticiasCore.slug(N.q||''),searching=!!q;
  let range=null;
  if(!searching&&N.view==='dia'){
    const k=newsDayKeyOf(N.day);
    range=ev=>NoticiasCore.dayKey(ev.ts)===k;
  }else if(!searching&&N.view==='semana'){
    const monday=newsAddDays(N.day,-((newsDowOf(N.day)+6)%7));
    const from=newsDayKeyOf(monday),to=newsDayKeyOf(newsAddDays(monday,6));
    range=ev=>{const k=NoticiasCore.dayKey(ev.ts);return k>=from&&k<=to;};
  }
  const rows=N.events.filter(ev=>newsPassFilters(ev)&&
    (searching
      ?NoticiasCore.slug(ev.title+' '+ev.country+' '+ev.countryLabel).includes(q)
      :(!range||range(ev))))
    .sort((a,b)=>a.ts-b.ts);
  const grouped=searching||N.view!=='dia';
  if(sum){
    let head;
    if(searching)
      head='<h3 class="news-day-head">Busca: “'+escHtml(N.q.trim())+'”</h3>'+
        '<p class="news-day-note">'+rows.length+
        ' resultado(s) em toda a agenda</p>';
    else if(N.view==='semana'){
      const monday=newsAddDays(N.day,-((newsDowOf(N.day)+6)%7));
      head='<h3 class="news-day-head">Semana de '+monday.d+' de '+
        NEWS_MONTHS[monday.m-1]+'</h3>'+
        (rows.length?'<p class="news-day-note">'+newsDaySummary(rows,now)+'</p>':'');
    }else if(N.view==='todos')
      head='<h3 class="news-day-head">Agenda completa</h3>'+
        (rows.length?'<p class="news-day-note">'+rows.length+
          ' eventos com os filtros atuais</p>':'');
    else{
      const label=new Date(NoticiasCore.epochSp(N.day.y,N.day.m,N.day.d,12,0)*1000)
        .toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo',
          weekday:'long',day:'numeric',month:'long'});
      head='<h3 class="news-day-head">'+
        (newsSameDay(N.day,newsTodaySp())?'Hoje · ':'')+escHtml(label)+'</h3>'+
        (rows.length?'<p class="news-day-note">'+newsDaySummary(rows,now)+'</p>':'');
    }
    sum.innerHTML=head;
  }
  if(!rows.length){
    let msg;
    if(N.loading&&!N.events.length)
      msg='Carregando calendário econômico real…';
    else if(!N.events.length)
      msg='Nenhum evento carregado ainda. '+(N.error
        ?'A fonte falhou ('+escHtml(N.error)+').'
        :'Toque em atualizar para buscar a agenda.')+
        '<br><button class="pbtn" id="newsRetry" style="margin-top:8px;min-height:44px">Tentar novamente</button>';
    else if(searching)
      msg='Nenhum evento com “'+escHtml(N.q.trim())+
        '” neste escopo/impacto. Apague a busca ou troque o filtro.';
    else if(N.view==='dia')
      msg='Nenhum evento neste dia com os filtros atuais. '+
        'Os pontinhos na faixa de dias mostram onde há agenda.';
    else
      msg='Nenhum evento neste filtro ('+N.events.length+
        ' na base). Troque período, escopo ou impacto.';
    list.innerHTML='<div class="radar-empty">'+msg+'</div>';
    const rt=$('newsRetry');if(rt)rt.onclick=()=>refreshNoticias(true);
    return;
  }
  const capped=rows.slice(0,300);
  let html='<div class="news-timeline">',lastDay='';
  capped.forEach(ev=>{
    if(grouped){
      const k=NoticiasCore.dayKey(ev.ts);
      if(k!==lastDay){lastDay=k;
        html+='<div class="news-group-label">'+escHtml(new Date(ev.ts*1000)
          .toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo',
            weekday:'long',day:'numeric',month:'long'}))+'</div>';}
    }
    html+=newsEventHtml(ev,now);
  });
  html+='</div>';
  if(rows.length>capped.length)
    html+='<div class="radar-empty">Mostrando os primeiros '+capped.length+
      ' de '+rows.length+' eventos — refine a busca ou o impacto.</div>';
  list.innerHTML=html;
  list.querySelectorAll('[data-news-id]').forEach(b=>b.onclick=()=>{
    const id=b.dataset.newsId;
    N.openIds[id]=!N.openIds[id];
    if(!N.openIds[id])delete N.openIds[id];
    renderNoticias();});
}
function newsSaveCache(){
  const N=newsState();
  try{localStorage.setItem(NEWS_CACHE_KEY,JSON.stringify({
    at:Date.now(),dataAt:N.dataAt||0,events:N.events,market:N.market,
    coverage:N.coverage,generatedAt:N.generatedAt}));}catch(e){}
}
function newsLoadCache(){
  const N=newsState();
  try{
    const o=JSON.parse(localStorage.getItem(NEWS_CACHE_KEY)||'null');
    if(o&&Array.isArray(o.events)&&o.events.length){
      N.events=o.events;N.market=o.market||N.market;
      N.coverage=o.coverage;N.generatedAt=o.generatedAt;N.lastAt=o.at||0;
      N.dataAt=o.dataAt||(o.generatedAt?Date.parse(o.generatedAt):0)||0;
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
/* Worker próprio primeiro; só se ele falhar corre os proxies
   públicos (mesma cascata do gráfico, sem martelar todos à toa) */
async function newsFetchViaProxy(innerUrl){
  const routes=liveProxyUrls(innerUrl,LIVE_WORKER_URL);
  const worker=routes.find(route=>route.name==='worker');
  const tryRoute=async route=>{
    const json=await newsFetchJson(route.url,18000);
    const out=unwrapYahooJson(json);
    if(out==null)throw new Error(route.name+' sem dados');
    return out;
  };
  if(worker){
    try{return await tryRoute(worker);}
    catch(e){/* cai para os públicos abaixo */}
  }
  const rest=routes.filter(route=>route.name!=='worker');
  return await Promise.any(rest.map(tryRoute));
}
async function refreshNoticias(force){
  const N=newsState();
  if(N.loading)return;
  N.loading=true;renderNoticias();
  const errors=[];let gotData=false;
  const nowD=new Date(),fmt=d=>d.toISOString().slice(0,10);
  const from=fmt(new Date(nowD-14*86400000)),to=fmt(new Date(nowD.getTime()+21*86400000));
  const jobs=[];
  /* mundo: feed semanal via proxy (sem CORS direto) */
  jobs.push((async()=>{
    const raw=await newsFetchViaProxy('https://nfs.faireconomy.media/ff_calendar_thisweek.json');
    N.events=NoticiasCore.mergeEvents(N.events,
      NoticiasCore.parseForexFactory(raw),'ff:');
    N.calAt=Date.now();gotData=true;
  })().catch(e=>errors.push('mundo: '+friendlyError(e))));
  /* Brasil IBGE: API oficial com CORS */
  jobs.push((async()=>{
    const data=await newsFetchJson('https://servicodados.ibge.gov.br/api/v3/calendario/?qtd=200&de='+from+'&ate='+to);
    N.events=NoticiasCore.mergeEvents(N.events,NoticiasCore.parseIbge(data),'ibge:');
    gotData=true;
  })().catch(e=>errors.push('IBGE: '+friendlyError(e))));
  /* Brasil BCB: ICS oficial com CORS; pesado, no máx. a cada 6h */
  if(force||Date.now()-N.bcbAt>6*3600000){
    jobs.push((async()=>{
      /* cada lista do BCB é independente: uma falhar não derruba as
         outras nem apaga os eventos BCB que já estavam na base */
      const settled=await Promise.allSettled(NoticiasCore.BCB_LISTS.map(
        async([lista,impact])=>{
          const txt=await newsFetchText('https://www.bcb.gov.br/api/exportarics/sitebcb/agendaics?lista='+encodeURIComponent(lista),20000);
          return NoticiasCore.parseBcbIcs(txt,lista,impact)
            .filter(e=>e.ts>=Date.now()/1000-14*86400&&e.ts<=Date.now()/1000+21*86400);
        }));
      const ok=settled.filter(x=>x.status==='fulfilled');
      const failed=settled.length-ok.length;
      if(ok.length){
        N.events=NoticiasCore.mergeEvents(N.events,
          ok.flatMap(x=>x.value),'bcb:');
        gotData=true;
      }
      N.bcbPartial=failed
        ?'BCB parcial: '+ok.length+'/'+settled.length+
          ' listas responderam (agenda do BCB pode estar incompleta)'
        :'';
      if(failed===settled.length)
        errors.push('BCB: '+friendlyError(
          settled[0]&&settled[0].reason));
      else N.bcbAt=Date.now(); /* parcial: não martela de novo já */
    })().catch(e=>errors.push('BCB: '+friendlyError(e))));
  }
  /* mercado: Ibovespa + dólar 15m via proxy */
  jobs.push((async()=>{
    const [ibov,usd]=await Promise.all([
      newsFetchViaProxy('https://query1.finance.yahoo.com/v8/finance/chart/%5EBVSP?interval=15m&range=1mo&includePrePost=false'),
      newsFetchViaProxy('https://query1.finance.yahoo.com/v8/finance/chart/BRL%3DX?interval=15m&range=1mo&includePrePost=false')]);
    const a=parseYahooChart(ibov),b=parseYahooChart(usd);
    if(a&&a.bars.length){N.market.ibov=a.bars;gotData=true;}
    if(b&&b.bars.length){N.market.usd=b.bars;gotData=true;}
    N.marketAt=Date.now();
  })().catch(e=>errors.push('mercado: '+friendlyError(e))));
  await Promise.all(jobs);
  N.loading=false;N.lastAt=Date.now();
  if(gotData)N.dataAt=Date.now();
  else N.refreshFailedAt=Date.now();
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
    N.dataAt=snap.generatedAt?Date.parse(snap.generatedAt)||0:0;
    newsSaveCache();
  }catch(e){N.error='snapshot local indisponível: '+friendlyError(e);}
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
  /* toast global do terminal: alerta aparece mesmo fora do módulo
     Notícias (o #newsToast interno fica escondido com o bloco) */
  if(typeof showToast==='function'){showToast(msg);return;}
  const t=$('newsToast');if(!t)return;
  t.textContent=msg;t.hidden=false;
  clearTimeout(newsToast._t);
  newsToast._t=setTimeout(()=>{t.hidden=true;},9000);
}
/* Fonte única da verdade da tela cheia: estado, classe e rótulo
   sempre juntos (sair via +Adicionar e voltar não dessincroniza). */
function syncNewsFull(on){
  const N=newsState();
  N.full=!!on;
  document.body.classList.toggle('news-full',N.full);
  const full=$('newsFull');
  if(full){full.textContent=N.full?'⛶':'⛶';
    full.title=N.full?'Voltar ao gráfico':'Expandir o módulo';
    full.setAttribute('aria-label',full.title);
    full.setAttribute('aria-pressed',String(N.full));}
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
  document.querySelectorAll('[data-news-view]').forEach(b=>b.onclick=()=>{
    N.view=b.dataset.newsView;newsSaveFilters();renderNoticias();});
  document.querySelectorAll('[data-news-scope]').forEach(b=>b.onclick=()=>{
    N.scope=b.dataset.newsScope;newsSaveFilters();renderNoticias();});
  const imp=$('newsImpact');
  if(imp)imp.onchange=e=>{N.impact=e.target.value;newsSaveFilters();renderNoticias();};
  const q=$('newsSearch');
  if(q){q.value=N.q;
    q.addEventListener('input',e=>{N.q=e.target.value;newsSaveFilters();renderNoticias();});}
  const rf=$('newsRefresh');
  if(rf)rf.onclick=()=>refreshNoticias(true);
  const full=$('newsFull');
  if(full)full.onclick=()=>{syncNewsFull(!N.full);resize();};
  /* datepicker */
  const prev=$('newsPrevWeek');
  if(prev)prev.onclick=()=>newsSelectDay(newsAddDays(N.day,-7),true);
  const next=$('newsNextWeek');
  if(next)next.onclick=()=>newsSelectDay(newsAddDays(N.day,7),true);
  const todayBtn=$('newsTodayBtn');
  if(todayBtn)todayBtn.onclick=()=>newsSelectDay(newsTodaySp(),true);
  const calBtn=$('newsCalBtn');
  if(calBtn)calBtn.onclick=newsOpenCal;
  const calBack=$('newsCalBack');
  if(calBack)calBack.onclick=newsCloseCal;
  const calClose=$('newsCalClose');
  if(calClose)calClose.onclick=newsCloseCal;
  const calToday=$('newsCalToday');
  if(calToday)calToday.onclick=()=>{newsCloseCal();
    newsSelectDay(newsTodaySp(),true);};
  const calPrev=$('newsCalPrev');
  if(calPrev)calPrev.onclick=()=>{
    let m=N.calMonth.m-1,y=N.calMonth.y;
    if(m<1){m=12;y--;}N.calMonth={y,m};renderNewsCal();};
  const calNext=$('newsCalNext');
  if(calNext)calNext.onclick=()=>{
    let m=N.calMonth.m+1,y=N.calMonth.y;
    if(m>12){m=1;y++;}N.calMonth={y,m};renderNewsCal();};
  if(!bindNoticiasModule._escBound){
    bindNoticiasModule._escBound=true;
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&newsState().calOpen)newsCloseCal();});
  }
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
  syncNewsFull(N.full);
  if(newsTimer)clearInterval(newsTimer);
  newsTimer=setInterval(()=>{
    /* alerta de alto impacto vale fora do módulo também */
    newsCheckAlerts();
    if(state.rpModule!=='noticias')return;
    if(document.activeElement!==$('newsSearch'))renderNoticias();
    if(Date.now()-N.lastAt>15*60000&&!document.hidden)refreshNoticias(false);
  },60000);
}
