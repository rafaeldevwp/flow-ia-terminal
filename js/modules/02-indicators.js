/* ---------- indicadores ---------- */
function emaArr(c,p){const k=2/(p+1),out=new Array(c.length).fill(null);let e=null;
  for(let i=0;i<c.length;i++){e=e==null?c[i]:c[i]*k+e*(1-k);if(i>=p-1)out[i]=e;}return out;}
function smaArr(c,p){const out=new Array(c.length).fill(null);let s=0;
  for(let i=0;i<c.length;i++){s+=c[i];if(i>=p)s-=c[i-p];if(i>=p-1)out[i]=s/p;}return out;}
function bollinger(c,p=20,m=2){const mid=smaArr(c,p),up=new Array(c.length).fill(null),lo=new Array(c.length).fill(null);
  for(let i=p-1;i<c.length;i++){let s=0;for(let j=i-p+1;j<=i;j++)s+=(c[j]-mid[i])**2;const sd=Math.sqrt(s/p);up[i]=mid[i]+m*sd;lo[i]=mid[i]-m*sd;}
  return{mid,up,lo};}
function vwapArr(bars,tf){const out=new Array(bars.length).fill(null);if(tf==='1d'||tf==='1wk')return out;
  let day='',pv=0,vv=0;const df=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo'});
  bars.forEach((b,i)=>{const d=df.format(new Date(b.t*1000));if(d!==day){day=d;pv=0;vv=0;}
    const tp=(b.h+b.l+b.c)/3;pv+=tp*b.v;vv+=b.v;out[i]=vv?pv/vv:null;});return out;}
function rsiArr(c,p=14){const out=new Array(c.length).fill(null);let g=0,l=0;
  for(let i=1;i<c.length;i++){const d=c[i]-c[i-1],up=Math.max(d,0),dn=Math.max(-d,0);
    if(i<=p){g+=up/p;l+=dn/p;if(i===p)out[i]=l===0?100:100-100/(1+g/l);}
    else{g=(g*(p-1)+up)/p;l=(l*(p-1)+dn)/p;out[i]=l===0?100:100-100/(1+g/l);}}return out;}
function macdArr(c){const e12=emaArr(c,12),e26=emaArr(c,26),line=c.map((_,i)=>e12[i]!=null&&e26[i]!=null?e12[i]-e26[i]:null);
  const filled=line.map(v=>v==null?0:v),sig=emaArr(filled,9).map((v,i)=>line[i]==null?null:v);
  return{line,sig,hist:line.map((v,i)=>v!=null&&sig[i]!=null?v-sig[i]:null)};}

/* ---------- biblioteca de indicadores configuráveis ---------- */
/*IND-MATH-START*/
function srcArr(bars,src){return bars.map(b=>src==='open'?b.o:src==='high'?b.h:src==='low'?b.l:src==='hl2'?(b.h+b.l)/2:src==='hlc3'?(b.h+b.l+b.c)/3:src==='ohlc4'?(b.o+b.h+b.l+b.c)/4:b.c);}
function wmaArr(c,p){const out=new Array(c.length).fill(null),den=p*(p+1)/2;
  for(let i=p-1;i<c.length;i++){let s=0;for(let j=0;j<p;j++)s+=c[i-p+1+j]*(j+1);out[i]=s/den;}return out;}
function hmaArr(c,p){const half=Math.max(1,Math.round(p/2)),root=Math.max(1,Math.round(Math.sqrt(p)));
  const w1=wmaArr(c,half),w2=wmaArr(c,p),diff=c.map((_,i)=>w1[i]!=null&&w2[i]!=null?2*w1[i]-w2[i]:null);
  const filled=diff.map(v=>v==null?0:v);return wmaArr(filled,root).map((v,i)=>diff[i]==null?null:v);}
function trArr(bars){return bars.map((b,i)=>i===0?b.h-b.l:Math.max(b.h-b.l,Math.abs(b.h-bars[i-1].c),Math.abs(b.l-bars[i-1].c)));}
function atrArr(bars,p){const tr=trArr(bars),out=new Array(bars.length).fill(null);let a=null;
  for(let i=0;i<bars.length;i++){if(i<p-1)continue;if(a==null){a=tr.slice(0,p).reduce((x,y)=>x+y,0)/p;}
    else a=(a*(p-1)+tr[i])/p;out[i]=a;}return out;}
function stochArr(bars,p,sk,sd){const raw=bars.map((b,i)=>{if(i<p-1)return null;
    let hi=-Infinity,lo=Infinity;for(let j=i-p+1;j<=i;j++){hi=Math.max(hi,bars[j].h);lo=Math.min(lo,bars[j].l);}
    return hi===lo?50:(b.c-lo)/(hi-lo)*100;});
  const sm=(arr,q)=>smaArr(arr.map(v=>v==null?0:v),q).map((v,i)=>arr[i]==null?null:v);
  const k=sm(raw,sk),d=sm(k,sd);return{k,d};}
function adxArr(bars,p){const n=bars.length,plus=new Array(n).fill(null),minus=new Array(n).fill(null),adx=new Array(n).fill(null);
  let trS=0,pS=0,mS=0,dxS=null;
  for(let i=1;i<n;i++){const up=bars[i].h-bars[i-1].h,dn=bars[i-1].l-bars[i].l;
    const pdm=up>dn&&up>0?up:0,mdm=dn>up&&dn>0?dn:0,tr=trArr(bars)[i];
    if(i<=p){trS+=tr;pS+=pdm;mS+=mdm;if(i<p)continue;}
    else{trS=trS-trS/p+tr;pS=pS-pS/p+pdm;mS=mS-mS/p+mdm;}
    if(!trS)continue;const diP=100*pS/trS,diM=100*mS/trS;plus[i]=diP;minus[i]=diM;
    const dx=(diP+diM)===0?0:100*Math.abs(diP-diM)/(diP+diM);
    dxS=dxS==null?dx:(dxS*(p-1)+dx)/p;if(i>=2*p-1)adx[i]=dxS;}
  return{adx,plus,minus};}
function obvArr(bars){const out=new Array(bars.length).fill(0);let s=0;
  bars.forEach((b,i)=>{if(i>0)s+=b.c>bars[i-1].c?b.v:b.c<bars[i-1].c?-b.v:0;out[i]=s;});return out;}
function mfiArr(bars,p){const out=new Array(bars.length).fill(null);
  for(let i=p;i<bars.length;i++){let pos=0,neg=0;
    for(let j=i-p+1;j<=i;j++){const tp=(bars[j].h+bars[j].l+bars[j].c)/3,pp=(bars[j-1].h+bars[j-1].l+bars[j-1].c)/3;
      if(tp>pp)pos+=tp*bars[j].v;else if(tp<pp)neg+=tp*bars[j].v;}
    out[i]=neg===0?100:100-100/(1+pos/neg);}return out;}
function cciArr(bars,p){const tp=bars.map(b=>(b.h+b.l+b.c)/3),ma=smaArr(tp,p),out=new Array(bars.length).fill(null);
  for(let i=p-1;i<bars.length;i++){let md=0;for(let j=i-p+1;j<=i;j++)md+=Math.abs(tp[j]-ma[i]);md/=p;
    out[i]=md===0?0:(tp[i]-ma[i])/(0.015*md);}return out;}
function williamsArr(bars,p){return bars.map((b,i)=>{if(i<p-1)return null;
  let hi=-Infinity,lo=Infinity;for(let j=i-p+1;j<=i;j++){hi=Math.max(hi,bars[j].h);lo=Math.min(lo,bars[j].l);}
  return hi===lo?-50:(hi-b.c)/(hi-lo)*-100;});}
function keltnerArr(bars,p,mult,atrP){const mid=emaArr(bars.map(b=>b.c),p),atr=atrArr(bars,atrP);
  return{mid,up:mid.map((v,i)=>v!=null&&atr[i]!=null?v+mult*atr[i]:null),
         lo:mid.map((v,i)=>v!=null&&atr[i]!=null?v-mult*atr[i]:null)};}
function donchianArr(bars,p){const up=new Array(bars.length).fill(null),lo=new Array(bars.length).fill(null);
  for(let i=p-1;i<bars.length;i++){let hi=-Infinity,lw=Infinity;
    for(let j=i-p+1;j<=i;j++){hi=Math.max(hi,bars[j].h);lw=Math.min(lw,bars[j].l);}up[i]=hi;lo[i]=lw;}
  return{up,lo,mid:up.map((v,i)=>v!=null?(v+lo[i])/2:null)};}
function ichimokuArr(bars,tenkan,kijun,senkouB,desloc){const mid=(p,i)=>{if(i<p-1)return null;
    let hi=-Infinity,lo=Infinity;for(let j=i-p+1;j<=i;j++){hi=Math.max(hi,bars[j].h);lo=Math.min(lo,bars[j].l);}
    return(hi+lo)/2;};
  const ten=bars.map((_,i)=>mid(tenkan,i)),kij=bars.map((_,i)=>mid(kijun,i));
  const shift=(arr,d)=>arr.map((_,i)=>i-d>=0?arr[i-d]:null);
  const spanA=shift(bars.map((_,i)=>ten[i]!=null&&kij[i]!=null?(ten[i]+kij[i])/2:null),desloc);
  const spanB=shift(bars.map((_,i)=>mid(senkouB,i)),desloc);
  const chikou=bars.map((_,i)=>i+desloc<bars.length?bars[i+desloc].c:null);
  return{ten,kij,spanA,spanB,chikou};}
function sarArr(bars,step,maxAf){const out=new Array(bars.length).fill(null);if(bars.length<2)return out;
  let up=bars[1].c>=bars[0].c,sar=up?bars[0].l:bars[0].h,ep=up?bars[0].h:bars[0].l,af=step;
  for(let i=1;i<bars.length;i++){sar=sar+af*(ep-sar);
    if(up){sar=Math.min(sar,bars[i-1].l,i>1?bars[i-2].l:sar);
      if(bars[i].l<sar){up=false;sar=ep;ep=bars[i].l;af=step;}
      else if(bars[i].h>ep){ep=bars[i].h;af=Math.min(maxAf,af+step);}}
    else{sar=Math.max(sar,bars[i-1].h,i>1?bars[i-2].h:sar);
      if(bars[i].h>sar){up=true;sar=ep;ep=bars[i].h;af=step;}
      else if(bars[i].l<ep){ep=bars[i].l;af=Math.min(maxAf,af+step);}}
    out[i]=sar;}return out;}
function supertrendArr(bars,p,mult){const atr=atrArr(bars,p),out=new Array(bars.length).fill(null),dir=new Array(bars.length).fill(1);
  let upBand=null,loBand=null,trend=1;
  bars.forEach((b,i)=>{if(atr[i]==null)return;const hl=(b.h+b.l)/2;
    let bu=hl+mult*atr[i],bl=hl-mult*atr[i];
    if(upBand!=null){bu=(bu<upBand||bars[i-1].c>upBand)?bu:upBand;
      bl=(bl>loBand||bars[i-1].c<loBand)?bl:loBand;}
    if(trend===1&&b.c<bl)trend=-1;else if(trend===-1&&b.c>bu)trend=1;
    upBand=bu;loBand=bl;dir[i]=trend;out[i]=trend===1?bl:bu;});
  return{line:out,dir};}
/*IND-MATH-END*/
const SRC_OPTS=[['close','Fechamento'],['open','Abertura'],['high','Máxima'],['low','Mínima'],['hl2','HL/2'],['hlc3','HLC/3'],['ohlc4','OHLC/4']];
const P=(k,label,def,step=1,min=1,max=500)=>({k,label,def,step,min,max});
const IND_TYPES={
 ema:{name:'EMA — Média Exponencial',group:'Médias',overlay:true,color:'#FFD166',params:[P('period','Período',21),{k:'src',label:'Fonte',def:'close',opts:SRC_OPTS}],
   calc:(b,p)=>({lines:[{arr:emaArr(srcArr(b,p.src),p.period),label:'EMA '+p.period}]})},
 sma:{name:'SMA — Média Simples',group:'Médias',overlay:true,color:'#A78BFA',params:[P('period','Período',21),{k:'src',label:'Fonte',def:'close',opts:SRC_OPTS}],
   calc:(b,p)=>({lines:[{arr:smaArr(srcArr(b,p.src),p.period),label:'SMA '+p.period}]})},
 wma:{name:'WMA — Média Ponderada',group:'Médias',overlay:true,color:'#FFD166',params:[P('period','Período',21),{k:'src',label:'Fonte',def:'close',opts:SRC_OPTS}],
   calc:(b,p)=>({lines:[{arr:wmaArr(srcArr(b,p.src),p.period),label:'WMA '+p.period}]})},
 hma:{name:'HMA — Hull Moving Average',group:'Médias',overlay:true,color:'#FB7185',params:[P('period','Período',21),{k:'src',label:'Fonte',def:'close',opts:SRC_OPTS}],
   calc:(b,p)=>({lines:[{arr:hmaArr(srcArr(b,p.src),p.period),label:'HMA '+p.period}]})},
 vwap:{name:'VWAP (intradiário)',group:'Preço e volume',overlay:true,color:'#22d3ee',params:[],
   calc:(b,p,tf)=>({lines:[{arr:vwapArr(b,tf),label:'VWAP'}]})},
 bb:{name:'Bandas de Bollinger',group:'Bandas e canais',overlay:true,color:'#94A3B8',params:[P('period','Período',20),P('mult','Desvios',2,0.1,0.1,5),{k:'src',label:'Fonte',def:'close',opts:SRC_OPTS}],
   calc:(b,p)=>{const r=bollinger(srcArr(b,p.src),p.period,p.mult);
     return{band:{up:r.up,lo:r.lo},lines:[{arr:r.up,label:'BB sup'},{arr:r.mid,label:'BB média'},{arr:r.lo,label:'BB inf'}]};}},
 keltner:{name:'Canais de Keltner',group:'Bandas e canais',overlay:true,color:'#60A5FA',params:[P('period','Período EMA',20),P('mult','Múltiplo ATR',2,0.1,0.1,5),P('atr','Período ATR',10)],
   calc:(b,p)=>{const r=keltnerArr(b,p.period,p.mult,p.atr);
     return{band:{up:r.up,lo:r.lo},lines:[{arr:r.up,label:'Keltner sup'},{arr:r.mid,label:'Keltner média'},{arr:r.lo,label:'Keltner inf'}]};}},
 donchian:{name:'Canal de Donchian',group:'Bandas e canais',overlay:true,color:'#a3e635',params:[P('period','Período',20)],
   calc:(b,p)=>{const r=donchianArr(b,p.period);
     return{band:{up:r.up,lo:r.lo},lines:[{arr:r.up,label:'Donchian sup'},{arr:r.mid,label:'Donchian média'},{arr:r.lo,label:'Donchian inf'}]};}},
 ichimoku:{name:'Ichimoku Kinko Hyo',group:'Bandas e canais',overlay:true,color:'#B45309',
   params:[P('tenkan','Tenkan',9),P('kijun','Kijun',26),P('senkouB','Senkou B',52),P('desloc','Deslocamento',26)],
   calc:(b,p)=>{const r=ichimokuArr(b,p.tenkan,p.kijun,p.senkouB,p.desloc);
     return{band:{up:r.spanA,lo:r.spanB},lines:[{arr:r.ten,label:'Tenkan',color:'#38bdf8'},{arr:r.kij,label:'Kijun',color:'#f43f5e'},
       {arr:r.spanA,label:'Senkou A',color:'#16C784'},{arr:r.spanB,label:'Senkou B',color:'#FF3B5C'},{arr:r.chikou,label:'Chikou',color:'#a78bfa'}]};}},
 sar:{name:'Parabolic SAR',group:'Tendência',overlay:true,color:'#FDE047',params:[P('step','Passo AF',0.02,0.01,0.01,0.2),P('maxAf','AF máximo',0.2,0.01,0.01,1)],
   calc:(b,p)=>({dots:{arr:sarArr(b,p.step,p.maxAf),label:'SAR'}})},
 supertrend:{name:'Supertrend',group:'Tendência',overlay:true,color:'#16C784',params:[P('period','Período ATR',10),P('mult','Multiplicador',3,0.1,0.1,10)],
   calc:(b,p)=>{const r=supertrendArr(b,p.period,p.mult);
     return{lines:[{arr:r.line,label:'Supertrend',dir:r.dir}]};}},
 vol:{name:'Volume',group:'Preço e volume',overlay:false,volPanel:true,color:'#7DD3FC',params:[P('ma','Média do volume (0=sem)',20,1,0,200)],
   calc:(b,p)=>({vol:true,lines:p.ma>0?[{arr:smaArr(b.map(x=>x.v),p.ma),label:'Vol média '+p.ma}]:[]})},
 atr:{name:'ATR — Average True Range',group:'Volatilidade',overlay:false,color:'#fb923c',params:[P('period','Período',14)],
   calc:(b,p)=>({lines:[{arr:atrArr(b,p.period),label:'ATR '+p.period}]})},
 rsi:{name:'RSI / IFR',group:'Osciladores',overlay:false,color:'#c084fc',range:[0,100],levels:[30,50,70],
   params:[P('period','Período',14),{k:'src',label:'Fonte',def:'close',opts:SRC_OPTS}],
   calc:(b,p)=>({lines:[{arr:rsiArr(srcArr(b,p.src),p.period),label:'RSI '+p.period}]})},
 stoch:{name:'Estocástico',group:'Osciladores',overlay:false,color:'#38bdf8',range:[0,100],levels:[20,50,80],
   params:[P('period','Período %K',14),P('smoothK','Suavização %K',3),P('smoothD','Suavização %D',3)],
   calc:(b,p)=>{const r=stochArr(b,p.period,p.smoothK,p.smoothD);
     return{lines:[{arr:r.k,label:'%K'},{arr:r.d,label:'%D',color:'#FF7A00'}]};}},
 macd:{name:'MACD',group:'Osciladores',overlay:false,color:'#0EA5FF',levels:[0],
   params:[P('fast','EMA rápida',12),P('slow','EMA lenta',26),P('signal','Sinal',9),{k:'src',label:'Fonte',def:'close',opts:SRC_OPTS}],
   calc:(b,p)=>{const c=srcArr(b,p.src),e1=emaArr(c,p.fast),e2=emaArr(c,p.slow);
     const line=c.map((_,i)=>e1[i]!=null&&e2[i]!=null?e1[i]-e2[i]:null);
     const sig=emaArr(line.map(v=>v==null?0:v),p.signal).map((v,i)=>line[i]==null?null:v);
     return{hist:line.map((v,i)=>v!=null&&sig[i]!=null?v-sig[i]:null),
       lines:[{arr:line,label:'MACD'},{arr:sig,label:'Sinal',color:'#F43F5E'}]};}},
 adx:{name:'ADX / DI',group:'Tendência',overlay:false,color:'#facc15',range:[0,100],levels:[20,40],params:[P('period','Período',14)],
   calc:(b,p)=>{const r=adxArr(b,p.period);
     return{lines:[{arr:r.adx,label:'ADX'},{arr:r.plus,label:'DI+',color:'#16C784'},{arr:r.minus,label:'DI−',color:'#FF3B5C'}]};}},
 obv:{name:'OBV — On Balance Volume',group:'Preço e volume',overlay:false,color:'#34d399',params:[],
   calc:b=>({lines:[{arr:obvArr(b),label:'OBV'}]})},
 mfi:{name:'MFI — Money Flow Index',group:'Osciladores',overlay:false,color:'#f472b6',range:[0,100],levels:[20,50,80],params:[P('period','Período',14)],
   calc:(b,p)=>({lines:[{arr:mfiArr(b,p.period),label:'MFI '+p.period}]})},
 cci:{name:'CCI — Commodity Channel',group:'Osciladores',overlay:false,color:'#a3e635',levels:[-100,0,100],params:[P('period','Período',20)],
   calc:(b,p)=>({lines:[{arr:cciArr(b,p.period),label:'CCI '+p.period}]})},
 pivot:{name:'Pivot Points clássico',group:'Preço e volume',overlay:true,color:'#E2E8F0',params:[],
   calc:b=>{const dayKey=t=>new Date(t*1000).toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
     const days={};b.forEach(x=>{const k=dayKey(x.t);const d=days[k]=days[k]||{h:-Infinity,l:Infinity,c:x.c};
       d.h=Math.max(d.h,x.h);d.l=Math.min(d.l,x.l);d.c=x.c;});
     const keys=Object.keys(days).sort();const prevOf={};
     keys.forEach((k,i)=>prevOf[k]=i>0?days[keys[i-1]]:null);
     const mk=fn=>b.map(x=>{const d=prevOf[dayKey(x.t)];return d?fn((d.h+d.l+d.c)/3,d):null;});
     return{lines:[{arr:mk(p=>p),label:'Pivot'},{arr:mk((p,d)=>2*p-d.l),label:'R1',color:'#FB7185'},
       {arr:mk((p,d)=>2*p-d.h),label:'S1',color:'#34D399'},
       {arr:mk((p,d)=>p+(d.h-d.l)),label:'R2',color:'#E11D48'},
       {arr:mk((p,d)=>p-(d.h-d.l)),label:'S2',color:'#059669'}]};}},
 avwap:{name:'VWAP ancorada',group:'Preço e volume',overlay:true,color:'#f472b6',params:[P('back','Candles desde a âncora',60,1,1,2000)],
   calc:(b,p)=>{const start=Math.max(0,b.length-p.back);let pv=0,vv=0;
     const arr=b.map((x,i)=>{if(i<start)return null;const tp=(x.h+x.l+x.c)/3;pv+=tp*x.v;vv+=x.v;
       return vv?pv/vv:null;});
     return{lines:[{arr,label:'VWAP ancorada'}]};}},
 williams:{name:'Williams %R',group:'Osciladores',overlay:false,color:'#fb7185',range:[-100,0],levels:[-80,-50,-20],params:[P('period','Período',14)],
   calc:(b,p)=>({lines:[{arr:williamsArr(b,p.period),label:'%R '+p.period}]})}
};
/*IND-COLOR-START*/
/* Cores dos indicadores: médias têm cor própria por período E por tipo
   (EMA8 âmbar, EMA21 laranja, EMA80 violeta, EMA200 azul; SMA/WMA/HMA
   deslocam a paleta). Ao adicionar, se a cor canônica já estiver em uso
   no gráfico, entra a próxima cor livre da paleta — nunca repetida por
   padrão. A engrenagem continua podendo trocar (colorCustom). */
const IND_PALETTE=['#FDE047','#FFD166','#A3E635','#34D399','#2DD4BF','#22D3EE',
 '#38BDF8','#FF7A00','#F43F5E','#E879F9','#FB7185','#818CF8','#A78BFA',
 '#93C5FD','#4ADE80','#60A5FA'];
const MA_TYPES=['ema','sma','wma','hma'];
const MA_PERIOD_IDX={5:0,8:1,9:2,10:3,14:4,17:5,20:6,21:7,26:8,34:9,50:10,
 72:11,80:12,100:13,144:14,200:15};
const MA_TYPE_OFFSET={ema:0,sma:5,wma:10,hma:3};
const OLD_IND_DEFAULTS=new Set(['#ffd166','#ff7a00','#a78bfa','#f8fafc',
 '#34d399','#f472b6','#22d3ee','#8a94a8','#38bdf8','#a3e635','#facc15',
 '#fbbf24','#16c784','#7dd3fc','#fb923c','#c084fc','#0ea5ff','#fcd34d',
 '#fb7185'].map(c=>c.toLowerCase()));
const normColor=c=>String(c||'').trim().toLowerCase();
function maColor(type,period){
  const p=Math.max(1,Math.round(+period||21));
  let idx=MA_PERIOD_IDX[p];
  if(idx==null)idx=Math.round(Math.log2(p)*4)%IND_PALETTE.length;
  return IND_PALETTE[(idx+(MA_TYPE_OFFSET[type]||0))%IND_PALETTE.length];
}
function canonicalIndColor(type,params){
  if(MA_TYPES.includes(type))return maColor(type,params&&params.period);
  return (IND_TYPES[type]&&IND_TYPES[type].color)||IND_PALETTE[0];
}
function nextIndColor(type,params,instances,excludeUid){
  const pref=canonicalIndColor(type,params);
  const used=new Set((instances||[])
    .filter(x=>x.uid!==excludeUid).map(x=>normColor(x.color)));
  if(!used.has(normColor(pref)))return pref;
  const start=Math.max(0,IND_PALETTE.findIndex(c=>normColor(c)===normColor(pref)));
  for(let k=1;k<=IND_PALETTE.length;k++){
    const c=IND_PALETTE[(start+k)%IND_PALETTE.length];
    if(!used.has(normColor(c)))return c;
  }
  return pref;
}
/* Migra instâncias salvas com cor repetida/padrão antigo para cores
   distintas. Cor personalizada detectável (colorCustom, ou cor fora dos
   padrões antigos) é preservada, mesmo se repetir de propósito. */
function normalizeIndColors(instances){
  let changed=false;const used=new Set();
  (instances||[]).forEach(inst=>{
    if(!IND_TYPES[inst.type])return;
    const cur=normColor(inst.color),pref=canonicalIndColor(inst.type,inst.params);
    const custom=!!inst.colorCustom||(cur&&!OLD_IND_DEFAULTS.has(cur)&&
      cur!==normColor(pref));
    if(used.has(cur)&&!custom){
      inst.color=nextIndColor(inst.type,inst.params,
        [...used].map(color=>({color})));changed=true;
    }else if(!custom&&cur!==normColor(pref)&&
        (OLD_IND_DEFAULTS.has(cur)||!cur)){
      inst.color=nextIndColor(inst.type,inst.params,
        [...used].map(color=>({color})));changed=true;
    }
    used.add(normColor(inst.color));
  });
  return changed;
}
/* Cor efetiva da linha: cor escolhida na engrenagem (colorCustom) manda
   em TODAS as linhas do indicador; sem personalização, linhas secundárias
   (ex.: %D, DI+, R1/S1) mantêm a cor própria de distinção. */
function indLineColor(inst,ln){
  if(inst&&inst.colorCustom&&inst.color)return inst.color;
  return (ln&&ln.color)||(inst&&inst.color)||IND_PALETTE[0];
}
/* Desenha UMA linha de indicador. Cada trecho abre caminho novo
   (beginPath): sem isso o canvas acumula os caminhos anteriores e cada
   indicador redesenha os de trás com a cor dele — a última cor (muitas
   vezes neutra, ex.: Bollinger) cobria todas as médias. */
function strokeIndLine(c2,arr,X,Y,start,end,color,width,dir){
  let pen=false,lastDir=null;
  c2.save();c2.globalAlpha=1;c2.setLineDash([]);
  c2.lineWidth=width||1.4;c2.strokeStyle=color;
  for(let i=start;i<end;i++){const v=arr?arr[i]:null;
    if(v==null||!isFinite(v)){if(pen){c2.stroke();pen=false;}continue;}
    const d=dir?dir[i]:null;
    if(dir&&pen&&d!==lastDir){c2.stroke();pen=false;}
    if(!pen){c2.beginPath();c2.moveTo(X(i),Y(v));pen=true;lastDir=d;
      c2.strokeStyle=dir?(d===1?'#16C784':'#FF3B5C'):color;}
    else c2.lineTo(X(i),Y(v));}
  if(pen)c2.stroke();
  c2.restore();
}
/*IND-COLOR-END*/
let indUid=1;
function defaultIndParams(type){const o={};(IND_TYPES[type].params||[]).forEach(p=>o[p.k]=p.def);return o;}
function makeInd(type,params,color,width){const pr=params||defaultIndParams(type);
  return{uid:'i'+(indUid++),type,params:pr,colorCustom:false,
  color:color||nextIndColor(type,pr,state.indInstances),width:width||1.4,visible:true};}
function indLabel(inst){const t=IND_TYPES[inst.type],p=inst.params;
  if(['ema','sma','wma','hma'].includes(inst.type))return inst.type.toUpperCase()+' '+p.period;
  if(inst.type==='bb')return 'Bollinger '+p.period+'/'+p.mult;
  if(inst.type==='rsi')return 'RSI '+p.period;
  if(inst.type==='macd')return 'MACD '+p.fast+'/'+p.slow+'/'+p.signal;
  if(inst.type==='keltner')return 'Keltner '+p.period+'/'+p.mult;
  if(inst.type==='donchian')return 'Donchian '+p.period;
  if(inst.type==='stoch')return 'Estocástico '+p.period+'/'+p.smoothK+'/'+p.smoothD;
  if(inst.type==='supertrend')return 'Supertrend '+p.period+'/'+p.mult;
  if(inst.type==='avwap')return 'VWAP ancorada '+p.back;
  if(inst.type==='vol')return 'Volume'+(p.ma?' MA'+p.ma:'');
  if(['atr','mfi','cci','williams','adx'].includes(inst.type))
    return inst.type.toUpperCase()+' '+p.period;
  return t.name.split(' — ')[0];}
function loadIndInstances(){
  try{const raw=JSON.parse(localStorage.getItem('grafico-pro:indicadores')||'null');
    if(Array.isArray(raw)){state.indInstances=raw.filter(x=>x&&IND_TYPES[x.type]); /* [] salvo = nenhum indicador, respeita */
      state.indInstances.forEach(x=>{x.params={...defaultIndParams(x.type),...(x.params||{})};
        (IND_TYPES[x.type].params||[]).forEach(pr=>{if(pr.opts)return;
          let v=parseFloat(x.params[pr.k]);if(!isFinite(v))v=pr.def;
          if(pr.min!=null)v=Math.max(pr.min,v);if(pr.max!=null)v=Math.min(pr.max,v);
          x.params[pr.k]=v;});
        x.width=Math.max(0.6,Math.min(4,parseFloat(x.width)||1.4));
        x.visible=x.visible!==false;
        /* altura salva antiga/comprimida não pode travar o painel ilegível:
           abaixo do mínimo legível volta ao padrão; acima do teto, corta */
        if(x.paneHeight!=null&&(!isFinite(x.paneHeight)||
            x.paneHeight<DragCore.SUB_MIN_H))delete x.paneHeight;
        else if(x.paneHeight>DragCore.SUB_MAX_H)x.paneHeight=DragCore.SUB_MAX_H;
        const n=parseInt(String(x.uid).slice(1));if(n>=indUid)indUid=n+1;});
      if(normalizeIndColors(state.indInstances))saveIndInstances();
      return;}}catch(e){}
  state.indInstances=[];
  state.indInstances.push(makeInd('ema',{period:8,src:'close'}),
    makeInd('ema',{period:21,src:'close'}),
    makeInd('ema',{period:80,src:'close'}),
    makeInd('vol',{ma:20}),makeInd('rsi',{period:14,src:'close'}));
}
function saveIndInstances(){safeSet('grafico-pro:indicadores',state.indInstances,'os indicadores');}
let IND_CALC={};
function computeIndicators(){IND_CALC={};
  state.indInstances.forEach(inst=>{try{IND_CALC[inst.uid]=IND_TYPES[inst.type].calc(state.bars,inst.params,state.tf);}
    catch(e){IND_CALC[inst.uid]={lines:[]};}});
}
function hasVol(){return state.indInstances.some(x=>x.type==='vol'&&x.visible);}

