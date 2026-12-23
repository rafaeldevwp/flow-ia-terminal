/* ---------- interação ---------- */
const pointers=new Map();let drag=null,pinch=null,dragDraw=null,dragLabel=null,longPressTimer=null,lastTap=null;
function clearLongPress(){if(longPressTimer){clearTimeout(longPressTimer);longPressTimer=null;}}
function evPos(e){const r=cv.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top};}
function pointAt(pos){
  const fi=geom.idxFloatAt(pos.x);
  const i=DragCore.clamp(Math.round(fi),0,state.bars.length-1);
  let p=geom.priceAt(pos.y),t=timeAtIdxFloat(fi);
  if(state.magnet){const b=state.bars[i];
    const cands=[b.o,b.h,b.l,b.c];
    let best=cands[0],bd=Infinity;
    cands.forEach(v=>{const d=Math.abs(geom.Y(v)-pos.y);if(d<bd){bd=d;best=v;}});
    if(bd<=18){p=best;t=b.t;}}
  return{t,p,i};
}
function idxOfTime(t){let i=state.bars.findIndex(b=>b.t>=t);return i<0?state.bars.length-1:i;}
/* Tooltip das barras de volume: segue o candle sob mouse/toque, sem
   capturar eventos (pointer-events:none no CSS) — crosshair e pan
   continuam funcionando por baixo. */
function hideVolumeTooltip(){
  state.volumeHover=null;
  const el=$('volumeTooltip');if(el)el.hidden=true;
}
function updateVolumeTooltip(pos,pointerType){
  const el=$('volumeTooltip');if(!el)return false;
  const idx=geom?VolumeTooltip.hit(pos,geom,state.bars,pointerType):null;
  if(idx==null){hideVolumeTooltip();return false;}
  const bar=state.bars[idx],inf=VolumeTooltip.info(bar);
  state.volumeHover={idx,x:pos.x,y:pos.y,pointerType:pointerType||'mouse'};
  el.innerHTML='<div class="vt-title">Volume · '+state.ticker+' · '+
    fmtDate(bar.t,state.tf)+'</div>'+
    '<div class="vt-row"><span>Quantidade negociada</span><b>'+
      VolumeTooltip.fmtQty(inf.qty)+'</b></div>'+
    '<div class="vt-row"><span>Volume financeiro (estimado)</span><b>'+
      VolumeTooltip.fmtMoney(inf.financial)+'</b></div>'+
    '<div class="vt-row"><span>Quantidade de negócios</span><b>'+
      (inf.trades==null?'indisponível na fonte':VolumeTooltip.fmtQty(inf.trades))+
      '</b></div>'+
    '<div class="vt-note">Financeiro estimado: quantidade × preço típico'+
      (inf.typical==null?'':' (R$ '+fmt(inf.typical)+')')+
      '. A fonte (Yahoo, delay ~15 min) não traz nº de negócios.</div>';
  el.hidden=false;
  const w=el.offsetWidth,h=el.offsetHeight;
  let left=pos.x+14,top=pos.y-h-14;
  if(left+w>W-8)left=pos.x-w-14;
  if(top<8)top=pos.y+16;
  el.style.left=Math.max(8,Math.min(left,Math.max(8,W-w-8)))+'px';
  el.style.top=Math.max(8,Math.min(top,Math.max(8,H-h-8)))+'px';
  return true;
}
function distSeg(pos,a,b){const dx=b.x-a.x,dy=b.y-a.y,L2=dx*dx+dy*dy;
  let t=L2?((pos.x-a.x)*dx+(pos.y-a.y)*dy)/L2:0;t=Math.max(0,Math.min(1,t));
  return Math.hypot(pos.x-(a.x+t*dx),pos.y-(a.y+t*dy));}
/* hit-test tolerante: alças primeiro, depois corpo. tol em px (>=12; toque maior) */
function pointInPolygon(pos,pts){
  let inside=false;
  for(let i=0,j=pts.length-1;i<pts.length;j=i++){
    const xi=pts[i].x,yi=pts[i].y,xj=pts[j].x,yj=pts[j].y;
    if(((yi>pos.y)!==(yj>pos.y))&&(pos.x<(xj-xi)*(pos.y-yi)/(yj-yi)+xi))inside=!inside;
  }
  return inside;
}
function hitDrawing(pos,tol){
  if(!geom)return null;
  if(pos.x>geom.plotW||pos.y>geom.priceH)return null;
  tol=Math.max(12,tol||12);
  const anchorTol=tol+6;
  const order=state.drawings.map((_,i)=>i).filter(i=>!state.drawings[i].warrenHidden)
    .sort((a,b)=>(b===state.selDraw)-(a===state.selDraw)||b-a);
  for(const di of order){const d=state.drawings[di];
    for(const pi of anchorPts(d)){const q=anchorXY(d,d.pts[pi]);
      if(Math.hypot(q.x-pos.x,q.y-pos.y)<=anchorTol)return{index:di,part:'anchor',pt:pi};}}
  for(const di of order){const d=state.drawings[di];let dist=Infinity;
    if(d.type==='text'){const a=ptXY(d.pts[0]);
      ctx.font='700 13px Inter,sans-serif';
      const w=ctx.measureText(d.text||'Texto').width+16;
      dist=(pos.x>=a.x-tol&&pos.x<=a.x+w+tol&&pos.y>=a.y-14-tol&&pos.y<=a.y+12+tol)?0:Infinity;
    }else if(d.type==='arrow_up'||d.type==='arrow_down'){
      const a=ptXY(d.pts[0]);dist=Math.hypot(pos.x-a.x,pos.y-a.y)-10;
    }else{
      const segs=drawingSegments(d);
      if(segs.length)dist=Math.min(...segs.map(sg=>distSeg(pos,sg.a,sg.b)));
      const P=d.pts.map(ptXY);
      if(d.type==='rect'||d.type==='pat_rect'){
        const x1=Math.min(P[0].x,P[1].x),x2=Math.max(P[0].x,P[1].x),
          y1=Math.min(P[0].y,P[1].y),y2=Math.max(P[0].y,P[1].y);
        /* zona do Warren é grande: só a borda captura, o interior
           continua livre para pan/crosshair/selecionar outras coisas */
        const warrenZone=(d.origin==='warren'||d.warren===true);
        if(!warrenZone&&pos.x>=x1-tol&&pos.x<=x2+tol&&pos.y>=y1-tol&&pos.y<=y2+tol)dist=0;
      }else if(d.type==='ellipse'){
        const cx=(P[0].x+P[1].x)/2,cy=(P[0].y+P[1].y)/2,
          rx=Math.max(4,Math.abs(P[1].x-P[0].x)/2),ry=Math.max(4,Math.abs(P[1].y-P[0].y)/2);
        if(((pos.x-cx)/rx)**2+((pos.y-cy)/ry)**2<=1.15)dist=0;
      }else if(d.type==='triangle'&&P.length>=3&&pointInPolygon(pos,P))dist=0;
      else if(toolDef(d.type).pattern){
        const info=patternInfo(d);
        if(info.fills.some(f=>pointInPolygon(pos,f.pts)))dist=0;
      }
    }
    if(dist<=tol)return{index:di,part:'body',pt:-1};}
  return null;
}
/*HIT-ELEMENT-START*/
function distToPts(pos,pts){
  let best=Infinity;
  for(let i=0;i<pts.length;i++){
    if(i&&pts[i-1]&&pts[i])best=Math.min(best,distSeg(pos,pts[i-1],pts[i]));
    else if(pts[i])best=Math.min(best,Math.hypot(pos.x-pts[i].x,pos.y-pts[i].y));
  }
  return best;
}
function hitIndicator(pos,tol){
  if(!geom)return null;
  /* painel inferior: clicar dentro seleciona o indicador do painel */
  const pane=(geom.subPanes||[]).find(pn=>pos.y>=pn.top&&pos.y<pn.top+pn.h&&pos.x<=geom.plotW);
  if(pane)return{sel:{kind:'indicator',uid:pane.uid},dist:0};
  if(pos.x>geom.plotW)return null;
  /* volume no rodapé do preço */
  const vol=state.indInstances.find(x=>x.type==='vol'&&x.visible);
  if(vol&&pos.y>=geom.priceH&&pos.y<geom.mainH)
    return{sel:{kind:'indicator',uid:vol.uid},dist:2};
  if(pos.y>geom.priceH)return null;
  let best=null;
  state.indInstances.filter(x=>x.visible&&IND_TYPES[x.type].overlay).forEach(inst=>{
    const calc=IND_CALC[inst.uid];if(!calc)return;
    let dist=Infinity;
    (calc.lines||[]).forEach(ln=>{
      let prev=null;
      for(let i=geom.start;i<geom.end;i++){const v=ln.arr[i];
        if(v==null){prev=null;continue;}
        const q={x:geom.X(i),y:geom.Y(v)};
        if(prev)dist=Math.min(dist,distSeg(pos,prev,q));
        prev=q;}
    });
    if(calc.dots)for(let i=geom.start;i<geom.end;i++){const v=calc.dots.arr[i];
      if(v!=null)dist=Math.min(dist,Math.hypot(pos.x-geom.X(i),pos.y-geom.Y(v))-2);}
    if(dist<=tol&&(!best||dist<best.dist))
      best={sel:{kind:'indicator',uid:inst.uid},dist};
  });
  return best;
}
function hitStrategy(pos,tol){
  if(!geom||pos.x>geom.plotW||pos.y>geom.priceH)return null;
  let best=null;
  const consider=(inst,dist)=>{
    if(dist<=tol&&(!best||dist<best.dist))
      best={sel:{kind:'strategy',uid:inst.uid},dist};};
  state.stratInstances.filter(x=>x.visible).forEach(inst=>{
    const r=state.stratResults[inst.uid];if(!r)return;
    (r.trades||[]).forEach(t=>{
      const marks=[[t.entryIdx,t.side===1?state.bars[t.entryIdx].l:state.bars[t.entryIdx].h,t.side===1]];
      if(!t.open)marks.push([t.exitIdx,t.side===1?state.bars[t.exitIdx].h:state.bars[t.exitIdx].l,t.side!==1]);
      marks.forEach(([idx,price,up])=>{
        if(idx<geom.start||idx>=geom.end)return;
        const q={x:geom.X(idx),y:geom.Y(price)+(up?12:-12)};
        consider(inst,Math.hypot(pos.x-q.x,pos.y-q.y)-6);});
      if(inst.mode==='exec'&&inst.armed&&t.open){
        [t.stop,t.target].forEach(v=>{
          if(v==null)return;
          consider(inst,distSeg(pos,{x:geom.X(t.entryIdx),y:geom.Y(v)},
            {x:geom.plotW,y:geom.Y(v)}));});
      }
    });
    /* candle colorido pela estratégia: clique no corpo seleciona
       (distância maior p/ linha de indicador/desenho vencer) */
    const i=geom.idxAt(pos.x),b=state.bars[i];
    if(b&&typeof stratCovers==='function'&&stratCovers(inst,i)){
      const y1=geom.Y(Math.max(b.o,b.c)),y2=geom.Y(Math.min(b.o,b.c));
      if(pos.y>=Math.min(y1,y2)-tol&&pos.y<=Math.max(y1,y2)+tol)
        consider(inst,Math.max(6,tol-2));
    }
  });
  return best;
}
function hitPattern(pos,tol){
  if(!geom||!selectedPattern())return null;
  if(DragCore.labelHit(pos,geom.patternLabelRects||[],5)||
     (geom.patternLabelRect&&DragCore.labelHit(pos,[geom.patternLabelRect],5)))
    return{sel:{kind:'pattern'},dist:0};
  const hit=geom.patternHit;if(!hit)return null;
  let dist=Math.abs(pos.y-hit.triggerY);
  (hit.paths||[]).forEach(pts=>{dist=Math.min(dist,distToPts(pos,pts));});
  if(hit.outline&&pointInPolygon(pos,hit.outline))dist=Math.min(dist,6);
  return dist<=tol?{sel:{kind:'pattern'},dist}:null;
}
function hitCompare(pos,tol){
  if(!geom||!state.compare)return null;
  if(geom.compareLabelRect&&DragCore.labelHit(pos,[geom.compareLabelRect],5))
    return{sel:{kind:'compare'},dist:0};
  const dist=distToPts(pos,geom.comparePts||[]);
  return dist<=tol?{sel:{kind:'compare'},dist}:null;
}
/* elemento não-desenho mais próximo sob o ponteiro */
function hitElement(pos,tol){
  tol=Math.max(12,tol||12);
  const cands=[hitPattern(pos,tol),hitIndicator(pos,tol),
    hitCompare(pos,tol),hitStrategy(pos,tol)].filter(Boolean);
  if(!cands.length)return null;
  cands.sort((a,b)=>a.dist-b.dist);
  return cands[0].sel;
}
/*HIT-ELEMENT-END*/
function zoneAt(pos){
  if(!geom||!pos)return'plot';
  if(pos.x>geom.plotW&&pos.y<geom.priceH)return'priceAxis';
  if(pos.x<=geom.plotW&&pos.y>=geom.mainH-2&&pos.y<geom.mainH+geom.dateH)return'timeAxis'; /* faixa de datas arrastável mesmo com subpainel */
  if(pos.y>=geom.subTop)return'sub';
  return'plot';
}
function setCursor(pos){
  if(dragDraw||dragLabel){cv.style.cursor='move';return;}
  if(drag){
    cv.style.cursor=drag.mode==='priceAxis'?'ns-resize'
      :drag.mode==='timeAxis'?'ew-resize':'grabbing';return;}
  const zone=zoneAt(pos);
  if(zone==='priceAxis'){cv.style.cursor='ns-resize';return;}
  if(zone==='sub'&&geom.subOverflow>0){cv.style.cursor='grab';return;}
  if(zone==='timeAxis'){cv.style.cursor='ew-resize';return;}
  if(pos&&geom&&geom.labelHits&&DragCore.labelHit(pos,geom.labelHits,4)){
    cv.style.cursor='move';return;}
  if(pos&&geom&&DragCore.labelHit(pos,geom.positionLabelHits||[],4)){
    cv.style.cursor='move';return;}
  if(pos&&geom&&DragCore.labelHit(pos,geom.patternLabelRects||[],4)){
    cv.style.cursor='move';return;}
  if(state.tool==='hand'||state.tool==='cursor'){
    const over=pos&&((!state.hideDrawings&&hitDrawing(pos,14))||hitElement(pos,14));
    cv.style.cursor=over?'pointer':(state.tool==='hand'?'grab':'crosshair');return;}
  cv.style.cursor=state.tool==='erase'?'pointer':'crosshair';
}
function finishDragDraw(){
  if(!dragDraw)return;const moved=dragDraw.moved;dragDraw=null;
  if(moved){saveDrawings();buildControls();}
  draw();
}
function finishPendingDrawing(){
  if(!state.pending)return false;
  const d=state.pending,def=toolDef(d.type);
  if(def.points==='path'){
    d.pts=d.pts.slice(0,-1); /* remove prévia */
    if(d.pts.length<2){state.pending=null;updateToolHint();draw();return false;}
  }
  pushUndo();
  if(def.fib&&!d.config)d.config=fibConfig(d);
  state.drawings.push(d);state.pending=null;
  selectElement({kind:'drawing',index:state.drawings.length-1},{controls:false,draw:false});
  if(def.fib)state.panel='draw';
  saveDrawings();buildControls();updateToolHint();draw();
  return true;
}
function cancelPending(){state.pending=null;state.freehand=null;updateToolHint();draw();}
function clampViewEnd(end){
  const cap=state.replay.on?Math.max(1,state.replay.idx+1):state.bars.length;
  return DragCore.clamp(end,Math.min(state.view.count,cap),cap+15);
}
cv.addEventListener('contextmenu',e=>e.preventDefault());
cv.addEventListener('pointerdown',e=>{
  if(!geom||!state.bars.length)return;
  if(e.pointerType==='mouse'&&e.button!==0&&e.button!==1)return;
  e.preventDefault();
  try{cv.setPointerCapture(e.pointerId);}catch(err){}
  const pos=evPos(e);pointers.set(e.pointerId,pos);
  state.cross=geom.idxAt(pos.x);state.crossY=pos.y;
  updateVolumeTooltip(pos,e.pointerType);
  if(pointers.size===2){
    hideVolumeTooltip();
    clearLongPress();
    const[a,b]=[...pointers.values()];
    pinch={d:Math.hypot(a.x-b.x,a.y-b.y),count:state.view.count,
      midX:(a.x+b.x)/2,end:state.view.end,step:geom.step,
      plotW:geom.plotW,future:geom.futureSlots||0};
    drag=null;dragLabel=null;finishDragDraw();
    if(state.freehand){state.freehand=null;state.pending=null;updateToolHint();}
    draw();return;
  }
  const tol=e.pointerType==='touch'?18:12;
  const zone=zoneAt(pos);
  /* escalas: arrastar preço = zoom vertical; arrastar tempo = espaçamento */
  if(zone==='priceAxis'||zone==='timeAxis'){
    drag={mode:zone,x:pos.x,y:pos.y,moved:false,pointerType:e.pointerType,
      end:state.view.end,count:state.view.count,
      zoom:state.priceScale.zoom,
      center:state.priceScale.center!=null?state.priceScale.center:(geom.lo+geom.hi)/2,
      anchor:zone==='priceAxis'?geom.priceAt(pos.y):null};
    setCursor(pos);draw();return;
  }
  if(state.tool==='erase'){
    if(!state.hideDrawings&&hitDrawing(pos,tol)){eraseNear(pos,tol);return;}
    const el=hitElement(pos,tol);
    if(el){selectElement(el,{controls:false,draw:false});deleteSelectedElement();}
    return;}
  if(state.tool!=='cursor'&&state.tool!=='hand'&&zone==='plot'){
    const pt=pointAt(pos),def=toolDef(state.tool);
    if(def.points==='free'){
      state.freehand={type:state.tool,pts:[pt],lastX:pos.x,lastY:pos.y};
      state.pending=state.freehand;updateToolHint();draw();return;
    }
    if(state.tool==='text'){pushUndo();
      state.drawings.push({type:'text',pts:[pt],text:'Texto'});
      state.panel='draw';selectElement({kind:'drawing',index:state.drawings.length-1},{controls:false,draw:false});
      saveDrawings();buildControls();updateToolHint();draw();return;}
    if(def.points===1){pushUndo();
      state.drawings.push({type:state.tool,pts:[pt]});
      selectElement({kind:'drawing',index:state.drawings.length-1},{controls:false,draw:false});
      saveDrawings();buildControls();updateToolHint();draw();return;}
    if(def.points==='path'){
      if(!state.pending)state.pending={type:'path',pts:[pt,pt]};
      else{
        const confirmed=state.pending.pts.slice(0,-1);
        const last=confirmed[confirmed.length-1];
        if(last&&Math.abs(last.t-pt.t)<1&&Math.abs(last.p-pt.p)<1e-9&&confirmed.length>=2){
          finishPendingDrawing();return;
        }
        state.pending.pts=[...confirmed,pt,pt];
      }
      updateToolHint();draw();return;
    }
    if(!state.pending||state.pending.type!==state.tool){
      state.pending={type:state.tool,pts:[pt,pt]};
    }else{
      const confirmed=state.pending.pts.slice(0,-1);
      confirmed.push(pt);
      if(confirmed.length>=def.points){
        state.pending={type:state.tool,pts:confirmed};
        finishPendingDrawing();return;
      }
      state.pending.pts=[...confirmed,pt];
    }
    updateToolHint();draw();return;}
  /* etiqueta da posição (preço médio/stop/alvo): arrasta sem mover a linha */
  const posLabelHit=DragCore.labelHit(pos,geom.positionLabelHits||[],5);
  if(posLabelHit&&!state.lockDrawings){
    const key=posLabelHit.id+':'+posLabelHit.role;
    dragLabel={kind:'position',key,x:pos.x,y:pos.y,
      orig:{...(positionsState.store.labelOffsets[key]||{x:0,y:0})},
      moved:false,pointerType:e.pointerType};
    setCursor(pos);draw();return;
  }
  /* etiquetas arrastáveis (medida/padrão/Fibonacci e padrão identificado) */
  const labelHit=DragCore.labelHit(pos,geom.labelHits||[],5);
  if(labelHit&&!state.lockDrawings){
    const d=state.drawings[labelHit.index];
    if(d){
      selectElement({kind:'drawing',index:labelHit.index},{controls:false,draw:false});
      dragLabel={kind:'drawing',index:labelHit.index,x:pos.x,y:pos.y,
        orig:{...(d.labelOffset||{x:0,y:0})},moved:false,undoPushed:false,
        pointerType:e.pointerType};
      setCursor(pos);draw();return;
    }
  }
  const patLabelHit=DragCore.labelHit(pos,geom.patternLabelRects||[],5);
  if(patLabelHit){
    selectElement({kind:'pattern'},{controls:false,draw:false});
    dragLabel={kind:'pattern',part:patLabelHit.part||'name',x:pos.x,y:pos.y,
      orig:{...patternLabelOff(patLabelHit.part||'name')},moved:false,
      pointerType:e.pointerType};
    setCursor(pos);draw();return;
  }
  /* cursor/mãozinha: desenho sob o ponteiro é selecionado e arrastado;
     travado ou oculto não arrasta, mas clique ainda seleciona p/ excluir */
  const hit=state.hideDrawings?null:hitDrawing(pos,tol);
  if(hit&&!state.lockDrawings){
    selectElement({kind:'drawing',index:hit.index});
    const d=state.drawings[hit.index];
    dragDraw={index:hit.index,part:hit.part,pt:hit.pt,startX:pos.x,startY:pos.y,
      startPrice:geom.priceAt(pos.y),
      orig:JSON.parse(JSON.stringify(d.pts)),
      origIdx:d.pts.map(p=>idxFloatOfTime(p.t)),
      moved:false,undoPushed:false,pointerType:e.pointerType};
    setCursor(pos);draw();return;
  }
  /* clique (sem arrastar) seleciona indicador/estratégia/padrão/comparação
     ou desenho travado; arrastar continua sendo pan do gráfico */
  const candidate=hit?{kind:'drawing',index:hit.index}:hitElement(pos,tol);
  drag={mode:'pan',x:pos.x,y:pos.y,moved:false,pointerType:e.pointerType,candidate,
    zone,subScrollStart:state.subArea.scroll||0,
    end:state.view.end,
    center:state.priceScale.center!=null?state.priceScale.center:(geom.lo+geom.hi)/2,
    origCenter:state.priceScale.center,
    range:geom.hi-geom.lo,priceH:geom.priceH};
  /* toque longo (celular): vira crosshair de inspeção, sem pan */
  if(e.pointerType==='touch'){
    clearLongPress();
    longPressTimer=setTimeout(()=>{
      longPressTimer=null;
      if(drag&&drag.mode==='pan'&&!drag.moved&&pointers.size===1){
        drag.mode='inspect';
        if(navigator.vibrate)navigator.vibrate(12);
        draw();
      }
    },380);
  }
  setCursor(pos);draw();
});
cv.addEventListener('pointermove',e=>{
  if(!geom)return;
  const pos=evPos(e);
  if(pointers.has(e.pointerId))pointers.set(e.pointerId,pos);
  state.cross=geom.idxAt(pos.x);state.crossY=pos.y;
  if(pinch&&pointers.size===2)hideVolumeTooltip();
  else updateVolumeTooltip(pos,e.pointerType);
  if(pinch&&pointers.size===2){
    const[a,b]=[...pointers.values()];
    const d=Math.max(1,Math.hypot(a.x-b.x,a.y-b.y));
    const midX=(a.x+b.x)/2;
    state.view.count=DragCore.zoomCount(pinch.count,pinch.d/d,8,
      Math.max(20,state.bars.length*1.2),pinch.plotW,pinch.future);
    /* pinça ancorada no ponto médio dos dedos, com pan junto: o
       candle sob o ponto médio inicial acompanha o ponto médio */
    const idxUnder=(pinch.end-pinch.count)+pinch.midX/pinch.step;
    const stepNew=pinch.plotW/(state.view.count+pinch.future);
    state.view.end=clampViewEnd(idxUnder-midX/stepNew+state.view.count);
    draw();return;
  }
  if(state.freehand){
    if(Math.hypot(pos.x-state.freehand.lastX,pos.y-state.freehand.lastY)>=3){
      state.freehand.pts.push(pointAt(pos));
      state.freehand.lastX=pos.x;state.freehand.lastY=pos.y;
    }
    draw();return;
  }
  if(state.pending){state.pending.pts[state.pending.pts.length-1]=pointAt(pos);draw();return;}
  if(dragLabel){
    if(!dragLabel.moved&&!DragCore.passedThreshold(
        pos.x-dragLabel.x,pos.y-dragLabel.y,dragLabel.pointerType))return;
    if(dragLabel.kind==='drawing'&&!dragLabel.undoPushed){
      pushUndo();dragLabel.undoPushed=true;}
    dragLabel.moved=true;
    const off={x:dragLabel.orig.x+(pos.x-dragLabel.x),
               y:dragLabel.orig.y+(pos.y-dragLabel.y)};
    if(dragLabel.kind==='pattern')setPatternLabelOff(dragLabel.part||'name',off);
    else if(dragLabel.kind==='position')positionsState.store.labelOffsets[dragLabel.key]=off;
    else{const d=state.drawings[dragLabel.index];if(d)d.labelOffset=off;}
    setCursor(pos);draw();return;
  }
  if(dragDraw){
    const d=state.drawings[dragDraw.index];if(!d){dragDraw=null;return;}
    if(!dragDraw.moved&&!DragCore.passedThreshold(
        pos.x-dragDraw.startX,pos.y-dragDraw.startY,dragDraw.pointerType))return;
    if(!dragDraw.undoPushed){pushUndo();dragDraw.undoPushed=true;}
    dragDraw.moved=true;
    if(dragDraw.part==='anchor'){
      const pt=pointAt(pos),orig=dragDraw.orig[dragDraw.pt];
      d.pts[dragDraw.pt]=d.type==='hline'?{t:orig.t,p:pt.p}
        :d.type==='vline'?{t:pt.t,p:orig.p}:{t:pt.t,p:pt.p};
    }else{
      const dIdx=(pos.x-dragDraw.startX)/geom.step;
      const dPrice=geom.priceAt(pos.y)-dragDraw.startPrice;
      d.pts=dragDraw.orig.map((p,i)=>{
        const ni=dragDraw.origIdx[i]+dIdx;
        return d.type==='hline'?{t:p.t,p:p.p+dPrice,i:p.i}
        :d.type==='vline'?{t:timeAtIdxFloat(ni),p:p.p,i:Math.round(ni)}
        :{t:timeAtIdxFloat(ni),p:p.p+dPrice,i:Math.round(ni)};});
    }
    setCursor(pos);draw();return;
  }
  if(drag){
    if(drag.mode==='inspect'){draw();return;}
    if(!drag.moved&&Math.hypot(pos.x-drag.x,pos.y-drag.y)>10)clearLongPress();
    if(!drag.moved&&!DragCore.passedThreshold(
        pos.x-drag.x,pos.y-drag.y,drag.pointerType)){draw();return;}
    drag.moved=true;
    if(drag.mode==='pan'){
      state.view.end=clampViewEnd(
        DragCore.panEnd(drag.end,pos.x-drag.x,geom.step,-1e9,1e9));
      if(drag.zone==='sub'&&geom.subOverflow>0){
        /* arrasto vertical sobre os indicadores rola a pilha por dentro;
           o horizontal continua navegando no tempo */
        state.subArea.scroll=drag.subScrollStart-(pos.y-drag.y);
      }else{
        /* pan vertical: arrastar para cima sobe o centro (preço acompanha o dedo) */
        const dir=state.invertScale?-1:1;
        if(Math.abs(pos.y-drag.y)>6)
          state.priceScale.center=drag.center+
            dir*(pos.y-drag.y)/Math.max(drag.priceH,1)*drag.range;
        else state.priceScale.center=drag.origCenter;
      }
    }else if(drag.mode==='priceAxis'){
      const r=DragCore.priceZoom(drag.zoom,drag.center,drag.anchor,
        Math.exp((pos.y-drag.y)/150));
      state.priceScale.zoom=r.zoom;state.priceScale.center=r.center;
    }else if(drag.mode==='timeAxis'){
      state.view.count=DragCore.zoomCount(drag.count,
        Math.exp(-(pos.x-drag.x)/200),8,Math.max(20,state.bars.length*1.2),
        geom.plotW,geom.futureSlots||0);
      state.view.end=clampViewEnd(state.view.end);
    }
    setCursor(pos);draw();return;
  }
  if(e.pointerType==='mouse'&&e.buttons===0)setCursor(pos);
  draw();
});
const endPointer=e=>{
  clearLongPress();
  if(pointers.size<=1&&geom)updateVolumeTooltip(evPos(e),e.pointerType);
  pointers.delete(e.pointerId);
  if(pointers.size<2)pinch=null;
  if(state.freehand){
    const d=state.freehand;state.freehand=null;state.pending=null;
    if(d.pts.length>=2){pushUndo();delete d.lastX;delete d.lastY;
      state.drawings.push(d);selectElement({kind:'drawing',index:state.drawings.length-1},{controls:false,draw:false});
      saveDrawings();buildControls();}
    updateToolHint();draw();return;
  }
  if(dragLabel){
    if(dragLabel.moved){
      if(dragLabel.kind==='pattern'){
        try{localStorage.setItem('grafico-pro:pattern-label',
            JSON.stringify(state.patternLabelOffset));
          localStorage.setItem('grafico-pro:pattern-labels',
            JSON.stringify(state.patternLabelOffsets||{}));}catch(err){}
      }else if(dragLabel.kind==='position')savePositions();
      else saveDrawings();
      buildControls();
    }
    dragLabel=null;setCursor(null);draw();return;
  }
  if(dragDraw)finishDragDraw();
  /* duplo toque restaura a vista (duplo clique já restaura) */
  if(e.type==='pointerup'&&e.pointerType==='touch'&&drag&&!drag.moved&&
     drag.mode==='pan'&&(state.tool==='cursor'||state.tool==='hand')&&geom&&
     zoneAt(evPos(e))==='plot'){
    const now=Date.now(),pos=evPos(e);
    if(lastTap&&now-lastTap.t<350&&
       Math.hypot(pos.x-lastTap.x,pos.y-lastTap.y)<44){
      lastTap=null;drag=null;setCursor(null);resetChartView();return;
    }
    lastTap={t:now,x:pos.x,y:pos.y};
  }
  if(drag&&!drag.moved&&drag.mode==='pan'&&
     (state.tool==='cursor'||state.tool==='hand')){
    if(drag.candidate)selectElement(drag.candidate);
    else if(state.selEl||state.selDraw>=0)clearSelection();
  }
  drag=null;setCursor(null);draw();
};
cv.addEventListener('pointerup',endPointer);
cv.addEventListener('pointercancel',endPointer);
cv.addEventListener('pointerleave',e=>{
  hideVolumeTooltip();
  if(!drag&&!dragDraw&&!dragLabel&&pointers.size===0){
    state.cross=-1;state.crossY=-1;draw();}
});
cv.addEventListener('wheel',e=>{
  e.preventDefault();hideVolumeTooltip();if(!geom||!state.bars.length)return;
  const pos=evPos(e),zone=zoneAt(pos);
  if(zone==='sub'&&geom.subOverflow>0&&!e.ctrlKey&&!e.metaKey){
    /* roda sobre os indicadores rola a pilha; sobre o gráfico, zoom */
    const dy=e.deltaMode===1?e.deltaY*32:e.deltaY;
    state.subArea.scroll=(state.subArea.scroll||0)+dy;
    draw();return;
  }
  if(zone==='priceAxis'){
    const center=state.priceScale.center!=null?state.priceScale.center:(geom.lo+geom.hi)/2;
    const r=DragCore.priceZoom(state.priceScale.zoom,center,
      geom.priceAt(pos.y),
      1/DragCore.wheelFactor(e.deltaY,e.deltaMode,e.ctrlKey||e.metaKey));
    state.priceScale.zoom=r.zoom;state.priceScale.center=r.center;
    draw();return;
  }
  /* zoom de tempo ancorado no candle sob o cursor */
  const idxUnder=geom.idxFloatAt(Math.min(pos.x,geom.plotW));
  const oldCount=state.view.count;
  const newCount=DragCore.zoomCount(oldCount,
    DragCore.wheelFactor(e.deltaY,e.deltaMode,e.ctrlKey||e.metaKey),8,
    Math.max(20,state.bars.length*1.2),geom.plotW,geom.futureSlots||0);
  const future=geom.futureSlots||0;
  const stepNew=geom.plotW/(newCount+future);
  const startF=idxUnder-Math.min(pos.x,geom.plotW)/stepNew+0.5;
  state.view.count=newCount;
  state.view.end=clampViewEnd(startF+newCount);
  draw();
},{passive:false});
cv.addEventListener('dblclick',e=>{
  if(state.pending&&toolDef(state.pending.type).points==='path'){
    finishPendingDrawing();return;}
  const pos=evPos(e),zone=zoneAt(pos);
  if(zone==='priceAxis'){state.priceScale={zoom:1,center:null};draw();return;}
  if(zone==='sub'&&geom.subPanes.length){
    state.subArea.expanded=!state.subArea.expanded;
    if(!state.subArea.expanded)state.subArea.maxUid=null;
    saveSubArea();draw();return;
  }
  resetChartView();
});
function nearestDrawing(pos,tol){const hit=hitDrawing(pos,tol||22);return hit?hit.index:-1;}
function eraseNear(pos,tol){const best=nearestDrawing(pos,tol);if(best>=0)deleteDrawing(best);}

