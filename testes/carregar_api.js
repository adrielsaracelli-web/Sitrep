// Carrega o Api.gs em Node (as funções puras não usam o Google) e devolve as funções.
const fs = require('fs'), path = require('path');
module.exports = function carregar() {
  // os dois arquivos ficam no mesmo projeto do Apps Script (funções globais compartilhadas)
  const src = ['Api.gs', 'BaseTesouro.gs', 'AtualizarSitreps.gs'].map(f => fs.readFileSync(path.join(__dirname, '..', 'apps-script', f), 'utf8')).join('\n');
  const nomes = ['montarDadosApp_', 'matrizesDaBase_', 'recursoRp_', 'interpretarTG_', 'partesNe_', 'numB_', 'metricaDaColuna_', 'grupoHistorico_',
    'linhasEmpenhos_', 'atualizarPlanilhaLista_', 'atualizarSaldos_', 'interpretarCreditoTG_', 'planejarLista_', 'planejarSaldos_', 'tituloSaldos_', 'textoFonte_', 'trocarFonte_', 'ABAS_OM_', 'linhasRp_', 'observacoesPorNe_', 'mesclarPorUgr_', 'historicoDasAbas_', 'CAB_EMP', 'CAB_RP', 'CAB_HIST', 'num_', 'piPontos_', 'recursoDoPi_', 'siglaRecurso_', 'lerSaldosOm_', 'lerEmpenhosOm_', 'lerRpOm_', 'lerHistoricoOm_', 'posicaoTG_', 'codigoConfere_', 'tratarPedido_', 'brl_', 'OMS', 'PLANILHAS'];
  return new Function(src + '\nreturn {' + nomes.join(',') + '};')();
};
module.exports.fixtures = function () {
  const f = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n + '.json'), 'utf8'));
  return { saldos: f('saldos'), empenhos: f('empenhos'), rp: f('rp'), historico: f('historico') };
};
