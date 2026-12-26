/* FlowGraph v42 — migração única do histórico do protótipo Warren Chat.
   proto-warren-chat:msgs:<PAPEL> → flowgraph:warren-chat:msgs:<PAPEL>,
   união sem duplicar (oficial primeiro), chave do protótipo apagada
   após migrar e marcador impede ressuscitar conversa excluída depois.
   Só o histórico migra: desenho/posição de exemplo do protótipo não. */
(function (global) {
  'use strict';
  var MARK = 'flowgraph:migracao-v42';
  var FROM = 'proto-warren-chat:msgs:';
  var TO = 'flowgraph:warren-chat:msgs:';
  function parse(v) { try { return JSON.parse(v); } catch (e) { return undefined; } }
  function itemKey(x) {
    if (x && typeof x === 'object' && x.id != null) return 'id:' + x.id;
    return 'json:' + JSON.stringify(x);
  }
  function mergeMsgs(official, proto) {
    var o = parse(official), p = parse(proto);
    if (!Array.isArray(p)) return official;
    if (!Array.isArray(o)) return proto;
    var seen = {}, out = o.slice();
    o.forEach(function (x) { seen[itemKey(x)] = 1; });
    p.forEach(function (x) {
      if (!seen[itemKey(x)]) { seen[itemKey(x)] = 1; out.push(x); }
    });
    return JSON.stringify(out.slice(-40));
  }
  function migrate(storage) {
    if (!storage || storage.getItem(MARK)) return { migrated: 0, skipped: true };
    var keys = [];
    for (var i = 0; i < storage.length; i++) {
      var k = storage.key(i);
      if (k) keys.push(k);
    }
    var migrated = 0;
    keys.filter(function (k) { return k.indexOf(FROM) === 0; })
      .forEach(function (k) {
        var target = TO + k.slice(FROM.length);
        var protoVal = storage.getItem(k);
        if (protoVal == null) return;
        var officialVal = storage.getItem(target);
        try {
          if (officialVal == null) storage.setItem(target, protoVal);
          else {
            var merged = mergeMsgs(officialVal, protoVal);
            if (merged !== officialVal) storage.setItem(target, merged);
          }
          storage.removeItem(k);
          migrated++;
        } catch (e) { /* mantém a chave do protótipo se falhar */ }
      });
    try { storage.setItem(MARK, new Date().toISOString()); } catch (e) {}
    return { migrated: migrated, skipped: false };
  }
  var api = { mergeMsgs: mergeMsgs, migrate: migrate, MARK: MARK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.FlowMigracaoV42 = api;
  if (typeof window !== 'undefined' && window.localStorage) {
    try { migrate(window.localStorage); } catch (e) {}
  }
})(typeof window !== 'undefined' ? window : globalThis);
