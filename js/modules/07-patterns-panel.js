/* ---------- painel Padrões: identificar primeiro, desenhar depois ---------- */
function computePatternScan(){
  state.patternScan=state.bars.length?detectPatterns(state.bars):null;
  /* destaque automático: o mais relevante ainda não excluído da tela */
  state.patternSel=state.patternScan?
    state.patternScan.patterns.findIndex(p=>!state.patternDismissed[patternKey(p)]):-1;
  return state.patternScan;
}
function framePatternView(p){
  if(!p||!state.bars.length)return;
  const span=p.endIdx-p.startIdx+1;
  state.view.end=state.bars.length;
  state.view.count=Math.max(70,Math.min(state.bars.length,span+45));
  if(state.view.end-state.view.count>p.startIdx)
    state.view.count=Math.min(state.bars.length,state.view.end-p.startIdx+10);
}
function refreshPatternScan(){
  /* troca de papel/TF: recalcula e destaca o mais relevante se o painel
     está aberto; senão invalida a projeção */
  if(state.panel==='patterns'){computePatternScan();framePatternView(selectedPattern());}
  else{state.patternScan=null;state.patternSel=-1;
    if(isSel('pattern')){state.selEl=null;syncSelTrash();}}
}
function openPatterns(){
  closeMenus();
  if(state.panel==='patterns'){state.panel=null;state.patternSel=-1;
    if(isSel('pattern'))state.selEl=null;
    syncSelTrash();buildControls();draw();return;}
  state.panel='patterns';state.patternManual=false;
  computePatternScan();
  framePatternView(selectedPattern());
  if(selectedPattern())selectElement({kind:'pattern'},{controls:false,draw:false});
  buildControls();draw();
}
function patternOnChart(p){
  return state.drawings.findIndex(d=>d.type===p.type&&d.pts.length===p.pts.length&&
    d.pts.every((q,i)=>q.t===p.pts[i].t&&Math.abs(q.p-p.pts[i].p)<1e-9));
}
function applyDetectedPattern(idx){
  const scan=state.patternScan;if(!scan||!scan.patterns[idx])return;
  const p=scan.patterns[idx];
  /* tocar num padrão troca a formação sombreada + projeção no gráfico
     (e traz de volta um padrão excluído com Delete) */
  delete state.patternDismissed[patternKey(p)];
  state.patternSel=idx;
  selectElement({kind:'pattern'},{controls:false,draw:false});
  framePatternView(p);
  buildControls();draw();
}
function savePatternAsDrawing(){
  const p=selectedPattern();if(!p)return;
  let di=patternOnChart(p);
  if(di<0){
    pushUndo();
    state.drawings.push({type:p.type,pts:p.pts.map(q=>({t:q.t,p:q.p})),
      detected:{score:p.score,status:p.status,ticker:state.ticker,tf:state.tf}});
    di=state.drawings.length-1;
    saveDrawings();
  }
  state.hideDrawings=false;
  selectElement({kind:'drawing',index:di});
}
function renderPatternPanel(panel){
  const tfLabel=(TFS.find(x=>x[0]===state.tf)||[])[1];
  const scan=state.patternScan||computePatternScan();
  const manualTools=TOOL_CATS.find(c=>c[0]==='patterns')[2];
  let html='<button class="panel-close" id="panelClose" aria-label="Fechar padrões">✕</button>'+
    '<h2>Padrões identificados</h2>'+
    '<div class="sub"><b>'+state.ticker+' · '+tfLabel+'</b> — identificação automática nos candles reais (delay ~15 min), como no Investing: primeiro o sistema procura, depois você desenha o que quiser.</div>';
  if(!state.bars.length){
    html+='<div class="empty">Sem candles reais de '+state.ticker+' neste tempo gráfico — nada para identificar.</div>';
  }else if(scan){
    const w0=state.bars[scan.windowStart],w1=state.bars[scan.windowEnd];
    html+='<div class="pat-window">Janela analisada: últimos <b>'+(scan.windowEnd-scan.windowStart+1)+
      ' candles</b> ('+fmtDate(w0.t,state.tf)+' → '+fmtDate(w1.t,state.tf)+') · pivôs confirmados com '+
      scan.pivotK+' candles à direita (sem olhar o futuro). Nota = qualidade geométrica do desenho, <b>não é probabilidade de lucro</b>.</div>';
    const sel=selectedPattern();
    if(sel){
      const pr=sel.projection,stCls=sel.status==='rompido'?'st-rompido':sel.status==='invalidado'?'st-invalidado':'st-formando';
      const pctTxt=v=>(v>=0?'+':'')+fmt(v)+'%';
      html+='<div class="pat-hero">'+
        '<div class="pat-hero-top"><span class="pat-hero-tag">'+(state.patternSel===0?'MAIS RELEVANTE':'PROJEÇÃO NO GRÁFICO')+'</span>'+
        '<span class="st-badge '+stCls+'">'+sel.status.toUpperCase()+'</span></div>'+
        '<div class="pat-hero-name">'+escHtml(sel.name)+' <span class="pat-hero-tf">· '+tfLabel+'</span></div>'+
        '<div class="pat-meta">Relevância <b>'+sel.relevance+'</b> (recência + qualidade geométrica '+sel.score+
        ' + proximidade do nível-chave) — não é probabilidade.</div>'+
        '<div class="pat-meta">'+escHtml(pr.missing)+'</div>'+
        '<div class="pat-grid">'+
        '<div><span>Gatilho</span><b>R$ '+fmt(pr.trigger)+'</b><small>'+pctTxt(pr.distTriggerPct)+' do atual</small></div>'+
        '<div><span>Alvo geométrico</span><b>R$ '+fmt(pr.target)+'</b><small>'+pctTxt(pr.distTargetPct)+' do atual</small></div>'+
        '<div><span>Invalidação</span><b>R$ '+fmt(pr.invalidation)+'</b><small>'+pctTxt(pr.distInvalidationPct)+' do atual</small></div>'+
        '<div><span>Horizonte</span><b>≈ '+pr.horizon+' candles</b><small>'+tfLabel+' a partir do último</small></div>'+
        '</div>'+
        '<div class="pat-meta"><b>Confirmação:</b> fechar '+(pr.dir>0?'acima':'abaixo')+' de R$ '+fmt(pr.trigger)+
        ' projeta caminho até R$ '+fmt(pr.target)+(pr.rewardRisk?' (alvo/risco geométrico ≈ '+fmt(pr.rewardRisk,1)+'R)':'')+
        '.<br><b>Falha:</b> fechar '+(pr.dir>0?'abaixo':'acima')+' de R$ '+fmt(pr.invalidation)+
        ' invalida e projeta continuação contrária até ≈ R$ '+fmt(pr.failEnd)+'.</div>'+
        '<div class="pat-meta">Projeção geométrica do padrão a partir dos últimos candles — <b>não é garantia nem previsão certa</b>.</div>'+
        '<div class="panel-actions"><button class="pbtn" id="patSaveDraw">Salvar como desenho editável</button>'+
        '<button class="pbtn danger" id="patDelete">Excluir padrão (Delete)</button></div>'+
        '</div>';
    }
    if(scan.patterns.length){
      html+='<div class="group">'+scan.patterns.length+' padrão(ões) por relevância — toque para trocar a projeção</div>'+
        scan.patterns.map((p,i)=>{
          const onChart=patternOnChart(p)>=0;
          const stCls=p.status==='rompido'?'st-rompido':p.status==='invalidado'?'st-invalidado':'st-formando';
          const dismissed=!!state.patternDismissed[patternKey(p)];
          return '<button class="pat-item'+(i===state.patternSel&&!dismissed?' on':'')+
            (dismissed?' dismissed':'')+'" data-pat="'+i+'" aria-pressed="'+
            (i===state.patternSel&&!dismissed)+'">'+
            '<span class="pat-top"><span class="pat-name">'+(i===0?'★ ':'')+escHtml(p.name)+'</span>'+
            '<span class="pat-score" title="Relevância (qualidade geométrica '+p.score+')">'+p.relevance+'</span></span>'+
            '<span class="pat-bar"><i style="width:'+p.relevance+'%"></i></span>'+
            '<span class="pat-meta"><span class="st-badge '+stCls+'">'+p.status.toUpperCase()+'</span> '+
            fmtDate(state.bars[p.startIdx].t,state.tf)+' → '+fmtDate(state.bars[p.endIdx].t,state.tf)+
            ' · '+tfLabel+'</span>'+
            '<span class="pat-meta">Gatilho: <b>R$ '+fmt(p.projection.trigger)+'</b>'+
            ' · alvo geométrico <b>R$ '+fmt(p.projection.target)+'</b> em ≈ '+p.projection.horizon+' candles (projeção, não garantia)'+
            '</span>'+
            '<span class="pat-meta">'+escHtml(p.reason)+(onChart?' · <b>salvo como desenho</b> (arrastável/editável)':'')+(dismissed?' · <b>excluído da tela</b> (toque para mostrar de novo)':'')+'</span>'+
            '</button>';
        }).join('');
    }else{
      html+='<div class="empty">Nenhum padrão passou no critério geométrico em '+state.ticker+' · '+tfLabel+
        ' nesta janela. Não forcei resultado: troque o tempo gráfico ou desenhe manualmente abaixo.</div>';
    }
  }
  html+='<div class="panel-actions"><button class="pbtn" id="patRescan">Identificar novamente</button>'+
    '<button class="pbtn" id="patManualBtn" aria-expanded="'+state.patternManual+'">Desenhar padrão manual</button></div>';
  if(state.patternManual){
    html+='<div class="group">Desenhar manualmente (15 padrões)</div>'+
      manualTools.map(id=>{const d=toolDef(id);
        return '<button class="ind-item'+(state.tool===id?' on':'')+'" data-manual-pat="'+id+'">'+
          '<span class="pat-ico">'+icon(d.icon)+'</span>'+escHtml(d.label.replace('Padrão — ',''))+
          '<span class="st">'+d.points+' pts</span></button>';}).join('');
  }
  panel.innerHTML=html;
  panel.querySelectorAll('[data-pat]').forEach(b=>b.onclick=()=>applyDetectedPattern(+b.dataset.pat));
  const rs=$('patRescan');if(rs)rs.onclick=()=>{state.patternDismissed={};
    computePatternScan();framePatternView(selectedPattern());
    if(selectedPattern())selectElement({kind:'pattern'},{controls:false,draw:false});
    buildControls();draw();};
  const pd=$('patDelete');if(pd)pd.onclick=()=>{
    selectElement({kind:'pattern'},{controls:false,draw:false});
    deleteSelectedElement();};
  const sd=$('patSaveDraw');if(sd)sd.onclick=()=>savePatternAsDrawing();
  const mb=$('patManualBtn');if(mb)mb.onclick=()=>{state.patternManual=!state.patternManual;buildControls();};
  panel.querySelectorAll('[data-manual-pat]').forEach(b=>b.onclick=()=>selectTool(b.dataset.manualPat));
}

