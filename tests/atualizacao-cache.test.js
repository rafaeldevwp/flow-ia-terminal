import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('versão única v26 em sw, cliente e version.json', () => {
  assert.match(read('sw.js'), /APP_VERSION = 'v26'/);
  assert.match(read('sw.js'), /flow-ia-terminal-v26/);
  assert.match(read('js/modules/17-update.js'), /APP_VERSION='v26'/);
  assert.equal(JSON.parse(read('version.json')).version, 'v26');
  assert.ok(read('index.html').includes('id="appVersion"'));
});

test('SW: código rede primeiro, version.json sem cache, dado SWR', () => {
  const sw = read('sw.js');
  assert.match(sw, /return code \? network : \(cached \|\| network\)/);
  assert.match(sw, /cache: 'no-cache'/);
  assert.match(sw, /version\.json[\s\S]*no-store/);
  assert.match(sw, /isData/);
  assert.ok(!/install[\s\S]{0,600}skipWaiting\(\)/.test(
    sw.slice(sw.indexOf("addEventListener('install'"),
             sw.indexOf("addEventListener('activate'"))),
    'install não força skipWaiting');
  assert.match(sw, /caches\.delete/);
  assert.match(sw, /clients\.claim/);
  execFileSync(process.execPath, ['--check', path.join(root, 'sw.js')]);
});

test('cliente: updateViaCache none, banner, force sem apagar localStorage', () => {
  const u = read('js/modules/17-update.js');
  assert.match(u, /updateViaCache:'none'/);
  assert.match(u, /Nova versão disponível/);
  assert.match(u, /flowForceUpdate/);
  assert.match(u, /caches\.delete/);
  assert.ok(!u.includes('localStorage.clear'));
  assert.ok(!u.includes('localStorage.removeItem'));
  assert.match(u, /5\*60\*1000/);
  assert.match(read('js/modules/09-panels.js'), /Forçar atualização/);
  assert.ok(!read('index.html').includes("register('sw.js').catch"),
    'sem registro duplicado inline');
});

test('UpdateCore: versão nova e trava anti-loop', () => {
  const src = read('js/modules/17-update.js');
  const core = src.slice(src.indexOf('/*UPDATE-CORE-START*/'),
                         src.indexOf('/*UPDATE-CORE-END*/'));
  const UpdateCore = eval(core + ';UpdateCore');
  assert.equal(UpdateCore.isNewer('v23', 'v22'), true);
  assert.equal(UpdateCore.isNewer('v23', 'v23'), false);
  assert.equal(UpdateCore.isNewer('v9', 'v23'), false);
  const store = new Map();
  const storage = { getItem: k => store.get(k) || null,
                    setItem: (k, v) => store.set(k, v) };
  assert.equal(UpdateCore.shouldReload(storage, 'v23', false, false), false,
    'primeira instalação não recarrega');
  assert.equal(UpdateCore.shouldReload(storage, 'v23', true, false), true);
  assert.equal(UpdateCore.shouldReload(storage, 'v23', true, false), false,
    'segundo controllerchange não entra em loop');
});
