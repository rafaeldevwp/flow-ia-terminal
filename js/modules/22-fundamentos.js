/* ---------- Warren IA: fundamentos e eventos (semáforo) ----------
   Fundamentos: snapshot da CVM dados abertos (FCA + ITR/DFP
   consolidados), gerado por scripts/build_fundamentos.py — fonte
   oficial, gratuita, sem chave. Notícias: Google Notícias (RSS)
   buscado sob demanda no aparelho. Nada é inventado: papel fora da
   CVM (BDR/ETF/FII) ou falha de rede = "sem dados" declarado.
   O semáforo NÃO proíbe compra: alerta evento perto, qualidade
   fraca e preço esticado; vermelho só para manchete grave recente
   (fraude, recuperação judicial, falência) ainda não precificada. */
/*FUND-CORE-START*/
const FundCore=(()=>{
  const fin=v=>v!=null&&isFinite(v);
  const norm=s=>String(s||'').toLowerCase().normalize('NFD')
    .replace(/[̀-ͯ]/g,'');
  const GRAVE=/(fraude|recuperacao judicial|falencia|intervencao|liquidacao extrajudicial|pedido de recuperacao)/;
  function metrics(rec,price){
    if(!rec)return null;
    const m={};
    if(fin(rec.lucro12m)&&fin(rec.pl)&&rec.pl>0)m.roe=rec.lucro12m/rec.pl*100;
    if(fin(rec.lucro12m)&&fin(rec.receita12m)&&rec.receita12m>0)
      m.margem=rec.lucro12m/rec.receita12m*100;
    if(fin(rec.dividaLiquida)&&fin(rec.pl)&&rec.pl>0)
      m.divPl=rec.dividaLiquida/rec.pl;
    if(fin(rec.lucroYtd)&&fin(rec.lucroYtdAnterior)&&rec.lucroYtdAnterior>0)
      m.lucroVar=(rec.lucroYtd/rec.lucroYtdAnterior-1)*100;
    if(fin(price)&&price>0&&fin(rec.acoes)&&rec.acoes>0){
      const mcap=price*rec.acoes;
      if(fin(rec.lucro12m)&&rec.lucro12m>0)m.plRatio=mcap/rec.lucro12m;
      if(fin(rec.pl)&&rec.pl>0)m.pvp=mcap/rec.pl;
      if(fin(rec.lucro12m)&&rec.lucro12m>0&&fin(rec.pl)&&rec.pl>0){
        const lpa=rec.lucro12m/rec.acoes,vpa=rec.pl/rec.acoes;
        m.graham=Math.sqrt(22.5*lpa*vpa); /* estimativa clássica, não preço-alvo */
      }
    }
    return m;
  }
  /* Próxima janela de balanço estimada pela regra da CVM: ITR até
     45 dias após o fim do trimestre; DFP até 3 meses após o ano.
     É janela estimada, não data confirmada pela empresa. */
  function nextEarningsWindow(balancoRef,now){
    if(!balancoRef)return null;
    const [y,mo]=balancoRef.split('-').map(Number);
    if(!y||!mo)return null;
    const quarters=[[3,31],[6,30],[9,30],[12,31]];
    let idx=quarters.findIndex(q=>q[0]===mo);
    if(idx<0)idx=3;
    let ny=y,nidx=idx+1;
    if(nidx>3){nidx=0;ny=y+1;}
    const [qm,qd]=quarters[nidx];
    const end=new Date(Date.UTC(ny,qm-1,qd));
    const deadline=new Date(end.getTime()+(qm===12?90:45)*864e5);
    const t=now||Date.now();
    return{quarterEnd:end.toISOString().slice(0,10),
      deadline:deadline.toISOString().slice(0,10),
      daysToDeadline:Math.round((deadline.getTime()-t)/864e5),
      annual:qm===12};
  }
  function semaforo(rec,price,headlines,now){
    const t=now||Date.now();
    const alerts=[];
    const grave=(headlines||[]).find(h=>h&&GRAVE.test(norm(h.title))&&
      (!h.at||t-h.at<14*864e5));
    if(grave)alerts.push({level:'vermelho',kind:'grave',
      text:'Manchete grave recente: “'+grave.title+'”. Não compre até '+
        'entender isso — pode não estar precificado.'});
    if(!rec){
      if(!alerts.length)alerts.push({level:'cinza',kind:'sem-dados',
        text:'Sem fundamentos na CVM para este papel (BDR/ETF/FII ou '+
          'fora do snapshot). Semáforo não avaliado — nada inventado.'});
      return{level:grave?'vermelho':'cinza',alerts,metrics:null,window:null};
    }
    const m=metrics(rec,price);
    const win=nextEarningsWindow(rec.balancoRef,t);
    if(win&&win.daysToDeadline<=7&&win.daysToDeadline>=-30)
      alerts.push({level:'amarelo',kind:'evento',
        text:'Janela de balanço '+(win.annual?'anual (DFP)':'trimestral (ITR)')+
          ' estimada até '+win.deadline.split('-').reverse().join('/')+
          ' (regra CVM, sem data confirmada). Gap possível: reduza o '+
          'tamanho ou espere a divulgação.'});
    if(fin(rec.lucro12m)&&rec.lucro12m<0)
      alerts.push({level:'amarelo',kind:'qualidade',
        text:'Prejuízo nos últimos 12 meses. O gráfico pode estar contra '+
          'o fundamento — trade curto carrega esse risco.'});
    else if(fin(m.lucroVar)&&m.lucroVar<-30)
      alerts.push({level:'amarelo',kind:'qualidade',
        text:'Lucro acumulado caiu '+Math.abs(m.lucroVar).toFixed(0)+
          '% vs. mesmo período do ano anterior. Qualidade enfraquecendo.'});
    if(fin(m.roe)&&m.roe>=0&&m.roe<5&&fin(rec.lucro12m)&&rec.lucro12m>0)
      alerts.push({level:'amarelo',kind:'qualidade',
        text:'ROE de '+m.roe.toFixed(1).replace('.',',')+
          '% — rentabilidade baixa para o capital dos sócios.'});
    if(fin(m.divPl)&&m.divPl>1.5)
      alerts.push({level:'amarelo',kind:'qualidade',
        text:'Dívida líquida de '+m.divPl.toFixed(1).replace('.',',')+
          '× o patrimônio — endividamento alto.'});
    if(fin(m.plRatio)&&m.plRatio>25)
      alerts.push({level:'amarelo',kind:'preco',
        text:'P/L de '+m.plRatio.toFixed(0)+' — preço esticado vs. lucro. '+
          'Alvo de 2R pode ficar em zona cara: considere alvo/tamanho menores.'});
    else if(fin(m.graham)&&fin(price)&&price>m.graham*1.5)
      alerts.push({level:'amarelo',kind:'preco',
        text:'Preço bem acima do valor justo estimado por Graham (R$ '+
          m.graham.toFixed(2).replace('.',',')+') — estimativa grosseira, '+
          'mas indica esticamento.'});
    const level=alerts.some(a=>a.level==='vermelho')?'vermelho':
      alerts.length?'amarelo':'verde';
    if(level==='verde')alerts.push({level:'verde',kind:'ok',
      text:'Sem evento próximo na janela estimada, lucro e dívida sem '+
        'alerta nas regras do semáforo. Vale o plano do gráfico.'});
    return{level,alerts,metrics:m,window:win};
  }
  function parseRss(xml){
    const items=[];
    const re=/<item>([\s\S]*?)<\/item>/g;let mm;
    const pick=(s,tag)=>{const r=new RegExp('<'+tag+'>([\\s\\S]*?)</'+tag+'>')
      .exec(s);return r?r[1].replace(/<!\[CDATA\[|\]\]>/g,'').trim():'';};
    const decode=s=>s.replace(/&amp;/g,'&').replace(/&lt;/g,'<')
      .replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'");
    while((mm=re.exec(String(xml||'')))&&items.length<8){
      const title=decode(pick(mm[1],'title'));
      const link=decode(pick(mm[1],'link'));
      const pub=pick(mm[1],'pubDate');
      const at=pub?Date.parse(pub):null;
      if(title)items.push({title,link,at:isFinite(at)?at:null});
    }
    return items;
  }
  return{metrics,semaforo,nextEarningsWindow,parseRss,_norm:norm};
})();
/*FUND-CORE-END*/

/* ---------- cliente: snapshot + notícias sob demanda ---------- */
const fundState={snapshot:null,snapshotAt:0,news:{},pending:{}};
function fundFmtMoney(v){
  if(v==null||!isFinite(v))return'—';
  const abs=Math.abs(v),sign=v<0?'−':'';
  if(abs>=1e9)return sign+'R$ '+(abs/1e9).toLocaleString('pt-BR',
    {maximumFractionDigits:1})+' bi';
  if(abs>=1e6)return sign+'R$ '+(abs/1e6).toLocaleString('pt-BR',
    {maximumFractionDigits:0})+' mi';
  return sign+'R$ '+Math.round(abs).toLocaleString('pt-BR');
}
async function fundLoadSnapshot(){
  if(fundState.snapshot)return fundState.snapshot;
  try{
    const cached=JSON.parse(localStorage.getItem('flowia:fund:snapshot')||'null');
    if(cached&&cached.at&&Date.now()-cached.at<24*3600e3&&cached.data){
      fundState.snapshot=cached.data;return cached.data;}
  }catch(e){}
  const r=await fetch('data-fundamentos/fundamentos.json');
  if(!r.ok)throw new Error('snapshot '+r.status);
  const data=await r.json();
  fundState.snapshot=data;
  try{safeSet('flowia:fund:snapshot',{at:Date.now(),data},
    'o snapshot de fundamentos');}catch(e){}
  return data;
}
async function fundLoadNews(ticker,empresa){
  const key=ticker;
  const hit=fundState.news[key];
  if(hit&&Date.now()-hit.at<6*3600e3)return hit.items;
  try{
    const cached=JSON.parse(localStorage.getItem('flowia:fund:news:'+key)||'null');
    if(cached&&Date.now()-cached.at<6*3600e3){
      fundState.news[key]=cached;return cached.items;}
  }catch(e){}
  const nome=(empresa||'').split(' ').slice(0,2).join(' ');
  const q=encodeURIComponent((nome?nome+' ':'')+ticker);
  const rss='https://news.google.com/rss/search?q='+q+
    '&hl=pt-BR&gl=BR&ceid=BR:pt-419';
  const routes=[];
  if(typeof LIVE_WORKER_URL!=='undefined'&&LIVE_WORKER_URL)
    routes.push(LIVE_WORKER_URL+'/?url='+encodeURIComponent(rss));
  routes.push('https://corsproxy.link/?'+encodeURIComponent(rss));
  let lastErr=null;
  for(const url of routes){
    try{
      const ctl=new AbortController();
      const timer=setTimeout(()=>ctl.abort(),9000);
      const r=await fetch(url,{signal:ctl.signal});
      clearTimeout(timer);
      if(!r.ok)throw new Error('HTTP '+r.status);
      const items=FundCore.parseRss(await r.text());
      if(!items.length)throw new Error('RSS vazio');
      const entry={at:Date.now(),items};
      fundState.news[key]=entry;
      try{safeSet('flowia:fund:news:'+key,entry,'as notícias do Warren');}catch(e){}
      return items;
    }catch(e){lastErr=e;}
  }
  throw lastErr||new Error('sem rota de notícias');
}
async function fundLoad(ticker,price){
  let snapshot=null,rec=null,news=[],newsError='';
  try{snapshot=await fundLoadSnapshot();
    rec=(snapshot.tickers||{})[ticker]||null;}catch(e){}
  try{news=await fundLoadNews(ticker,rec&&rec.empresa);}
  catch(e){newsError='Notícias indisponíveis agora (fonte não respondeu).';}
  const sem=FundCore.semaforo(rec,price,news);
  return{ticker,rec,news,newsError,sem,
    generatedAt:snapshot&&snapshot.generatedAt,
    coverage:snapshot&&snapshot.coverage};
}
function fundLines(d){
  const dot={verde:'🟢',amarelo:'🟡',vermelho:'🔴',cinza:'⚪'}[d.sem.level];
  const lines=[dot+' Semáforo fundamentos/eventos: '+d.sem.level.toUpperCase()];
  d.sem.alerts.forEach(a=>lines.push(a.text));
  const rec=d.rec,m=d.sem.metrics;
  if(rec){
    const parts=[];
    if(rec.lucro12m!=null)parts.push('Lucro 12m '+fundFmtMoney(rec.lucro12m));
    if(m&&m.lucroVar!=null)parts.push('lucro acumulado '+
      (m.lucroVar>=0?'+':'')+m.lucroVar.toFixed(0)+'% vs. ano anterior');
    if(m&&m.roe!=null)parts.push('ROE '+m.roe.toFixed(1).replace('.',',')+'%');
    if(m&&m.margem!=null)parts.push('margem líquida '+
      m.margem.toFixed(1).replace('.',',')+'%');
    if(m&&m.divPl!=null)parts.push('dívida líq./PL '+
      m.divPl.toFixed(2).replace('.',',')+'×');
    if(m&&m.plRatio!=null)parts.push('P/L '+m.plRatio.toFixed(1).replace('.',','));
    if(m&&m.pvp!=null)parts.push('P/VP '+m.pvp.toFixed(2).replace('.',','));
    if(parts.length)lines.push(parts.join(' · ')+'.');
    lines.push('Balanço de referência: '+
      String(rec.balancoRef||'').split('-').reverse().join('/')+
      ' · fonte CVM dados abertos (snapshot '+
      String(d.generatedAt||'').slice(0,10).split('-').reverse().join('/')+
      ', cobertura '+d.coverage+' papéis líquidos).');
    if(d.sem.window)lines.push('Próxima janela de balanço estimada até '+
      d.sem.window.deadline.split('-').reverse().join('/')+
      ' (regra CVM; data da empresa não confirmada).');
  }
  if(d.news&&d.news.length){
    lines.push('Manchetes recentes (Google Notícias):');
    d.news.slice(0,3).forEach(h=>lines.push('• '+h.title+
      (h.at?' ('+new Date(h.at).toLocaleDateString('pt-BR')+')':'')));
  }else if(d.newsError)lines.push(d.newsError);
  lines.push('Semáforo é contexto para tamanho/timing, não recomendação '+
    'nem preço-alvo de analista.');
  return lines;
}
function fundBlockHtml(d){
  const dot={verde:'🟢',amarelo:'🟡',vermelho:'🔴',cinza:'⚪'}[d.sem.level];
  const rec=d.rec,m=d.sem.metrics;
  const chips=[];
  if(rec&&rec.lucro12m!=null)chips.push('Lucro 12m <b>'+fundFmtMoney(rec.lucro12m)+'</b>');
  if(m&&m.roe!=null)chips.push('ROE <b>'+m.roe.toFixed(1).replace('.',',')+'%</b>');
  if(m&&m.divPl!=null)chips.push('Dív. líq./PL <b>'+m.divPl.toFixed(2).replace('.',',')+'×</b>');
  if(m&&m.plRatio!=null)chips.push('P/L <b>'+m.plRatio.toFixed(1).replace('.',',')+'</b>');
  if(m&&m.pvp!=null)chips.push('P/VP <b>'+m.pvp.toFixed(2).replace('.',',')+'</b>');
  const news=(d.news||[]).slice(0,3).map(h=>
    '<li>'+(h.link?'<a href="'+escHtml(h.link)+'" target="_blank" '+
      'rel="noopener noreferrer">'+escHtml(h.title)+'</a>':escHtml(h.title))+
    (h.at?' <span>'+new Date(h.at).toLocaleDateString('pt-BR')+'</span>':'')+
    '</li>').join('');
  return '<div class="warren-fund '+d.sem.level+'">'+
    '<div class="warren-fund-head">'+dot+' Fundamentos e eventos · '+
    '<b>'+d.sem.level+'</b></div>'+
    d.sem.alerts.map(a=>'<p>'+escHtml(a.text)+'</p>').join('')+
    (chips.length?'<div class="warren-fund-chips">'+
      chips.map(c=>'<span>'+c+'</span>').join('')+'</div>':'')+
    (news?'<ul class="warren-fund-news">'+news+'</ul>':
      (d.newsError?'<p class="warren-fund-src">'+escHtml(d.newsError)+'</p>':''))+
    '<p class="warren-fund-src">'+(rec?
      'CVM dados abertos · balanço '+
      String(rec.balancoRef||'').split('-').reverse().join('/')+
      ' · manchetes Google Notícias':
      'Sem fundamentos CVM neste papel · manchetes Google Notícias')+
    '</p></div>';
}
function fundMountWarren(panel){
  const box=panel&&panel.querySelector('#warrenFund');
  if(!box)return;
  const ticker=state.ticker;
  const price=state.bars.length?state.bars[state.bars.length-1].c:null;
  box.innerHTML='<div class="warren-fund cinza"><p>Carregando '+
    'fundamentos (CVM) e manchetes…</p></div>';
  fundLoad(ticker,price).then(d=>{
    if(state.ticker!==ticker)return;
    const el=document.getElementById('warrenFund');
    if(el)el.innerHTML=fundBlockHtml(d);
  }).catch(()=>{
    const el=document.getElementById('warrenFund');
    if(el)el.innerHTML='<div class="warren-fund cinza"><p>Fundamentos '+
      'indisponíveis agora — nada inventado. O gráfico segue normal.</p></div>';
  });
}
