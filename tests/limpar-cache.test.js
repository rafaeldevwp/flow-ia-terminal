import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'limpar-cache.html'), 'utf8');
const script = html.match(/<script id="limpar-cache-script">([\s\S]*?)<\/script>/)[1];

function rodar({ caches, navigator }) {
  const status = { textContent: '' };
  const botao = { href: 'prototipo-workspace.html' };
  const timers = [];
  const redirects = [];
  const localStorage = {
    clear() { throw new Error('localStorage.clear não pode ser chamado'); },
    removeItem() { throw new Error('localStorage.removeItem não pode ser chamado'); },
  };
  const sandbox = {
    document: {
      getElementById: (id) => (id === 'status' ? status : botao),
    },
    console,
    Date,
    Promise,
  };
  sandbox.window = {
    caches,
    navigator,
    localStorage,
    location: { replace: (url) => redirects.push(url) },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
  };
  sandbox.navigator = navigator;
  sandbox.localStorage = localStorage;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  return { status, botao, timers, redirects };
}

const espera = () => new Promise((r) => setImmediate(r));

test('limpar-cache: apaga Cache Storage, desregistra SW, preserva localStorage e redireciona', async () => {
  const apagados = [];
  const desregistrados = [];
  const { status, botao, timers, redirects } = rodar({
    caches: {
      keys: async () => ['flow-ia-terminal-v32', 'flow-ia-terminal-v33'],
      delete: async (nome) => { apagados.push(nome); return true; },
    },
    navigator: {
      serviceWorker: {
        getRegistrations: async () => [
          { unregister: async () => { desregistrados.push('sw1'); return true; } },
          { unregister: async () => { desregistrados.push('sw2'); return true; } },
        ],
      },
    },
  });
  await espera(); await espera();
  assert.deepEqual(apagados, ['flow-ia-terminal-v32', 'flow-ia-terminal-v33']);
  assert.deepEqual(desregistrados, ['sw1', 'sw2']);
  assert.equal(status.textContent,
    'Cache limpo. Seus desenhos, posições e layouts foram mantidos.');
  assert.match(botao.href, /^prototipo-workspace\.html\?v=\d+$/);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 1000);
  timers[0].fn();
  assert.equal(redirects.length, 1);
  assert.match(redirects[0], /^prototipo-workspace\.html\?v=\d+$/);
});

test('limpar-cache: sem suporte, mensagem honesta e redirect mesmo assim', async () => {
  const { status, timers, redirects } = rodar({
    caches: undefined,
    navigator: {},
  });
  await espera();
  assert.match(status.textContent, /não permite limpar o cache/);
  assert.match(status.textContent, /foram mantidos/);
  assert.equal(timers.length, 1);
  timers[0].fn();
  assert.match(redirects[0], /^prototipo-workspace\.html\?v=\d+$/);
});

test('limpar-cache: falha parcial não finge sucesso e ainda redireciona', async () => {
  const { status, timers } = rodar({
    caches: {
      keys: async () => ['x'],
      delete: async () => false,
    },
    navigator: { serviceWorker: { getRegistrations: async () => [] } },
  });
  await espera(); await espera();
  assert.match(status.textContent, /Não deu para apagar tudo/);
  assert.equal(timers.length, 1);
});

test('limpar-cache: página não toca em localStorage/IndexedDB nem registra SW', () => {
  assert.ok(!/localStorage\s*\.\s*(clear|removeItem)/.test(script));
  assert.ok(!/indexedDB/.test(script));
  assert.ok(!/serviceWorker\s*\.\s*register/.test(script));
  assert.match(html, />Abrir protótipo</);
  assert.match(html, /lang="pt-BR"/);
});
