'use strict';
const TFS=[['15m','15m'],['30m','30m'],['60m','60m'],['1d','1D'],['1wk','1S']];
const ICONS={
cursor:'<path d="M6 3l13 9-7.5 1.2L8.5 21z"/><path d="M11.5 13.2L18 20"/>',
hand:'<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5v-1a1.5 1.5 0 0 1 3 0V11m0-6.5a1.5 1.5 0 0 1 3 0V12m0-4.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1.2a7 7 0 0 1-5.6-2.8L4 14.6a1.6 1.6 0 0 1 2.5-1.9L8 14.5"/>',
trend:'<circle cx="5" cy="19" r="2.2"/><circle cx="19" cy="5" r="2.2"/><path d="M6.8 17.2L17.2 6.8"/>',
hline:'<path d="M3 12h18"/><circle cx="12" cy="12" r="2.2"/>',
rect:'<rect x="4" y="6" width="16" height="12" rx="1"/>',
fib:'<path d="M4 4h16M4 8.5h16M4 12h16M4 15.5h16M4 20h16"/><path d="M7 4v16" stroke-dasharray="2.5 2.5"/>',
erase:'<path d="M7 20h13"/><path d="M5.5 15.5L15 6l4.5 4.5-6 6H9z"/><path d="M9 20l-3.5-4.5"/>',
clear:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
chev:'<path d="M9 5l7 7-7 7"/>',
ind:'<path d="M4 20V10M10 20V4M16 20v-8M21 20H3"/><path d="M4 13l6-6 5 4 5-6" stroke-dasharray="2.5 2"/>',
undo:'<path d="M8 5L4 9l4 4"/><path d="M4 9h9a7 7 0 0 1 0 14h-3"/>',
list:'<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.3"/><circle cx="4.5" cy="12" r="1.3"/><circle cx="4.5" cy="18" r="1.3"/>',
eye:'<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
eyeOff:'<path d="M4 4l16 16"/><path d="M9.9 6.2A9.4 9.4 0 0 1 12 6c6 0 9.5 6 9.5 6a17.6 17.6 0 0 1-3.2 3.7M6 8.2A16.9 16.9 0 0 0 2.5 12S6 18 12 18c1.2 0 2.3-.2 3.3-.6"/>',
gear:'<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
bell:'<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15z"/><path d="M10 21a2.2 2.2 0 0 0 4 0"/>',
max:'<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
measure:'<path d="M4 20L20 4"/><path d="M7 17l2 2M10 14l2 2M13 11l2 2M16 8l2 2"/><circle cx="4" cy="20" r="1.6"/><circle cx="20" cy="4" r="1.6"/>',
text:'<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
plus:'<path d="M12 5v14M5 12h14"/>',
refresh:'<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 3v5h-5"/>',
camera:'<rect x="3" y="7" width="18" height="13" rx="2"/><circle cx="12" cy="13" r="3.5"/><path d="M8 7l1.5-2.5h5L16 7"/>',
ray:'<circle cx="5" cy="19" r="2"/><path d="M6.5 17.5L20 4M14 4h6v6"/>',
vline:'<path d="M12 3v18"/><circle cx="12" cy="12" r="2.2"/>',
channel:'<path d="M4 18L16 6M8 20L20 8"/><path d="M4 18h4M16 6h4" stroke-dasharray="2.5 2.5"/>',
ellipse:'<ellipse cx="12" cy="12" rx="9" ry="6"/>',
arrow:'<path d="M5 19L19 5M10 5h9v9"/>',
magnet:'<path d="M6 4v8a6 6 0 0 0 12 0V4M6 4h4v5H6zM14 4h4v5h-4z"/>',
lock:'<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
play:'<path d="M7 5l12 7-12 7z"/>',
pause:'<path d="M7 5v14M17 5v14"/>',
step:'<path d="M6 5l8 7-8 7zM17 5v14"/>',
candle:'<path d="M7 3v3M7 15v6"/><rect x="4.5" y="6" width="5" height="9" rx="1"/><path d="M17 3v2M17 12v9"/><rect x="14.5" y="5" width="5" height="7" rx="1"/>',
extended:'<path d="M3 20L21 4M3 20l4-1M3 20l1-4M21 4l-4 1M21 4l-1 4"/>',
angle:'<path d="M4 20h16M4 20L18 6"/><path d="M10 20a6 6 0 0 0-1.8-4.2"/>',
cross:'<path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="2.4"/>',
brush:'<path d="M4 20c5 0 4-4 7-7l6-6 3 3-6 6c-3 3-5 4-10 4z"/><path d="M14 7l3 3"/>',
highlight:'<path d="M5 19h14" stroke-width="3"/><path d="M7 15L16 5l3 3-7 8H8z"/>',
arrowUp:'<path d="M12 20V6M6 11l6-6 6 6"/>',
arrowDown:'<path d="M12 4v14M6 13l6 6 6-6"/>',
path:'<circle cx="5" cy="19" r="1.8"/><circle cx="11" cy="9" r="1.8"/><circle cx="17" cy="14" r="1.8"/><path d="M6.5 17.5L9.5 10.5M12.8 10l2.4 2.5"/>',
curve:'<path d="M4 19C8 6 16 6 20 15"/><circle cx="4" cy="19" r="1.7"/><circle cx="12" cy="7" r="1.7"/><circle cx="20" cy="15" r="1.7"/>',
triangle:'<path d="M12 5l8 14H4z"/>',
patterns:'<path d="M3 17l4-6 4 4 4-8 3 5 3-3"/><path d="M3 20h18" stroke-dasharray="3 3"/>',
liquidity:'<path d="M12 3.5c2.8 3.6 5.5 7.1 5.5 10.3a5.5 5.5 0 1 1-11 0C6.5 10.6 9.2 7.1 12 3.5z"/>',
structure:'<path d="M3 18l5-7 4 4 6-9"/><path d="M3 9h18" stroke-dasharray="3 3"/><path d="M18 6l3-1-1 3"/>',
patHs:'<path d="M3 16l3-6 3 5 3-9 3 9 3-5 3 6"/><path d="M3 19h18" stroke-dasharray="3 3"/>',
patIhs:'<path d="M3 8l3 6 3-5 3 9 3-9 3 5 3-6"/><path d="M3 5h18" stroke-dasharray="3 3"/>',
patDoubleTop:'<path d="M3 18l4-11 4 8 4-8 6 11"/><path d="M3 15h18" stroke-dasharray="3 3"/>',
patDoubleBottom:'<path d="M3 6l4 11 4-8 4 8 6-11"/><path d="M3 9h18" stroke-dasharray="3 3"/>',
patTriAsc:'<path d="M4 7h16M4 19L20 7M4 19V7"/>',
patTriDesc:'<path d="M4 17h16M4 5l16 12M4 5v12"/>',
patTriSym:'<path d="M4 5l16 7L4 19z"/>',
patWedgeUp:'<path d="M4 19L20 6M4 12l16-2"/>',
patWedgeDown:'<path d="M4 5l16 13M4 12l16 2"/>',
patFlag:'<path d="M6 21V4M6 5l12 3-3 4H6"/>',
patPennant:'<path d="M6 21V4M6 5l13 4-13 4"/>',
patCup:'<path d="M4 7c0 8 4 12 8 12s8-4 8-12M20 10c3 0 3 5 0 5"/>',
fibExt:'<path d="M4 20h16M4 15h16M4 10h16M4 5h16"/><path d="M7 20L17 5"/>',
fibFan:'<path d="M5 20L20 5M5 20h15M5 20l13-7M5 20l8-15"/>',
fibArcs:'<path d="M5 20a15 15 0 0 1 15-15M5 20a10 10 0 0 1 10-10M5 20a5 5 0 0 1 5-5"/>',
fibCircles:'<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="10"/>',
fibTime:'<path d="M4 4v16M8 4v16M11 4v16M15 4v16M21 4v16"/>',
fibChannel:'<path d="M4 18L16 6M7 20L19 8M10 22l9-9" transform="translate(0,-2)"/>'};
/*DRAW-TOOLS-START*/
const TOOL_DEFS={
 cursor:{label:'Cursor (mover desenhos)',icon:'cursor',points:0},
 hand:{label:'Mãozinha (arrastar gráfico)',icon:'hand',points:0},
 trend:{label:'Linha de tendência',icon:'trend',points:2,hint:'Clique em 2 pontos da tendência'},
 ray:{label:'Raio (semi-reta)',icon:'ray',points:2,hint:'Clique na origem e na direção do raio'},
 extended:{label:'Linha estendida',icon:'extended',points:2,hint:'Clique em 2 pontos; a linha cruza todo o gráfico'},
 hline:{label:'Linha horizontal',icon:'hline',points:1,hint:'Clique no preço da linha horizontal'},
 vline:{label:'Linha vertical',icon:'vline',points:1,hint:'Clique no candle da linha vertical'},
 cross:{label:'Cruz',icon:'cross',points:1,hint:'Clique no centro da cruz'},
 channel:{label:'Canal paralelo',icon:'channel',points:3,hint:'Canal: clique em 3 pontos (base e largura)'},
 angle:{label:'Ângulo',icon:'angle',points:2,hint:'Clique em 2 pontos para medir o ângulo visual'},
 fib:{label:'Fibonacci — Retração',icon:'fib',points:2,fib:true,hint:'Retração: clique no início e no fim do movimento'},
 fib_ext:{label:'Fibonacci — Extensão',icon:'fibExt',points:2,fib:true,hint:'Extensão: clique no início e no fim do movimento'},
 fib_expansion:{label:'Fibonacci — Expansão (3 pontos)',icon:'fibExt',points:3,fib:true,hint:'Expansão: clique A, B e a origem C da projeção'},
 fib_trend:{label:'Fibonacci — Retração baseada em tendência',icon:'fib',points:3,fib:true,hint:'Clique início/fim da tendência e a âncora da retração'},
 fib_fan:{label:'Fibonacci — Leque (fan)',icon:'fibFan',points:2,fib:true,hint:'Leque: clique na origem e no extremo'},
 fib_arcs:{label:'Fibonacci — Arcos',icon:'fibArcs',points:2,fib:true,hint:'Arcos: clique no centro e no raio máximo'},
 fib_circles:{label:'Fibonacci — Círculos',icon:'fibCircles',points:2,fib:true,hint:'Círculos: clique no centro e no raio máximo'},
 fib_time:{label:'Fibonacci — Zonas de tempo',icon:'fibTime',points:2,fib:true,hint:'Zonas de tempo: clique em 2 candles de referência'},
 fib_channel:{label:'Fibonacci — Canal',icon:'fibChannel',points:3,fib:true,hint:'Canal Fibonacci: clique em 3 pontos'},
 pat_hs:{label:'Padrão — Ombro-cabeça-ombro',icon:'patHs',points:5,pattern:true,hint:'OCO: ombro esquerdo, cabeça, ombro direito e 2 pontos do pescoço'},
 pat_ihs:{label:'Padrão — Ombro-cabeça-ombro invertido',icon:'patIhs',points:5,pattern:true,hint:'OCO invertido: ombro esquerdo, cabeça, ombro direito e 2 pontos do pescoço'},
 pat_double_top:{label:'Padrão — Topo duplo',icon:'patDoubleTop',points:4,pattern:true,hint:'Topo duplo: vale, topo 1, vale central e topo 2'},
 pat_double_bottom:{label:'Padrão — Fundo duplo',icon:'patDoubleBottom',points:4,pattern:true,hint:'Fundo duplo: pico, fundo 1, pico central e fundo 2'},
 pat_tri_asc:{label:'Padrão — Triângulo ascendente',icon:'patTriAsc',points:4,pattern:true,hint:'Triângulo ascendente: fundo 1, resistência, fundo 2 e fim da resistência'},
 pat_tri_desc:{label:'Padrão — Triângulo descendente',icon:'patTriDesc',points:4,pattern:true,hint:'Triângulo descendente: topo 1, suporte, topo 2 e fim do suporte'},
 pat_tri_sym:{label:'Padrão — Triângulo simétrico',icon:'patTriSym',points:4,pattern:true,hint:'Triângulo simétrico: topo 1, fundo 1, topo 2 e fundo 2'},
 pat_wedge_up:{label:'Padrão — Cunha de alta',icon:'patWedgeUp',points:4,pattern:true,hint:'Cunha de alta: fundo 1, topo 1, fundo 2 e topo 2'},
 pat_wedge_down:{label:'Padrão — Cunha de baixa',icon:'patWedgeDown',points:4,pattern:true,hint:'Cunha de baixa: topo 1, fundo 1, topo 2 e fundo 2'},
 pat_flag:{label:'Padrão — Bandeira',icon:'patFlag',points:4,pattern:true,hint:'Bandeira: início/fim do mastro e 2 pontos da bandeira'},
 pat_pennant:{label:'Padrão — Flâmula',icon:'patPennant',points:4,pattern:true,hint:'Flâmula: início/fim do mastro e 2 pontos da flâmula'},
 pat_rect:{label:'Padrão — Retângulo de consolidação',icon:'rect',points:2,pattern:true,hint:'Consolidação: clique em 2 cantos opostos'},
 pat_channel:{label:'Padrão — Canal',icon:'channel',points:3,pattern:true,hint:'Canal: clique em 3 pontos'},
 pat_cup:{label:'Padrão — Xícara com alça',icon:'patCup',points:5,pattern:true,hint:'Xícara: borda esquerda, fundo, borda direita, fundo da alça e fim da alça'},
 pat_cup_inv:{label:'Padrão — Xícara com alça invertida',icon:'patCup',points:5,pattern:true,hint:'Xícara invertida: borda esquerda, topo, borda direita, topo da alça e fim da alça'},
 rect:{label:'Retângulo',icon:'rect',points:2,hint:'Clique em 2 cantos opostos'},
 ellipse:{label:'Elipse / círculo',icon:'ellipse',points:2,hint:'Clique em 2 cantos da elipse'},
 triangle:{label:'Triângulo',icon:'triangle',points:3,hint:'Clique nos 3 vértices'},
 path:{label:'Caminho (path)',icon:'path',points:'path',hint:'Clique nos pontos; Enter ou duplo clique termina'},
 curve:{label:'Curva',icon:'curve',points:3,hint:'Curva: início, controle e fim'},
 brush:{label:'Pincel / lápis livre',icon:'brush',points:'free',hint:'Pressione e arraste para desenhar livre'},
 highlighter:{label:'Marcador / destaque',icon:'highlight',points:'free',hint:'Pressione e arraste para destacar'},
 measure:{label:'Medida / régua',icon:'measure',points:2,hint:'Clique em 2 pontos para medir'},
 text:{label:'Texto / rótulo',icon:'text',points:1,hint:'Clique onde o texto vai ficar'},
 arrow:{label:'Seta',icon:'arrow',points:2,hint:'Clique na origem e na ponta da seta'},
 arrow_up:{label:'Seta para cima',icon:'arrowUp',points:1,hint:'Clique onde marcar a seta para cima'},
 arrow_down:{label:'Seta para baixo',icon:'arrowDown',points:1,hint:'Clique onde marcar a seta para baixo'},
 erase:{label:'Apagar desenho',icon:'erase',points:0}
};
const TOOL_CATS=[
 ['cursorCat','Cursor e mão',['cursor','hand']],
 ['lines','Linhas e canais',['trend','ray','extended','hline','vline','cross','channel','angle']],
 ['fib','Fibonacci',['fib','fib_ext','fib_expansion','fib_trend','fib_fan','fib_arcs','fib_circles','fib_time','fib_channel']],
 ['patterns','Padrões',['pat_hs','pat_ihs','pat_double_top','pat_double_bottom','pat_tri_asc','pat_tri_desc','pat_tri_sym','pat_wedge_up','pat_wedge_down','pat_flag','pat_pennant','pat_rect','pat_channel','pat_cup','pat_cup_inv']],
 ['shapes','Formas e pincel',['rect','ellipse','triangle','path','curve','brush','highlighter']],
 ['annotate','Anotações e medida',['measure','text','arrow','arrow_up','arrow_down']]
];
const icon=id=>'<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+(ICONS[id]||ICONS.cursor)+'</svg>';
const DRAW_LABEL=Object.fromEntries(Object.entries(TOOL_DEFS).map(([id,d])=>[id,d.label]));
const toolDef=id=>TOOL_DEFS[id]||{label:id,icon:'cursor',points:2};
const toolCatOf=id=>(TOOL_CATS.find(c=>c[2].includes(id))||[])[0];
/*DRAW-TOOLS-END*/
const state={ticker:'PETR4',tf:'60m',index:null,data:null,bars:[],view:{end:0,count:120},
  cross:-1,tool:'cursor',indInstances:[],configUid:null,stratInstances:[],stratConfigUid:null,stratResults:{},stratLog:[],stratSeen:{},panelPos:null,drawings:[],pending:null,
  cache:{},generatedAt:null,patternScan:null,patternManual:false,patternSel:-1,patternDismissed:{},panel:null,selDraw:-1,selEl:null,undoStack:[],confirmClear:false,
  recents:['PETR4','VALE3','ITUB4','WEGE3'],listName:'Mais líquidos',qty:100,rpTab:'posicao',rpModule:'ordens',
  radar:{data:null,loading:false,error:'',tab:'radar',q:'',liq:500000,maxPrice:20,mov:{rows:null,at:0,loading:false,error:'',sort:'altas',minFin:5000000,anomalies:0,total:0}},
  hideDrawings:false,showGrid:true,showWatermark:true,candleStyle:'solid',quoteLoading:{},
  chartType:'candles',logScale:false,invertScale:false,showCrosshair:true,showLastPrice:true,
  magnet:false,lockDrawings:false,compare:null,toolLast:{},freehand:null,replay:{on:false,idx:0,playing:false,timer:null},
  priceScale:{zoom:1,center:null},crossY:-1,liveCache:{},live:{mode:'snapshot',source:'snapshot',updatedAt:null,nextAt:null,intervalSec:60,inFlight:false,key:'',proxy:'',error:'',fallback:'',sourceSymbol:'',notice:''},legendPos:null,panelSize:null,patternLabelOffset:{x:0,y:0},patternLabelOffsets:{},volumeHover:null,
  subArea:{expanded:false,maxUid:null,scroll:0,loaded:false},
  liquidity:{on:false,density:'enxuta'},
  structure:{on:false,sensitivity:'interna'}};
const $=id=>document.getElementById(id);
const cv=$('chart'),ctx=cv.getContext('2d');
let W=0,H=0,geom=null;
/* ---------- persistência segura + toast (lote 2) ---------- */
let toastTimer=null;const saveWarnAt={};
function showToast(msg,ms){
  let t=document.getElementById('appToast');
  if(!t){t=document.createElement('div');t.id='appToast';t.setAttribute('role','status');
    document.body.appendChild(t);}
  t.textContent=msg;t.hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{t.hidden=true;},ms||6000);
  t.onclick=()=>{t.hidden=true;};
}
function safeSet(key,value,label){
  try{localStorage.setItem(key,typeof value==='string'?value:JSON.stringify(value));return true;}
  catch(e){
    const now=Date.now();
    if(!saveWarnAt[key]||now-saveWarnAt[key]>15000){saveWarnAt[key]=now;
      showToast('Não consegui salvar '+(label||'os dados')+' neste aparelho (armazenamento cheio ou bloqueado). Exporte um backup em Ajustes.');}
    return false;}
}
function plausibleTicker(t){
  t=String(t||'').toUpperCase();
  return /^[A-Z0-9]{4}\d{1,2}F?$/.test(t)&&(t.match(/[A-Z]/g)||[]).length>=2;
}
function sanitizeDrawings(arr){
  if(!Array.isArray(arr))return[];
  return arr.filter(d=>d&&TOOL_DEFS[d.type]&&Array.isArray(d.pts)&&d.pts.length&&
    d.pts.every(q=>q&&isFinite(q.t)&&isFinite(q.p)&&q.p>0)).slice(0,300)
    .map(d=>{const o={...d,pts:d.pts.slice(0,400).map(q=>({t:+q.t,p:+q.p,
      ...(isFinite(q.i)?{i:+q.i}:{})}))};
      if(typeof o.text==='string')o.text=o.text.slice(0,200);return o;});
}
/*CANDLE-CLOCK-START*/
/* Contador do relógio do candle (núcleo puro, testável sem DOM).
   Pregão B3 simplificado e declarado: seg–sex, 10h–17h no horário de
   America/Sao_Paulo (Quarta de Cinzas abre 13h); feriados nacionais
   fixos + Carnaval/Sexta-feira Santa/Corpus Christi calculados pela
   Páscoa + 24 e 31/12 sem pregão. Pregões especiais podem variar.
   É a contagem do RELÓGIO do candle: o dado tem delay de ~15 min. */
const CandleClock=(()=>{
  const TZ='America/Sao_Paulo';
  const dtf=new Intl.DateTimeFormat('en-US',{timeZone:TZ,year:'numeric',
    month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',
    second:'2-digit',hourCycle:'h23'});
  function spParts(ms){const o={};dtf.formatToParts(new Date(ms))
    .forEach(x=>{if(x.type!=='literal')o[x.type]=+x.value;});
    return{y:o.year,m:o.month,d:o.day,h:o.hour%24,min:o.minute,s:o.second};}
  function tzOffsetMs(ms){const p=spParts(ms);
    return Date.UTC(p.y,p.m-1,p.d,p.h,p.min,p.s)-Math.floor(ms/1000)*1000;}
  /* epoch ms de um horário de parede em São Paulo */
  function epochSp(y,m,d,h,min){const guess=Date.UTC(y,m-1,d,h||0,min||0);
    return guess-tzOffsetMs(guess-tzOffsetMs(guess));}
  function addDays(date,n){const t=new Date(Date.UTC(date.y,date.m-1,date.d+n));
    return{y:t.getUTCFullYear(),m:t.getUTCMonth()+1,d:t.getUTCDate()};}
  function dow(date){return new Date(Date.UTC(date.y,date.m-1,date.d)).getUTCDay();}
  function easter(y){const a=y%19,b=Math.floor(y/100),c=y%100,
    d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),
    h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,
    l=(32+2*e+2*i-h-k)%7,mm=Math.floor((a+11*h+22*l)/451),
    month=Math.floor((h+l-7*mm+114)/31),day=((h+l-7*mm+114)%31)+1;
    return{y,m:month,d:day};}
  const sameDay=(a,b)=>a.y===b.y&&a.m===b.m&&a.d===b.d;
  function isHoliday(date){
    const fixed=['1-1','4-21','5-1','9-7','10-12','11-2','11-15','11-20',
      '12-24','12-25','12-31'];
    if(fixed.includes(date.m+'-'+date.d))return true;
    const e=easter(date.y);
    return[-48,-47,-2,60].some(n=>sameDay(date,addDays(e,n)));
    /* seg+ter de Carnaval, Sexta-feira Santa, Corpus Christi */}
  function isAshWednesday(date){return sameDay(date,addDays(easter(date.y),-46));}
  function isTradingDay(date){const w=dow(date);
    return w>=1&&w<=5&&!isHoliday(date);}
  function openHour(date){return isAshWednesday(date)?13:10;}
  function openAt(date){return epochSp(date.y,date.m,date.d,openHour(date),0);}
  function closeAt(date){return epochSp(date.y,date.m,date.d,17,0);}
  function nextOpen(today,now){
    if(isTradingDay(today)&&now<openAt(today))return openAt(today);
    for(let n=1;n<=14;n++){const d=addDays(today,n);
      if(isTradingDay(d))return openAt(d);}
    return null;}
  const TF_MIN={'15m':15,'30m':30,'60m':60};
  function info(tf,nowMs){
    const now=nowMs==null?Date.now():nowMs,p=spParts(now),
      today={y:p.y,m:p.m,d:p.d};
    const trading=isTradingDay(today),open=openAt(today),close=closeAt(today);
    const sessionOpen=trading&&now>=open&&now<close;
    const done=(status,target)=>({status,tf,target,
      remainSec:Math.max(0,Math.ceil((target-now)/1000)),sessionOpen});
    if(TF_MIN[tf]){
      if(sessionOpen){const tfMs=TF_MIN[tf]*60000,
          start=open+Math.floor((now-open)/tfMs)*tfMs;
        return Object.assign(done('open',Math.min(start+tfMs,close)),
          {candleStart:start});}
      return done('closed',nextOpen(today,now));}
    if(tf==='1wk'){
      const monday=addDays(today,-((dow(today)+6)%7));
      let last=addDays(monday,4);
      while(!isTradingDay(last)&&dow(last)>1)last=addDays(last,-1);
      const weekClose=closeAt(last),weekOpen=openAt(monday);
      if(now>=weekOpen&&now<weekClose)
        return done(sessionOpen?'open':'week',weekClose);
      return done('closed',nextOpen(today,now));}
    /* 1d */
    if(sessionOpen)return done('open',close);
    return done('closed',nextOpen(today,now));}
  function fmtDur(sec,compact){
    sec=Math.max(0,Math.ceil(sec));
    const d=Math.floor(sec/86400),h=Math.floor(sec%86400/3600),
      m=Math.floor(sec%3600/60),s=sec%60,
      p2=n=>String(n).padStart(2,'0');
    if(d>0)return d+'d '+p2(h)+':'+p2(m)+(compact?'':':'+p2(s));
    if(h>0)return p2(h)+':'+p2(m)+':'+p2(s);
    return p2(m)+':'+p2(s);}
  const TF_LABEL={'15m':'15m','30m':'30m','60m':'60m','1d':'1D','1wk':'1S'};
  function label(inf){
    const dur=fmtDur(inf.remainSec),tag=fmtDur(inf.remainSec,true);
    if(inf.status==='open'){
      const what=inf.tf==='1d'?'o dia':inf.tf==='1wk'?'a semana':
        'o candle '+(TF_LABEL[inf.tf]||inf.tf);
      return{chip:'⏱ '+dur+' p/ fechar '+what,tag};}
    if(inf.status==='week')
      return{chip:'mercado fechado · semana fecha em '+dur,tag};
    return{chip:'mercado fechado · abre em '+dur,tag:'fechado'};}
  return{info,fmtDur,label,isTradingDay,isHoliday,epochSp,spParts};
})();
/*CANDLE-CLOCK-END*/
/*DRAG-CORE-START*/
/* Núcleo puro da manipulação (testável sem DOM): pan contínuo, zoom de
   tempo/preço, layout dos painéis inferiores, reordenação e hit de etiqueta. */
const DragCore={
  clamp:(v,a,b)=>Math.max(a,Math.min(b,v)),
  panEnd:(end,dxPx,step,minEnd,maxEnd)=>DragCore.clamp(end-dxPx/Math.max(step,0.01),minEnd,maxEnd),
  /* Zoom sem candle esticado (v26): teto de espaçamento por candle
     (antes o zoom chegava a 8 candles na tela, >100px/candle no
     desktop, corpo fino boiando e escala de preço esticada), piso
     de espaçamento ao afastar com gesto e preço entre 0,4x e 3,5x. */
  ZOOM_MAX_STEP:24,ZOOM_MIN_STEP:2,PRICE_ZOOM_MIN:0.4,PRICE_ZOOM_MAX:3.5,
  zoomMinCount:(plotW,futureSlots)=>{
    if(!plotW||plotW<80)return 12;
    return Math.max(12,Math.ceil(plotW/DragCore.ZOOM_MAX_STEP-(futureSlots||0)));},
  zoomMaxCount:plotW=>{
    if(!plotW||plotW<80)return 400;
    return Math.max(DragCore.zoomMinCount(plotW,0),
      Math.floor(plotW/DragCore.ZOOM_MIN_STEP));},
  /* gesto de zoom (roda/pinça/eixo tempo): factor<1 aproxima.
     Já além do limite (período Máx, layout antigo), o retorno é
     gradual — nunca salta de uma vez. */
  zoomCount:(count,factor,min,max,plotW,futureSlots)=>{
    let next=count*factor;
    if(plotW){
      if(factor<1)next=Math.max(next,
        Math.min(count,DragCore.zoomMinCount(plotW,futureSlots)));
      else if(factor>1)next=Math.min(next,
        Math.max(count,DragCore.zoomMaxCount(plotW)));
    }
    return DragCore.clamp(next,min||8,max||Infinity);},
  /* roda do mouse/trackpad proporcional ao delta: clique ~12%,
     trackpad fino suave, ctrl+roda = pinça do trackpad */
  wheelFactor:(deltaY,deltaMode,ctrlKey)=>{
    let d=deltaMode===1?deltaY*33:deltaMode===2?deltaY*400:deltaY;
    d=DragCore.clamp(d,-160,160);
    return Math.exp(d*(ctrlKey?0.008:0.0011));},
  /* zoom vertical mantendo o preço-âncora na mesma altura da tela */
  priceZoom:(zoom,center,anchor,factor)=>{
    const z=DragCore.clamp(zoom*factor,
      DragCore.PRICE_ZOOM_MIN,DragCore.PRICE_ZOOM_MAX);
    const ratio=zoom/z; /* faixa nova / faixa antiga */
    return{zoom:z,center:anchor-(anchor-center)*ratio};
  },
  /* Painéis inferiores (RSI/MACD/estocástico/ADX...): altura mínima
     LEGÍVEL sempre. Nada de comprimir proporcionalmente até os níveis
     sumirem (era a causa do "comprimido"): se a soma passar do espaço,
     o total passa do disponível e a área rola por dentro.
     - min: cabeçalho de 28px (minimizado de propósito)
     - expanded: conjunto expandido, cada painel ganha altura de leitura
     - maxUid: um painel maximizado, os outros viram cabeçalho temporário
       (sem apagar a altura salva de cada um) */
  SUB_MIN_H:118,SUB_HEAD_H:28,SUB_EXPANDED_H:176,SUB_MAX_H:560,
  subLayout:(panes,avail,defH,opts)=>{
    opts=opts||{};
    const minH=opts.minH||DragCore.SUB_MIN_H;
    const maxUid=opts.maxUid&&panes.some(pn=>pn.uid===opts.maxUid)?opts.maxUid:null;
    const want=panes.map(pn=>{
      if(maxUid)return pn.uid===maxUid?null:DragCore.SUB_HEAD_H;
      if(pn.min)return DragCore.SUB_HEAD_H;
      let h=DragCore.clamp(pn.h||defH,minH,DragCore.SUB_MAX_H);
      if(opts.expanded)h=Math.max(h,opts.expandedH||DragCore.SUB_EXPANDED_H);
      return h;
    });
    if(maxUid){
      const others=want.reduce((a,b)=>a+(b||0),0);
      const idx=panes.findIndex(pn=>pn.uid===maxUid);
      want[idx]=Math.max(190,Math.round(avail-others));
    }
    let top=0;
    const out=panes.map((pn,i)=>{
      const h=Math.round(want[i]);
      const row={uid:pn.uid,top,h,min:h<=DragCore.SUB_HEAD_H,
        maximized:pn.uid===maxUid};
      top+=h;return row;
    });
    out.total=top;out.avail=avail;
    out.overflow=Math.max(0,top-avail);
    return out;
  },
  /* rolagem interna da pilha de painéis, sempre dentro do excedente */
  subScrollClamp:(scroll,total,avail)=>
    DragCore.clamp(scroll||0,0,Math.max(0,(total||0)-(avail||0))),
  /* divisória no TOPO do painel: arrastar para CIMA expande (dy negativo
     aumenta), para baixo reduz. O sinal era invertido e o painel encolhia
     justamente quando o usuário tentava expandir. */
  subDragHeight:(startH,dy,minH,maxH)=>
    DragCore.clamp(Math.round(startH-dy),minH||DragCore.SUB_MIN_H,
      maxH||DragCore.SUB_MAX_H),
  /* rótulos de nível/escala sem sobreposição: empurra para baixo o que
     colidir, depois recolhe de baixo para cima dentro do painel */
  levelLabelYs:(items,top,bottom,gap)=>{
    gap=gap||15;
    const rows=(items||[]).map((it,i)=>({...it,i,y:it.y}))
      .sort((a,b)=>a.y-b.y);
    rows.forEach((r,i)=>{
      r.y=DragCore.clamp(r.y,top,bottom);
      if(i>0)r.y=Math.max(r.y,rows[i-1].y+gap);
    });
    for(let i=rows.length-1;i>=0;i--){
      rows[i].y=Math.min(rows[i].y,bottom-(rows.length-1-i)*gap);
      if(i>0)rows[i-1].y=Math.min(rows[i-1].y,rows[i].y-gap);
    }
    rows.forEach(r=>{r.y=DragCore.clamp(r.y,top,bottom);});
    return rows.sort((a,b)=>a.i-b.i);
  },
  reorder:(ids,uid,targetIdx)=>{
    const from=ids.indexOf(uid);if(from<0)return ids.slice();
    const out=ids.slice();out.splice(from,1);
    out.splice(DragCore.clamp(targetIdx,0,out.length),0,uid);return out;
  },
  labelHit:(pos,rects,tol)=>{
    tol=tol||4;
    for(let i=rects.length-1;i>=0;i--){const r=rects[i];
      if(pos.x>=r.x-tol&&pos.x<=r.x+r.w+tol&&pos.y>=r.y-tol&&pos.y<=r.y+r.h+tol)return r;}
    return null;
  },
  /* anti-colisão de etiquetas: cada item {id,x,y,w,h} (x,y desejados)
     é encaixado na posição livre mais perto da desejada, dentro dos
     limites, sem sobrepor as já colocadas (folga `gap`). Ordem de
     entrada = prioridade. Determinístico e testável sem DOM. */
  placeLabels:(items,bounds,gap)=>{
    gap=gap==null?6:gap;
    const maxX=Math.max(bounds.x,bounds.x+bounds.w),maxY=Math.max(bounds.y,bounds.y+bounds.h);
    const clampPos=(it,x,y)=>({
      x:DragCore.clamp(x,bounds.x,Math.max(bounds.x,maxX-it.w)),
      y:DragCore.clamp(y,bounds.y,Math.max(bounds.y,maxY-it.h))});
    const overlap=(a,b)=>a.x<b.x+b.w+gap&&a.x+a.w+gap>b.x&&
      a.y<b.y+b.h+gap&&a.y+a.h+gap>b.y;
    const placed=[];
    (items||[]).forEach(it=>{
      const stepY=it.h+gap,stepX=Math.max(28,Math.round(it.w/2));
      const cands=[];
      for(let ky=-6;ky<=6;ky++)for(let kx=-4;kx<=4;kx++)
        cands.push({x:it.x+kx*stepX,y:it.y+ky*stepY,
          cost:Math.abs(kx)*stepX*0.7+Math.abs(ky)*stepY});
      /* candidatos encostados nas bordas das já colocadas (encaixe fino) */
      placed.forEach(q=>{
        cands.push({x:it.x,y:q.y+it.h+gap,cost:0});
        cands.push({x:it.x,y:q.y-it.h-gap,cost:0});
        cands.push({x:q.x+it.w+gap,y:it.y,cost:0});
        cands.push({x:q.x-it.w-gap,y:it.y,cost:0});
        cands.push({x:q.x,y:q.y+it.h+gap,cost:0});
        cands.push({x:q.x,y:q.y-it.h-gap,cost:0});
      });
      /* grade por toda a área: com muitas etiquetas (grupo Warren +
         fixados) o encaixe local não basta e sobrava sobreposição */
      for(let gx=bounds.x;gx<=maxX-it.w+1;gx+=stepX)
        for(let gy=bounds.y;gy<=maxY-it.h+1;gy+=stepY)
          cands.push({x:gx,y:gy,cost:0});
      cands.push({x:maxX-it.w,y:bounds.y,cost:0},
        {x:bounds.x,y:maxY-it.h,cost:0},
        {x:maxX-it.w,y:maxY-it.h,cost:0});
      let best=null;
      cands.forEach(c=>{
        const pos=clampPos(it,c.x,c.y);
        const rect={id:it.id,x:pos.x,y:pos.y,w:it.w,h:it.h};
        const hits=placed.filter(q=>overlap(rect,q)).length;
        const dist=Math.hypot(pos.x-it.x,pos.y-it.y);
        const score=hits*1e7+dist+(c.cost||0)*0.01;
        if(!best||score<best.score)best={rect,score};
      });
      placed.push(best.rect);
    });
    return placed;
  },
  passedThreshold:(dx,dy,pointerType)=>Math.hypot(dx,dy)>=(pointerType==='touch'?6:3)
};
/*DRAG-CORE-END*/
const fmt=(v,d=2)=>v==null||!isFinite(v)?'—':v.toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d});
const fmtVol=v=>v>=1e9?fmt(v/1e9,2)+'B':v>=1e6?fmt(v/1e6,1)+'M':v>=1e3?fmt(v/1e3,0)+'k':String(v|0);
function fmtDate(t,tf){const d=new Date(t*1000),o={timeZone:'America/Sao_Paulo'};
  if(tf==='1d'||tf==='1wk')return d.toLocaleDateString('pt-BR',{...o,day:'2-digit',month:'2-digit',year:'2-digit'});
  return d.toLocaleString('pt-BR',{...o,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});}
function fmtFull(t){return new Date(t*1000).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});}
/* Erro cru (inglês do navegador/fonte) nunca vai para a tela dos
   módulos: traduz o que é conhecido e resume o resto em pt-BR. */
function friendlyError(e){
  let s=String((e&&e.message)||e||'').trim();
  if(e&&e.name==='AbortError')return'tempo esgotado na fonte';
  if(e&&e.name==='AggregateError')return'todas as rotas da fonte falharam';
  s=s.replace(/Failed to fetch/gi,'sem rede')
    .replace(/NetworkError when attempting to fetch resource\.?/gi,'sem rede')
    .replace(/Load failed/gi,'sem rede')
    .replace(/The operation was aborted\.?/gi,'tempo esgotado na fonte')
    .replace(/The user aborted a request\.?/gi,'tempo esgotado na fonte')
    .replace(/HTTPError: HTTP Error (\d+):[^\n]*/gi,'erro HTTP $1 da fonte')
    .replace(/\bHTTP (\d+)\b/g,'erro HTTP $1 da fonte')
    .replace(/\btimeout\b/gi,'tempo esgotado')
    .replace(/Unexpected token[^\n]*/gi,'resposta inválida da fonte')
    .replace(/is not valid JSON/gi,'não é JSON válido')
    .replace(/Cannot read properties of [^\n]*/gi,'dado incompleto da fonte')
    .replace(/quota exceeded|QuotaExceededError/gi,'armazenamento do aparelho cheio');
  /* sobrou frase longa em inglês sem tradução conhecida: resume */
  if(s.length>90&&/\b(the|was|were|failed|error|request|resource)\b/i.test(s))
    return'falha na fonte (detalhe técnico omitido)';
  return s||'falha desconhecida';
}
/*VOLUME-TOOLTIP-START*/
/* Tooltip das barras de volume (núcleo puro, testável sem DOM).
   Honestidade de dados: Yahoo OHLCV e o snapshot trazem volume em
   QUANTIDADE negociada, sem nº de negócios. O financeiro é ESTIMADO
   como quantidade × preço típico do candle ((máx+mín+fech)/3) e vai
   rotulado assim. Se algum candle trouxer campo real de negócios
   (n/trades/negocios/tradeCount/numberOfTrades), ele é usado; sem
   campo real, a tela mostra "indisponível na fonte" — nunca inventa. */
const VolumeTooltip=(()=>{
  const TRADE_FIELDS=['n','trades','negocios','tradeCount','numberOfTrades'];
  function tradesOf(bar){
    if(!bar)return null;
    for(const f of TRADE_FIELDS){
      const v=bar[f];
      if(v!=null&&isFinite(v)&&v>=0)return +v;
    }
    return null;
  }
  function info(bar){
    if(!bar)return null;
    const qty=isFinite(bar.v)&&bar.v>0?+bar.v:0;
    const typical=[bar.h,bar.l,bar.c].every(v=>v!=null&&isFinite(v))
      ?(bar.h+bar.l+bar.c)/3:null;
    return{qty,typical,
      financial:typical==null?null:qty*typical,
      financialEstimated:true,
      trades:tradesOf(bar)};
  }
  const fmtQty=v=>v==null||!isFinite(v)?'—':
    Math.round(v).toLocaleString('pt-BR');
  function fmtMoney(v){
    if(v==null||!isFinite(v))return'—';
    const abs=Math.abs(v);
    if(abs>=1e9)return'R$ '+fmt(v/1e9,2)+' bi';
    if(abs>=1e6)return'R$ '+fmt(v/1e6,2)+' mi';
    if(abs>=1e3)return'R$ '+fmt(v/1e3,1)+' mil';
    return'R$ '+fmt(v,2);
  }
  /* ponteiro sobre a BARRA (não só a faixa): x no slot do candle e y
     dentro da altura da barra, com tolerância de toque. geom precisa
     de plotW/priceH/mainH/volH/volMax/volBarW/step/start/end/X/idxAt. */
  function hit(pos,g,bars,pointerType){
    if(!pos||!g||!bars||!bars.length||!(g.volH>0)||!(g.volMax>0))return null;
    if(pos.x<0||pos.x>g.plotW||pos.y<g.priceH-2||pos.y>g.mainH+4)return null;
    const idx=g.idxAt(pos.x);
    if(idx<g.start||idx>=g.end||!bars[idx])return null;
    const tolX=Math.max((g.volBarW||1)/2,
      Math.min(pointerType==='touch'?14:8,(g.step||0)/2+2));
    if(Math.abs(pos.x-g.X(idx))>tolX)return null;
    const barH=Math.max(0,(bars[idx].v||0)/g.volMax*g.volH);
    const tolY=pointerType==='touch'?12:6;
    if(pos.y<g.mainH-barH-tolY)return null;
    return idx;
  }
  return{info,hit,fmtQty,fmtMoney,tradesOf};
})();
/*VOLUME-TOOLTIP-END*/

