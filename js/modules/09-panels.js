/* ---------- painéis: indicadores e configuração ---------- */
const escHtml=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function renderIndPanel(panel){
  const groups={};
  Object.entries(IND_TYPES).forEach(([type,t])=>{(groups[t.group]=groups[t.group]||[]).push([type,t]);});
  panel.innerHTML='<button class="panel-close" id="panelClose" aria-label="Fechar indicadores">✕</button>'+
    '<h2>Indicadores</h2><div class="sub">Arraste pelo título. ⚙ configura cada indicador; você pode adicionar várias médias.</div>'+
    '<div class="group">Ativos no gráfico</div>'+
    (state.indInstances.length?state.indInstances.map(inst=>
      '<div class="ind-active'+(inst.visible?'':' off')+(isSel('indicator',inst.uid)?' sel':'')+
      '" data-ind-row="'+inst.uid+'" role="button" tabindex="0" aria-pressed="'+
      isSel('indicator',inst.uid)+'" title="Clique para selecionar · Delete exclui">'+
      '<span class="dot" style="width:10px;height:10px;border-radius:3px;background:'+inst.color+';flex:0 0 auto"></span>'+
      '<span class="nm">'+escHtml(indLabel(inst))+'</span>'+
      '<button class="mini" data-cfg="'+inst.uid+'" title="Configurar" aria-label="Configurar '+escHtml(indLabel(inst))+'">⚙</button>'+
      '<button class="mini" data-eye="'+inst.uid+'" title="'+(inst.visible?'Ocultar':'Mostrar')+'" aria-label="Alternar visibilidade">'+(inst.visible?'👁':'—')+'</button>'+
      '<button class="mini" data-delind="'+inst.uid+'" title="Remover" aria-label="Remover indicador">✕</button></div>').join('')
      :'<div class="empty">Nenhum indicador ativo. Adicione abaixo.</div>')+
    Object.entries(groups).map(([g,items])=>'<div class="group">Adicionar · '+g+'</div>'+
      items.map(([type,t])=>'<button class="ind-item" data-add="'+type+'">'+
        '<span class="dot" style="background:'+
        nextIndColor(type,defaultIndParams(type),state.indInstances)+
        '"></span>'+t.name+
        '<span class="st">+ Adicionar</span></button>').join('')).join('');
  panel.querySelectorAll('[data-ind-row]').forEach(row=>{
    row.onclick=e=>{if(e.target.closest('button'))return;
      selectElement({kind:'indicator',uid:row.dataset.indRow});};
    row.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();
      selectElement({kind:'indicator',uid:row.dataset.indRow});}};});
  panel.querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>{
    const inst=makeInd(b.dataset.add);state.indInstances.push(inst);
    saveIndInstances();computeIndicators();
    selectElement({kind:'indicator',uid:inst.uid});});
  panel.querySelectorAll('[data-cfg]').forEach(b=>b.onclick=()=>{
    state.configUid=b.dataset.cfg;state.panel='indcfg';
    selectElement({kind:'indicator',uid:b.dataset.cfg});});
  panel.querySelectorAll('[data-eye]').forEach(b=>b.onclick=()=>{
    const inst=state.indInstances.find(x=>x.uid===b.dataset.eye);
    if(inst){inst.visible=!inst.visible;saveIndInstances();buildControls();draw();}});
  panel.querySelectorAll('[data-delind]').forEach(b=>b.onclick=()=>
    deleteIndicator(b.dataset.delind));
}
function renderIndCfgPanel(panel){
  const inst=state.indInstances.find(x=>x.uid===state.configUid);
  if(!inst){state.panel='ind';renderPanel();return;}
  const t=IND_TYPES[inst.type];
  const draft=JSON.parse(JSON.stringify(inst));
  const rows=(t.params||[]).map(pr=>{
    if(pr.opts)return '<div class="cfg-row"><label>'+pr.label+'</label><select data-p="'+pr.k+'">'+
      pr.opts.map(([v,l])=>'<option value="'+v+'"'+(draft.params[pr.k]===v?' selected':'')+'>'+l+'</option>').join('')+'</select></div>';
    return '<div class="cfg-row"><label>'+pr.label+'</label><input type="number" data-p="'+pr.k+
      '" value="'+draft.params[pr.k]+'" step="'+(pr.step||1)+'" min="'+(pr.min??'')+'" max="'+(pr.max??'')+'"></div>';
  }).join('');
  panel.innerHTML='<button class="panel-close" id="panelClose" aria-label="Fechar configuração">✕</button>'+
    '<h2>Configurar</h2><div class="sub">'+t.name+' · '+escHtml(indLabel(inst))+'</div>'+rows+
    '<div class="cfg-row"><label>Cor</label><input type="color" id="cfgColor" value="'+draft.color+'"></div>'+
    '<div class="cfg-row"><label>Espessura</label><input type="number" id="cfgWidth" value="'+draft.width+'" step="0.2" min="0.6" max="4"></div>'+
    '<div class="cfg-row"><label>Visível</label><input type="checkbox" id="cfgVisible"'+(draft.visible?' checked':'')+'></div>'+
    '<div class="panel-actions"><button class="pbtn" id="cfgCancel">Cancelar</button>'+
    '<button class="pbtn" id="cfgReset">Padrão</button>'+
    '<button class="pbtn confirm" id="cfgApply" style="background:var(--acc);border-color:var(--acc);color:#03263D">Aplicar</button></div>'+
    '<div id="cfgWarn" class="warn-box" hidden></div>'+
    '<div class="panel-actions"><button class="pbtn danger" id="cfgRemove">Remover indicador</button></div>';
  const readDraft=()=>{
    const warns=[];
    panel.querySelectorAll('[data-p]').forEach(el=>{
      const pr=t.params.find(x=>x.k===el.dataset.p);
      if(pr.opts){draft.params[el.dataset.p]=el.value;return;}
      let v=parseFloat(el.value);
      if(!isFinite(v)){v=pr.def;warns.push(pr.label+': valor inválido, usei o padrão '+pr.def+'.');}
      const lo=pr.min!=null?pr.min:1,hi=pr.max!=null?pr.max:500;
      if(v<lo){warns.push(pr.label+': mínimo '+lo+', ajustei de '+v+' para '+lo+'.');v=lo;}
      if(v>hi){warns.push(pr.label+': máximo '+hi+', ajustei de '+v+' para '+hi+'.');v=hi;}
      if(/period|período/i.test(pr.k+' '+pr.label)&&state.bars.length&&v>=state.bars.length)
        warns.push(pr.label+' '+v+' ≥ '+state.bars.length+' candles: indicador fica sem warmup neste TF.');
      el.value=v;draft.params[el.dataset.p]=v;});
    const w=$('cfgWarn');
    if(w){w.hidden=!warns.length;w.textContent=warns.join(' ');}
    if(warns.length)showToast(warns[0]);
    draft.color=$('cfgColor').value;
    draft.width=Math.max(0.6,Math.min(4,parseFloat($('cfgWidth').value)||1.4));
    draft.visible=$('cfgVisible').checked;};
  const origColor=inst.color,origCustom=!!inst.colorCustom;
  let colorTouched=false;
  /* prévia ao vivo: escolher a cor já pinta a linha no gráfico */
  $('cfgColor').oninput=e=>{colorTouched=true;
    inst.color=e.target.value;inst.colorCustom=true;draw();};
  $('cfgApply').onclick=()=>{readDraft();
    const colorChanged=normColor(draft.color)!==normColor(inst.color);
    const paramsChanged=JSON.stringify(draft.params)!==JSON.stringify(inst.params);
    Object.assign(inst,draft);
    if(colorChanged||colorTouched)inst.colorCustom=true;
    else if(paramsChanged&&!inst.colorCustom)
      inst.color=nextIndColor(inst.type,inst.params,state.indInstances,inst.uid);
    saveIndInstances();computeIndicators();state.panel='ind';buildControls();draw();};
  $('cfgCancel').onclick=()=>{inst.color=origColor;inst.colorCustom=origCustom;
    state.panel='ind';buildControls();draw();};
  $('cfgReset').onclick=()=>{inst.params=defaultIndParams(inst.type);
    inst.color=nextIndColor(inst.type,inst.params,state.indInstances,inst.uid);
    inst.colorCustom=false;inst.width=1.4;inst.visible=true;
    saveIndInstances();computeIndicators();buildControls();draw();};
  $('cfgRemove').onclick=()=>{state.panel='ind';deleteIndicator(inst.uid);};
}
function makePanelDraggable(panel){
  if(innerWidth<=900)return; /* celular: bottom sheet fixo, sem arrastar */
  const head=panel.querySelector('h2');
  if(state.panelSize){
    const top=panel.getBoundingClientRect().top;
    panel.style.width=DragCore.clamp(state.panelSize.w,240,Math.max(260,innerWidth-16))+'px';
    panel.style.height=DragCore.clamp(state.panelSize.h,220,Math.max(240,innerHeight-top-10))+'px';
  }
  if(head){
    head.classList.add('panel-head');head.title='Arraste para mover o painel';
    head.onpointerdown=e=>{
      if(e.target.closest('button'))return;
      e.preventDefault();e.stopPropagation();
      try{head.setPointerCapture(e.pointerId);}catch(err){}
      const r=panel.getBoundingClientRect(),dx=e.clientX-r.left,dy=e.clientY-r.top;
      const move=ev=>{
        const x=DragCore.clamp(ev.clientX-dx,4,Math.max(4,innerWidth-90));
        const y=DragCore.clamp(ev.clientY-dy,4,Math.max(4,innerHeight-60));
        panel.style.left=x+'px';panel.style.top=y+'px';
        state.panelPos={x,y};
      };
      const up=()=>{
        head.removeEventListener('pointermove',move);
        head.removeEventListener('pointerup',up);
        head.removeEventListener('pointercancel',up);
        try{localStorage.setItem('grafico-pro:painel',JSON.stringify(state.panelPos));}catch(err){}
      };
      head.addEventListener('pointermove',move);
      head.addEventListener('pointerup',up);
      head.addEventListener('pointercancel',up);
    };
  }
  /* alças de redimensionar: direita, baixo e canto */
  ['e','s','se'].forEach(dir=>{
    const h=document.createElement('div');
    h.className='resize-h '+dir;
    h.title='Arraste para redimensionar o painel';
    h.addEventListener('pointerdown',e=>{
      e.preventDefault();e.stopPropagation();
      try{h.setPointerCapture(e.pointerId);}catch(err){}
      const r=panel.getBoundingClientRect();
      const startX=e.clientX,startY=e.clientY,startW=r.width,startH=r.height;
      const move=ev=>{
        if(dir.includes('e'))
          panel.style.width=DragCore.clamp(startW+(ev.clientX-startX),240,
            Math.max(260,innerWidth-r.left-8))+'px';
        if(dir.includes('s'))
          panel.style.height=DragCore.clamp(startH+(ev.clientY-startY),220,
            Math.max(240,innerHeight-r.top-8))+'px';
      };
      const up=()=>{
        h.removeEventListener('pointermove',move);
        h.removeEventListener('pointerup',up);
        h.removeEventListener('pointercancel',up);
        const r2=panel.getBoundingClientRect();
        state.panelSize={w:Math.round(r2.width),h:Math.round(r2.height)};
        try{localStorage.setItem('grafico-pro:painel-tamanho',
          JSON.stringify(state.panelSize));}catch(err){}
      };
      h.addEventListener('pointermove',move);
      h.addEventListener('pointerup',up);
      h.addEventListener('pointercancel',up);
    });
    panel.appendChild(h);
  });
}
/* menus flutuantes arrastáveis pelo título */
function makeMenuDraggable(m){
  if(innerWidth<=900)return; /* celular: menu é bottom sheet */
  const head=m.querySelector('h3');if(!head)return;
  head.title='Arraste para mover';
  head.addEventListener('pointerdown',e=>{
    e.preventDefault();e.stopPropagation();
    try{head.setPointerCapture(e.pointerId);}catch(err){}
    const r=m.getBoundingClientRect(),dx=e.clientX-r.left,dy=e.clientY-r.top;
    const move=ev=>{
      m.style.left=DragCore.clamp(ev.clientX-dx,4,Math.max(4,innerWidth-90))+'px';
      m.style.top=DragCore.clamp(ev.clientY-dy,4,Math.max(4,innerHeight-60))+'px';
    };
    const up=()=>{
      head.removeEventListener('pointermove',move);
      head.removeEventListener('pointerup',up);
      head.removeEventListener('pointercancel',up);
    };
    head.addEventListener('pointermove',move);
    head.addEventListener('pointerup',up);
    head.addEventListener('pointercancel',up);
  });
}
/* legenda arrastável (indicadores/estratégias/OHLC) */
function bindLegendDrag(){
  const el=$('legend');if(!el)return;
  const apply=()=>{
    if(state.legendPos){
      el.style.left=state.legendPos.x+'px';el.style.top=state.legendPos.y+'px';
    }else{el.style.left='10px';el.style.top='8px';}
  };
  apply();
  el.addEventListener('pointerdown',e=>{
    const chip=e.target.closest?e.target.closest('[data-sel-kind]'):null;
    if(chip&&(state.tool==='cursor'||state.tool==='hand')){e.preventDefault();e.stopPropagation();
      const kind=chip.dataset.selKind;
      selectElement(kind==='compare'?{kind}:{kind,uid:chip.dataset.selUid});
      return;}
    if(innerWidth<=900)return; /* celular: legenda fixa, não rouba o pan */
    e.preventDefault();e.stopPropagation();
    try{el.setPointerCapture(e.pointerId);}catch(err){}
    const wrap=$('wrap').getBoundingClientRect();
    const r=el.getBoundingClientRect();
    const dx=e.clientX-r.left,dy=e.clientY-r.top;
    const move=ev=>{
      const x=DragCore.clamp(ev.clientX-wrap.left-dx,2,
        Math.max(2,wrap.width-r.width-70));
      const y=DragCore.clamp(ev.clientY-wrap.top-dy,2,
        Math.max(2,wrap.height-50));
      state.legendPos={x:Math.round(x),y:Math.round(y)};apply();
    };
    const up=()=>{
      el.removeEventListener('pointermove',move);
      el.removeEventListener('pointerup',up);
      el.removeEventListener('pointercancel',up);
      try{localStorage.setItem('grafico-pro:legenda',
        JSON.stringify(state.legendPos));}catch(err){}
    };
    el.addEventListener('pointermove',move);
    el.addEventListener('pointerup',up);
    el.addEventListener('pointercancel',up);
  });
  el.addEventListener('dblclick',()=>{
    state.legendPos=null;apply();
    try{localStorage.removeItem('grafico-pro:legenda');}catch(err){}
  });
}
/* lista movível/redimensionável + boleta redimensionável (desktop) */
function bindDeskPanels(){
  const wl=$('watchlist'),head=wl&&wl.querySelector('.wl-head');
  if(head)head.addEventListener('pointerdown',e=>{
    if(innerWidth<=900||e.target.closest('button,select,input'))return;
    e.preventDefault();
    try{head.setPointerCapture(e.pointerId);}catch(err){}
    const main=$('main').getBoundingClientRect();
    const r=wl.getBoundingClientRect();
    const dx=e.clientX-r.left,dy=e.clientY-r.top;
    const move=ev=>{
      wl.style.left=DragCore.clamp(ev.clientX-main.left-dx,2,
        Math.max(2,main.width-120))+'px';
      wl.style.top=DragCore.clamp(ev.clientY-main.top-dy,2,
        Math.max(2,main.height-90))+'px';
      wl.style.bottom='auto';
      wl.style.height=Math.min(r.height,main.height-12)+'px';
    };
    const up=()=>{
      head.removeEventListener('pointermove',move);
      head.removeEventListener('pointerup',up);
      head.removeEventListener('pointercancel',up);
      try{localStorage.setItem('grafico-pro:lista-pos',JSON.stringify(
        {left:wl.style.left,top:wl.style.top,height:wl.style.height,
         width:wl.style.width}));}catch(err){}
    };
    head.addEventListener('pointermove',move);
    head.addEventListener('pointerup',up);
    head.addEventListener('pointercancel',up);
  });
  const wlR=$('wlResize');
  if(wlR)wlR.addEventListener('pointerdown',e=>{
    if(innerWidth<=900)return;
    e.preventDefault();e.stopPropagation();
    try{wlR.setPointerCapture(e.pointerId);}catch(err){}
    const r=wl.getBoundingClientRect(),sx=e.clientX,sy=e.clientY;
    const move=ev=>{
      wl.style.width=DragCore.clamp(r.width+(ev.clientX-sx),200,520)+'px';
      wl.style.bottom='auto';
      wl.style.height=DragCore.clamp(r.height+(ev.clientY-sy),220,
        innerHeight-140)+'px';
    };
    const up=()=>{
      wlR.removeEventListener('pointermove',move);
      wlR.removeEventListener('pointerup',up);
      wlR.removeEventListener('pointercancel',up);
      try{localStorage.setItem('grafico-pro:lista-pos',JSON.stringify(
        {left:wl.style.left,top:wl.style.top,height:wl.style.height,
         width:wl.style.width}));}catch(err){}
    };
    wlR.addEventListener('pointermove',move);
    wlR.addEventListener('pointerup',up);
    wlR.addEventListener('pointercancel',up);
  });
  const rp=$('rightPanel'),rpR=$('rpResize');
  if(rpR)rpR.addEventListener('pointerdown',e=>{
    if(innerWidth<=900||document.body.classList.contains('module-hidden'))return;
    e.preventDefault();e.stopPropagation();
    try{rpR.setPointerCapture(e.pointerId);}catch(err){}
    const startW=rp.getBoundingClientRect().width,sx=e.clientX;
    const move=ev=>{
      const w=DragCore.clamp(startW-(ev.clientX-sx),150,460);
      rp.style.flexBasis=w+'px';resize();
    };
    const up=()=>{
      rpR.removeEventListener('pointermove',move);
      rpR.removeEventListener('pointerup',up);
      rpR.removeEventListener('pointercancel',up);
      try{localStorage.setItem(rpWidthKey(),
        String(Math.round(rp.getBoundingClientRect().width)));}catch(err){}
      resize();
    };
    rpR.addEventListener('pointermove',move);
    rpR.addEventListener('pointerup',up);
    rpR.addEventListener('pointercancel',up);
  });
  if(rpR)rpR.addEventListener('dblclick',()=>{
    try{localStorage.removeItem(rpWidthKey());}catch(err){}
    applyRpWidth();resize();
  });
  /* restaura posições salvas */
  try{
    const lp=JSON.parse(localStorage.getItem('grafico-pro:lista-pos')||'null');
    if(lp&&innerWidth>900){
      if(lp.left)wl.style.left=lp.left;
      if(lp.top){wl.style.top=lp.top;wl.style.bottom='auto';}
      if(lp.height)wl.style.height=lp.height;
      if(lp.width)wl.style.width=lp.width;
    }
    applyRpWidth();
  }catch(err){}
}

function renderPanel(){
  const panel=$('sidePanel');if(!panel)return;
  if(state.panel!=='warren'){panel.classList.remove('warren-panel');delete panel.dataset.warrenKey;}
  if(!state.panel){panel.hidden=true;panel.innerHTML='';return;}
  panel.hidden=false;
  const rr=$('toolrail').getBoundingClientRect();
  if(innerWidth<=900){panel.style.left='';panel.style.top='';panel.style.width='';panel.style.height='';panel.style.maxHeight='';}
  else if(state.panelPos){panel.style.left=Math.max(4,Math.min(innerWidth-120,state.panelPos.x))+'px';
    panel.style.top=Math.max(4,Math.min(innerHeight-80,state.panelPos.y))+'px';}
  else{panel.style.left=Math.min(rr.right+8,Math.max(8,innerWidth-340))+'px';
    panel.style.top=Math.max(60,rr.top+4)+'px';}
  /* desktop: a altura máxima respeita o topo real do painel — sem isso
     o rodapé (e as alças de redimensionar) nascia fora da tela */
  if(innerWidth>900){const top=parseFloat(panel.style.top)||60;
    panel.style.maxHeight=Math.max(240,innerHeight-top-10)+'px';}
  if(state.panel==='settings'){
    const item=(id,label,on)=>'<button class="ind-item'+(on?' on':'')+'" data-set="'+id+'" aria-pressed="'+!!on+'">'+
      '<span class="dot" style="background:'+(on?'#0EA5FF':'#2A3B57')+'"></span>'+label+
      '<span class="st">'+(on?'Ligado':'Desligado')+'</span></button>';
    panel.innerHTML='<button class="panel-close" id="panelClose" aria-label="Fechar ajustes">✕</button>'+
      '<h2>Ajustes do gráfico</h2><div class="sub">Só aparência e escala — não muda dado nenhum.</div>'+
      '<button class="ind-item" id="openAppearance"><span class="dot" style="background:linear-gradient(135deg,'+state.theme.up+' 50%,'+state.theme.down+' 50%)"></span>🎨 Aparência — cores dos candles e fundo<span class="st">Abrir</span></button>'+
      item('grid','Grade de fundo',state.showGrid)+
      item('watermark','Marca d\'água '+state.ticker,state.showWatermark)+
      item('vol','Volume no rodapé',hasVol())+
      item('hide','Ocultar desenhos',state.hideDrawings)+
      item('hollow','Candle vazado (alta)',state.candleStyle==='hollow')+
      '<div class="group">Escala e crosshair</div>'+
      item('log','Escala logarítmica',state.logScale)+
      item('invert','Inverter escala',state.invertScale)+
      item('crosshair','Crosshair',state.showCrosshair)+
      item('lastprice','Linha do último preço',state.showLastPrice)+
      '<div class="group">Desenhos</div>'+
      item('magnet','Ímã (grudar no OHLC)',state.magnet)+
      item('lock','Travar desenhos',state.lockDrawings)+
      '<div class="group">Layouts salvos (neste aparelho)</div>'+
      '<div class="cfg-row"><input type="text" id="layoutName" placeholder="Nome do layout" maxlength="40" style="flex:1;height:42px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);color:var(--txt);padding:0 10px">'+
      '<button class="pbtn" id="layoutSave" style="flex:0 0 92px">Salvar</button></div>'+
      Object.keys(loadLayouts()).map(n=>'<div class="ind-active"><span class="nm">'+escHtml(n)+'</span>'+
        '<button class="mini" data-layout="'+escHtml(n)+'" title="Abrir layout" aria-label="Abrir layout '+escHtml(n)+'">▶</button>'+
        '<button class="mini" data-dellayout="'+escHtml(n)+'" title="Apagar layout" aria-label="Apagar layout">✕</button></div>').join('')+
      '<div class="warn-box">Indisponível neste protótipo (sem dado, sem simulação): fundamentos/valuation, dividendos/resultados de empresas, alertas de preço, vários gráficos sincronizados. (Warren IA é local sobre os candles; o calendário econômico fica no módulo 📰 Radar de Notícias.) Exigiriam fonte ao vivo/fundamentalista que o snapshot não tem.</div>'+
      '<div class="group">Backup local (desenhos, layouts, indicadores, posições)</div>'+
      '<div class="panel-actions"><button class="pbtn" id="backupExport">Exportar backup (.json)</button>'+
      '<label class="pbtn" style="display:inline-flex;align-items:center;cursor:pointer">Importar backup<input type="file" id="backupImport" accept="application/json" hidden></label></div>'+
      '<div class="group">Aplicativo</div>'+
      '<div class="sub">Versão atual: <b>'+(window.__flowAppVersion||'v29')+'</b>. Forçar atualização limpa só o cache do app — desenhos, posições, layouts e tema ficam.</div>'+
      '<div class="panel-actions"><button class="pbtn" id="checkUpdate">Verificar atualização</button>'+
      '<button class="pbtn" id="forceUpdate">🔄 Forçar atualização / limpar cache do app</button></div>'+
      '<div class="panel-actions"><button class="pbtn" id="resetView">Resetar escala / voltar ao fim</button></div>';
    panel.querySelectorAll('[data-set]').forEach(b=>b.onclick=()=>{
      const k=b.dataset.set;
      if(k==='grid')state.showGrid=!state.showGrid;
      else if(k==='watermark')state.showWatermark=!state.showWatermark;
      else if(k==='vol'){let v=state.indInstances.find(x=>x.type==='vol');
        if(!v){v=makeInd('vol');state.indInstances.push(v);}
        v.visible=!v.visible;saveIndInstances();computeIndicators();}
      else if(k==='hide')state.hideDrawings=!state.hideDrawings;
      else if(k==='hollow')state.candleStyle=state.candleStyle==='hollow'?'solid':'hollow';
      else if(k==='log')state.logScale=!state.logScale;
      else if(k==='invert')state.invertScale=!state.invertScale;
      else if(k==='crosshair')state.showCrosshair=!state.showCrosshair;
      else if(k==='lastprice')state.showLastPrice=!state.showLastPrice;
      else if(k==='magnet')state.magnet=!state.magnet;
      else if(k==='lock')state.lockDrawings=!state.lockDrawings;
      buildControls();draw();});
    const oa=$('openAppearance');if(oa)oa.onclick=()=>openAppearancePanel();
    const ls=$('layoutSave');if(ls)ls.onclick=()=>{
      const name=($('layoutName').value||'').trim()||'Layout '+(Object.keys(loadLayouts()).length+1);
      const all=loadLayouts();all[name]=layoutSnapshot();saveLayouts(all);buildControls();};
    panel.querySelectorAll('[data-layout]').forEach(b=>b.onclick=()=>{
      applyLayout(loadLayouts()[b.dataset.layout]);});
    panel.querySelectorAll('[data-dellayout]').forEach(b=>b.onclick=()=>{
      const all=loadLayouts();delete all[b.dataset.dellayout];saveLayouts(all);buildControls();});
    $('resetView').onclick=()=>resetChartView();
    const cu=$('checkUpdate');if(cu)cu.onclick=()=>window.flowCheckUpdate&&flowCheckUpdate(true);
    const fu=$('forceUpdate');if(fu)fu.onclick=()=>{showToast('Limpando o cache do app e recarregando…');window.flowForceUpdate&&flowForceUpdate();};
    const be=$('backupExport');if(be)be.onclick=()=>{
      const out={app:'flowgraph',version:2,exportedAt:new Date().toISOString(),data:{}};
      Object.keys(localStorage).forEach(k=>{
        if((k.startsWith('grafico-pro:')||k.startsWith('flowia:'))&&
           !k.startsWith('flowia:import:'))out.data[k]=localStorage.getItem(k);});
      const a=document.createElement('a');
      a.download='flowgraph-backup-'+new Date().toISOString().slice(0,10)+'.json';
      a.href=URL.createObjectURL(new Blob([JSON.stringify(out,null,2)],
        {type:'application/json'}));a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),4000);
      showToast('Backup exportado (sem cache de importação). Guarde o arquivo.');};
    const bi=$('backupImport');if(bi)bi.onchange=async()=>{
      try{const o=JSON.parse(await bi.files[0].text());
        if(!o||(o.app!=='flowgraph'&&o.app!=='flow-ia-terminal')||!o.data)throw new Error('arquivo inválido');
        let n=0;Object.entries(o.data).forEach(([k,v])=>{
          if((k.startsWith('grafico-pro:')||k.startsWith('flowia:'))&&
             !k.startsWith('flowia:import:')&&typeof v==='string'&&
             safeSet(k,v,'o backup'))n++;});
        showToast('Backup importado: '+n+' itens. Recarregando…');
        setTimeout(()=>location.reload(),900);
      }catch(e){showToast('Não consegui importar: '+(e.message||e));}};
  }else if(state.panel==='appearance'){renderAppearancePanel(panel);
  }else if(state.panel==='warren'){renderWarrenPanel(panel);
  }else if(state.panel==='strat'){renderStratPanel(panel);
  }else if(state.panel==='stratcfg'){renderStratCfgPanel(panel);
  }else if(state.panel==='ind'){renderIndPanel(panel);
  }else if(state.panel==='indcfg'){renderIndCfgPanel(panel);
  }else if(state.panel==='patterns'){renderPatternPanel(panel);
  }else{
    const nd=state.drawings.length,tfLabel=(TFS.find(x=>x[0]===state.tf)||[])[1];
    panel.innerHTML='<button class="panel-close" id="panelClose" aria-label="Fechar desenhos">✕</button>'+
      '<h2>Meus desenhos</h2><div class="sub">'+state.ticker+' · '+tfLabel+' — '+(nd?nd+' desenho(s) neste papel e tempo gráfico. Toque num item para selecionar no gráfico.':'nenhum desenho aqui.')+'</div>'+
      (nd?state.drawings.map((d,i)=>{
        const p=d.pts[0],meta=((d.origin==='warren'||d.warren===true)?'Warren IA · ':'')+
          (d.fixedFromWarren?'fixado · ':'')+(d.warrenHidden?'oculto · ':'')+
          fmtDate(p.t,state.tf)+' · R$ '+fmt(p.p)+(d.pts[1]?' → R$ '+fmt(d.pts[1].p):'')+(d.pts.length>2?' · '+d.pts.length+' pontos':'');
        return '<div class="draw-row'+(i===state.selDraw?' sel':'')+'" data-draw="'+i+'" role="button" tabindex="0" aria-pressed="'+(i===state.selDraw)+'">'+
          '<span style="flex:1;min-width:0">'+escHtml(d.warrenLabel||DRAW_LABEL[d.type]||d.type)+'<span class="meta">'+meta+'</span></span>'+
          '<button class="draw-del" data-del="'+i+'" title="Apagar este desenho" aria-label="Apagar '+escHtml(d.warrenLabel||DRAW_LABEL[d.type]||d.type)+'">'+icon('clear')+'</button></div>';
      }).join('')
      :'<div class="empty">Nenhum desenho em '+state.ticker+' · '+tfLabel+'.<br>Escolha uma ferramenta na barra à esquerda e toque no gráfico.</div>')+
      ((state.drawings[state.selDraw]&&toolDef(state.drawings[state.selDraw].type).fib)
        ?(()=>{const d=state.drawings[state.selDraw],cfg=fibConfig(d);
          return '<div class="group">Configurar '+escHtml(toolDef(d.type).label)+'</div>'+
          '<div class="sub">Níveis, cor, preço/% e extensão das linhas. Arraste o desenho ou as alças no gráfico; ímã de OHLC vale ao criar e mover.</div>'+
          cfg.levels.map((l,i)=>'<div class="fib-level">'+
            '<input type="checkbox" data-fib-on="'+i+'"'+(l.on?' checked':'')+' aria-label="Mostrar nível '+l.v+'">'+
            '<input type="number" data-fib-v="'+i+'" value="'+l.v+'" step="0.001" aria-label="Valor do nível">'+
            '<input type="color" data-fib-c="'+i+'" value="'+l.color+'" aria-label="Cor do nível"></div>').join('')+
          '<div class="cfg-row"><label>Mostrar preço</label><input type="checkbox" id="fibShowPrice"'+(cfg.showPrice?' checked':'')+'></div>'+
          '<div class="cfg-row"><label>Mostrar % / nível</label><input type="checkbox" id="fibShowPct"'+(cfg.showPct?' checked':'')+'></div>'+
          '<div class="cfg-row"><label>Estender linhas</label><input type="checkbox" id="fibExtend"'+(cfg.extend?' checked':'')+'></div>'+
          '<div class="panel-actions"><button class="pbtn" id="fibAddLevel">+ Nível</button>'+
          '<button class="pbtn" id="fibReset">Níveis padrão</button></div>';})()
        :'')+
      ((state.drawings[state.selDraw]&&state.drawings[state.selDraw].type==='text')
        ?'<div class="cfg-row"><label>Texto do rótulo</label><input type="text" id="drawText" value="'+escHtml(state.drawings[state.selDraw].text||'Texto')+'" maxlength="60" style="width:150px;height:40px;border-radius:8px;border:1px solid var(--line);background:var(--panel2);color:var(--txt);padding:0 8px"></div>'
        :'')+
      '<div class="panel-actions">'+
        '<button class="pbtn" id="undoBtn2"'+(state.undoStack.length?'':' disabled')+'>Desfazer</button>'+
        '<button class="pbtn danger" id="delSel"'+(state.selDraw>=0?'':' disabled')+'>Apagar selecionado</button>'+
      '</div>'+
      (state.confirmClear&&nd
        ?'<div class="confirm-box">Limpar os <b>'+nd+' desenho(s)</b> de <b>'+state.ticker+' · '+tfLabel+'</b>?<br>Desenhos de outros papéis/TFs não são apagados.'+
          '<div class="panel-actions"><button class="pbtn" id="cancelClear">Cancelar</button>'+
          '<button class="pbtn confirm" id="doClear">Limpar tudo</button></div></div>'
        :'<div class="panel-actions"><button class="pbtn danger" id="askClear"'+(nd?'':' disabled')+'>Limpar desenhos deste gráfico…</button></div>');
    panel.querySelectorAll('[data-draw]').forEach(el=>{
      const pick=()=>selectElement({kind:'drawing',index:+el.dataset.draw});
      el.onclick=pick;el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();pick();}};});
    panel.querySelectorAll('[data-del]').forEach(b=>b.onclick=e=>{e.stopPropagation();deleteDrawing(+b.dataset.del);});
    const dt=$('drawText');if(dt)dt.oninput=()=>{const d=state.drawings[state.selDraw];
      if(d){d.text=dt.value||'Texto';saveDrawings();draw();}};
    const selD=state.drawings[state.selDraw];
    if(selD&&toolDef(selD.type).fib){
      if(!selD.config)selD.config=fibConfig(selD);
      const upd=()=>{saveDrawings();draw();};
      panel.querySelectorAll('[data-fib-on]').forEach(el=>el.onchange=()=>{
        selD.config.levels[+el.dataset.fibOn].on=el.checked;upd();});
      panel.querySelectorAll('[data-fib-v]').forEach(el=>el.onchange=()=>{
        const v=parseFloat(el.value);
        if(isFinite(v))selD.config.levels[+el.dataset.fibV].v=v;upd();buildControls();});
      panel.querySelectorAll('[data-fib-c]').forEach(el=>el.oninput=()=>{
        selD.config.levels[+el.dataset.fibC].color=el.value;upd();});
      const sp=$('fibShowPrice'),sx=$('fibShowPct'),ex=$('fibExtend');
      if(sp)sp.onchange=()=>{selD.config.showPrice=sp.checked;upd();};
      if(sx)sx.onchange=()=>{selD.config.showPct=sx.checked;upd();};
      if(ex)ex.onchange=()=>{selD.config.extend=ex.checked;upd();};
      const add=$('fibAddLevel');if(add)add.onclick=()=>{
        selD.config.levels.push({v:1.618,on:true,color:'#FF7A00'});upd();buildControls();};
      const rs=$('fibReset');if(rs)rs.onclick=()=>{
        selD.config=fibConfig({type:selD.type});upd();buildControls();};
    }
    const u=$('undoBtn2');if(u)u.onclick=()=>undoDraw();
    const ds=$('delSel');if(ds)ds.onclick=()=>deleteSelectedElement();
    const ask=$('askClear');if(ask)ask.onclick=()=>{state.confirmClear=true;buildControls();};
    const cc=$('cancelClear');if(cc)cc.onclick=()=>{state.confirmClear=false;buildControls();};
    const dc=$('doClear');if(dc)dc.onclick=()=>clearDrawings();
  }
  const pc=$('panelClose');if(pc)pc.onclick=()=>closePanel();
  const scroll=document.createElement('div');
  scroll.className='panel-scroll';
  while(panel.firstChild)scroll.appendChild(panel.firstChild);
  panel.appendChild(scroll);
  makePanelDraggable(panel);
  panel.onclick=e=>e.stopPropagation();
}
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();$('search').focus();$('search').select();search($('search').value);}
  else if(e.key==='Enter'&&state.pending&&toolDef(state.pending.type).points==='path'&&
      !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)){e.preventDefault();finishPendingDrawing();}
  else if(e.key==='Escape'){closePanel();closeMenus();closePopovers();
    if(typeof closeAddMenu==='function')closeAddMenu();hideResults();
    if(document.body.classList.contains('maximized')){
      document.body.classList.remove('maximized');
      const mb=$('maxBtn');if(mb)mb.setAttribute('aria-pressed','false');
      if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
      resize();}
    cancelPending();
    if(dragLabel){if(dragLabel.kind==='pattern')setPatternLabelOff(dragLabel.part||'name',dragLabel.orig);
      else{const d=state.drawings[dragLabel.index];
        if(d){d.labelOffset=dragLabel.orig;
          if(dragLabel.undoPushed)state.undoStack.pop();saveDrawings();}}
      dragLabel=null;}
    if(dragDraw){const d=state.drawings[dragDraw.index];
      if(d&&dragDraw.moved){d.pts=JSON.parse(JSON.stringify(dragDraw.orig));
        if(dragDraw.undoPushed)state.undoStack.pop();saveDrawings();}
      dragDraw=null;buildControls();}
    draw();}
  else if((e.ctrlKey||e.metaKey)&&e.key==='\\'&&
      !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)&&
      !document.activeElement.isContentEditable){
    e.preventDefault();
    if(typeof toggleModuleArea==='function')toggleModuleArea();}
  else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&
      !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)&&
      !document.activeElement.isContentEditable){e.preventDefault();undoDraw();}
  else if(e.key==='Delete'||e.key==='Backspace'){
    const ae=document.activeElement;
    const typing=ae&&(/INPUT|TEXTAREA|SELECT/.test(ae.tagName)||ae.isContentEditable);
    if(!typing&&(state.selEl||state.selDraw>=0||state.pending)){
      e.preventDefault();deleteSelectedElement();}
  }
});


/* ---------- LOTE 1: popovers exclusivos, menu Mais, bottom sheet ---------- */
const POPOVER_PAIRS=[['workspaceMenu','workspaceBtn'],['addMenu','addBtn'],
  ['helpPop','helpBtn'],['installPop','installBtn']];
function closePopovers(exceptId){
  POPOVER_PAIRS.forEach(([popId,btnId])=>{
    if(popId===exceptId)return;
    const pop=$(popId),btn=$(btnId);
    if(pop)pop.hidden=true;
    if(btn)btn.setAttribute('aria-expanded','false');});
}
/* abrir qualquer menu/popover fecha os outros e os resultados da busca */
document.addEventListener('click',e=>{
  const t=e.target;
  const pair=POPOVER_PAIRS.find(([,btnId])=>t.closest&&t.closest('#'+btnId));
  if(pair){closePopovers(pair[0]);closeMenus();hideResults();return;}
  if(t.closest&&t.closest('#indTopBtn,#stratTopBtn,#warrenTopBtn,#moreBtn,'+
      '#chartTypeBtn,#compareBtn,[data-toolcat],[data-patterns]')){
    closePopovers();hideResults();return;}
  if(t.closest&&t.closest('.popover,#search,#results'))return;
  closePopovers();
},true);
/* menu "⋯ Mais": tudo que a largura escondeu da linha do gráfico,
   com o mesmo clique do botão original (nenhuma função removida) */
const MORE_ITEMS=[
  ['liveRefreshBtn','↻ Atualizar agora (Yahoo, delay ~15 min)'],
  ['warrenTopBtn','✨ Warren IA'],
  ['radarTopBtn','📡 Radar B3'],
  ['newsTopBtn','📰 Radar de Notícias'],
  ['eyeBtn',()=>state.hideDrawings?'👁 Mostrar desenhos':'👁 Ocultar desenhos'],
  ['compareBtn','+ Comparar com outro papel'],
  ['chartTypeBtn','Tipo de gráfico'],
  ['candleBtn','Tipo de candle (sólido/vazado)'],
  ['alertBtn','🔔 Alertas / ajustes'],
  ['snapshotBtn','📷 Baixar imagem do gráfico (PNG)'],
  ['appearanceBtn','🎨 Aparência — cores dos candles e fundo'],
  ['moduleToggleBtn',()=>typeof moduleHidden==='function'&&moduleHidden()
    ?'◧ Mostrar área do módulo':'◧ Esconder área do módulo'],
  ['listBtn','☰ Lista de papéis'],
  ['maxBtn',()=>document.body.classList.contains('maximized')
    ?'⤡ Sair do gráfico maximizado':'⛶ Maximizar gráfico']];
function isHiddenEl(el){return!el||getComputedStyle(el).display==='none';}
function openMoreMenu(){
  const btn=$('moreBtn');if(!btn)return;
  const wasOpen=!!document.querySelector('.menu-pop[data-more]');
  closeMenus();closePopovers();hideResults();
  if(wasOpen)return;
  const hidden=MORE_ITEMS.filter(([id])=>isHiddenEl($(id)));
  const items=hidden.length?hidden:MORE_ITEMS;
  const clock=$('candleClock'),status=$('liveStatus'),interval=$('liveInterval');
  let info='';
  if(isHiddenEl(clock)&&clock&&clock.textContent.trim()&&clock.textContent.trim()!=='⏱ —')
    info+='<div class="menu-info">Relógio do candle: <b>'+escHtml(clock.textContent.trim())+
      '</b> (pregão B3; dado com delay ~15 min)</div>';
  if(isHiddenEl(status)&&status&&status.textContent.trim())
    info+='<div class="menu-info">Atualização: '+escHtml(status.textContent.trim())+'</div>';
  const m=openMenu(btn,'<h3>Mais ações do gráfico</h3>'+info+
    items.map(([id,label])=>'<button data-more-target="'+id+'">'+
      (typeof label==='function'?label():label)+'</button>').join('')+
    (isHiddenEl(interval)
      ?'<button data-more-interval>Atualização automática: <b>'+
        (interval.value==='0'?'desligada':interval.value==='300'?'5min':interval.value+'s')+
        '</b> · tocar para trocar</button>':''));
  m.dataset.more='1';
  btn.setAttribute('aria-expanded','true');
  m.querySelectorAll('[data-more-target]').forEach(b=>b.onclick=()=>{
    const target=$(b.dataset.moreTarget);
    closeMenus();
    if(target)target.click();});
  const iv=m.querySelector('[data-more-interval]');
  if(iv)iv.onclick=()=>{
    const vals=['30','60','300','0'];
    interval.value=vals[(vals.indexOf(interval.value)+1)%vals.length];
    interval.dispatchEvent(new Event('change',{bubbles:true}));
    closeMenus();openMoreMenu();};
}
(function bindMoreBtn(){
  const btn=$('moreBtn');if(!btn)return;
  btn.onclick=e=>{e.stopPropagation();openMoreMenu();};
})();
/* bottom sheet (celular): arrastar a alça/título para baixo fecha,
   toque fora fecha, e as abas inferiores nunca ficam bloqueadas */
(function bindSheetGestures(){
  let startY=null,dy=0,panel=null;
  document.addEventListener('pointerdown',e=>{
    if(innerWidth>900||!state.panel)return;
    panel=$('sidePanel');
    if(!panel||panel.hidden)return;
    const t=e.target;
    if(t.closest&&t.closest('#mobileTabs'))return; /* aba decide */
    if(!panel.contains(t)){
      if(t.closest&&t.closest('#indTopBtn,#stratTopBtn,#warrenTopBtn,'+
          '#toolrail,.menu-pop,.popover,#moreBtn,#topbar'))return;
      closePanel();return;}
    const r=panel.getBoundingClientRect();
    if(e.clientY-r.top<=34&&!(t.closest&&t.closest('button,input,select,textarea,a'))){
      startY=e.clientY;dy=0;}
  },true);
  document.addEventListener('pointermove',e=>{
    if(startY==null||!panel)return;
    dy=Math.max(0,e.clientY-startY);
    panel.style.transform='translateY('+dy+'px)';
  },true);
  const end=()=>{
    if(startY==null)return;
    const close=dy>70;startY=null;dy=0;
    if(panel)panel.style.transform='';
    if(close)closePanel();
  };
  document.addEventListener('pointerup',end,true);
  document.addEventListener('pointercancel',end,true);
})();
/* legenda: botão expandir só aparece quando há conteúdo escondido */
function syncLegendToggle(){
  const leg=$('legend'),btn=$('legendToggle');
  if(!leg||!btn)return;
  const open=document.body.classList.contains('legend-open');
  const clipped=leg.scrollHeight>leg.clientHeight+4;
  btn.hidden=!(open||clipped)||!leg.innerHTML.trim();
  btn.textContent=open?'⤡':'⤢';
  btn.setAttribute('aria-expanded',String(open));
  btn.setAttribute('aria-label',open?'Recolher legenda':'Expandir legenda completa');
  const wrap=$('wrap');
  if(wrap&&!btn.hidden){
    btn.style.left=Math.max(4,leg.offsetLeft+leg.offsetWidth-36)+'px';
    btn.style.top=Math.max(2,leg.offsetTop+leg.offsetHeight-16)+'px';}
}
(function bindLegendToggle(){
  const btn=$('legendToggle'),leg=$('legend');
  if(!btn||!leg)return;
  btn.onclick=e=>{e.stopPropagation();
    document.body.classList.toggle('legend-open');
    requestAnimationFrame(syncLegendToggle);};
  new MutationObserver(()=>requestAnimationFrame(syncLegendToggle))
    .observe(leg,{childList:true});
  addEventListener('resize',()=>requestAnimationFrame(syncLegendToggle));
})();
/* toolrail: pista de rolagem quando há ferramentas abaixo */
function syncToolrailHint(){
  const rail=$('toolrail'),hint=$('toolrailHint');
  if(!rail||!hint)return;
  const can=rail.scrollHeight>rail.clientHeight+4&&
    rail.scrollTop+rail.clientHeight<rail.scrollHeight-4;
  hint.hidden=!can;
  rail.classList.toggle('can-scroll',can);
}
(function bindToolrailHint(){
  const rail=$('toolrail'),hint=$('toolrailHint');
  if(!rail||!hint)return;
  rail.addEventListener('scroll',syncToolrailHint,{passive:true});
  hint.onclick=()=>rail.scrollBy({top:170,
    behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  addEventListener('resize',()=>requestAnimationFrame(syncToolrailHint));
  requestAnimationFrame(syncToolrailHint);
})();
/* aria-selected das abas (painel direito, Radar, Notícias) em sincronia */
function syncAriaTabs(){
  document.querySelectorAll('[role="tablist"]').forEach(list=>{
    list.querySelectorAll('[role="tab"]').forEach(b=>
      b.setAttribute('aria-selected',String(b.classList.contains('on'))));});
}
document.addEventListener('click',()=>setTimeout(syncAriaTabs,0));
addEventListener('load',()=>setTimeout(syncAriaTabs,300));
