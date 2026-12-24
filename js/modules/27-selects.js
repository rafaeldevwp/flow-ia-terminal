/* v36 — seletor formatado: nenhum <select> abre o popup nativo cru.
   O select nativo fica escondido como fonte de verdade (valor, eventos
   change/input, leitura por id/data-* seguem iguais); por cima vai um
   botão + lista no tema, com grupos, teclado e toque >=44px.
   Vale para selects atuais e futuros (MutationObserver). */
(function (global) {
  'use strict';
  if (typeof document === 'undefined') return;
  var openState = null; /* {wrap, btn, list, sel, items, active} */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function optionsOf(sel) {
    var out = [];
    Array.prototype.forEach.call(sel.children, function (ch) {
      if (ch.tagName === 'OPTGROUP') {
        out.push({ group: ch.label || '' });
        Array.prototype.forEach.call(ch.children, function (o) {
          out.push({ opt: o });
        });
      } else if (ch.tagName === 'OPTION') out.push({ opt: ch });
    });
    return out;
  }
  function labelOf(opt) {
    return {
      main: (opt.dataset && opt.dataset.main) || opt.textContent.trim(),
      sub: (opt.dataset && opt.dataset.sub) || ''
    };
  }
  function syncButton(sel, btn) {
    var opt = sel.options[sel.selectedIndex];
    var val = btn.querySelector('.fg-dd-val');
    if (!opt) { val.textContent = '—'; return; }
    var l = labelOf(opt);
    val.innerHTML = esc(l.main) +
      (l.sub ? '<span class="fg-dd-sub">' + esc(l.sub) + '</span>' : '');
    btn.disabled = !!sel.disabled;
    btn.title = l.main + (l.sub ? ' · ' + l.sub : '');
  }
  function closeList(refocus) {
    if (!openState) return;
    var st = openState; openState = null;
    st.list.remove();
    st.wrap.classList.remove('open');
    st.btn.setAttribute('aria-expanded', 'false');
    if (refocus) st.btn.focus();
  }
  function positionList(st) {
    var r = st.btn.getBoundingClientRect();
    var vw = global.innerWidth, vh = global.innerHeight;
    var w = Math.min(Math.max(r.width, 240), vw - 16, 440);
    st.list.style.width = w + 'px';
    st.list.style.left = Math.max(8, Math.min(r.left, vw - w - 8)) + 'px';
    var maxH = Math.min(Math.round(vh * 0.62), 420);
    st.list.style.maxHeight = maxH + 'px';
    var below = vh - r.bottom - 8, above = r.top - 8;
    if (below >= Math.min(maxH, 220) || below >= above) {
      st.list.style.top = (r.bottom + 4) + 'px';
      st.list.style.maxHeight = Math.min(maxH, Math.max(120, below)) + 'px';
    } else {
      var h = Math.min(maxH, Math.max(120, above));
      st.list.style.maxHeight = h + 'px';
      st.list.style.top = Math.max(8, r.top - 4 - Math.min(h, st.list.scrollHeight)) + 'px';
    }
  }
  function setActive(st, idx, scroll) {
    st.items.forEach(function (it, i) {
      it.el.classList.toggle('fg-dd-active', i === idx);
    });
    st.active = idx;
    if (scroll && st.items[idx])
      st.items[idx].el.scrollIntoView({ block: 'nearest' });
  }
  function choose(st, item) {
    if (!item || item.opt.disabled) return;
    var sel = st.sel;
    if (sel.value !== item.opt.value) {
      sel.value = item.opt.value;
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    syncButton(sel, st.btn);
    closeList(true);
  }
  function openList(sel, wrap, btn) {
    if (openState && openState.sel === sel) { closeList(true); return; }
    closeList(false);
    var list = document.createElement('div');
    list.className = 'fg-dd-list';
    list.setAttribute('role', 'listbox');
    var aria = sel.getAttribute('aria-label');
    if (aria) list.setAttribute('aria-label', aria);
    var items = [];
    optionsOf(sel).forEach(function (entry) {
      if (entry.group != null) {
        var g = document.createElement('div');
        g.className = 'fg-dd-group'; g.textContent = entry.group;
        list.appendChild(g); return;
      }
      var o = entry.opt, l = labelOf(o);
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'fg-dd-opt' +
        ((o.dataset && o.dataset.tone) ? ' fg-dd-' + o.dataset.tone : '');
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(o.selected));
      if (o.disabled) b.disabled = true;
      b.innerHTML = '<span class="fg-dd-check">' + (o.selected ? '✓' : '') +
        '</span><span class="fg-dd-val">' + esc(l.main) +
        (l.sub ? '<span class="fg-dd-sub">' + esc(l.sub) + '</span>' : '') +
        '</span>';
      var item = { opt: o, el: b };
      b.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation(); choose(openState, item);
      });
      b.addEventListener('mousemove', function () {
        if (openState) setActive(openState, items.indexOf(item), false);
      });
      items.push(item); list.appendChild(b);
    });
    if (!items.length) {
      list.innerHTML = '<div class="fg-dd-group">Sem opções</div>';
    }
    document.body.appendChild(list);
    wrap.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    openState = { wrap: wrap, btn: btn, list: list, sel: sel, items: items, active: -1 };
    positionList(openState);
    var cur = items.findIndex(function (it) { return it.opt.selected; });
    setActive(openState, cur >= 0 ? cur : 0, true);
    list.addEventListener('keydown', function (e) { listKey(e); });
    if (items[openState.active]) items[openState.active].el.focus();
  }
  function listKey(e) {
    var st = openState; if (!st) return;
    var n = st.items.length;
    if (e.key === 'Escape') { e.preventDefault(); closeList(true); }
    else if (e.key === 'ArrowDown') {
      e.preventDefault(); setActive(st, Math.min(n - 1, st.active + 1), true);
      st.items[st.active].el.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault(); setActive(st, Math.max(0, st.active - 1), true);
      st.items[st.active].el.focus();
    } else if (e.key === 'Home') {
      e.preventDefault(); setActive(st, 0, true); st.items[0].el.focus();
    } else if (e.key === 'End') {
      e.preventDefault(); setActive(st, n - 1, true); st.items[n - 1].el.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault(); choose(st, st.items[st.active]);
    } else if (e.key === 'Tab') closeList(false);
  }
  function enhance(sel) {
    if (!sel || sel.dataset.fgDd || sel.multiple || sel.size > 1) return;
    sel.dataset.fgDd = '1';
    var wrap = document.createElement('span');
    wrap.className = 'fg-dd';
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    sel.classList.add('fg-dd-native');
    sel.setAttribute('aria-hidden', 'true');
    sel.tabIndex = -1;
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'fg-dd-btn';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    var aria = sel.getAttribute('aria-label') || sel.title;
    if (aria) btn.setAttribute('aria-label', aria);
    btn.innerHTML = '<span class="fg-dd-val"></span>' +
      '<span class="fg-dd-chev" aria-hidden="true">▾</span>';
    wrap.appendChild(btn);
    syncButton(sel, btn);
    /* clique dentro de <label> não pode abrir o popup nativo */
    wrap.addEventListener('click', function (e) { e.preventDefault(); });
    btn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      if (!btn.disabled) openList(sel, wrap, btn);
    });
    btn.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); if (!btn.disabled) openList(sel, wrap, btn);
      } else if (e.key === 'Escape') closeList(false);
    });
    sel.addEventListener('change', function () { syncButton(sel, btn); });
    /* opções trocadas por código (ex.: estratégias, filtro de trades) */
    new MutationObserver(function () {
      syncButton(sel, btn);
      if (openState && openState.sel === sel) { closeList(false); openList(sel, wrap, btn); }
    }).observe(sel, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['selected', 'disabled', 'label'] });
    /* valor trocado por código sem evento (ex.: vínculo papel/TF) */
    var proto = Object.getOwnPropertyDescriptor(
      global.HTMLSelectElement.prototype, 'value');
    if (proto && proto.set) {
      Object.defineProperty(sel, 'value', {
        configurable: true,
        get: function () { return proto.get.call(sel); },
        set: function (v) { proto.set.call(sel, v); syncButton(sel, btn); }
      });
    }
  }
  function scan(root) {
    (root || document).querySelectorAll('select').forEach(enhance);
  }
  document.addEventListener('click', function (e) {
    if (openState && !openState.list.contains(e.target) &&
        !openState.wrap.contains(e.target)) closeList(false);
  }, true);
  global.addEventListener('resize', function () {
    if (openState) positionList(openState);
  });
  document.addEventListener('scroll', function (e) {
    if (openState && e.target !== openState.list) positionList(openState);
  }, true);
  new MutationObserver(function (muts) {
    muts.forEach(function (m) {
      m.addedNodes.forEach(function (n) {
        if (n.nodeType !== 1) return;
        if (n.tagName === 'SELECT') enhance(n);
        else if (n.querySelectorAll) scan(n);
      });
    });
  }).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', function () { scan(); });
  else scan();
  global.FgSelects = { scan: scan, enhance: enhance, close: closeList };
})(typeof window !== 'undefined' ? window : globalThis);
