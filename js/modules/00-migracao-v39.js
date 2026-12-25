/* FlowGraph v39 — migração única do protótipo Paper MACD diário × varredura.
   Preferências salvas em proto-paper-macd: passam para
   flowgraph:paper-macd: com a mesma regra da v34: dado oficial
   existente sempre vence, coleções fazem união por id sem duplicar
   nem sobrescrever, chave do protótipo é apagada após migrar e o
   marcador impede ressuscitar item excluído depois. */
(function (global) {
  'use strict';
  var MARK = 'flowgraph:migracao-v39';
  var PREFIXES = ['proto-paper-macd:'];
  function parse(v) { try { return JSON.parse(v); } catch (e) { return undefined; } }
  function itemKey(x) {
    if (x && typeof x === 'object' && x.id != null) return 'id:' + x.id;
    return 'json:' + JSON.stringify(x);
  }
  function mergeValues(official, proto) {
    var o = parse(official), p = parse(proto);
    if (Array.isArray(o) && Array.isArray(p)) {
      var seen = {}, out = o.slice();
      o.forEach(function (x) { seen[itemKey(x)] = 1; });
      p.forEach(function (x) {
        if (!seen[itemKey(x)]) { seen[itemKey(x)] = 1; out.push(x); }
      });
      return JSON.stringify(out);
    }
    if (o && p && typeof o === 'object' && typeof p === 'object' &&
        !Array.isArray(o) && !Array.isArray(p)) {
      var merged = {};
      Object.keys(p).forEach(function (k) { merged[k] = p[k]; });
      Object.keys(o).forEach(function (k) {
        /* objeto aninhado (ex.: posições por id): oficial vence por chave */
        if (Array.isArray(merged[k]) && Array.isArray(o[k])) {
          merged[k] = parse(mergeValues(JSON.stringify(o[k]),
            JSON.stringify(merged[k])));
        } else if (merged[k] && o[k] && typeof merged[k] === 'object' &&
            typeof o[k] === 'object' &&
            !Array.isArray(merged[k]) && !Array.isArray(o[k])) {
          var inner = {};
          Object.keys(merged[k]).forEach(function (j) { inner[j] = merged[k][j]; });
          Object.keys(o[k]).forEach(function (j) { inner[j] = o[k][j]; });
          merged[k] = inner;
        } else merged[k] = o[k];
      });
      return JSON.stringify(merged);
    }
    return official; /* escalar/preferência: oficial vence */
  }
  function migrate(storage) {
    if (!storage || storage.getItem(MARK)) return { migrated: 0, skipped: true };
    var keys = [];
    for (var i = 0; i < storage.length; i++) {
      var k = storage.key(i);
      if (k) keys.push(k);
    }
    var migrated = 0;
    PREFIXES.forEach(function (prefix) {
      keys.filter(function (k) { return k.indexOf(prefix) === 0; })
        .forEach(function (k) {
          var target = 'flowgraph:paper-macd:' + k.slice(prefix.length);
          if (!target || target === MARK) return;
          var protoVal = storage.getItem(k);
          if (protoVal == null) return;
          var officialVal = storage.getItem(target);
          try {
            if (officialVal == null) storage.setItem(target, protoVal);
            else {
              var merged = mergeValues(officialVal, protoVal);
              if (merged !== officialVal) storage.setItem(target, merged);
            }
            storage.removeItem(k);
            migrated++;
          } catch (e) { /* mantém a chave do protótipo se falhar */ }
        });
    });
    try { storage.setItem(MARK, new Date().toISOString()); } catch (e) {}
    return { migrated: migrated, skipped: false };
  }
  var api = { mergeValues: mergeValues, migrate: migrate, MARK: MARK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FlowMigracaoV39 = api;
  if (typeof window !== 'undefined' && window.localStorage) {
    try { migrate(window.localStorage); } catch (e) {}
  }
})(typeof window !== 'undefined' ? window : globalThis);
