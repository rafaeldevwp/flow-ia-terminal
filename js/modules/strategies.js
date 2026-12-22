/* Estratégias — FASE 3 (ainda não migrado).
   Stub honesto: sem coloração, sem execução armada e sem pool nesta
   fase. O motor compartilhado (mesma regra no gráfico, Laboratório e
   Radar) entra na fase 3; até lá, estratégias vivem no sistema atual. */

export const STRATEGIES_PHASE = 3;
export const STRATEGIES_STATUS = 'não implementado nesta fase';

/* Contrato futuro: evaluateStrategy(def, bars, tf) -> sinais/eventos.
   Hoje não avalia nada e não inventa sinal. */
export function evaluateStrategy(/* def, bars, tf */) {
  return { signals: [], events: [], status: STRATEGIES_STATUS };
}

export function renderStrategiesPlaceholder(container) {
  container.innerHTML =
    '<p class="muted">Estratégias (coloração/execução paper): <strong>fase 3</strong> da migração. ' +
    'Nesta fase nenhuma regra roda neste sistema — sem sinal, sem coloração, sem ordem. ' +
    'A boleta paper ao lado é manual.</p>';
}
