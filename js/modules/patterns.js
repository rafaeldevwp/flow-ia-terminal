/* Padrões — FASE 2 (ainda não migrado).
   Stub honesto: nenhuma detecção roda nesta fase; a identificação com
   projeção do Gráfico Pro atual migra na fase 2 (ver README). */

export const PATTERNS_PHASE = 2;
export const PATTERNS_STATUS = 'não implementado nesta fase';

/* Contrato futuro: detectPatterns(bars, tf) -> [{type,name,startIdx,
   endIdx,pts,trigger,target,invalidation}]. Hoje retorna vazio. */
export function detectPatterns(/* bars, tf */) {
  return [];
}

export function renderPatternsPlaceholder(container) {
  container.innerHTML =
    '<p class="muted">Padrões com projeção: <strong>fase 2</strong> da migração. ' +
    'Nesta fase o módulo existe só como fronteira — nada é detectado nem projetado aqui. ' +
    'O Gráfico Pro atual continua com os padrões enquanto isso.</p>';
}
