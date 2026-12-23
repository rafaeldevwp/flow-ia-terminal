/* ---------- desenhos ---------- */
const dkey=()=>'grafico-pro:'+state.ticker+':'+state.tf;
function loadDrawings(){try{state.drawings=sanitizeDrawings(JSON.parse(localStorage.getItem(dkey())||'[]'));}catch(e){state.drawings=[];}
  state.selDraw=-1;if(state.selEl&&state.selEl.kind==='drawing')state.selEl=null;state.undoStack=[];state.confirmClear=false;syncSelTrash();}
function saveDrawings(){safeSet(dkey(),sanitizeDrawings(state.drawings),'os desenhos');}
/*SEL-DELETE-START*/
/* Seleção única de elemento da tela: desenho, indicador, estratégia,
   padrão identificado ou comparação. Delete/lixeira apaga o selecionado,
   seja qual for o tipo; desfazer restaura qualquer um deles. */
function patternKey(p){return p?[state.ticker,state.tf,p.type,p.startIdx,p.endIdx,
  p.pts.map(q=>q.t).join(',')].join('|'):'';}
function isSel(kind,uid){return !!(state.selEl&&state.selEl.kind===kind&&
  (uid==null||state.selEl.uid===uid));}
function selectedLabel(){
  const sel=state.selEl;if(!sel)return'';
  if(sel.kind==='drawing'){const d=state.drawings[sel.index];
    return d?(d.warrenLabel||DRAW_LABEL[d.type]||d.type):'';}
  if(sel.kind==='indicator'){const inst=state.indInstances.find(x=>x.uid===sel.uid);
    return inst?indLabel(inst):'';}
  if(sel.kind==='strategy'){const inst=state.stratInstances.find(x=>x.uid===sel.uid);
    const def=inst&&typeof stratDef==='function'?stratDef(inst.stratId):null;
    return def?def.name:(inst?inst.stratId:'');}
  if(sel.kind==='pattern'){const p=selectedPattern();return p?'Padrão '+p.name:'';}
  if(sel.kind==='compare')return state.compare?'Comparação '+state.compare.ticker:'';
  return'';
}
function syncSelTrash(){
  const btn=document.getElementById('selTrash');if(!btn)return;
  const label=selectedLabel();
  btn.hidden=!label;
  if(label){const t=document.getElementById('selTrashTxt');
    if(t)t.textContent='Excluir '+label;
    btn.setAttribute('aria-label','Excluir '+label+' (Delete)');}
}
function selectElement(sel,opts){
  opts=opts||{};
  state.selEl=sel||null;
  state.selDraw=sel&&sel.kind==='drawing'?sel.index:-1;
  syncSelTrash();
  if(opts.controls!==false)buildControls();
  if(opts.draw!==false)draw();
}
function clearSelection(opts){selectElement(null,opts);}
function snapshotElements(){
  return JSON.stringify({drawings:state.drawings,indInstances:state.indInstances,
    stratInstances:state.stratInstances,compare:state.compare,
    patternSel:state.patternSel,patternDismissed:state.patternDismissed,
    selDraw:state.selDraw,selEl:state.selEl,hideDrawings:state.hideDrawings});
}
function pushUndo(){state.undoStack.push(snapshotElements());
  if(state.undoStack.length>40)state.undoStack.shift();}
function undoDraw(){if(!state.undoStack.length)return;
  let snap;try{snap=JSON.parse(state.undoStack.pop());}catch(e){return;}
  if(Array.isArray(snap))snap={drawings:snap};
  state.drawings=snap.drawings||[];
  if(snap.indInstances)state.indInstances=snap.indInstances;
  if(snap.stratInstances)state.stratInstances=snap.stratInstances;
  if('compare' in snap)state.compare=snap.compare;
  if('patternSel' in snap)state.patternSel=snap.patternSel;
  if(snap.patternDismissed)state.patternDismissed=snap.patternDismissed;
  state.hideDrawings=!!snap.hideDrawings;
  state.selDraw=snap.selDraw!=null?snap.selDraw:-1;
  state.selEl=snap.selEl||(state.selDraw>=0?{kind:'drawing',index:state.selDraw}:null);
  state.pending=null;state.confirmClear=false;
  saveDrawings();saveIndInstances();saveStratInstances();
  computeIndicators();computeStrategies();renderCompareTag();
  syncSelTrash();buildControls();updateToolHint();draw();}
function deleteDrawing(i){if(i<0||i>=state.drawings.length)return;pushUndo();
  state.drawings.splice(i,1);state.selDraw=-1;
  if(state.selEl&&state.selEl.kind==='drawing')state.selEl=null;
  state.confirmClear=false;saveDrawings();syncSelTrash();
  buildControls();updateToolHint();draw();}
function deleteIndicator(uid){
  if(!state.indInstances.some(x=>x.uid===uid))return false;
  pushUndo();
  state.indInstances=state.indInstances.filter(x=>x.uid!==uid);
  if(state.configUid===uid){state.configUid=null;if(state.panel==='indcfg')state.panel='ind';}
  if(isSel('indicator',uid))state.selEl=null;
  saveIndInstances();computeIndicators();syncSelTrash();
  buildControls();draw();return true;
}
function deleteStrategy(uid){
  if(!state.stratInstances.some(x=>x.uid===uid))return false;
  pushUndo();
  state.stratInstances=state.stratInstances.filter(x=>x.uid!==uid);
  if(state.stratConfigUid===uid){state.stratConfigUid=null;
    if(state.panel==='stratcfg')state.panel='strat';}
  if(isSel('strategy',uid))state.selEl=null;
  saveStratInstances();computeStrategies();syncSelTrash();
  buildControls();draw();return true;
}
function deletePattern(){
  const p=selectedPattern();if(!p)return false;
  pushUndo();
  state.patternDismissed[patternKey(p)]=true;
  state.patternSel=-1;
  if(isSel('pattern'))state.selEl=null;
  syncSelTrash();buildControls();draw();return true;
}
function deleteCompare(){
  if(!state.compare)return false;
  pushUndo();state.compare=null;
  if(isSel('compare'))state.selEl=null;
  renderCompareTag();syncSelTrash();buildControls();draw();return true;
}
function deleteSelectedElement(){
  const sel=state.selEl;
  if(state.pending){cancelPending();return true;}
  if(!sel){
    if(state.selDraw>=0){deleteDrawing(state.selDraw);return true;}
    return false;
  }
  if(sel.kind==='drawing'){deleteDrawing(sel.index);return true;}
  if(sel.kind==='indicator')return deleteIndicator(sel.uid);
  if(sel.kind==='strategy')return deleteStrategy(sel.uid);
  if(sel.kind==='pattern')return deletePattern();
  if(sel.kind==='compare')return deleteCompare();
  return false;
}
function clearDrawings(){if(!state.drawings.length)return;pushUndo();
  state.drawings=[];state.selDraw=-1;
  if(state.selEl&&state.selEl.kind==='drawing')state.selEl=null;
  state.pending=null;state.confirmClear=false;saveDrawings();syncSelTrash();
  buildControls();draw();}
/*SEL-DELETE-END*/

/* ---------- desenho do gráfico ---------- */
function resize(){const vt=$('volumeTooltip');if(vt)vt.hidden=true;state.volumeHover=null;
  const r=$('wrap').getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);
  W=r.width;H=r.height;cv.width=W*dpr;cv.height=H*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);draw();}
function resetChartView(){
  state.view={end:state.bars.length,count:Math.min(120,state.bars.length)};
  state.priceScale={zoom:1,center:null};draw();
}
function visible(){
  const cap=state.replay.on?Math.max(1,state.replay.idx+1):state.bars.length;
  const count=DragCore.clamp(state.view.count||120,8,Math.max(20,state.bars.length*1.2));
  const endF=DragCore.clamp(state.view.end,Math.min(count,cap),cap+15);
  const startF=endF-count;
  return{start:Math.max(0,Math.floor(startF)),end:Math.min(cap,Math.ceil(endF)),
    startF,endF,count,cap};
}
function normalizeChartView(){
  /* vista antiga esticada (layout salvo, troca de largura): desfaz o
     zoom exagerado preservando o centro; preço volta ao limite */
  if(!state.bars.length||W<50)return;
  const plotW=W-64,future=geom?(geom.futureSlots||0):0;
  const minC=DragCore.zoomMinCount(plotW,future);
  if(state.view.count<minC){
    const center=state.view.end-state.view.count/2;
    state.view.count=minC;
    const cap=state.replay.on?Math.max(1,state.replay.idx+1):state.bars.length;
    state.view.end=DragCore.clamp(center+minC/2,Math.min(minC,cap),cap+15);
  }
  if(state.priceScale&&state.priceScale.zoom)
    state.priceScale.zoom=DragCore.clamp(state.priceScale.zoom,
      DragCore.PRICE_ZOOM_MIN,DragCore.PRICE_ZOOM_MAX);
  window.__zoomInfo={count:state.view.count,plotW:Math.round(plotW),
    minCount:minC,maxStep:DragCore.ZOOM_MAX_STEP,
    priceZoom:state.priceScale?state.priceScale.zoom:1};
}
function draw(){
  if(!state.theme)return; /* 16-appearance ainda não carregou (corrida do ResizeObserver) */
  normalizeChartView();
  const TH=state.theme,TD=themeDerived();
  ctx.clearRect(0,0,W,H);ctx.fillStyle=TH.bg;ctx.fillRect(0,0,W,H);
  const bars=state.bars;if(!bars.length||W<50){$('legend').innerHTML='';
    const vt=$('volumeTooltip');if(vt)vt.hidden=true;state.volumeHover=null;
    const ctag=$('candleClockTag');if(ctag)ctag.hidden=true;
    const sc=$('subControls');if(sc)sc.innerHTML='';return;}
  const vis=visible(),{start,end}=vis,n=vis.count;
  const axisW=64,plotW=W-axisW,dateH=22;
  loadSubArea();
  const subInsts=state.indInstances.filter(x=>x.visible&&!IND_TYPES[x.type].overlay&&x.type!=='vol');
  if(state.subArea.maxUid&&!subInsts.some(x=>x.uid===state.subArea.maxUid))
    state.subArea.maxUid=null;
  /* altura padrão já legível (níveis visíveis), não a fatia comprimida
     de antes; expandir o conjunto/maximizar encolhe o gráfico principal,
     que continua utilizável, em vez de espremer os indicadores */
  const mobSub=W<=900;
  /* altura compacta (celular deitado): preço manda, subpainel rola */
  const compactH=H<300;
  const defSubH=!subInsts.length?0:compactH?84:subInsts.length===1?(mobSub?148:158)
    :subInsts.length===2?(mobSub?126:138):(mobSub?118:128);
  const subBig=state.subArea.expanded||!!state.subArea.maxUid;
  const mainMin=compactH?Math.round(H*(subBig?0.44:0.54))
    :subBig?DragCore.clamp(H*0.30,118,250)
    :DragCore.clamp(H*0.40,160,320);
  const subAvail=subInsts.length?Math.max(compactH?52:90,H-dateH-mainMin):0;
  const subLayout=DragCore.subLayout(
    subInsts.map(x=>({uid:x.uid,h:x.paneHeight,min:!!x.paneMin})),
    subAvail,defSubH,{expanded:state.subArea.expanded,
      maxUid:state.subArea.maxUid,minH:compactH?64:undefined});
  state.subArea.scroll=DragCore.subScrollClamp(
    state.subArea.scroll,subLayout.total,subAvail);
  const subScroll=state.subArea.scroll;
  const subH=Math.min(subLayout.total,subAvail);
  const mainH=H-subH-dateH,volInst=state.indInstances.find(x=>x.type==='vol'&&x.visible),volH=volInst?mainH*0.14:0,priceH=mainH-volH;
  let lo=Infinity,hi=-Infinity,vmax=0;
  for(let i=start;i<end;i++){lo=Math.min(lo,bars[i].l);hi=Math.max(hi,bars[i].h);vmax=Math.max(vmax,bars[i].v);}
  const projPat=selectedPattern();
  const warrenVisible=state.hideDrawings?[]:state.drawings.filter(d=>
    (d.origin==='warren'||d.warren===true)&&!d.warrenHidden);
  const warrenHorizon=warrenVisible.reduce((m,d)=>
    Math.max(m,d.warrenHorizon||0),0);
  const futureSlots=Math.max(
    projPat?Math.max(12,Math.min(projPat.projection.horizon+4,Math.round(n*0.38))):0,
    warrenHorizon?Math.max(10,Math.min(warrenHorizon+4,Math.round(n*0.42))):0);
  if(projPat){const pr=projPat.projection;
    [pr.trigger,pr.target,pr.invalidation,pr.failEnd].forEach(v=>{
      if(isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);}});}
  /* stop/alvo/zonas do Warren precisam caber na escala para serem vistos */
  if(typeof positionPriceLevels==='function')positionPriceLevels().forEach(v=>{lo=Math.min(lo,v);hi=Math.max(hi,v);});
  warrenVisible.forEach(d=>{if(toolDef(d.type).fib)return;
    (d.pts||[]).forEach(q=>{if(isFinite(q.p)){
      lo=Math.min(lo,q.p);hi=Math.max(hi,q.p);}});});
  const pad=(hi-lo)*0.07||hi*0.01;lo-=pad;hi+=pad;
  const autoLo=lo,autoHi=hi;
  if(state.priceScale.zoom!==1||state.priceScale.center!=null){
    const range=(autoHi-autoLo)/state.priceScale.zoom;
    const center=state.priceScale.center!=null?state.priceScale.center:(autoLo+autoHi)/2;
    lo=center-range/2;hi=center+range/2;
  }
  const step=plotW/(n+futureSlots),bw=Math.max(1,Math.min(14,step*0.68));
  const useLog=state.logScale&&lo>0;
  const fwd=p=>useLog?Math.log(Math.max(p,1e-9)):p;
  const inv=v=>useLog?Math.exp(v):v;
  const flo=fwd(lo),fhi=fwd(hi);
  const X=i=>(i-vis.startF+0.5)*step;
  const Y=p=>{const t=(fwd(p)-flo)/(fhi-flo);return state.invertScale?t*priceH:priceH-t*priceH;};
  const subTop=mainH+dateH;
  geom={start,end,startF:vis.startF,endF:vis.endF,count:vis.count,step,plotW,axisW,dateH,
    priceH,mainH,subH,subTop,subInsts,lo,hi,autoLo,autoHi,X,Y,futureSlots,
    volH,volMax:vmax,volBarW:bw,volumeVisible:!!volInst,
    subAvail,subTotal:subLayout.total,subOverflow:subLayout.overflow,
    subScroll,subExpanded:state.subArea.expanded,subMaxUid:state.subArea.maxUid,
    labelHits:[],positionLabelHits:[],patternLabelRect:null,patternLabelRects:[],comparePts:[],compareLabelRect:null,patternHit:null,
    subPanes:subInsts.map((inst,i)=>({uid:inst.uid,inst,
      top:subTop+subLayout[i].top-subScroll,h:subLayout[i].h,
      layoutTop:subLayout[i].top,min:subLayout[i].min,
      maximized:subLayout[i].maximized,lo:null,hi:null})),
    priceAt:y=>inv(flo+(state.invertScale?y/priceH:1-y/priceH)*(fhi-flo)),
    idxAt:x=>Math.max(0,Math.min(vis.cap-1,Math.floor(vis.startF+x/step))),
    idxFloatAt:x=>vis.startF+x/step};
  if(window.__zoomInfo){window.__zoomInfo.step=+step.toFixed(2);
    window.__zoomInfo.bodyW=+bw.toFixed(2);}
  /* grade + eixo preço */
  ctx.font='11px JetBrains Mono,monospace';ctx.textAlign='left';
  for(let g=0;g<=5;g++){const p=lo+(hi-lo)*g/5,y=Y(p);
    if(state.showGrid){ctx.strokeStyle=TD.grid;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(plotW,y);ctx.stroke();}
    ctx.fillStyle=TD.axisText;ctx.fillText(fmt(p),plotW+6,y+4);}
  /* eixo data */
  ctx.textAlign='center';const mob=W<=900;
  const every=Math.max(1,Math.ceil(n/(mob?3.2:6)));
  for(let i=start;i<end;i+=every){const x=X(i);if(mob&&x<74)continue;
    ctx.fillStyle=TD.dateText;
    ctx.fillText(mob?fmtDate(bars[i].t,'1d'):fmtDate(bars[i].t,state.tf),x,mainH+15);}
  /* volume */
  if(volInst&&vmax>0)for(let i=start;i<end;i++){const b=bars[i],h=b.v/vmax*volH;
    ctx.fillStyle=ChartTheme.alpha(b.c>=b.o?TH.up:TH.down,0.34);ctx.fillRect(X(i)-bw/2,mainH-h,bw,h);}
  if(!volInst){const vt=$('volumeTooltip');if(vt&&!vt.hidden)vt.hidden=true;
    state.volumeHover=null;}
  else if(state.volumeHover&&state.volumeHover.idx>=start&&state.volumeHover.idx<end&&vmax>0){
    const hi2=state.volumeHover.idx,hb=Math.max(2,bars[hi2].v/vmax*volH);
    ctx.strokeStyle='#FF7A00';ctx.lineWidth=1.6;
    ctx.strokeRect(X(hi2)-bw/2-1,mainH-hb-1,bw+2,hb+1);ctx.lineWidth=1;}
  /* indicadores de preço: desenhados DEPOIS dos candles, por cima,
     cada linha com caminho próprio e a cor exata da instância */
  const drawOverlayIndicators=()=>{
  state.indInstances.filter(x=>x.visible&&IND_TYPES[x.type].overlay).forEach(inst=>{
    const calc=IND_CALC[inst.uid];if(!calc)return;
    const indSel=isSel('indicator',inst.uid);
    if(indSel){ctx.save();ctx.shadowColor=inst.color;ctx.shadowBlur=9;}
    if(calc.band){ctx.fillStyle=inst.color+'18';ctx.beginPath();let pen=false;
      for(let i=start;i<end;i++){const v=calc.band.up[i];if(v==null)continue;
        if(!pen){ctx.moveTo(X(i),Y(v));pen=true;}else ctx.lineTo(X(i),Y(v));}
      for(let i=end-1;i>=start;i--){const v=calc.band.lo[i];if(v!=null)ctx.lineTo(X(i),Y(v));}
      ctx.closePath();ctx.fill();}
    (calc.lines||[]).forEach(ln=>strokeIndLine(ctx,ln.arr,X,Y,start,end,
      indLineColor(inst,ln),inst.width+(indSel?2.2:0),
      inst.colorCustom?null:(ln.dir||null)));
    if(calc.dots){ctx.fillStyle=inst.color;
      for(let i=start;i<end;i++){const v=calc.dots.arr[i];if(v==null)continue;
        ctx.beginPath();ctx.arc(X(i),Y(v),indSel?3.6:2,0,Math.PI*2);ctx.fill();}}
    if(indSel)ctx.restore();
  });
  if(volInst&&isSel('indicator',volInst.uid)){
    ctx.strokeStyle='#FF7A00';ctx.lineWidth=2;
    ctx.strokeRect(1,priceH+1,plotW-2,volH-2);ctx.lineWidth=1;}
  if(volInst){const calc=IND_CALC[volInst.uid];
    (calc&&calc.lines||[]).forEach(ln=>{ /* média de volume no rodapé do preço */
      const vm=vmax||1;ctx.strokeStyle=volInst.color;ctx.lineWidth=1;ctx.beginPath();let pen=false;
      for(let i=start;i<end;i++){const v=ln.arr[i];if(v==null)continue;
        const x=X(i),y=mainH-(v/vm)*volH;
        if(!pen){ctx.moveTo(x,y);pen=true;}else ctx.lineTo(x,y);}ctx.stroke();});}
  };
  if(state.showWatermark){ctx.save();ctx.font='800 '+Math.min(64,Math.max(30,plotW/9))+'px Inter,sans-serif';
  ctx.fillStyle=TD.watermark;ctx.textAlign='center';
  ctx.fillText(state.ticker+' · '+(TFS.find(x=>x[0]===state.tf)||[])[1],plotW/2,priceH*0.55);ctx.restore();}
  const dispBars=state.chartType==='heikin'?heikinAshi(bars):bars;
  const baseLine=bars[start]?bars[start].c:0;
  if(state.chartType==='line'||state.chartType==='area'||state.chartType==='baseline'){
    ctx.beginPath();let pen=false;
    for(let i=start;i<end;i++){const x=X(i),y=Y(bars[i].c);
      if(!pen){ctx.moveTo(x,y);pen=true;}else ctx.lineTo(x,y);}
    ctx.strokeStyle=TH.up;ctx.lineWidth=1.8;ctx.stroke();ctx.lineWidth=1;
    if(state.chartType!=='line'){
      const y0=state.chartType==='baseline'?Y(baseLine):priceH;
      ctx.lineTo(X(end-1),y0);ctx.lineTo(X(start),y0);ctx.closePath();
      ctx.fillStyle=ChartTheme.alpha(TH.up,0.14);ctx.fill();
      if(state.chartType==='baseline'){ctx.strokeStyle=TD.dateText;ctx.setLineDash([5,4]);
        ctx.beginPath();ctx.moveTo(0,Y(baseLine));ctx.lineTo(plotW,Y(baseLine));ctx.stroke();ctx.setLineDash([]);}}
  }else{
  for(let i=start;i<end;i++){const b=dispBars[i],up=b.c>=b.o;
    const stratCol=stratColorAt(i);
    const col=stratCol||(up?TH.up:TH.down),x=X(i);
    ctx.strokeStyle=col;ctx.beginPath();ctx.moveTo(x,Y(b.h));ctx.lineTo(x,Y(b.l));ctx.stroke();
    if(state.chartType==='bars'){
      ctx.beginPath();ctx.moveTo(x-bw/2,Y(b.o));ctx.lineTo(x,Y(b.o));
      ctx.moveTo(x,Y(b.c));ctx.lineTo(x+bw/2,Y(b.c));ctx.stroke();
    }else{
      const y1=Y(Math.max(b.o,b.c)),y2=Y(Math.min(b.o,b.c));
      if((state.chartType==='hollow'||state.candleStyle==='hollow')&&up){
        ctx.strokeRect(x-bw/2,Math.min(y1,y2),bw,Math.max(1,Math.abs(y2-y1)));}
      else{ctx.fillStyle=col;ctx.fillRect(x-bw/2,Math.min(y1,y2),bw,Math.max(1,Math.abs(y2-y1)));}
      const selStrat=state.selEl&&state.selEl.kind==='strategy'?
        state.stratInstances.find(z=>z.uid===state.selEl.uid):null;
      if(selStrat&&typeof stratCovers==='function'&&stratCovers(selStrat,i)){
        ctx.strokeStyle='#FFFFFF';ctx.lineWidth=1.6;
        ctx.strokeRect(x-bw/2-1.5,Math.min(y1,y2)-1.5,bw+3,Math.max(3,Math.abs(y2-y1)+3));
        ctx.lineWidth=1;}}}}
  drawCompare(start,end,X,priceH,plotW);drawStrategyMarks(start,end,X,Y,bw);
  drawOverlayIndicators();
  if(typeof drawLiquidity==='function')drawLiquidity();
  if(typeof drawStructure==='function')drawStructure();
  /* último preço */
  const last=bars[bars.length-1],ly=Y(last.c);
  if(state.showLastPrice&&ly>0&&ly<priceH){ctx.strokeStyle=ChartTheme.alpha(last.c>=last.o?TH.up:TH.down,0.55);ctx.setLineDash([5,4]);
    ctx.beginPath();ctx.moveTo(0,ly);ctx.lineTo(plotW,ly);ctx.stroke();ctx.setLineDash([]);
    ctx.fillStyle='#FF7A00';ctx.beginPath();
    ctx.moveTo(plotW+1,ly);ctx.lineTo(plotW+9,ly-10);ctx.lineTo(W-1,ly-10);
    ctx.lineTo(W-1,ly+10);ctx.lineTo(plotW+9,ly+10);ctx.closePath();ctx.fill();
    ctx.fillStyle='#fff';ctx.textAlign='center';ctx.fillText(fmt(last.c),plotW+9+(axisW-10)/2,ly+4);}
  {const tag=$('candleClockTag');
   if(tag){if(state.showLastPrice&&ly>0&&ly<priceH){tag.hidden=false;
       tag.style.top=Math.max(2,Math.min(priceH-20,ly+12))+'px';}
     else tag.hidden=true;}}
  if(!state.hideDrawings)drawDrawings();if(typeof drawPositionLines==='function')drawPositionLines();drawPatternProjection();drawSubpanels(plotW,geom.subTop,start,end,X);syncSubControls();
  /* crosshair */
  const ci=state.cross>=start&&state.cross<end?state.cross:end-1,b=bars[ci];
  if(state.cross>=0&&state.showCrosshair){const x=X(ci);ctx.strokeStyle=TD.crosshair;ctx.setLineDash([4,4]);
    ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();
    if(state.crossY>=0&&state.crossY<priceH){
      ctx.beginPath();ctx.moveTo(0,state.crossY);ctx.lineTo(plotW,state.crossY);ctx.stroke();
      ctx.setLineDash([]);
      const pv=geom.priceAt(state.crossY);
      ctx.fillStyle=TD.crossBox;ctx.fillRect(plotW+1,state.crossY-10,axisW-2,20);
      ctx.fillStyle=TD.crossText;ctx.textAlign='center';
      ctx.fillText(fmt(pv),plotW+axisW/2,state.crossY+4);
    }
    ctx.setLineDash([]);}
  const chg=(b.c/b.o-1)*100;
  let indTxt='';
  state.indInstances.filter(x=>x.visible).forEach(inst=>{
    const calc=IND_CALC[inst.uid];if(!calc)return;
    const ln=(calc.lines||[])[0]||(calc.dots?{arr:calc.dots.arr,label:calc.dots.label}:null);
    const val=ln&&ln.arr[ci]!=null?' '+(Math.abs(ln.arr[ci])>=10000?fmtVol(ln.arr[ci]):fmt(ln.arr[ci])):'';
    indTxt+='<span class="legend-chip'+(isSel('indicator',inst.uid)?' sel':'')+
      '" data-sel-kind="indicator" data-sel-uid="'+inst.uid+
      '" title="Clique para selecionar · Delete exclui" style="color:'+inst.color+'">'+
      '<span style="display:inline-block;width:14px;height:3px;background:'+inst.color+
      ';vertical-align:middle;margin-right:5px;border-radius:2px"></span>'+
      indLabel(inst)+val+'</span>';});
  let stratTxt='';
  state.stratInstances.filter(x=>x.visible).forEach(inst=>{
    const def=typeof stratDef==='function'?stratDef(inst.stratId):null;
    stratTxt+='<span class="legend-chip'+(isSel('strategy',inst.uid)?' sel':'')+
      '" data-sel-kind="strategy" data-sel-uid="'+inst.uid+
      '" title="Clique para selecionar · Delete exclui" style="color:'+inst.color+'">⚡ '+
      (def?def.name:inst.stratId)+' ('+(inst.armed?'armada':inst.mode==='exec'?'execução':'coloração')+')</span>';});
  const cmpTxt=state.compare?'<span class="legend-chip'+(isSel('compare')?' sel':'')+
    '" data-sel-kind="compare" title="Clique para selecionar · Delete exclui" style="color:#FCD34D">Comparação '+
    state.compare.ticker+'</span>':'';
  const oc=v=>'<span style="color:'+(b.c>=b.o?TH.up:TH.down)+'">'+fmt(v)+'</span>';
  $('legend').innerHTML='<b>'+state.ticker+'</b> '+(TFS.find(x=>x[0]===state.tf)||[])[1]+' · '+fmtDate(b.t,state.tf)+
    '<br>A '+oc(b.o)+' M '+oc(b.h)+' m '+oc(b.l)+' F '+oc(b.c)+
    ' <span style="color:'+(chg>=0?'#16C784':'#FF3B5C')+'">'+(chg>=0?'+':'')+fmt(chg)+'%</span> Vol '+fmtVol(b.v)+
    (indTxt?'<br>'+indTxt:'')+(stratTxt?'<br>'+stratTxt:'')+
    (cmpTxt?'<br>'+cmpTxt:'')+flowLegendTxt(ci);
  cv.setAttribute('aria-label','Gráfico de candles de '+state.ticker+', '+
    (TFS.find(x=>x[0]===state.tf)||[])[1]+', último fechamento R$ '+fmt(b.c)+
    ' ('+(chg>=0?'+':'')+fmt(chg)+'% no candle). Dados Yahoo com delay de ~15 minutos. '+
    'Arraste para navegar, pinça ou roda do mouse para zoom.');
  syncSelTrash();
}
function flowLegendTxt(ci){
  let txt='';
  state.stratInstances.forEach(inst=>{
    if(!inst.visible||inst.stratId!=='flowia')return;
    const r=state.stratResults[inst.uid],f=r&&r.flow?r.flow[ci]:null;
    if(f&&f.score!=null)txt+='<br><span class="legend-chip'+
      (isSel('strategy',inst.uid)?' sel':'')+'" data-sel-kind="strategy" data-sel-uid="'+
      inst.uid+'" title="Clique para selecionar · Delete exclui" style="color:'+flowBandColor(f)+'">Flow.IA '+
      Math.round(f.score)+'/100 · '+flowBandLabel(f.score)+
      (f.side===-1?' (venda)':' (compra)')+'</span>';
  });
  return txt;
}
function heikinAshi(bars){const out=[];let po=null,pc=null;
  bars.forEach(b=>{const c=(b.o+b.h+b.l+b.c)/4;
    const o=po==null?(b.o+b.c)/2:(po+pc)/2;
    out.push({t:b.t,o,h:Math.max(b.h,o,c),l:Math.min(b.l,o,c),c,v:b.v});po=o;pc=c;});
  return out;}
function drawCompare(start,end,X,priceH,plotW){
  const cmp=state.compare;if(!cmp||!cmp.map)return;
  const pts=[];
  for(let i=start;i<end;i++){const v=cmp.map[state.bars[i].t];
    if(v!=null)pts.push([i,v]);}
  if(pts.length<2)return;
  const base=pts[0][1];
  let lo=Infinity,hi=-Infinity;
  const vals=pts.map(([i,v])=>cmp.mode==='pct'?(v/base-1)*100:v);
  vals.forEach(v=>{lo=Math.min(lo,v);hi=Math.max(hi,v);});
  if(hi===lo){hi+=1;lo-=1;}
  const Yv=v=>priceH-((v-lo)/(hi-lo))*(priceH*0.86)-priceH*0.07;
  const cmpSel=isSel('compare');
  geom.comparePts=pts.map(([i],k)=>({x:X(i),y:Yv(vals[k])}));
  if(cmpSel){ctx.save();ctx.shadowColor='#FCD34D';ctx.shadowBlur=9;}
  ctx.strokeStyle='#FCD34D';ctx.lineWidth=cmpSel?3.4:1.8;ctx.beginPath();
  geom.comparePts.forEach((q,k)=>{
    if(k===0)ctx.moveTo(q.x,q.y);else ctx.lineTo(q.x,q.y);});
  ctx.stroke();ctx.lineWidth=1;
  if(cmpSel)ctx.restore();
  ctx.fillStyle='#FCD34D';ctx.font='700 11px JetBrains Mono,monospace';ctx.textAlign='left';
  const lastV=vals[vals.length-1];
  const cmpLabel=cmp.ticker+' '+(cmp.mode==='pct'?(lastV>=0?'+':'')+fmt(lastV)+'%':'R$ '+fmt(lastV));
  geom.compareLabelRect={x:4,y:4,w:ctx.measureText(cmpLabel).width+10,h:20};
  if(cmpSel){ctx.strokeStyle='#FF7A00';ctx.strokeRect(geom.compareLabelRect.x,
    geom.compareLabelRect.y,geom.compareLabelRect.w,geom.compareLabelRect.h);}
  ctx.fillText(cmpLabel,8,16);
}
function subFmtVal(v){
  if(v==null||!isFinite(v))return'—';
  const a=Math.abs(v);
  if(a>=10000)return fmtVol(v);
  if(a>=100||Number.isInteger(v))return fmt(v,0);
  if(a>=1)return fmt(v,2);
  return fmt(v,3);
}
function drawSubpanels(plotW,top,start,end,X){
  const TH=state.theme||ChartTheme.DEFAULTS,TD=themeDerived();
  /* recorte da área: pilha maior que o espaço rola por dentro, sem
     vazar sobre a barra de períodos/abas nem comprimir os painéis */
  ctx.save();ctx.beginPath();ctx.rect(0,top,W,Math.max(0,H-top));ctx.clip();
  geom.subPanes.forEach(pane=>{
    const inst=pane.inst,h=pane.h,t=pane.top,calc=IND_CALC[inst.uid]||{lines:[]};
    const type=IND_TYPES[inst.type];
    if(t+h<top||t>H)return;
    ctx.fillStyle=TD.subBg;ctx.fillRect(0,t,plotW,h);
    ctx.fillStyle=TD.subAxisBg;ctx.fillRect(plotW,t,geom.axisW,h);
    ctx.strokeStyle=TD.subBorder;ctx.lineWidth=1.4;
    ctx.beginPath();ctx.moveTo(0,t+0.7);ctx.lineTo(W,t+0.7);ctx.stroke();
    ctx.lineWidth=1;
    ctx.font='11px JetBrains Mono,monospace';ctx.textAlign='left';
    if(pane.min)return;
    let lo=Infinity,hi=-Infinity;
    const scan=arr=>{for(let i=start;i<end;i++){const v=arr&&arr[i];
      if(v!=null&&isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);}}};
    (calc.lines||[]).forEach(ln=>scan(ln.arr));scan(calc.hist);
    if(type.range){lo=Math.min(lo,type.range[0]);hi=Math.max(hi,type.range[1]);}
    /* respiro do cabeçalho/divisória: a escala começa abaixo deles */
    const plotTop=t+60,plotBot=t+h-10,plotH=Math.max(24,plotBot-plotTop);
    if(!isFinite(lo)){pane.lo=pane.hi=null;
      ctx.fillStyle=TD.dateText;ctx.fillText('sem dados (warmup)',10,plotTop+16);return;}
    if(hi===lo){hi+=1;lo-=1;}
    if(type.range){lo=type.range[0];hi=type.range[1];} /* RSI/oscilador: eixo fixo 0–100 */
    else{const pad=(hi-lo)*0.06;lo-=pad;hi+=pad;}
    const zoom=inst.paneZoom||1;
    if(zoom!==1){const c=(lo+hi)/2,r=(hi-lo)/zoom;lo=c-r/2;hi=c+r/2;}
    pane.lo=lo;pane.hi=hi;pane.plotTop=plotTop;pane.plotBot=plotBot;
    const Yv=v=>plotBot-(v-lo)/(hi-lo)*plotH;
    pane.Yv=Yv;
    pane.valueAt=y=>lo+(plotBot-y)/plotH*(hi-lo);
    ctx.save();ctx.beginPath();ctx.rect(0,t,plotW,h);ctx.clip();
    /* grade leve em quartis quando há altura para ela ajudar */
    if(h>=150)for(let g=1;g<4;g++){const y=plotTop+plotH*g/4;
      ctx.strokeStyle=TD.subGrid;ctx.beginPath();
      ctx.moveTo(0,y);ctx.lineTo(plotW,y);ctx.stroke();}
    const levelVals=(type.levels||[]).filter(v=>v>=lo&&v<=hi);
    levelVals.forEach(v=>{
      const zero=v===0;
      ctx.strokeStyle=zero?TD.zeroLine:TD.levelLine;
      ctx.lineWidth=zero?1.4:1;ctx.setLineDash(zero?[]:[5,4]);
      ctx.beginPath();ctx.moveTo(0,Yv(v));ctx.lineTo(plotW,Yv(v));ctx.stroke();
      ctx.setLineDash([]);ctx.lineWidth=1;});
    if(calc.hist){const mid=Yv(0),step=geom.step;
      for(let i=start;i<end;i++){const v=calc.hist[i];if(v==null)continue;
        ctx.fillStyle=ChartTheme.alpha(v>=0?TH.up:TH.down,0.4);
        ctx.fillRect(X(i)-step*0.3,Math.min(mid,Yv(v)),step*0.6,Math.abs(Yv(v)-mid));}}
    (calc.lines||[]).forEach(ln=>strokeIndLine(ctx,ln.arr,X,Yv,start,end,
      indLineColor(inst,ln),
      inst.width+(isSel('indicator',inst.uid)?1.8:0),null));
    if(state.crossY>=t&&state.crossY<t+h&&state.showCrosshair){
      ctx.strokeStyle=TD.crosshair;ctx.setLineDash([4,4]);ctx.beginPath();
      ctx.moveTo(0,state.crossY);ctx.lineTo(plotW,state.crossY);ctx.stroke();ctx.setLineDash([]);
    }
    ctx.restore();
    /* escala + níveis: rótulos anti-colisão na faixa da direita */
    const labels=[
      {txt:subFmtVal(hi),y:plotTop+4,kind:'scale'},
      ...levelVals.map(v=>({txt:subFmtVal(v),y:Yv(v)+4,kind:'level',v})),
      {txt:subFmtVal(lo),y:plotBot,kind:'scale'}];
    DragCore.levelLabelYs(labels,plotTop+2,plotBot+2,15).forEach(lb=>{
      if(lb.kind==='level'){
        ctx.fillStyle=TD.levelBg;
        const w=Math.min(geom.axisW-4,ctx.measureText(lb.txt).width+10);
        ctx.beginPath();ctx.roundRect(plotW+2,lb.y-10,w,15,4);ctx.fill();
        ctx.fillStyle=TD.levelText;
      }else ctx.fillStyle=TD.axisText;
      ctx.fillText(lb.txt,plotW+6,lb.y);
    });
    if(state.crossY>=t&&state.crossY<t+h&&state.showCrosshair){
      ctx.fillStyle=TD.crossBox;ctx.fillRect(plotW+1,state.crossY-10,geom.axisW-2,20);
      ctx.fillStyle=TD.crossText;ctx.textAlign='center';
      ctx.fillText(subFmtVal(pane.valueAt(state.crossY)),plotW+geom.axisW/2,state.crossY+4);
      ctx.textAlign='left';
    }
  });
  ctx.restore();
}
/* Controles DOM dos painéis inferiores: divisória (redimensionar), título
   (reordenar), minimizar/fechar/configurar e escala própria arrastável.
   Elementos são reutilizados entre desenhos para não matar o arrasto. */
let subDragActive=false;
/* Estado da área de indicadores (expandido/maximizado) persistido junto
   das alturas de cada painel (que vivem na instância do indicador). */
function loadSubArea(){
  if(state.subArea.loaded)return;
  state.subArea.loaded=true;
  try{const raw=JSON.parse(localStorage.getItem('grafico-pro:subarea')||'null');
    if(raw){state.subArea.expanded=!!raw.expanded;
      state.subArea.maxUid=raw.maxUid||null;}}catch(e){}
}
function saveSubArea(){
  try{localStorage.setItem('grafico-pro:subarea',JSON.stringify(
    {expanded:state.subArea.expanded,maxUid:state.subArea.maxUid}));}catch(e){}
}
function ensureSubPaneVisible(uid){
  if(!geom)return;
  const pane=geom.subPanes.find(pn=>pn.uid===uid);if(!pane)return;
  let sc=state.subArea.scroll||0;
  if(pane.layoutTop<sc)sc=pane.layoutTop;
  else if(pane.layoutTop+pane.h>sc+geom.subAvail)
    sc=pane.layoutTop+Math.min(pane.h,geom.subAvail)-geom.subAvail;
  state.subArea.scroll=DragCore.subScrollClamp(sc,geom.subTotal,geom.subAvail);
}
function setSubPaneHeight(inst,h,keepBottom){
  const cur=geom&&geom.subPanes.find(pn=>pn.uid===inst.uid);
  const oldH=cur?cur.h:(inst.paneHeight||DragCore.SUB_MIN_H);
  inst.paneMin=false;
  if(state.subArea.maxUid===inst.uid)state.subArea.maxUid=null;
  inst.paneHeight=DragCore.clamp(Math.round(h),
    DragCore.SUB_MIN_H,DragCore.SUB_MAX_H);
  /* manter a base do painel no lugar: o topo acompanha o dedo/cursor */
  if(keepBottom)state.subArea.scroll=(state.subArea.scroll||0)+
    (inst.paneHeight-oldH);
  saveIndInstances();saveSubArea();draw();
  if(!keepBottom){ensureSubPaneVisible(inst.uid);draw();}
}
function toggleSubPaneExpanded(inst){
  const cur=geom&&geom.subPanes.find(pn=>pn.uid===inst.uid);
  const h=cur?cur.h:(inst.paneHeight||0);
  if(state.subArea.maxUid===inst.uid||h>=DragCore.SUB_EXPANDED_H+24){
    if(state.subArea.maxUid===inst.uid)
      state.subArea.expanded=!!state.subArea.prevExpanded;
    state.subArea.maxUid=null;
    setSubPaneHeight(inst,132,true);
  }else setSubPaneHeight(inst,214,true);
}
function resetSubArea(){
  state.indInstances.forEach(inst=>{
    delete inst.paneHeight;delete inst.paneMin;delete inst.paneZoom;});
  state.subArea.expanded=false;state.subArea.maxUid=null;
  state.subArea.scroll=0;
  saveIndInstances();saveSubArea();draw();
}
function subPaneValue(inst){
  const calc=IND_CALC[inst.uid];if(!calc)return'';
  const ci=state.cross>=0?state.cross:state.bars.length-1;
  const ln=(calc.lines||[])[0];
  const v=ln?ln.arr[ci]:(calc.hist?calc.hist[ci]:null);
  return v==null?'':' '+subFmtVal(v);
}
function buildSubAreaBar(){
  const bar=document.createElement('div');
  bar.id='subAreaBar';bar.dataset.uid='__area';
  bar.innerHTML='<span class="sub-area-title">Indicadores</span>'+
    '<button data-subarea-scroll="-1" title="Rolar painéis para cima" '+
      'aria-label="Rolar painéis de indicadores para cima">▲</button>'+
    '<button data-subarea-scroll="1" title="Rolar painéis para baixo" '+
      'aria-label="Rolar painéis de indicadores para baixo">▼</button>'+
    '<button data-subarea-toggle title="Expandir a área de indicadores '+
      '(o gráfico encolhe) ou reduzir de volta"></button>'+
    '<button data-subarea-reset title="Restaurar alturas padrão dos '+
      'painéis de indicadores" aria-label="Restaurar alturas padrão">↺</button>';
  bar.querySelectorAll('button').forEach(b=>
    b.addEventListener('pointerdown',e=>e.stopPropagation()));
  bar.querySelector('[data-subarea-toggle]').onclick=()=>{
    state.subArea.expanded=!state.subArea.expanded;
    if(!state.subArea.expanded)state.subArea.maxUid=null;
    saveSubArea();draw();};
  bar.querySelector('[data-subarea-reset]').onclick=()=>resetSubArea();
  bar.querySelectorAll('[data-subarea-scroll]').forEach(b=>{
    b.onclick=()=>{
      state.subArea.scroll=(state.subArea.scroll||0)+
        (+b.dataset.subareaScroll)*Math.max(90,(geom?geom.subAvail:160)*0.7);
      draw();};});
  bar.addEventListener('dblclick',e=>e.stopPropagation());
  return bar;
}
function buildSubScrollbar(){
  const track=document.createElement('div');
  track.id='subScrollbar';track.dataset.uid='__scroll';
  track.title='Arraste para rolar os painéis de indicadores';
  track.innerHTML='<div id="subScrollThumb"></div>';
  track.addEventListener('pointerdown',e=>{
    if(!geom||geom.subOverflow<=0)return;
    e.preventDefault();e.stopPropagation();
    track.setPointerCapture(e.pointerId);subDragActive=true;
    const rect=track.getBoundingClientRect();
    const startY=e.clientY,startScroll=state.subArea.scroll||0;
    const thumbH=Math.max(36,rect.height*geom.subAvail/geom.subTotal);
    const travel=Math.max(1,rect.height-thumbH);
    const move=ev=>{
      state.subArea.scroll=startScroll+
        (ev.clientY-startY)/travel*geom.subOverflow;
      draw();};
    const up=()=>{
      track.removeEventListener('pointermove',move);
      track.removeEventListener('pointerup',up);
      track.removeEventListener('pointercancel',up);
      subDragActive=false;draw();};
    track.addEventListener('pointermove',move);
    track.addEventListener('pointerup',up);
    track.addEventListener('pointercancel',up);
  });
  return track;
}
function syncSubControls(){
  const box=$('subControls');if(!box||!geom)return;
  const panes=geom.subPanes;
  const existing={};
  [...box.children].forEach(el=>existing[el.dataset.uid]=el);
  const seen=new Set();
  panes.forEach(pane=>{
    seen.add(pane.uid);
    let el=existing[pane.uid];
    if(!el){el=buildSubPaneEl(pane);box.appendChild(el);}
    el.style.top=pane.top+'px';el.style.height=pane.h+'px';
    el.classList.toggle('min',!!pane.min);
    el.classList.toggle('max',!!pane.maximized);
    el.classList.toggle('sel',isSel('indicator',pane.uid));
    const name=el.querySelector('.sub-name'),val=el.querySelector('.sub-val');
    if(name)name.textContent=indLabel(pane.inst);
    if(name)name.style.color=pane.inst.color;
    if(val)val.textContent=subPaneValue(pane.inst);
    const minBtn=el.querySelector('[data-sub-min]');
    if(minBtn){minBtn.textContent=pane.min?'▢':'—';
      minBtn.title=pane.min?'Restaurar painel':'Minimizar painel';
      minBtn.setAttribute('aria-label',minBtn.title);}
    const maxBtn=el.querySelector('[data-sub-max]');
    if(maxBtn){maxBtn.textContent=pane.maximized?'⤡':'⛶';
      maxBtn.title=pane.maximized?'Restaurar painel':'Maximizar painel';
      maxBtn.setAttribute('aria-label',maxBtn.title);
      maxBtn.classList.toggle('on',!!pane.maximized);}
  });
  /* barra da área + barra de rolagem interna */
  if(panes.length){
    seen.add('__area');
    let bar=existing['__area'];
    if(!bar){bar=buildSubAreaBar();box.appendChild(bar);}
    bar.style.top=geom.subTop+'px';
    const tg=bar.querySelector('[data-subarea-toggle]');
    const big=geom.subExpanded||!!geom.subMaxUid;
    tg.textContent=innerWidth<=640?(big?'⤡':'⤢'):(big?'⤡ Reduzir':'⤢ Expandir');
    tg.setAttribute('aria-label',big?'Reduzir área de indicadores':
      'Expandir área de indicadores');
    bar.querySelectorAll('[data-subarea-scroll]').forEach(b=>{
      b.hidden=geom.subOverflow<=0;});
    if(geom.subOverflow>0){
      seen.add('__scroll');
      let track=existing['__scroll'];
      if(!track){track=buildSubScrollbar();box.appendChild(track);}
      track.style.top=geom.subTop+'px';
      track.style.height=geom.subH+'px';
      const thumb=track.querySelector('#subScrollThumb');
      const thumbH=Math.max(36,geom.subH*geom.subAvail/geom.subTotal);
      thumb.style.height=thumbH+'px';
      thumb.style.top=((geom.subH-thumbH)*
        (geom.subOverflow?geom.subScroll/geom.subOverflow:0))+'px';
    }
  }
  Object.entries(existing).forEach(([uid,el])=>{if(!seen.has(uid))el.remove();});
  if(!subDragActive){
    /* ordem do DOM = ordem visual; barra/rolagem sempre por cima */
    panes.forEach(pane=>{const el=box.querySelector(
      '[data-uid="'+pane.uid+'"]');if(el)box.appendChild(el);});
    ['__area','__scroll'].forEach(uid=>{
      const el=box.querySelector('[data-uid="'+uid+'"]');
      if(el)box.appendChild(el);});
  }
}
function buildSubPaneEl(pane){
  const el=document.createElement('div');
  el.className='sub-pane';el.dataset.uid=pane.uid;
  el.innerHTML='<div class="sub-divider" role="separator" aria-orientation="horizontal" '+
      'aria-label="Redimensionar painel: arraste para cima para expandir, '+
      'para baixo para reduzir. Duplo clique alterna expandido e restaurado" '+
      'title="Arraste para cima para expandir · para baixo para reduzir · '+
      'duplo clique expande/restaura"><span class="sub-grip">⠿ arraste</span></div>'+
    '<div class="sub-head" title="Arraste para reordenar o painel"><span class="grip">⠿</span>'+
    '<span class="sub-name"></span><span class="sub-val val"></span>'+
    '<button data-sub-less title="Reduzir altura do painel" aria-label="Reduzir altura do painel">−</button>'+
    '<button data-sub-more title="Expandir altura do painel" aria-label="Expandir altura do painel">+</button>'+
    '<button data-sub-max title="Maximizar painel" aria-label="Maximizar painel">⛶</button>'+
    '<button data-sub-cfg title="Configurar indicador" aria-label="Configurar indicador">⚙</button>'+
    '<button data-sub-min title="Minimizar painel" aria-label="Minimizar painel">—</button>'+
    '<button data-sub-close title="Excluir indicador (desfazer restaura)" aria-label="Excluir indicador">✕</button></div>'+
    '<div class="sub-scale" title="Arraste para zoom da escala · duplo clique reseta"></div>';
  const instOf=()=>state.indInstances.find(x=>x.uid===pane.uid);
  const curH=()=>{const cur=geom&&geom.subPanes.find(pn=>pn.uid===pane.uid);
    const inst=instOf();
    return cur?cur.h:(inst&&inst.paneHeight)||DragCore.SUB_MIN_H;};
  el.querySelectorAll('button').forEach(b=>b.addEventListener('pointerdown',e=>e.stopPropagation()));
  el.querySelector('[data-sub-close]').onclick=()=>{
    if(state.subArea.maxUid===pane.uid){state.subArea.maxUid=null;saveSubArea();}
    deleteIndicator(pane.uid);};
  el.querySelector('[data-sub-min]').onclick=()=>{
    const inst=instOf();if(!inst)return;
    if(state.subArea.maxUid===pane.uid)state.subArea.maxUid=null;
    inst.paneMin=!inst.paneMin;
    saveIndInstances();saveSubArea();draw();
    ensureSubPaneVisible(pane.uid);draw();};
  el.querySelector('[data-sub-more]').onclick=()=>{
    const inst=instOf();if(inst)setSubPaneHeight(inst,curH()+48,false);};
  el.querySelector('[data-sub-less]').onclick=()=>{
    const inst=instOf();if(inst)setSubPaneHeight(inst,curH()-48,false);};
  el.querySelector('[data-sub-max]').onclick=()=>{
    const inst=instOf();if(!inst)return;
    inst.paneMin=false;
    if(state.subArea.maxUid===pane.uid){
      state.subArea.maxUid=null;
      /* restaurar volta ao estado do conjunto de antes de maximizar */
      state.subArea.expanded=!!state.subArea.prevExpanded;
    }else{
      state.subArea.prevExpanded=state.subArea.expanded;
      state.subArea.maxUid=pane.uid;
      state.subArea.expanded=true;
    }
    saveIndInstances();saveSubArea();draw();
    ensureSubPaneVisible(pane.uid);draw();};
  el.querySelector('[data-sub-cfg]').onclick=()=>{
    state.configUid=pane.uid;state.panel='indcfg';buildControls();};
  /* divisória GRANDE no topo do painel: arrastar para CIMA expande,
     para baixo reduz; duplo clique/toque alterna expandido/restaurado */
  const divider=el.querySelector('.sub-divider');
  let lastTap=0,lastToggle=0;
  divider.addEventListener('pointerdown',e=>{
    const inst=instOf();if(!inst)return;
    e.preventDefault();e.stopPropagation();
    try{divider.setPointerCapture(e.pointerId);}catch(err){}
    divider.classList.add('dragging');
    subDragActive=true;
    const startY=e.clientY,startScroll=state.subArea.scroll||0;
    const startH=curH();
    let moved=false;
    const move=ev=>{
      const dy=ev.clientY-startY;
      if(Math.abs(dy)>3)moved=true;
      if(!moved)return;
      inst.paneMin=false;
      if(state.subArea.maxUid===pane.uid)state.subArea.maxUid=null;
      inst.paneHeight=DragCore.subDragHeight(startH,dy);
      /* base fixa: o topo (e a alça) acompanha o cursor/dedo */
      state.subArea.scroll=startScroll+(inst.paneHeight-startH);
      draw();
    };
    const up=ev=>{
      divider.removeEventListener('pointermove',move);
      divider.removeEventListener('pointerup',up);
      divider.removeEventListener('pointercancel',up);
      divider.classList.remove('dragging');subDragActive=false;
      if(moved){saveIndInstances();saveSubArea();draw();return;}
      /* duplo toque manual (celular nem sempre dispara dblclick) */
      const now=Date.now();
      if(now-lastTap<380){lastTap=0;lastToggle=now;toggleSubPaneExpanded(inst);}
      else{lastTap=now;draw();}
    };
    divider.addEventListener('pointermove',move);
    divider.addEventListener('pointerup',up);
    divider.addEventListener('pointercancel',up);
  });
  divider.addEventListener('dblclick',e=>{
    e.preventDefault();e.stopPropagation();
    const inst=instOf();if(inst&&Date.now()-lastToggle>600)toggleSubPaneExpanded(inst);});
  /* título: reordenar arrastando na vertical */
  const head=el.querySelector('.sub-head');
  head.addEventListener('pointerdown',e=>{
    if(e.target.closest('button'))return;
    selectElement({kind:'indicator',uid:pane.uid});
    e.preventDefault();e.stopPropagation();
    head.setPointerCapture(e.pointerId);subDragActive=true;
    const move=ev=>{
      if(!geom)return;
      const wrapR=$('wrap').getBoundingClientRect();
      const y=ev.clientY-wrapR.top;
      const ids=geom.subPanes.map(pn=>pn.uid);
      const from=ids.indexOf(pane.uid);
      let target=from;
      geom.subPanes.forEach((pn,i)=>{
        if(y>pn.top+pn.h/2)target=Math.max(target,i);
        if(y<pn.top+pn.h/2&&i<from)target=Math.min(target,i);
      });
      if(target!==from){
        const newIds=DragCore.reorder(ids,pane.uid,target);
        const subs=newIds.map(id=>state.indInstances.find(x=>x.uid===id));
        let k=0;
        state.indInstances=state.indInstances.map(x=>
          subs.includes(x)?subs[k++]:x);
        draw();
      }
    };
    const up=()=>{
      head.removeEventListener('pointermove',move);
      head.removeEventListener('pointerup',up);
      head.removeEventListener('pointercancel',up);
      subDragActive=false;saveIndInstances();draw();
    };
    head.addEventListener('pointermove',move);
    head.addEventListener('pointerup',up);
    head.addEventListener('pointercancel',up);
  });
  /* escala própria: arrastar = zoom vertical do painel */
  const scale=el.querySelector('.sub-scale');
  scale.addEventListener('pointerdown',e=>{
    const inst=instOf();if(!inst)return;
    e.preventDefault();e.stopPropagation();
    scale.setPointerCapture(e.pointerId);subDragActive=true;
    const startY=e.clientY,startZoom=inst.paneZoom||1;
    const move=ev=>{
      inst.paneZoom=DragCore.clamp(startZoom*Math.exp((ev.clientY-startY)/140),0.2,10);
      draw();
    };
    const up=()=>{
      scale.removeEventListener('pointermove',move);
      scale.removeEventListener('pointerup',up);
      scale.removeEventListener('pointercancel',up);
      subDragActive=false;saveIndInstances();draw();
    };
    scale.addEventListener('pointermove',move);
    scale.addEventListener('pointerup',up);
    scale.addEventListener('pointercancel',up);
  });
  scale.addEventListener('dblclick',()=>{
    const inst=instOf();if(inst){delete inst.paneZoom;saveIndInstances();draw();}});
  scale.addEventListener('wheel',e=>{
    e.preventDefault();const inst=instOf();if(!inst)return;
    inst.paneZoom=DragCore.clamp((inst.paneZoom||1)*(e.deltaY>0?0.9:1.12),0.2,10);
    saveIndInstances();draw();
  },{passive:false});
  return el;
}
function idxFloatOfTime(t){
  const bars=state.bars;if(!bars.length)return 0;
  if(t<=bars[0].t){
    const dt=bars.length>1?bars[1].t-bars[0].t:3600;
    return (t-bars[0].t)/Math.max(dt,1);
  }
  let i=bars.findIndex(b=>b.t>=t);
  if(i<0){
    const dt=bars.length>1?bars[bars.length-1].t-bars[bars.length-2].t:3600;
    return bars.length-1+(t-bars[bars.length-1].t)/Math.max(dt,1);
  }
  if(i===0)return 0;
  const a=bars[i-1],b=bars[i];
  return i-1+(t-a.t)/Math.max(b.t-a.t,1);
}
function timeAtIdxFloat(fi){
  const bars=state.bars;if(!bars.length)return 0;
  if(fi<=0){
    const dt=bars.length>1?bars[1].t-bars[0].t:3600;
    return bars[0].t+fi*Math.max(dt,1);
  }
  if(fi>=bars.length-1){
    const dt=bars.length>1?bars[bars.length-1].t-bars[bars.length-2].t:3600;
    return bars[bars.length-1].t+(fi-(bars.length-1))*Math.max(dt,1);
  }
  const i=Math.floor(fi),a=bars[i],b=bars[i+1];
  return a.t+(b.t-a.t)*(fi-i);
}
function ptXY(p){ /* ponto desenho {t,p} -> xy, posição fracionária contínua */
  return{x:geom.X(idxFloatOfTime(p.t)),y:geom.Y(p.p)};}
/* ---------- geometria de desenhos: padrões, Fibonacci e formas ---------- */
const FIB_DEFAULT_LEVELS={
 fib:[0,0.236,0.382,0.5,0.618,0.786,1],
 fib_ext:[0,0.382,0.5,0.618,1,1.272,1.414,1.618,2,2.618],
 fib_expansion:[0,0.618,1,1.272,1.618,2,2.618],
 fib_trend:[0,0.236,0.382,0.5,0.618,0.786,1,1.272,1.618],
 fib_fan:[0.236,0.382,0.5,0.618,0.786],
 fib_arcs:[0.236,0.382,0.5,0.618,0.786,1],
 fib_circles:[0.236,0.382,0.5,0.618,0.786,1],
 fib_time:[0,1,2,3,5,8,13,21,34],
 fib_channel:[0,0.236,0.382,0.5,0.618,0.786,1]
};
const FIB_COLORS=['#8A94A8','#F43F5E','#FF7A00','#FACC15','#16C784','#38BDF8','#A78BFA','#F472B6','#94A3B8','#E2E8F0'];
function fibConfig(d){
  const base={levels:(FIB_DEFAULT_LEVELS[d.type]||FIB_DEFAULT_LEVELS.fib)
      .map((v,i)=>({v,on:true,color:FIB_COLORS[i%FIB_COLORS.length]})),
    showPrice:true,showPct:true,extend:false};
  if(!d.config)return base;
  return{...base,...d.config,
    levels:Array.isArray(d.config.levels)&&d.config.levels.length?d.config.levels:base.levels};
}
function fibLabel(d,level,price){
  const cfg=fibConfig(d),parts=[];
  if(cfg.showPct)parts.push(d.type==='fib_time'?String(level.v):(level.v*100).toFixed(1).replace('.',',')+'%');
  if(cfg.showPrice&&price!=null)parts.push(fmt(price));
  return parts.join(' · ');
}
function seg(a,b,color,dash){return{a,b,color:color||'#0EA5FF',dash:dash||null};}
function polySegs(pts,color,dash,close){
  const out=[];for(let i=0;i<pts.length-1;i++)out.push(seg(pts[i],pts[i+1],color,dash));
  if(close&&pts.length>2)out.push(seg(pts[pts.length-1],pts[0],color,dash));
  return out;
}
function priceOnLine(a,b,t){if(b.t===a.t)return a.p;return a.p+(b.p-a.p)*(t-a.t)/(b.t-a.t);}
function patternInfo(d){
  const P=d.pts.map(ptXY),pr=d.pts.map(p=>p.p),segs=[],fills=[],labels=[];
  const name=toolDef(d.type).label.replace('Padrão — ','');
  const done=d.pts.length>=toolDef(d.type).points;
  const targetLabel=(price,x,y,dir)=>{
    labels.push({text:'Alvo geométrico '+fmt(price)+' (não é previsão)',x,y,color:dir>=0?'#16C784':'#FF3B5C'});};
  if(!done){return{segs:polySegs(P,'#FCD34D',[5,4]),fills,labels:[{text:name,x:P[0].x+6,y:P[0].y-10,color:'#FCD34D'}]};}
  if(d.type==='pat_hs'||d.type==='pat_ihs'){
    const inv=d.type==='pat_ihs';
    segs.push(...polySegs([P[0],P[1],P[2]],'#FCD34D'));
    segs.push(seg(P[3],P[4],'#38BDF8',[6,4]));
    const neckHead=priceOnLine(d.pts[3],d.pts[4],d.pts[1].t);
    const neckRight=priceOnLine(d.pts[3],d.pts[4],d.pts[2].t);
    const height=Math.abs(pr[1]-neckHead),target=inv?neckRight+height:neckRight-height;
    const tx=Math.min(geom.plotW,P[2].x+Math.max(50,P[2].x-P[0].x));
    segs.push(seg({x:P[1].x,y:P[1].y},{x:P[1].x,y:geom.Y(neckHead)},'#8A94A8',[3,4]));
    segs.push(seg(P[2],{x:tx,y:geom.Y(target)},inv?'#16C784':'#FF3B5C',[6,4]));
    labels.push({text:'Pescoço',x:P[3].x+5,y:P[3].y-6,color:'#38BDF8'});
    targetLabel(target,P[2].x+6,geom.Y(target)-6,inv?1:-1);
  }else if(d.type==='pat_double_top'||d.type==='pat_double_bottom'){
    const top=d.type==='pat_double_top';
    segs.push(...polySegs(P,'#FCD34D'));
    const base=pr[2],extreme=(pr[1]+pr[3])/2,height=Math.abs(extreme-base);
    const target=top?base-height:base+height;
    const tx=Math.min(geom.plotW,P[3].x+Math.max(50,P[3].x-P[0].x));
    segs.push(seg({x:P[0].x,y:geom.Y(base)},{x:tx,y:geom.Y(base)},'#38BDF8',[6,4]));
    segs.push(seg(P[3],{x:tx,y:geom.Y(target)},top?'#FF3B5C':'#16C784',[6,4]));
    labels.push({text:top?'Suporte':'Resistência',x:P[0].x+5,y:geom.Y(base)-6,color:'#38BDF8'});
    targetLabel(target,P[3].x+6,geom.Y(target)-6,top?-1:1);
  }else if(d.type==='pat_tri_asc'||d.type==='pat_tri_desc'){
    const asc=d.type==='pat_tri_asc';
    const boundary=asc?(pr[1]+pr[3])/2:(pr[1]+pr[3])/2;
    const opposite=asc?Math.min(pr[0],pr[2]):Math.max(pr[0],pr[2]);
    const height=Math.abs(boundary-opposite),target=asc?boundary+height:boundary-height;
    fills.push({pts:[P[0],P[1],P[3],P[2]],color:'#FCD34D18'});
    segs.push(seg(P[1],P[3],'#38BDF8'),seg(P[0],P[2],'#FCD34D'),
      seg(P[2],{x:P[3].x,y:geom.Y(priceOnLine(d.pts[0],d.pts[2],d.pts[3].t))},'#FCD34D',[4,4]));
    const tx=Math.min(geom.plotW,P[3].x+70);
    segs.push(seg({x:P[3].x,y:geom.Y(boundary)},{x:tx,y:geom.Y(boundary)},'#38BDF8',[6,4]));
    segs.push(seg(P[3],{x:tx,y:geom.Y(target)},asc?'#16C784':'#FF3B5C',[6,4]));
    labels.push({text:asc?'Resistência':'Suporte',x:P[1].x+5,y:P[1].y-6,color:'#38BDF8'});
    targetLabel(target,P[3].x+6,geom.Y(target)-6,asc?1:-1);
  }else if(d.type==='pat_tri_sym'||d.type==='pat_wedge_up'||d.type==='pat_wedge_down'){
    fills.push({pts:[P[0],P[1],P[3],P[2]],color:'#FCD34D14'});
    segs.push(seg(P[0],P[2],'#38BDF8'),seg(P[1],P[3],'#FCD34D'));
    const height=Math.abs(pr[0]-pr[1]),mid=(pr[2]+pr[3])/2;
    const tx=Math.min(geom.plotW,Math.max(P[2].x,P[3].x)+70);
    segs.push(seg({x:Math.max(P[2].x,P[3].x),y:geom.Y(mid+height)},{x:tx,y:geom.Y(mid+height)},'#16C784',[6,4]));
    segs.push(seg({x:Math.max(P[2].x,P[3].x),y:geom.Y(mid-height)},{x:tx,y:geom.Y(mid-height)},'#FF3B5C',[6,4]));
    labels.push({text:'Amplitude '+fmt(height)+' · projeções ± (não é previsão)',
      x:P[0].x+6,y:Math.min(P[0].y,P[1].y)-10,color:'#FCD34D'});
  }else if(d.type==='pat_flag'||d.type==='pat_pennant'){
    const pole=pr[1]-pr[0],target=pr[3]+pole;
    segs.push(seg(P[0],P[1],'#38BDF8'));
    if(d.type==='pat_flag'){
      const fourth={x:P[1].x+(P[3].x-P[2].x),y:P[1].y+(P[3].y-P[2].y)};
      fills.push({pts:[P[1],P[2],P[3],fourth],color:'#FCD34D18'});
      segs.push(...polySegs([P[1],P[2],P[3],fourth],'#FCD34D',null,true));
    }else{
      fills.push({pts:[P[1],P[2],P[3]],color:'#FCD34D18'});
      segs.push(...polySegs([P[1],P[2],P[3]],'#FCD34D',null,true));
    }
    const tx=Math.min(geom.plotW,P[3].x+70);
    segs.push(seg(P[3],{x:tx,y:geom.Y(target)},pole>=0?'#16C784':'#FF3B5C',[6,4]));
    labels.push({text:'Mastro '+fmt(Math.abs(pole)),x:P[0].x+6,y:P[0].y-8,color:'#38BDF8'});
    targetLabel(target,P[3].x+6,geom.Y(target)-6,pole>=0?1:-1);
  }else if(d.type==='pat_rect'){
    const top=Math.max(pr[0],pr[1]),bot=Math.min(pr[0],pr[1]),mid=(top+bot)/2,h=top-bot;
    const x1=Math.min(P[0].x,P[1].x),x2=Math.max(P[0].x,P[1].x);
    fills.push({pts:[{x:x1,y:geom.Y(top)},{x:x2,y:geom.Y(top)},{x:x2,y:geom.Y(bot)},{x:x1,y:geom.Y(bot)}],color:'#A78BFA18'});
    segs.push(...polySegs([{x:x1,y:geom.Y(top)},{x:x2,y:geom.Y(top)},{x:x2,y:geom.Y(bot)},{x:x1,y:geom.Y(bot)}],'#A78BFA',null,true));
    segs.push(seg({x:x1,y:geom.Y(mid)},{x:x2,y:geom.Y(mid)},'#8A94A8',[4,4]));
    const tx=Math.min(geom.plotW,x2+70);
    segs.push(seg({x:x2,y:geom.Y(top+h)},{x:tx,y:geom.Y(top+h)},'#16C784',[6,4]));
    segs.push(seg({x:x2,y:geom.Y(bot-h)},{x:tx,y:geom.Y(bot-h)},'#FF3B5C',[6,4]));
    labels.push({text:'Resistência '+fmt(top)+' · Suporte '+fmt(bot)+' · amplitude '+fmt(h),
      x:x1+6,y:geom.Y(top)-8,color:'#C4B5FD'});
  }else if(d.type==='pat_channel'){
    const dx=P[2].x-P[0].x,dy=P[2].y-P[0].y;
    fills.push({pts:[P[0],P[1],{x:P[1].x+dx,y:P[1].y+dy},{x:P[0].x+dx,y:P[0].y+dy}],color:'#38BDF814'});
    segs.push(seg(P[0],P[1],'#38BDF8'),seg({x:P[0].x+dx,y:P[0].y+dy},{x:P[1].x+dx,y:P[1].y+dy},'#38BDF8'));
    labels.push({text:'Largura '+fmt(Math.abs(pr[2]-pr[0])),x:P[0].x+6,y:P[0].y-8,color:'#38BDF8'});
  }else if(d.type==='pat_cup'){
    const rim=(pr[0]+pr[2])/2,depth=Math.abs(rim-pr[1]),target=rim+depth;
    const sample=(a,c,b)=>{const pts=[];for(let i=0;i<=16;i++){const t=i/16;
      pts.push({x:(1-t)*(1-t)*a.x+2*(1-t)*t*c.x+t*t*b.x,
                y:(1-t)*(1-t)*a.y+2*(1-t)*t*c.y+t*t*b.y});}return pts;};
    const cup=[...sample(P[0],{x:P[0].x,y:P[1].y},P[1]),...sample(P[1],{x:P[2].x,y:P[1].y},P[2])];
    fills.push({pts:[...cup,P[3],P[4],{x:P[4].x,y:geom.Y(rim)},{x:P[0].x,y:geom.Y(rim)}],color:'#FF7A0022'});
    segs.push(...polySegs(cup,'#FF7A00'));
    segs.push(...polySegs([P[2],P[3],P[4]],'#FF7A00'));
    segs.push(seg({x:P[0].x,y:geom.Y(rim)},{x:Math.min(geom.plotW,P[4].x+50),y:geom.Y(rim)},'#FF7A00',[2,4]));
    const tx=Math.min(geom.plotW,P[4].x+70);
    segs.push(seg(P[4],{x:tx,y:geom.Y(target)},'#16C784',[6,4]));
    labels.push({text:'Borda '+fmt(rim)+' · profundidade '+fmt(depth),x:P[0].x+6,y:geom.Y(rim)-8,color:'#FFB067'});
    targetLabel(target,P[4].x+6,geom.Y(target)-6,1);
  }else if(d.type==='pat_cup_inv'){
    const rim=(pr[0]+pr[2])/2,height=Math.abs(pr[1]-rim),target=rim-height;
    const sample=(a,c,b)=>{const pts=[];for(let i=0;i<=16;i++){const t=i/16;
      pts.push({x:(1-t)*(1-t)*a.x+2*(1-t)*t*c.x+t*t*b.x,
                y:(1-t)*(1-t)*a.y+2*(1-t)*t*c.y+t*t*b.y});}return pts;};
    const dome=[...sample(P[0],{x:P[0].x,y:P[1].y},P[1]),...sample(P[1],{x:P[2].x,y:P[1].y},P[2])];
    fills.push({pts:[...dome,P[3],P[4],{x:P[4].x,y:geom.Y(rim)},{x:P[0].x,y:geom.Y(rim)}],color:'#FF7A0022'});
    segs.push(...polySegs(dome,'#FF7A00'));
    segs.push(...polySegs([P[2],P[3],P[4]],'#FF7A00'));
    segs.push(seg({x:P[0].x,y:geom.Y(rim)},{x:Math.min(geom.plotW,P[4].x+50),y:geom.Y(rim)},'#FF7A00',[2,4]));
    const tx=Math.min(geom.plotW,P[4].x+70);
    segs.push(seg(P[4],{x:tx,y:geom.Y(target)},'#FF3B5C',[6,4]));
    labels.push({text:'Borda '+fmt(rim)+' · altura '+fmt(height),x:P[0].x+6,y:geom.Y(rim)+16,color:'#FFB067'});
    targetLabel(target,P[4].x+6,geom.Y(target)-6,-1);
  }
  labels.unshift({text:name,x:P[0].x+6,y:Math.min(...P.map(p=>p.y))-22,color:'#FDE68A'});
  return{segs,fills,labels};
}
function fibGeometry(d){
  const cfg=fibConfig(d),P=d.pts.map(ptXY),segs=[],labels=[];
  const levels=cfg.levels.filter(l=>l.on&&isFinite(+l.v));
  const x1=Math.min(P[0].x,P[1].x),x2=cfg.extend?geom.plotW:Math.max(P[0].x,P[1].x);
  const addH=(price,level,xa,xb)=>{
    const y=geom.Y(price);segs.push(seg({x:xa,y},{x:xb,y},level.color));
    const tx=fibLabel(d,level,price);
    if(tx)labels.push({text:tx,x:xa+5,y:y-4,color:level.color});};
  if(d.type==='fib'||d.type==='fib_ext'){
    const p1=d.pts[0].p,p2=d.pts[1].p;
    levels.forEach(l=>addH(p1+(p2-p1)*l.v,l,x1,x2));
    segs.push(seg(P[0],P[1],'#8A94A8',[3,4]));
  }else if(d.type==='fib_expansion'||d.type==='fib_trend'){
    if(P.length<3){segs.push(seg(P[0],P[1],'#FF7A00',[4,4]));return{segs,labels};}
    const amp=d.pts[1].p-d.pts[0].p,sign=d.type==='fib_expansion'?1:-1;
    const xa=P[2].x,xb=cfg.extend?geom.plotW:Math.min(geom.plotW,P[2].x+Math.abs(P[1].x-P[0].x));
    levels.forEach(l=>addH(d.pts[2].p+sign*amp*l.v,l,xa,xb));
    segs.push(seg(P[0],P[1],'#8A94A8',[3,4]),seg(P[1],P[2],'#8A94A8',[3,4]));
  }else if(d.type==='fib_fan'){
    const p1=d.pts[0].p,p2=d.pts[1].p;
    levels.forEach(l=>{
      const price=p1+(p2-p1)*l.v,end={x:cfg.extend?geom.plotW:P[1].x,y:geom.Y(price)};
      segs.push(seg(P[0],end,l.color));
      const tx=fibLabel(d,l,price);if(tx)labels.push({text:tx,x:end.x-4,y:end.y-4,color:l.color,align:'right'});});
  }else if(d.type==='fib_arcs'||d.type==='fib_circles'){
    const r0=Math.hypot(P[1].x-P[0].x,P[1].y-P[0].y),dir=P[1].x>=P[0].x?1:-1;
    levels.forEach(l=>{
      const r=Math.max(2,r0*Math.abs(l.v)),pts=[];
      const a0=d.type==='fib_circles'?0:(dir>0?-Math.PI/2:Math.PI/2);
      const a1=d.type==='fib_circles'?Math.PI*2:(dir>0?Math.PI/2:Math.PI*1.5);
      for(let i=0;i<=40;i++){const a=a0+(a1-a0)*i/40;
        pts.push({x:P[0].x+Math.cos(a)*r,y:P[0].y+Math.sin(a)*r});}
      segs.push(...polySegs(pts,l.color));
      const tx=fibLabel(d,l,null);
      if(tx)labels.push({text:tx,x:P[0].x+dir*r*.72,y:P[0].y-r*.72,color:l.color});});
    segs.push(seg(P[0],P[1],'#8A94A8',[3,4]));
  }else if(d.type==='fib_time'){
    const dx=P[1].x-P[0].x;
    levels.forEach(l=>{
      const x=P[0].x+dx*l.v;if(x<-20||x>geom.plotW+20)return;
      segs.push(seg({x,y:0},{x,y:geom.priceH},l.color,[5,4]));
      const tx=fibLabel(d,l,null);
      if(tx)labels.push({text:tx,x:x+4,y:15,color:l.color});});
  }else if(d.type==='fib_channel'){
    if(P.length<3){segs.push(seg(P[0],P[1],'#FF7A00',[4,4]));return{segs,labels};}
    const dx=P[2].x-P[0].x,dy=P[2].y-P[0].y;
    levels.forEach(l=>{
      const a={x:P[0].x+dx*l.v,y:P[0].y+dy*l.v},b={x:P[1].x+dx*l.v,y:P[1].y+dy*l.v};
      segs.push(seg(a,b,l.color));
      const price=d.pts[0].p+(d.pts[2].p-d.pts[0].p)*l.v,tx=fibLabel(d,l,price);
      if(tx)labels.push({text:tx,x:a.x+5,y:a.y-4,color:l.color});});
  }
  return{segs,labels};
}
function curvePts(P){
  if(P.length<3)return P;const pts=[];
  for(let i=0;i<=28;i++){const t=i/28;
    pts.push({x:(1-t)*(1-t)*P[0].x+2*(1-t)*t*P[1].x+t*t*P[2].x,
              y:(1-t)*(1-t)*P[0].y+2*(1-t)*t*P[1].y+t*t*P[2].y});}
  return pts;
}
function drawingSegments(d){
  if(!d.pts.length)return[];
  const P=d.pts.map(ptXY);
  if(toolDef(d.type).pattern)return patternInfo(d).segs;
  if(toolDef(d.type).fib)return fibGeometry(d).segs;
  switch(d.type){
    case 'hline':return[seg({x:0,y:P[0].y},{x:geom.plotW,y:P[0].y})];
    case 'vline':return[seg({x:P[0].x,y:0},{x:P[0].x,y:geom.priceH})];
    case 'cross':return[seg({x:0,y:P[0].y},{x:geom.plotW,y:P[0].y}),
      seg({x:P[0].x,y:0},{x:P[0].x,y:geom.priceH})];
    case 'extended':{
      const dx=P[1].x-P[0].x,dy=P[1].y-P[0].y;
      if(Math.abs(dx)<0.01)return[seg({x:P[0].x,y:0},{x:P[0].x,y:geom.priceH})];
      const yAt=x=>P[0].y+dy*(x-P[0].x)/dx;
      return[seg({x:0,y:yAt(0)},{x:geom.plotW,y:yAt(geom.plotW)})];}
    case 'ray':{
      const dx=P[1].x-P[0].x,dy=P[1].y-P[0].y;
      const t=Math.max(1,Math.abs(dx)>0.01?((dx>0?geom.plotW:0)-P[0].x)/dx:1);
      return[seg(P[0],{x:P[0].x+dx*t,y:P[0].y+dy*t})];}
    case 'channel':{
      if(P.length<3)return polySegs(P);
      const dx=P[2].x-P[0].x,dy=P[2].y-P[0].y;
      return[seg(P[0],P[1]),seg({x:P[0].x+dx,y:P[0].y+dy},{x:P[1].x+dx,y:P[1].y+dy})];}
    case 'rect':case 'pat_rect':{
      const x1=Math.min(P[0].x,P[1].x),x2=Math.max(P[0].x,P[1].x),
        y1=Math.min(P[0].y,P[1].y),y2=Math.max(P[0].y,P[1].y);
      return polySegs([{x:x1,y:y1},{x:x2,y:y1},{x:x2,y:y2},{x:x1,y:y2}],'#A78BFA',null,true);}
    case 'ellipse':{
      const cx=(P[0].x+P[1].x)/2,cy=(P[0].y+P[1].y)/2,
        rx=Math.max(2,Math.abs(P[1].x-P[0].x)/2),ry=Math.max(2,Math.abs(P[1].y-P[0].y)/2),pts=[];
      for(let i=0;i<=40;i++){const a=i/40*Math.PI*2;
        pts.push({x:cx+Math.cos(a)*rx,y:cy+Math.sin(a)*ry});}
      return polySegs(pts,'#34D399');}
    case 'triangle':return polySegs(P,'#F472B6',null,P.length>=3);
    case 'curve':return polySegs(curvePts(P),'#F472B6');
    case 'path':case 'brush':case 'highlighter':return polySegs(P);
    case 'measure':return P.length>=2?[seg(P[0],P[1]),seg(P[0],{x:P[1].x,y:P[0].y}),
      seg({x:P[1].x,y:P[0].y},P[1])]:[];
    case 'angle':return P.length>=2?[seg(P[0],P[1]),
      seg(P[0],{x:P[0].x+(P[1].x>=P[0].x?56:-56),y:P[0].y},'#8A94A8',[4,4])]:[];
    default:return P.length>=2?polySegs(P.slice(0,2)):[];
  }
}
function anchorPts(d){
  if(d.type==='brush'||d.type==='highlighter')
    return d.pts.length>1?[0,d.pts.length-1]:[0];
  return d.pts.map((_,i)=>i);
}
function drawSegs(segs,width){
  segs.forEach(sg=>{
    ctx.strokeStyle=sg.color;ctx.lineWidth=width;
    ctx.setLineDash(sg.dash||[]);
    ctx.beginPath();ctx.moveTo(sg.a.x,sg.a.y);ctx.lineTo(sg.b.x,sg.b.y);ctx.stroke();
  });
  ctx.setLineDash([]);
}
let labelDrawCtx=null; /* {index} do desenho cuja etiqueta está sendo desenhada */
function drawLabelBox(text,x,y,color,bg){
  ctx.font='700 11px JetBrains Mono,monospace';
  const w=ctx.measureText(text).width+14;
  const off=labelDrawCtx&&state.drawings[labelDrawCtx.index]
    ?(state.drawings[labelDrawCtx.index].labelOffset||{x:0,y:0}):{x:0,y:0};
  const bx=Math.max(4,Math.min(geom.plotW-w-4,x+off.x)),
        by=Math.max(4,Math.min(geom.priceH-26,y+off.y));
  if(labelDrawCtx&&geom.labelHits)
    geom.labelHits.push({kind:'drawing',index:labelDrawCtx.index,x:bx,y:by,w,h:22});
  ctx.fillStyle=bg||'#0E1830E8';ctx.strokeStyle=color;
  ctx.beginPath();ctx.roundRect(bx,by,w,22,6);ctx.fill();ctx.stroke();
  ctx.fillStyle=color;ctx.textAlign='left';ctx.fillText(text,bx+7,by+15);
}
function patternLabelOff(part){
  const offs=state.patternLabelOffsets||{};
  if(part==='name')return offs.name||state.patternLabelOffset||{x:0,y:0};
  return offs[part]||{x:0,y:0};
}
function setPatternLabelOff(part,off){
  if(!state.patternLabelOffsets)state.patternLabelOffsets={};
  state.patternLabelOffsets[part]=off;
  if(part==='name')state.patternLabelOffset=off;
}
function selectedPattern(){
  const scan=state.patternScan;
  if(!scan||state.patternSel<0||!scan.patterns[state.patternSel])return null;
  const p=scan.patterns[state.patternSel];
  if(state.patternDismissed&&state.patternDismissed[patternKey(p)])return null;
  return p;
}
/* Formação sombreada + projeção futura do padrão selecionado (estilo
   Investing): área translúcida laranja sobre os candles, etiqueta com o
   nome, nível-chave pontilhado e caminho tracejado além do último candle
   até a zona do alvo, com cenário de falha. Projeção geométrica, não
   garantia. */
function drawPatternProjection(){
  const p=selectedPattern();if(!p||!geom||!state.bars.length)return;
  const pr=p.projection,bars=state.bars,lastIdx=bars.length-1;
  const Xf=i=>geom.X(lastIdx)+(i-lastIdx)/Math.max(1,pr.horizon)*geom.futureSlots*geom.step;
  ctx.save();ctx.beginPath();ctx.rect(0,0,geom.plotW,geom.priceH);ctx.clip();
  /* --- formação sombreada --- */
  let outline=null;
  const info=patternInfo({type:p.type,pts:p.pts.map(q=>({t:q.t,p:q.p}))});
  if(info.fills.length)outline=info.fills.reduce((a,f)=>f.pts.length>(a?a.length:0)?f.pts:a,null);
  if(!outline){
    const chrono=[...p.pts].sort((a,b)=>a.i-b.i);
    outline=chrono.map(q=>({x:geom.X(q.i),y:geom.Y(q.p)}));
    outline.push({x:geom.X(p.endIdx),y:geom.Y(pr.trigger)},
                 {x:geom.X(p.startIdx),y:geom.Y(pr.trigger)});
  }
  ctx.beginPath();
  outline.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));
  ctx.closePath();
  ctx.fillStyle='rgba(255,107,0,0.16)';ctx.fill();
  const patSel=isSel('pattern');
  ctx.strokeStyle='#FF6B00';ctx.lineWidth=patSel?3.4:2;ctx.stroke();
  if(patSel){ctx.strokeStyle='#FFFFFF';ctx.lineWidth=1.2;ctx.setLineDash([6,4]);
    ctx.stroke();ctx.setLineDash([]);}
  /* nível-chave pontilhado atravessando o gráfico */
  ctx.strokeStyle='#FF6B00';ctx.lineWidth=1.2;ctx.setLineDash([2,4]);
  ctx.beginPath();ctx.moveTo(0,geom.Y(pr.trigger));
  ctx.lineTo(geom.plotW,geom.Y(pr.trigger));ctx.stroke();ctx.setLineDash([]);
  /* posição desejada da etiqueta do nome, sob a formação; o desenho
     de todas as etiquetas acontece no fim, com anti-colisão */
  const xs=outline.map(q=>q.x),cx=(Math.min(...xs)+Math.max(...xs))/2;
  ctx.font='800 11px Inter,sans-serif';
  const nameW=ctx.measureText(p.name).width+18;
  const nameDesired={x:cx-nameW/2,y:geom.Y(pr.trigger)+8};
  /* --- zona do alvo --- */
  const tx0=Xf(pr.trigIdx),tx1=Xf(pr.endIdx);
  const zy1=geom.Y(pr.target+pr.targetBand),zy2=geom.Y(pr.target-pr.targetBand);
  ctx.fillStyle=pr.dir>0?'rgba(22,199,132,0.14)':'rgba(255,59,92,0.14)';
  ctx.fillRect(Math.min(tx0,tx1),Math.min(zy1,zy2),
    Math.max(10,Math.abs(tx1-tx0)),Math.max(6,Math.abs(zy2-zy1)));
  /* --- caminho de confirmação --- */
  const pathXY=path=>path.map(q=>({x:q.i<=lastIdx?geom.X(q.i):Xf(q.i),y:geom.Y(q.p)}));
  const drawPath=(path,color,width)=>{
    const pts=pathXY(path);
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash([7,5]);
    ctx.beginPath();pts.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));
    ctx.stroke();ctx.setLineDash([]);
    const a=pts[pts.length-2],b=pts[pts.length-1];
    const ang=Math.atan2(b.y-a.y,b.x-a.x);
    ctx.fillStyle=color;ctx.beginPath();
    ctx.moveTo(b.x,b.y);
    ctx.lineTo(b.x-11*Math.cos(ang-.42),b.y-11*Math.sin(ang-.42));
    ctx.moveTo(b.x,b.y);
    ctx.lineTo(b.x-11*Math.cos(ang+.42),b.y-11*Math.sin(ang+.42));
    ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke();
    return pts;
  };
  drawPath(pr.failPath,'rgba(148,163,184,0.85)',1.6);
  const cpts=drawPath(pr.confirmPath,pr.dir>0?'#16C784':'#FF3B5C',2.4);
  geom.patternHit={outline,triggerY:geom.Y(pr.trigger),
    paths:[pathXY(pr.confirmPath),pathXY(pr.failPath)]};
  /* marcadores gatilho / alvo / invalidação */
  const mark=(x,y,color)=>{ctx.beginPath();ctx.arc(x,y,4.5,0,Math.PI*2);
    ctx.fillStyle=color;ctx.fill();ctx.lineWidth=1.6;ctx.strokeStyle=(state.theme||ChartTheme.DEFAULTS).bg;ctx.stroke();};
  mark(Xf(pr.trigIdx),geom.Y(pr.trigger),'#FF6B00');
  mark(tx1,geom.Y(pr.target),pr.dir>0?'#16C784':'#FF3B5C');
  mark(Xf(pr.failPath[1].i),geom.Y(pr.invalidation),'#94A3B8');
  /* Etiquetas do padrão (nome, gatilho, alvo, invalidação e horizonte)
     posicionadas juntas com anti-colisão: nenhuma sobrepõe a outra em
     nenhum TF/preço. O horizonte fica junto ao fim do caminho projetado,
     acima do alvo — longe da etiqueta do gatilho. Todas arrastáveis
     (offset por etiqueta em state.patternLabelOffsets). */
  const offs=state.patternLabelOffsets||{};
  const offOf=part=>part==='name'
    ?(offs.name||state.patternLabelOffset||{x:0,y:0})
    :(offs[part]||{x:0,y:0});
  const monoW=t=>{ctx.font='700 11px JetBrains Mono,monospace';
    return ctx.measureText(t).width+14;};
  const horizonTxt='projeção ≈ +'+pr.horizon+' candles';
  const specs=[
    {part:'name',text:p.name,w:nameW,h:22,x:nameDesired.x,y:nameDesired.y,
     color:'#FFFFFF',bg:'#FF6B00',font:'800 11px Inter,sans-serif',align:'center'},
    {part:'trigger',text:'Gatilho '+fmt(pr.trigger),h:22,
     x:Xf(pr.trigIdx)-30,y:geom.Y(pr.trigger)-34,
     color:'#FFB067',bg:'#2A1D05E8',font:'700 11px JetBrains Mono,monospace'},
    {part:'target',text:'Alvo '+fmt(pr.target)+' (projeção)',h:22,
     x:tx1-120,y:geom.Y(pr.target)+(pr.dir>0?-34:12),
     color:pr.dir>0?'#6EE7B7':'#FDA4AF',bg:'#0E1830E8',
     font:'700 11px JetBrains Mono,monospace'},
    {part:'invalidation',text:'Invalidação '+fmt(pr.invalidation),h:22,
     x:Xf(pr.failPath[1].i)-40,
     y:geom.Y(pr.invalidation)+(pr.dir>0?10:-34),
     color:'#CBD5E1',bg:'#0E1830E8',font:'700 11px JetBrains Mono,monospace'},
    {part:'horizon',text:horizonTxt,h:20,
     x:tx1-monoW(horizonTxt)+14,
     y:geom.Y(pr.target)+(pr.dir>0?-62:40),
     color:'#FFB067',bg:'#2A1D05E8',font:'700 10px JetBrains Mono,monospace'}
  ];
  specs.forEach(sp=>{if(sp.w==null)sp.w=monoW(sp.text);
    const o=offOf(sp.part);sp.x+=o.x;sp.y+=o.y;sp.id=sp.part;});
  const placed=DragCore.placeLabels(specs,
    {x:4,y:4,w:Math.max(40,geom.plotW-8),h:Math.max(40,geom.priceH-8)},6);
  geom.patternLabelRects=placed.map((r,i)=>({kind:'pattern',
    part:specs[i].part,x:r.x,y:r.y,w:r.w,h:r.h}));
  geom.patternLabelRect=geom.patternLabelRects[0]||null;
  placed.forEach((r,i)=>{
    const sp=specs[i];
    ctx.font=sp.font;ctx.fillStyle=sp.bg;ctx.strokeStyle=sp.color;
    ctx.beginPath();ctx.roundRect(r.x,r.y,r.w,r.h,6);ctx.fill();
    if(sp.part!=='name')ctx.stroke();
    ctx.fillStyle=sp.color;
    if(sp.align==='center'){ctx.textAlign='center';
      ctx.fillText(sp.text,r.x+r.w/2,r.y+15);}
    else{ctx.textAlign='left';ctx.fillText(sp.text,r.x+7,r.y+15);}
  });
  ctx.restore();ctx.lineWidth=1;
}
function drawDrawings(){
  if(!geom)return;ctx.font='11px JetBrains Mono,monospace';
  ctx.save();ctx.beginPath();ctx.rect(0,0,geom.plotW,geom.priceH);ctx.clip();
  const all=state.pending?[...state.drawings,state.pending]:state.drawings;
  const warrenLabels=[];
  const queueWarrenLabel=(d,di,P)=>{
    if(!d.warrenLabel||d.warrenNoLabel)return;
    ctx.font='700 10.5px JetBrains Mono,monospace';
    let text=d.warrenLabel;
    const maxW=Math.max(90,geom.plotW-16);
    while(text.length>8&&ctx.measureText(text).width+14>maxW)
      text=text.slice(0,-2);
    if(text!==d.warrenLabel)text=text.trimEnd()+'…';
    const w=Math.min(maxW,ctx.measureText(text).width+14),h=21;
    const ys=P.map(q=>q.y),xs=P.map(q=>q.x);
    let x=8,y=(Math.min(...ys)+Math.max(...ys))/2-h/2;
    if(d.labelAt==='right')x=geom.plotW-w-8;
    else if(d.labelAt==='mid')x=(Math.min(...xs)+Math.max(...xs))/2-w/2;
    else if(d.labelAt==='start')x=P[0].x+6;
    else if(d.labelAt==='end')x=P[P.length-1].x-w-6;
    if(d.type==='hline')y=P[0].y-h-4;
    if(toolDef(d.type).pattern)y=Math.min(...ys)-h-8;
    const off=d.labelOffset||{x:0,y:0};
    const prio=/entry|stop|target/.test(d.warrenRole||'')?0:
      /zone/.test(d.warrenRole||'')?1:
      /support|resistance|invalidation/.test(d.warrenRole||'')?2:
      /pattern/.test(d.warrenRole||'')?3:4;
    warrenLabels.push({id:di,index:di,text,x:x+off.x,y:y+off.y,w,h,
      color:d.color||'#E2E8F0',prio});
  };
  all.forEach((d,di)=>{
    if(d.warrenHidden)return;
    labelDrawCtx=di<state.drawings.length?{index:di}:null;
    const isWarren=d.origin==='warren'||d.warren===true;
    const sel=di===state.selDraw,width=sel?3:(d.lineWidth||1.7);
    if(sel){ctx.save();ctx.shadowColor='#FF7A00';ctx.shadowBlur=7;}
    const P=d.pts.map(ptXY);
    if(toolDef(d.type).pattern){
      const info=patternInfo(d);
      info.fills.forEach(f=>{ctx.fillStyle=f.color;ctx.beginPath();
        f.pts.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));
        ctx.closePath();ctx.fill();});
      drawSegs(info.segs,width);
      P.forEach((q,i)=>{ctx.beginPath();ctx.arc(q.x,q.y,4,0,Math.PI*2);
        ctx.fillStyle=(state.theme||ChartTheme.DEFAULTS).bg;ctx.fill();ctx.strokeStyle='#FCD34D';ctx.stroke();
        if(!isWarren){ctx.fillStyle='#FDE68A';ctx.textAlign='center';
          ctx.fillText(String.fromCharCode(65+i),q.x,q.y-9);}});
      if(!d.warrenLabel)info.labels.forEach((l,i)=>{
        if(i===0)drawLabelBox(l.text,l.x,l.y-8,l.color,'#2A1D05E8');
        else{ctx.fillStyle=l.color;ctx.textAlign='left';ctx.fillText(l.text,l.x,l.y);}});
    }else if(toolDef(d.type).fib){
      const geo=fibGeometry(d);drawSegs(geo.segs,sel?2.4:1.3);
      geo.labels.forEach(l=>{ctx.fillStyle=l.color;
        ctx.textAlign=l.align||'left';ctx.fillText(l.text,l.x,l.y);});
      ctx.textAlign='left';
      if(!d.warrenLabel)drawLabelBox(toolDef(d.type).label.replace('Fibonacci — ','Fib '),P[0].x+6,P[0].y-30,'#FFB067','#2A1D05E8');
    }else if(d.type==='text'){
      const a=P[0];ctx.font='700 13px Inter,sans-serif';const txt=d.text||'Texto';
      const w=ctx.measureText(txt).width+16;
      ctx.fillStyle=sel?'#7A4A00':'#10263F';ctx.strokeStyle='#FF7A00';
      ctx.beginPath();ctx.roundRect(a.x,a.y-14,w,26,6);ctx.fill();ctx.stroke();
      ctx.fillStyle='#fff';ctx.textAlign='left';ctx.fillText(txt,a.x+8,a.y+4);
      ctx.font='11px JetBrains Mono,monospace';
    }else if(d.type==='measure'&&P.length>=2){
      drawSegs(drawingSegments(d).map(sg=>({...sg,color:'#FCD34D'})),width);
      const dP=d.pts[1].p-d.pts[0].p,pct=d.pts[0].p?dP/d.pts[0].p*100:0;
      const nC=Math.abs(idxOfTime(d.pts[1].t)-idxOfTime(d.pts[0].t));
      const secs=Math.abs(d.pts[1].t-d.pts[0].t);
      const dur=secs>=86400?fmt(secs/86400,1)+'d':secs>=3600?fmt(secs/3600,1)+'h':Math.round(secs/60)+'min';
      drawLabelBox((dP>=0?'+':'')+fmt(dP)+' ('+(pct>=0?'+':'')+fmt(pct)+'%) · '+nC+' candles · '+dur,
        (P[0].x+P[1].x)/2-90,Math.min(P[0].y,P[1].y)-38,'#FDE68A','#2A1D05E8');
    }else if(d.type==='brush'||d.type==='highlighter'){
      ctx.lineCap='round';ctx.lineJoin='round';
      drawSegs(drawingSegments(d).map(sg=>({...sg,color:d.type==='brush'?'#F472B6':'#FACC15'})),
        d.type==='brush'?(sel?3.4:2.4):14);
      if(d.type==='highlighter'){ctx.globalAlpha=.28;
        drawSegs(drawingSegments(d).map(sg=>({...sg,color:'#FACC15'})),14);ctx.globalAlpha=1;}
      ctx.lineCap='butt';ctx.lineJoin='miter';
    }else if(d.type==='arrow_up'||d.type==='arrow_down'){
      const up=d.type==='arrow_up',a=P[0],col=d.color||(up?'#16C784':'#FF3B5C');
      ctx.fillStyle=col;ctx.strokeStyle=col;ctx.lineWidth=width;
      ctx.beginPath();
      if(up){ctx.moveTo(a.x,a.y-18);ctx.lineTo(a.x-10,a.y-2);ctx.lineTo(a.x+10,a.y-2);}
      else{ctx.moveTo(a.x,a.y+18);ctx.lineTo(a.x-10,a.y+2);ctx.lineTo(a.x+10,a.y+2);}
      ctx.closePath();ctx.fill();
      ctx.beginPath();ctx.moveTo(a.x,a.y+(up?-2:2));ctx.lineTo(a.x,a.y+(up?16:-16));ctx.stroke();
    }else{
      const colors={trend:'#0EA5FF',ray:'#0EA5FF',extended:'#0EA5FF',hline:'#FF7A00',
        vline:'#A78BFA',cross:'#FCD34D',channel:'#38BDF8',angle:'#FCD34D',rect:'#A78BFA',
        ellipse:'#34D399',triangle:'#F472B6',path:'#F472B6',curve:'#F472B6',arrow:'#0EA5FF'};
      if(d.type==='rect'||d.type==='ellipse'||d.type==='triangle'){
        ctx.fillStyle=d.fill||((d.color||colors[d.type]||'#0EA5FF')+'1C');
        if(d.type==='rect')ctx.fillRect(Math.min(P[0].x,P[1].x),Math.min(P[0].y,P[1].y),
          Math.abs(P[1].x-P[0].x),Math.abs(P[1].y-P[0].y));
        else if(d.type==='ellipse'){ctx.beginPath();
          ctx.ellipse((P[0].x+P[1].x)/2,(P[0].y+P[1].y)/2,
            Math.abs(P[1].x-P[0].x)/2,Math.abs(P[1].y-P[0].y)/2,0,0,Math.PI*2);ctx.fill();}
        else if(P.length>=3){ctx.beginPath();
          P.forEach((q,i)=>i?ctx.lineTo(q.x,q.y):ctx.moveTo(q.x,q.y));ctx.closePath();ctx.fill();}
      }
      drawSegs(drawingSegments(d).map(sg=>({...sg,
        color:d.color||(sg.color==='#0EA5FF'?(colors[d.type]||sg.color):sg.color),
        dash:d.dash||sg.dash})),width);
      if(d.type==='hline'&&!isWarren){ctx.fillStyle='#FF7A00';ctx.textAlign='left';
        ctx.fillText(fmt(d.pts[0].p),6,P[0].y-5);}
      if(d.type==='vline'||d.type==='cross'){ctx.fillStyle='#C4B5FD';ctx.textAlign='left';
        ctx.fillText(fmtDate(d.pts[0].t,state.tf),P[0].x+5,14);}
      if(d.type==='angle'&&P.length>=2){
        const deg=Math.atan2(-(P[1].y-P[0].y),P[1].x-P[0].x)*180/Math.PI;
        drawLabelBox(fmt(deg,1)+'° (visual)',P[0].x+12,P[0].y-34,'#FDE68A','#2A1D05E8');}
      if(d.type==='arrow'&&P.length>=2){
        const ang=Math.atan2(P[1].y-P[0].y,P[1].x-P[0].x);
        ctx.strokeStyle='#0EA5FF';ctx.lineWidth=width;ctx.beginPath();
        ctx.moveTo(P[1].x,P[1].y);
        ctx.lineTo(P[1].x-11*Math.cos(ang-.42),P[1].y-11*Math.sin(ang-.42));
        ctx.moveTo(P[1].x,P[1].y);
        ctx.lineTo(P[1].x-11*Math.cos(ang+.42),P[1].y-11*Math.sin(ang+.42));ctx.stroke();}
      if(d.type==='path'&&!isWarren)P.forEach(q=>{ctx.beginPath();ctx.arc(q.x,q.y,3.5,0,Math.PI*2);
        ctx.fillStyle='#F472B6';ctx.fill();});
    }
    if(d.warrenLabel&&di<state.drawings.length)queueWarrenLabel(d,di,P);
    if(sel)ctx.restore();
    labelDrawCtx=null;
  });
  /* etiquetas do Warren juntas, com anti-colisão e arrastáveis */
  if(warrenLabels.length){
    const ordered=[...warrenLabels].sort((a,b)=>a.prio-b.prio||a.index-b.index);
    const placed=DragCore.placeLabels(ordered,
      {x:4,y:4,w:Math.max(40,geom.plotW-8),h:Math.max(40,geom.priceH-8)},5);
    placed.forEach((r,i)=>{
      const sp=ordered[i];
      geom.labelHits.push({kind:'drawing',index:sp.index,x:r.x,y:r.y,w:r.w,h:r.h});
      ctx.font='700 10.5px JetBrains Mono,monospace';
      ctx.fillStyle='#0B1220E8';ctx.strokeStyle=sp.color;ctx.lineWidth=1.1;
      ctx.beginPath();ctx.roundRect(r.x,r.y,r.w,r.h,6);ctx.fill();ctx.stroke();
      ctx.fillStyle=sp.color;ctx.textAlign='left';
      ctx.fillText(sp.text,r.x+7,r.y+14.5);
    });
    ctx.lineWidth=1;
  }
  const sd=state.drawings[state.selDraw];
  if(sd&&!sd.warrenHidden&&(state.tool==='cursor'||state.tool==='hand')){
    anchorPts(sd).forEach(pi=>{const q=anchorXY(sd,sd.pts[pi]);
      ctx.beginPath();ctx.arc(q.x,q.y,7,0,Math.PI*2);
      ctx.fillStyle='#FF7A00';ctx.fill();ctx.lineWidth=2;ctx.strokeStyle=(state.theme||ChartTheme.DEFAULTS).bg;ctx.stroke();
      ctx.beginPath();ctx.arc(q.x,q.y,2.4,0,Math.PI*2);ctx.fillStyle=(state.theme||ChartTheme.DEFAULTS).bg;ctx.fill();});
  }
  if(state.pending){
    state.pending.pts.forEach((p,i)=>{const q=anchorXY(state.pending,p);
      ctx.beginPath();ctx.arc(q.x,q.y,5,0,Math.PI*2);
      ctx.fillStyle=i===state.pending.pts.length-1?'#FF7A00':'#FCD34D';ctx.fill();});
  }
  ctx.restore();ctx.lineWidth=1;
}
function anchorXY(d,p){const q=ptXY(p);
  return{x:Math.max(8,Math.min(geom.plotW-8,q.x)),y:Math.max(8,Math.min(geom.priceH-8,q.y))};}

