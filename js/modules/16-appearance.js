/* ---------- Aparência do gráfico: cores do candle e fundo ---------- */
/*APPEARANCE-CORE-START*/
/* Núcleo puro (testável sem DOM): tema do gráfico, presets, saneamento
   e cores derivadas com contraste automático p/ fundo claro ou escuro. */
const ChartTheme=(()=>{
  const DEFAULTS={up:'#7DD3FC',down:'#2E7CD6',bg:'#0A1628',grid:null,text:null,preset:'atual'};
  const PRESETS=[
    {id:'atual',label:'Atual (azul)',up:'#7DD3FC',down:'#2E7CD6',bg:'#0A1628',grid:null,text:null},
    {id:'classico',label:'Verde/vermelho clássico',up:'#16C784',down:'#FF3B5C',bg:'#0B0F1A',grid:null,text:null},
    {id:'preto',label:'Preto clássico',up:'#26A69A',down:'#EF5350',bg:'#000000',grid:null,text:null},
    {id:'marinho',label:'Azul-marinho',up:'#38BDF8',down:'#F472B6',bg:'#0B1E3A',grid:null,text:null},
    {id:'claro',label:'Branco / claro',up:'#0E9F6E',down:'#E02424',bg:'#FFFFFF',grid:null,text:null},
    {id:'papel',label:'Papel claro',up:'#15803D',down:'#B91C1C',bg:'#F7F3E8',grid:null,text:null}];
  const SWATCHES={
    up:['#7DD3FC','#16C784','#26A69A','#22C55E','#A3E635','#FACC15','#FFFFFF'],
    down:['#2E7CD6','#FF3B5C','#EF5350','#F472B6','#FB923C','#A78BFA','#94A3B8'],
    bg:['#0A1628','#000000','#0B0F1A','#0B1E3A','#1A1A2E','#FFFFFF','#F7F3E8','#E8EEF5'],
    grid:['#16283F','#1E293B','#334155','#475569','#CBD5E1','#E2E8F0'],
    text:['#8A94A8','#BFE7FF','#F2F5FA','#475569','#334155','#111827']};
  const norm=v=>{
    if(typeof v!=='string')return null;
    let s=v.trim().toLowerCase();
    if(/^#[0-9a-f]{3}$/.test(s))s='#'+s.slice(1).split('').map(c=>c+c).join('');
    return /^#[0-9a-f]{6}$/.test(s)?s.toUpperCase():null;};
  const rgb=v=>{const n=norm(v);if(!n)return null;
    return[parseInt(n.slice(1,3),16),parseInt(n.slice(3,5),16),parseInt(n.slice(5,7),16)];};
  const hex=a=>'#'+a.map(v=>Math.max(0,Math.min(255,Math.round(v)))
    .toString(16).padStart(2,'0')).join('').toUpperCase();
  const mix=(a,b,t)=>{const x=rgb(a),y=rgb(b);if(!x||!y)return norm(a);
    return hex(x.map((v,i)=>v+(y[i]-v)*t));};
  const luminance=v=>{const c=rgb(v);if(!c)return 0;
    const f=x=>{x/=255;return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4);};
    return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2]);};
  const isLight=v=>luminance(v)>0.35;
  const alpha=(v,a)=>{const n=norm(v);if(!n)return v;
    return n+Math.max(0,Math.min(255,Math.round(a*255))).toString(16)
      .padStart(2,'0').toUpperCase();};
  function sanitize(raw){
    const t={...DEFAULTS};
    if(raw&&typeof raw==='object'){
      ['up','down','bg'].forEach(k=>{const v=norm(raw[k]);if(v)t[k]=v;});
      ['grid','text'].forEach(k=>{t[k]=raw[k]==null?null:norm(raw[k]);});
      if(typeof raw.preset==='string')t.preset=raw.preset.slice(0,24);
      else if(typeof raw.id==='string')t.preset=raw.id.slice(0,24);
    }
    return t;
  }
  /* cores derivadas: grade/eixos/subpainéis/legenda legíveis em
     qualquer fundo, sem o usuário precisar configurar cada uma */
  function derive(theme){
    const t=sanitize(theme),light=isLight(t.bg);
    const ink=light?'#0F172A':'#F2F5FA';
    return{
      light,
      grid:t.grid||mix(t.bg,light?'#0F172A':'#FFFFFF',light?0.13:0.10),
      axisText:t.text||(light?'#475569':'#8A94A8'),
      dateText:t.text||(light?'#64748B':'#5B6B84'),
      watermark:alpha(light?'#0F172A':'#FFFFFF',0.055),
      crosshair:alpha(light?'#0284C7':'#0EA5FF',0.45),
      crossBox:light?'#E0F2FE':'#14304F',
      crossText:light?'#075985':'#BFE7FF',
      subBg:mix(t.bg,light?'#0F172A':'#FFFFFF',0.045),
      subAxisBg:mix(t.bg,light?'#0F172A':'#FFFFFF',0.085),
      subBorder:mix(t.bg,light?'#0F172A':'#FFFFFF',0.28),
      subGrid:mix(t.bg,light?'#0F172A':'#FFFFFF',0.10),
      levelLine:mix(t.bg,light?'#0F172A':'#FFFFFF',0.32),
      zeroLine:mix(t.bg,light?'#0F172A':'#FFFFFF',0.48),
      levelBg:light?'#E2E8F0':'#16283F',
      levelText:light?'#334155':'#BFE7FF',
      legendBg:alpha(t.bg,0.82),
      legendText:t.text||(light?'#475569':'#8A94A8'),
      legendStrong:ink,
      legendBorder:alpha(mix(t.bg,light?'#0F172A':'#FFFFFF',0.35),0.55),
      chipBg:alpha(mix(t.bg,light?'#FFFFFF':'#0E1830',0.55),0.92),
      chipText:ink,
      msgBg:alpha(t.bg,0.92)};
  }
  return{DEFAULTS,PRESETS,SWATCHES,norm,mix,luminance,isLight,alpha,
    sanitize,derive};
})();
/*APPEARANCE-CORE-END*/

const THEME_KEY='grafico-pro:aparencia';
state.theme=ChartTheme.sanitize(null);
function themeDerived(){return ChartTheme.derive(state.theme);}
function applyChartTheme(theme,opts){
  state.theme=ChartTheme.sanitize(theme);
  const t=state.theme,d=themeDerived(),root=document.documentElement;
  root.style.setProperty('--chart',t.bg);
  root.style.setProperty('--legend-bg',d.legendBg);
  root.style.setProperty('--legend-text',d.legendText);
  root.style.setProperty('--legend-strong',d.legendStrong);
  root.style.setProperty('--legend-border',d.legendBorder);
  root.style.setProperty('--chip-bg',d.chipBg);
  root.style.setProperty('--chip-text',d.chipText);
  root.style.setProperty('--msg-bg',d.msgBg);
  document.body.classList.toggle('chart-light',d.light);
  if(!opts||opts.save!==false)safeSet(THEME_KEY,state.theme,'a aparência do gráfico');
  if(!opts||opts.redraw!==false)draw();
  return state.theme;
}
function loadChartTheme(){
  let raw=null;
  try{raw=JSON.parse(localStorage.getItem(THEME_KEY)||'null');}catch(e){}
  applyChartTheme(raw,{save:false,redraw:false});
}
function setThemeColor(key,value){
  const v=ChartTheme.norm(value);if(!v)return;
  applyChartTheme({...state.theme,[key]:v,preset:'personalizado'});
}
function openAppearancePanel(){
  state.panel='appearance';buildControls();
}
function renderAppearancePanel(panel){
  const t=state.theme;
  const row=(key,label,hint)=>{
    const val=t[key]||themeDerived()[key==='grid'?'grid':'axisText'];
    return '<div class="theme-row"><div class="theme-row-head">'+
      '<label for="theme-'+key+'">'+label+'</label>'+
      '<span class="theme-val">'+(t[key]||'automático')+'</span>'+
      '<input type="color" id="theme-'+key+'" data-theme-color="'+key+
      '" value="'+val+'" aria-label="'+label+'"></div>'+
      (hint?'<div class="theme-hint">'+hint+'</div>':'')+
      '<div class="theme-swatches" role="group" aria-label="Amostras de '+label+'">'+
      ChartTheme.SWATCHES[key].map(c=>
        '<button type="button" class="theme-swatch'+
        (ChartTheme.norm(t[key])===c?' on':'')+'" data-theme-swatch="'+key+
        '" data-color="'+c+'" style="background:'+c+'" title="'+c+
        '" aria-label="'+label+' '+c+'" aria-pressed="'+
        (ChartTheme.norm(t[key])===c)+'"></button>').join('')+
      (key==='grid'||key==='text'
        ?'<button type="button" class="theme-auto'+(!t[key]?' on':'')+
          '" data-theme-auto="'+key+'" aria-pressed="'+(!t[key])+
          '">Automático</button>':'')+
      '</div></div>';
  };
  panel.innerHTML='<button class="panel-close" id="panelClose" aria-label="Fechar aparência">✕</button>'+
    '<h2>🎨 Aparência do gráfico</h2>'+
    '<div class="sub">Cores dos candles e do fundo, com prévia ao vivo. Fica salvo neste aparelho; grade e eixos se ajustam sozinhos ao fundo claro ou escuro.</div>'+
    '<div class="group">Temas prontos</div>'+
    '<div class="theme-presets">'+ChartTheme.PRESETS.map(p=>
      '<button type="button" class="theme-preset'+(t.preset===p.id?' on':'')+
      '" data-theme-preset="'+p.id+'" aria-pressed="'+(t.preset===p.id)+'">'+
      '<span class="theme-preview" style="background:'+p.bg+'">'+
      '<i style="background:'+p.up+'"></i><i style="background:'+p.down+'"></i>'+
      '<i style="background:'+p.up+'"></i></span>'+p.label+'</button>').join('')+
    '</div>'+
    '<div class="group">Cores</div>'+
    row('up','Candle de alta','Também pinta volume de alta, linha/área e Heikin Ashi de alta.')+
    row('down','Candle de baixa','Também pinta volume de baixa e Heikin Ashi de baixa.')+
    row('bg','Fundo do gráfico','Vale para o gráfico, subpainéis de indicadores e a imagem PNG.')+
    row('grid','Grade','Automático deriva do fundo.')+
    row('text','Texto dos eixos','Automático deriva do fundo.')+
    '<div class="panel-actions"><button class="pbtn" id="themeReset">↺ Restaurar padrão</button></div>'+
    '<div class="sub" style="margin-top:10px">Estratégia em modo Coloração continua colorindo os candles por cima destas cores-base.</div>';
  panel.querySelectorAll('[data-theme-preset]').forEach(b=>b.onclick=()=>{
    const p=ChartTheme.PRESETS.find(x=>x.id===b.dataset.themePreset);
    if(p){applyChartTheme({...p});buildControls();}});
  panel.querySelectorAll('[data-theme-color]').forEach(inp=>{
    inp.oninput=()=>setThemeColor(inp.dataset.themeColor,inp.value);
    inp.onchange=()=>buildControls();});
  panel.querySelectorAll('[data-theme-swatch]').forEach(b=>b.onclick=()=>{
    setThemeColor(b.dataset.themeSwatch,b.dataset.color);buildControls();});
  panel.querySelectorAll('[data-theme-auto]').forEach(b=>b.onclick=()=>{
    applyChartTheme({...state.theme,[b.dataset.themeAuto]:null,
      preset:'personalizado'});buildControls();});
  const rs=$('themeReset');
  if(rs)rs.onclick=()=>{applyChartTheme({...ChartTheme.DEFAULTS});buildControls();};
}
(function bindAppearance(){
  loadChartTheme();
  const btn=$('appearanceBtn');
  if(btn)btn.onclick=e=>{e.stopPropagation();closeMenus();openAppearancePanel();};
})();
