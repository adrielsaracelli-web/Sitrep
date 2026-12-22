/**
 * Recursos.gs — SITREP Logística · de qual recurso é cada PI (FC, SL, B.MR, PROGEM…)
 *
 * Regra única, usada pela automação das planilhas (AtualizarSitreps.gs) e pelo app (Api.gs).
 * Este arquivo entra nos dois projetos do Apps Script. Mudou uma regra: trocar o arquivo nos dois.
 * Funções puras, testadas em Node (pasta testes/).
 */

/** pura · texto sem acento, em maiúsculas e com espaço simples */
function normB_(s) { return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim(); }

/** pura · PI sem pontos (G471FC501L0) → com pontos (G.471.FC.5.0.1.L0). PI já pontuado ou curto volta igual. */
function piPontos_(pi) {
  var s = String(pi || '').trim();
  if (s.indexOf('.') >= 0 || s.length !== 11) return s;
  return [s[0], s.slice(1, 4), s.slice(4, 6), s[6], s[7], s[8], s.slice(9)].join('.');
}

/** pura · recurso pelo PI, nos mesmos rótulos da planilha de Empenhos. */
function recursoDoPi_(pi) {
  var s = String(pi || '').replace(/\./g, '').toUpperCase();
  if (/^P3DR/.test(s)) return 'PROGEM – PDR (docagem)';
  if (/^(P|Y3E2|L4A1)/.test(s)) return 'PROGEM – Manutenção corrente';
  if (/^G471FC/.test(s)) return 'FC – Funcionamento';
  if (/^G471MN/.test(s)) return 'MN – Manutenção';
  if (/^Z4C3SL/.test(s)) return 'SL – Sobras lícitas';
  if (/^Z4C3HB/.test(s)) return 'HB – Habitabilidade';
  if (/^X488DV/.test(s)) return 'DV – Despesas variadas';
  if (/^X488DP/.test(s)) return 'Diárias';
  if (/^X488MM/.test(s)) return 'Manobras (ComOpNav)';
  if (/^B441MR/.test(s)) return 'B.MR – Manutenção de rancho';
  if (/^B44101/.test(s)) return 'B.441.01 – Alimentação (rancho)';
  if (/^O427/.test(s)) return 'O.427 – Comunicação institucional';
  if (/^OCS9/.test(s)) return 'O.CS9 – Emprego conjunto';
  if (/^Y3E9/.test(s)) return 'IACIT';
  if (/^Z470/.test(s)) return 'Combustível';
  return 'Outros';
}

var ORDEM_RECURSOS_ = ['FC – Funcionamento', 'MN – Manutenção', 'SL – Sobras lícitas', 'DV – Despesas variadas', 'B.MR – Manutenção de rancho',
  'HB – Habitabilidade', 'PROGEM – PDR (docagem)', 'PROGEM – Manutenção corrente', 'B.441.01 – Alimentação (rancho)'];
var TAQUARI_RP_ = 'Operação Taquari (créd. extraordinário)';

/** pura · recurso de uma NE de RP: crédito extraordinário da Op. Taquari à parte, o resto pelo PI */
function recursoRp_(pi, desc) {
  var s = String(pi || '').replace(/\./g, '').toUpperCase();
  if (/^OCS7/.test(s) || /Z9RX$/.test(s) || /TAQUARI/.test(normB_(desc))) return TAQUARI_RP_;
  return recursoDoPi_(pi);
}

/** pura · ordem dos recursos nos quadros */
function ordemRecurso_(a, b) {
  var ia = ORDEM_RECURSOS_.indexOf(a), ib = ORDEM_RECURSOS_.indexOf(b);
  if (ia < 0) ia = a === TAQUARI_RP_ ? 98 : 50; if (ib < 0) ib = b === TAQUARI_RP_ ? 98 : 50;
  return ia - ib || (a < b ? -1 : a > b ? 1 : 0);
}
