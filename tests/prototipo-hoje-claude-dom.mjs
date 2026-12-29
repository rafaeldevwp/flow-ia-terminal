/* Fluxo do protótipo Hoje com DOM stub: abrir, trocar aba, mudar
   risco com vírgula, campo inválido, voltar, tema, reprovada,
   backup exportar/importar/restaurar. Sem navegador neste ambiente:
   telas/temas visualmente e aparelho real NÃO testados aqui. */
import fs from 'node:fs';
import vm from 'node:vm';
const html = fs.readFileSync(new URL('../prototipo-hoje-claude.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
let falhas = 0, total = 0;
const check = (n, ok, d = '') => { total++; if (!ok) falhas++;
  console.log(`${ok ? '✔' : '✘ FALHA'} ${n}${d ? ' — ' + d : ''}`); };

function makeEl(id = '') {
  const el = { id, style: {}, dataset: {}, hidden: false, textContent: '',
    value: '', disabled: false, files: [], _html: '', _h: {}, _attrs: {},
    classList: { _s: new Set(),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, f) { f === undefined ? (this._s.has(c) ? this._s.delete(c) : this._s.add(c)) : (f ? this._s.add(c) : this._s.delete(c)); },
      contains(c) { return this._s.has(c); } },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    addEventListener(ev, fn) { (this._h[ev] ||= []).push(fn); },
    click() { if (this.onclick) this.onclick(); },
    fire(ev) { (this._h[ev] || []).forEach(f => f({ target: this })); } };
  Object.defineProperty(el, 'innerHTML', { get() { return this._html; },
    set(v) { this._html = String(v); } });
  return el;
}
const els = new Map();
const get = id => { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); };
const tabs = ['vale', 'ampliado', 'rascunho'].map(t => {
  const b = makeEl('tab-' + t); b.dataset.tab = t; return b; });
const store = new Map([
  ['flowia:posicoes:v1', '{"p":[]}'],
  ['grafico-pro:layouts', '{"l":1}'],
]);
const localStorage = {
  get length() { return store.size; },
  key: i => [...store.keys()][i],
  getItem: k => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
};
let downloaded = null;
const sandbox = {
  console, localStorage, setInterval: () => 0, setTimeout,
  confirm: () => true,
  matchMedia: () => ({ matches: false }),
  Blob: class { constructor(parts) { this.parts = parts; } },
  URL: { createObjectURL: b => { downloaded = b; return 'blob:x'; },
    revokeObjectURL: () => {} },
  document: { body: makeEl('body'), getElementById: get,
    querySelectorAll: sel => sel === '[data-tab]' ? tabs : [],
    createElement: () => makeEl('a') },
};
sandbox.window = sandbox;
/* valores padrão que o HTML real traz nos inputs */
get('dTicker').value = 'ITSA4'; get('dEntry').value = '12,80';
get('dStop').value = '12,34'; get('dTarget').value = '13,72';
get('dRisk').value = '200,00';
vm.runInNewContext(script, sandbox);

check('abrir: frescor em linha única', /Preços com 15 min de atraso/.test(get('fresh').textContent));
check('abrir: exemplo rotulado sem cache', /simulação rotulada/.test(get('source').textContent));
check('abrir: próxima abertura mostra pendente do exemplo', get('nextAction').textContent.includes('GGBR4'));
check('abrir: aberta com Último e distâncias', get('openList').innerHTML.includes('Último') && get('openList').innerHTML.includes('ITSA4'));
check('abrir: placar 0 de 100', get('scoreShort').textContent === '0 de 100');
check('decisão padrão: 400 ações', get('dResult').innerHTML.includes('400 ações'));
check('decisão padrão: perda no stop', get('dResult').innerHTML.includes('184,00'));

tabs[1].click();
check('aba ampliado: placar por extenso', get('tabBody').innerHTML.includes('0 de 100 operações encerradas'));
check('aba ampliado: BDR separado', get('tabBody').innerHTML.includes('BDRs (câmbio embutido)'));
tabs[2].click();
check('aba rascunho: não serve de prova', get('tabBody').innerHTML.includes('não serve de prova'));
tabs[0].click();
check('voltar ao teste que vale', get('tabBody').innerHTML.includes('número que vale'));

get('dRisk').value = '100,50'; get('dRisk').fire('input');
check('vírgula pt-BR recalcula', get('dResult').innerHTML.includes('200 ações'));
get('dRisk').value = 'abc'; get('dRisk').fire('input');
check('campo inválido mostra erro e limpa resultado',
  /válidos/.test(get('dError').textContent) && get('dResult').innerHTML === '');
get('dRisk').value = '200,00'; get('dRisk').fire('input');
check('corrigir volta a calcular', get('dResult').innerHTML.includes('400 ações'));

get('theme').click();
check('tema escuro alterna', sandbox.document.body.classList.contains('dark'));
get('theme').click();
check('tema claro volta', !sandbox.document.body.classList.contains('dark'));

get('retired').value = 'trap'; get('retired').onchange();
check('reprovada selecionada avisa', get('retiredWarn').hidden === false);

get('exportBtn').click();
check('exportar gera arquivo', !!downloaded && /2 chave/.test(get('backupStatus').textContent));
const backupText = downloaded.parts[0];
store.set('flowia:posicoes:v1', '{"p":[9]}');
get('importFile').files = [{ text: async () => backupText }];
await get('importFile').onchange();
check('importar válido habilita restaurar', get('restoreBtn').disabled === false);
get('restoreBtn').click();
check('restaurar volta o valor exportado', store.get('flowia:posicoes:v1') === '{"p":[]}');
get('importFile').files = [{ text: async () => '{"app":"outro"}' }];
await get('importFile').onchange();
check('arquivo inválido não importa', /Não importado/.test(get('backupStatus').textContent) && get('restoreBtn').disabled === true);

console.log(`\n${total - falhas}/${total} checks`);
process.exit(falhas ? 1 : 0);
