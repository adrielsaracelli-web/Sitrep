// Carrega o Api.gs em Node (as funções puras não usam o Google) e devolve as funções.
const fs = require('fs'), path = require('path');
module.exports = function carregar() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Api.gs'), 'utf8');
  const nomes = ['montarDadosApp_', 'num_', 'piPontos_', 'recursoDoPi_', 'siglaRecurso_', 'lerSaldosOm_', 'lerEmpenhosOm_', 'lerRpOm_', 'lerHistoricoOm_', 'posicaoTG_', 'codigoConfere_', 'tratarPedido_', 'brl_', 'OMS', 'PLANILHAS'];
  return new Function(src + '\nreturn {' + nomes.join(',') + '};')();
};
module.exports.fixtures = function () {
  const f = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n + '.json'), 'utf8'));
  return { saldos: f('saldos'), empenhos: f('empenhos'), rp: f('rp'), historico: f('historico') };
};
