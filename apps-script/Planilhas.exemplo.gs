/**
 * Planilhas.gs — endereços (IDs) das planilhas que o app lê. MODELO: copiar com o nome Planilhas.gs e preencher.
 * O arquivo preenchido NÃO vai para o GitHub: o repositório é público (está no .gitignore).
 * ID = o trecho entre /d/ e /edit no endereço da planilha.
 *
 * Exercício novo: copiar o bloco do ano e trocar os três IDs. O app mostra o ano mais novo que já
 * tiver relatório do Tesouro e deixa os outros para consulta. Em "planos", trocar o ano e os três IDs.
 */
var PLANILHAS = {
  exercicios: {
    '2027': { saldos: 'ID-SALDOS-2027', empenhos: 'ID-EMPENHOS-2027', rp: 'ID-RESTOS-A-PAGAR-2027' },
    '2026': { saldos: 'ID-SALDOS-2026', empenhos: 'ID-EMPENHOS-2026', rp: 'ID-RESTOS-A-PAGAR-2026' }
  },
  planos: { ano: '2027', par: 'ID-PAR-2027', fc: 'ID-FUNCIONAMENTO-2027', periodicas: 'ID-AQUISICOES-PERIODICAS-2027' },
  historico: 'ID-HISTORICO-DE-RECURSOS'
};
