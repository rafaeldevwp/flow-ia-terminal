/* FlowGraph v46 — alarme de paper novo (pedido do usuário 28/12/2026).
   Detecta sinal pendente novo (fecho) e posição aberta nova (abertura)
   nos 259 da exploração, com destaque para os 20 oficiais. Compara com
   o estado salvo no aparelho: mesmo evento nunca alarma duas vezes e o
   primeiro carregamento só registra a base, sem alarme em massa.
   Alarme = som WebAudio + vibração + banner + Notification (se o
   usuário conceder). Limites honestos: som só após o usuário tocar na
   página (autoplay do navegador) e, com o app fechado, PWA sem servidor
   de push não acorda — o alarme vale com o app aberto. Regra congelada
   do paper (hash b625b696) intacta; nenhuma ordem real. */
'use strict';

const FGPaperAlarmeCore = (() => {
  function eventsFromResults(results, official) {
    const off = new Set(official || []);
    const out = [];
    (results || []).forEach(r => {
      if (!r || r.error || !r.ticker) return;
      if (r.pending) out.push({
        id: 'pendente:' + r.ticker + ':' + r.pending.signalDate,
        kind: 'pendente', ticker: r.ticker,
        official: off.has(r.ticker),
        signalDate: r.pending.signalDate,
        signalClose: r.pending.signalClose, atr: r.pending.atr });
      if (r.open) out.push({
        id: 'aberta:' + r.ticker + ':' + r.open.signalDate + ':' +
          r.open.entryDate,
        kind: 'aberta', ticker: r.ticker,
        official: off.has(r.ticker),
        signalDate: r.open.signalDate, entryDate: r.open.entryDate,
        entry: r.open.entry, stop: r.open.stop, target: r.open.target });
    });
    /* oficial primeiro, depois alfabético: destaque sem poluir */
    return out.sort((a, b) =>
      (b.official - a.official) || a.ticker.localeCompare(b.ticker));
  }
  /* seen=null/undefined = sem base: tudo vira base, nada alarma */
  function diffNew(events, seen) {
    if (!seen) return { fresh: [], baseline: true };
    const s = new Set(seen);
    return { fresh: events.filter(e => !s.has(e.id)), baseline: false };
  }
  return { eventsFromResults, diffNew };
})();
globalThis.FGPaperAlarmeCore = FGPaperAlarmeCore;

if (typeof document !== 'undefined') {
  const LS = 'flowgraph:paper-alarme:';
  const CHECK_MS = 20 * 60 * 1000; /* não martelar a fonte */
  const $ = id => document.getElementById(id);
  const fmt = (v, d = 2) => v == null || !isFinite(v) ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: d,
      maximumFractionDigits: d });
  const esc = s => String(s).replace(/[&<>"]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  let audioCtx = null, alarmTimers = [], alarmNodes = [], banner = null;
  let lastCheck = null, statusEl = null;

  const enabled = () => {
    try { return localStorage.getItem(LS + 'enabled') !== '0'; }
    catch (e) { return true; }
  };
  function loadSeen() {
    try {
      const s = JSON.parse(localStorage.getItem(LS + 'seen') || 'null');
      if (s && Array.isArray(s.ids)) return s.ids;
    } catch (e) {}
    return null;
  }
  function saveSeen(ids) {
    try {
      localStorage.setItem(LS + 'seen', JSON.stringify({
        ids: ids.slice(-500), updatedAt: Date.now() }));
    } catch (e) {}
  }
  function setStatus(msg) { if (statusEl) statusEl.textContent = msg; }

  /* ---------- som (WebAudio, sem arquivo) + vibração ---------- */
  function ensureAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch (e) { return null; }
  }
  function beep(at, freq, dur) {
    const ctx = audioCtx; if (!ctx) return;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = 'sine'; osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.5, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(at); osc.stop(at + dur + 0.05);
    alarmNodes.push(osc);
  }
  function playAlarm() {
    stopSound();
    const ctx = ensureAudio();
    let sounded = false;
    if (ctx && ctx.state === 'running') {
      sounded = true;
      const cycle = () => {
        if (!audioCtx || audioCtx.state !== 'running') return;
        const t = audioCtx.currentTime + 0.05;
        beep(t, 880, 0.28); beep(t + 0.35, 880, 0.28);
        beep(t + 0.7, 1174, 0.45);
      };
      cycle();
      const iv = setInterval(cycle, 1600);
      alarmTimers.push(iv);
      alarmTimers.push(setTimeout(stopSound, 20000)); /* teto 20s */
    }
    try {
      if (navigator.vibrate)
        navigator.vibrate([300, 120, 300, 120, 600]);
    } catch (e) {}
    return sounded;
  }
  function stopSound() {
    alarmTimers.forEach(t => { clearInterval(t); clearTimeout(t); });
    alarmTimers = [];
    alarmNodes.forEach(n => { try { n.stop(); } catch (e) {} });
    alarmNodes = [];
    try { if (navigator.vibrate) navigator.vibrate(0); } catch (e) {}
  }

  /* ---------- banner + notificação ---------- */
  function eventLine(e) {
    const tag = e.official ? ' · OFICIAL (20)' : ' · exploração';
    if (e.kind === 'pendente')
      return '🔔 <b>' + esc(e.ticker) + '</b> sinal pendente' + tag +
        ' — entra na próxima abertura (fecho do sinal ' +
        fmt(e.signalClose) + ', stop planejado abertura − 1,5×ATR)';
    return '🔔 <b>' + esc(e.ticker) + '</b> posição aberta' + tag +
      ' — entrada ' + fmt(e.entry) + ' · stop ' + fmt(e.stop) +
      ' · alvo ' + fmt(e.target);
  }
  function openChart(ticker) {
    stopSound(); dismissBanner();
    try {
      if (globalThis.PaperMacdCore && PaperMacdCore.close)
        PaperMacdCore.close();
    } catch (e) {}
    if (typeof selectTicker === 'function') selectTicker(ticker);
    else location.search = '?ticker=' + encodeURIComponent(ticker);
  }
  function dismissBanner() {
    if (banner) { banner.remove(); banner = null; }
  }
  function showBanner(events, sounded) {
    dismissBanner();
    banner = document.createElement('div');
    banner.id = 'fgPaperAlarme';
    banner.setAttribute('role', 'alertdialog');
    banner.setAttribute('aria-label', 'Alarme de paper novo');
    const shown = events.slice(0, 5);
    banner.innerHTML =
      '<div class="fga-title">🚨 Paper novo (' + events.length + ')</div>' +
      shown.map(e =>
        '<button type="button" class="fga-row" data-ticker="' +
        esc(e.ticker) + '">' + eventLine(e) + '</button>').join('') +
      (events.length > shown.length
        ? '<div class="fga-more">+' + (events.length - shown.length) +
          ' outro(s) — veja no módulo Paper</div>' : '') +
      (!sounded
        ? '<div class="fga-more">Som bloqueado pelo navegador até você ' +
          'tocar na página — toque em Testar alarme no Paper uma vez.</div>'
        : '') +
      '<div class="fga-btns">' +
      '<button type="button" class="fga-btn primary" data-act="open">' +
      'Abrir gráfico</button>' +
      '<button type="button" class="fga-btn" data-act="mute">Silenciar</button>' +
      '<button type="button" class="fga-btn" data-act="dismiss">Dispensar</button>' +
      '</div>';
    document.body.appendChild(banner);
    banner.querySelectorAll('.fga-row').forEach(b =>
      b.onclick = () => openChart(b.dataset.ticker));
    banner.querySelector('[data-act="open"]').onclick =
      () => openChart(events[0].ticker);
    banner.querySelector('[data-act="mute"]').onclick = stopSound;
    banner.querySelector('[data-act="dismiss"]').onclick = () => {
      stopSound(); dismissBanner();
    };
  }
  function notify(events) {
    try {
      if (!('Notification' in window) ||
          Notification.permission !== 'granted') return;
      const e = events[0];
      const n = new Notification(
        '🚨 Paper novo: ' + e.ticker +
        (events.length > 1 ? ' +' + (events.length - 1) : ''),
        { body: (e.kind === 'pendente'
            ? 'Sinal pendente — entra na próxima abertura'
            : 'Posição aberta — entrada ' + fmt(e.entry) + ', stop ' +
              fmt(e.stop) + ', alvo ' + fmt(e.target)) +
            (e.official ? ' · oficial (20)' : ' · exploração'),
          tag: e.id });
      n.onclick = () => { window.focus(); openChart(e.ticker); n.close(); };
    } catch (err) {}
  }
  function fireAlarm(events) {
    const sounded = playAlarm();
    showBanner(events, sounded);
    notify(events);
  }

  /* ---------- detecção ---------- */
  function onResults(results) {
    lastCheck = new Date();
    const official = globalThis.PaperMacdCore
      ? PaperMacdCore.RULE.universe : [];
    const events = FGPaperAlarmeCore.eventsFromResults(results, official);
    const seen = loadSeen();
    const { fresh, baseline } = FGPaperAlarmeCore.diffNew(events, seen);
    /* marca tudo como visto mesmo desligado: religar não dispara velho */
    saveSeen([...(seen || []), ...events.map(e => e.id)]
      .filter((v, i, a) => a.indexOf(v) === i));
    if (baseline) {
      setStatus('Alarme ' + (enabled() ? 'ligado' : 'desligado') +
        ' · base registrada (' + events.length +
        ' evento(s) atuais, sem alarme) · só evento novo alarma.');
      return;
    }
    if (fresh.length && enabled()) fireAlarm(fresh);
    setStatus('Alarme ' + (enabled() ? 'ligado' : 'desligado') +
      ' · última checagem ' + lastCheck.toLocaleTimeString('pt-BR') +
      ' · ' + events.length + ' evento(s) atuais' +
      (fresh.length ? ' · ' + fresh.length + ' novo(s)' : '') + '.');
  }
  globalThis.FGPaperAlarme = { onResults, fireAlarm,
    _test: () => fireAlarm([{ id: 'teste', kind: 'aberta',
      ticker: 'TESTE', official: true, entry: 10, stop: 9,
      target: 12 }]) };

  /* checagem periódica com o app aberto, reaproveitando o refresh
     do Paper (259 papéis em lotes); não martela a fonte */
  function periodicCheck() {
    if (!enabled() || document.hidden) return;
    if (globalThis.PaperMacdCore && PaperMacdCore.refresh)
      PaperMacdCore.refresh();
  }

  /* ---------- controles no módulo Paper ---------- */
  function buildControls() {
    const main = document.querySelector('#pmView .pm-main');
    if (!main || $('pmAlarmeCard')) return false;
    const card = document.createElement('section');
    card.className = 'pm-card'; card.id = 'pmAlarmeCard';
    card.innerHTML =
      '<h2>🚨 Alarme de paper novo</h2>' +
      '<div class="fga-ctl">' +
      '<label class="fga-switch"><input type="checkbox" id="pmAlarmeOn"' +
      (enabled() ? ' checked' : '') + '> Alarme ligado</label>' +
      '<button type="button" id="pmAlarmeTest" class="pm-btn small">' +
      'Testar alarme</button>' +
      '<button type="button" id="pmAlarmeNotif" class="pm-btn small">' +
      'Permitir notificações</button></div>' +
      '<p id="pmAlarmeStatus" class="pm-mut" role="status"></p>' +
      '<p class="pm-mut">Toca som, vibra e mostra aviso quando entrar ' +
      'sinal pendente ou posição aberta nova nos 259 (oficial em ' +
      'destaque), checando a cada 20 min com o app aberto. ' +
      'O som só toca depois que você tocar na página uma vez ' +
      '(limite do navegador). <b>Com o app fechado não há alarme</b> ' +
      '— sem servidor de push, o PWA não acorda sozinho.</p>';
    const alert = $('pmAlert');
    if (alert && alert.parentNode === main)
      main.insertBefore(card, alert.nextSibling);
    else main.insertBefore(card, main.firstChild);
    statusEl = $('pmAlarmeStatus');
    setStatus('Alarme ' + (enabled() ? 'ligado' : 'desligado') +
      (loadSeen() ? ' · base já registrada neste aparelho.'
        : ' · a base é registrada na primeira checagem, sem alarme.'));
    $('pmAlarmeOn').addEventListener('change', e => {
      try {
        localStorage.setItem(LS + 'enabled', e.target.checked ? '1' : '0');
      } catch (err) {}
      if (e.target.checked) { ensureAudio(); periodicCheck(); }
      else stopSound();
      setStatus('Alarme ' + (e.target.checked ? 'ligado' : 'desligado') +
        (lastCheck ? ' · última checagem ' +
          lastCheck.toLocaleTimeString('pt-BR') + '.' : '.'));
    });
    $('pmAlarmeTest').onclick = () => {
      ensureAudio();
      fireAlarm([{ id: 'teste', kind: 'aberta', ticker: 'TESTE',
        official: true, entry: 10, stop: 9, target: 12 }]);
    };
    $('pmAlarmeNotif').onclick = async () => {
      if (!('Notification' in window)) {
        setStatus('Este navegador não suporta notificações — ' +
          'som, vibração e banner seguem valendo com o app aberto.');
        return;
      }
      try {
        const p = await Notification.requestPermission();
        setStatus(p === 'granted'
          ? 'Notificações permitidas — paper novo também avisa por ' +
            'notificação com o app aberto.'
          : 'Notificação não permitida (' + p + ') — sem problema: ' +
            'som, vibração e banner seguem valendo com o app aberto.');
      } catch (e) {
        setStatus('Não deu para pedir notificação agora — som, ' +
          'vibração e banner seguem valendo com o app aberto.');
      }
    };
    return true;
  }

  function init() {
    if (!buildControls()) {
      /* módulo Paper monta no DOMContentLoaded; tenta de novo */
      let tries = 0;
      const iv = setInterval(() => {
        if (buildControls() || ++tries > 20) clearInterval(iv);
      }, 300);
    }
    /* qualquer toque destrava o som para o próximo alarme */
    document.addEventListener('pointerdown', () => ensureAudio(),
      { passive: true });
    setInterval(periodicCheck, CHECK_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && enabled() &&
          (!lastCheck || Date.now() - lastCheck > CHECK_MS))
        periodicCheck();
    });
    /* primeira checagem ao abrir o app (se ligado): evento que entrou
       com o app fechado alarma aqui, contra a base salva */
    setTimeout(periodicCheck, 6000);
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', init);
  else init();
}
