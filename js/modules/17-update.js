/* ---------- Atualização do app / anti-cache-preso (v26) ---------- */
/*UPDATE-CORE-START*/
/* Núcleo puro (testável sem DOM): comparação de versões "vNN" e
   trava anti-loop de reload (um reload por versão por sessão). */
const UpdateCore=(()=>{
  const num=v=>{const m=String(v||'').match(/v?(\d+)/i);return m?+m[1]:0;};
  const isNewer=(remote,local)=>num(remote)>num(local);
  const reloadKey=v=>'flowia:sw-reloaded:'+v;
  function shouldReload(storage,version,hadController,updateApplied){
    if(!hadController&&!updateApplied)return false; /* 1ª instalação */
    try{
      if(storage.getItem(reloadKey(version)))return false;
      storage.setItem(reloadKey(version),'1');
    }catch(e){/* sem storage: reload único via flag em memória */}
    return true;
  }
  return{num,isNewer,reloadKey,shouldReload};
})();
/*UPDATE-CORE-END*/

const APP_VERSION='v37';
window.__flowAppVersion=APP_VERSION;
let __swReg=null,__updateApplied=false,__bannerShownFor='';
function showUpdateBanner(newVersion){
  if(__bannerShownFor===newVersion)return;
  __bannerShownFor=newVersion;
  let b=document.getElementById('updateBanner');
  if(!b){
    b=document.createElement('div');b.id='updateBanner';
    b.setAttribute('role','alert');
    b.innerHTML='<span>🔄 Nova versão disponível'+
      (newVersion?' ('+newVersion+')':'')+' — você está na '+APP_VERSION+'.</span>'+
      '<button id="updateNowBtn" type="button">Atualizar</button>'+
      '<button id="updateLaterBtn" type="button" aria-label="Depois">✕</button>';
    document.body.appendChild(b);
    b.querySelector('#updateLaterBtn').onclick=()=>{b.hidden=true;};
    b.querySelector('#updateNowBtn').onclick=()=>applyAppUpdate();
  }
  b.hidden=false;
}
async function applyAppUpdate(){
  __updateApplied=true;
  try{
    const reg=__swReg||await navigator.serviceWorker.getRegistration();
    if(reg){
      await reg.update().catch(()=>{});
      /* espera o SW novo instalar (waiting) antes de decidir:
         recarregar cedo demais mantém o SW velho no controle */
      for(let i=0;i<50&&!reg.waiting;i++){
        if(!reg.installing)break;
        await new Promise(r=>setTimeout(r,200));
      }
      if(reg.waiting){reg.waiting.postMessage({type:'SKIP_WAITING'});
        /* controllerchange recarrega; rede de segurança se não vier */
        setTimeout(()=>location.reload(),4000);return;}}
  }catch(e){}
  forceAppUpdate();
}
/* Forçar atualização: apaga SÓ o Cache Storage e desregistra o SW
   (o próximo carregamento registra o SW publicado do zero).
   localStorage — desenhos, posições, layouts, tema — fica. */
async function forceAppUpdate(){
  __updateApplied=true;
  try{
    if('caches' in window){
      const keys=await caches.keys();
      await Promise.all(keys.map(k=>caches.delete(k)));
    }
    const reg=__swReg||(navigator.serviceWorker&&
      await navigator.serviceWorker.getRegistration());
    if(reg)await reg.unregister().catch(()=>{});
  }catch(e){}
  setTimeout(()=>location.reload(),350);
}
window.flowForceUpdate=forceAppUpdate;
window.flowApplyUpdate=applyAppUpdate;
async function checkAppUpdate(manual){
  let found=false;
  try{
    const r=await fetch('version.json?t='+Date.now(),{cache:'no-store'});
    if(r.ok){const j=await r.json();
      if(j&&UpdateCore.isNewer(j.version,APP_VERSION)){
        found=true;showUpdateBanner(j.version);}}
  }catch(e){/* offline: sem banner, sem erro na tela */}
  try{if(__swReg)await __swReg.update();}catch(e){}
  if(manual&&!found&&typeof showToast==='function')
    showToast('Você já está na versão mais recente ('+APP_VERSION+').');
  return found;
}
window.flowCheckUpdate=checkAppUpdate;

(function initAppUpdate(){
  const verEl=document.getElementById('appVersion');
  if(verEl)verEl.textContent=APP_VERSION;
  if(!('serviceWorker' in navigator))return;
  const hadController=!!navigator.serviceWorker.controller;
  let reloaded=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(reloaded)return;
    if(!UpdateCore.shouldReload(sessionStorage,APP_VERSION,
        hadController,__updateApplied))return;
    reloaded=true;location.reload();
  });
  navigator.serviceWorker.addEventListener('message',e=>{
    if(e.data&&e.data.type==='SW_ACTIVATED'&&
       UpdateCore.isNewer(e.data.version,APP_VERSION))
      showUpdateBanner(e.data.version);
  });
  /* updateViaCache:'none' — o navegador nunca usa o cache HTTP
     (GitHub Pages manda max-age=600) para decidir se há SW novo */
  navigator.serviceWorker.register('sw.js',{updateViaCache:'none'})
    .then(reg=>{
      __swReg=reg;
      if(reg.waiting&&navigator.serviceWorker.controller)
        showUpdateBanner('');
      reg.addEventListener('updatefound',()=>{
        const nw=reg.installing;if(!nw)return;
        nw.addEventListener('statechange',()=>{
          if(nw.state==='installed'&&navigator.serviceWorker.controller)
            showUpdateBanner('');
        });
      });
      checkAppUpdate(false);
      setInterval(()=>{if(!document.hidden)checkAppUpdate(false);},
        5*60*1000);
      document.addEventListener('visibilitychange',()=>{
        if(!document.hidden)checkAppUpdate(false);});
      addEventListener('online',()=>checkAppUpdate(false));
    }).catch(()=>{});
})();
