// Carrega os .gs em Node e devolve as funções. As puras não usam o Google; para as outras, `google` traz os
// serviços de mentira ({GmailApp, SpreadsheetApp, …}).
const fs = require('fs'), path = require('path');
module.exports = function carregar(google) {
  const src = ['Recursos.gs', 'LeituraTG.gs', 'AtualizarSitreps.gs', 'Api.gs'].map(f => fs.readFileSync(path.join(__dirname, '..', 'apps-script', f), 'utf8')).join('\n');
  const nomes = ['montarDadosApp_', 'recursoRp_', 'interpretarTG_', 'interpretarCreditoTG_', 'partesNe_', 'numB_', 'metricaDaColuna_',
    'EXERCICIOS', 'ABAS_OM_', 'atualizarSitrepsAgora', 'atualizarSitrepsAutomatico', 'atualizarPlanilhaLista_', 'atualizarSaldos_', 'tituloSaldos_', 'textoFonte_', 'trocarFonte_',
    'num_', 'piPontos_', 'recursoDoPi_', 'siglaRecurso_', 'lerSaldosOm_', 'lerEmpenhosOm_', 'lerRpOm_', 'lerHistoricoOm_', 'posicaoTG_', 'codigoConfere_', 'tratarPedido_', 'brl_', 'OMS', 'PLANILHAS'];
  const g = Object.assign({ SpreadsheetApp: { flush() { } } }, google);
  return new Function(...Object.keys(g), src + '\nreturn {' + nomes.join(',') + '};')(...Object.values(g));
};
module.exports.fixtures = function () {
  const f = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n + '.json'), 'utf8'));
  return { saldos: f('saldos'), empenhos: f('empenhos'), rp: f('rp'), historico: f('historico') };
};
