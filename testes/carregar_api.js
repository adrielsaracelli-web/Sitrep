// Carrega o Api.gs em Node (as funções puras não usam o Google) e devolve as funções.
// planilhas(conjunto) imita o SpreadsheetApp sobre as cópias em testes/fixtures/ (fora do repositório).
const fs = require('fs'), path = require('path');
const NOMES = ['montarDadosApp_', 'montarPlanos_', 'nomeNoApp_', 'lerDados_', 'exercicioPadrao_', 'num_', 'piPontos_', 'recursoDoPi_', 'regrasDaBase_', 'siglaRecurso_', 'dataBrDe_', 'lerFonte_', 'codigoConfere_', 'tratarPedido_', 'brl_', 'OMS', 'REGRAS_PI'];
const ler = p => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', p + '.json'), 'utf8'));

const col = a1 => a1.match(/^[A-Z]+/)[0].split('').reduce((s, c) => s * 26 + c.charCodeAt(0) - 64, 0);
function aba(nome, m) {
  const larg = Math.max(0, ...m.map(l => l.length));
  const faixa = (l, c, nl, nc) => ({ getDisplayValues: () => Array.from({ length: nl }, (_, i) => Array.from({ length: nc }, (_, j) => (m[l - 1 + i] || [])[c - 1 + j] || '')) });
  return {
    getName: () => nome, getLastRow: () => m.length, getLastColumn: () => larg,
    getRange: (l, c, nl, nc) => typeof l === 'string' ? { getDisplayValue: () => (m[Number(l.match(/\d+/)[0]) - 1] || [])[col(l) - 1] || '' } : faixa(l, c, nl, nc)
  };
}
function planilha(titulo, abas) {
  const s = Object.keys(abas).map(n => aba(n, abas[n]));
  return { getName: () => titulo, getSheets: () => s, getSheetByName: n => s.find(x => x.getName() === n) || null };
}

/** conj = { '2027': '2027-carga', '2026': '2026' } → pasta de fixtures de cada exercício */
module.exports = function carregar(conj, extras) {
  const PLANILHAS = { exercicios: {}, historico: 'historico' }, arquivos = { historico: planilha('SITREP Logística – Histórico de Recursos', ler('historico')) };
  Object.keys(conj || {}).forEach(a => {
    PLANILHAS.exercicios[a] = {};
    ['saldos', 'empenhos', 'rp'].forEach(f => { const id = conj[a] + '/' + f; PLANILHAS.exercicios[a][f] = id; arquivos[id] = planilha('SITREP ' + f + ' ' + a, ler(id)); });
  });
  const planos = extras && extras.planos;
  if (planos !== null) {   // null = Planilhas.gs antigo, sem o bloco
    PLANILHAS.planos = { ano: '2027' };
    ['par', 'fc', 'periodicas'].forEach(f => { const id = '2027-planos/' + f; PLANILHAS.planos[f] = id; arquivos[id] = planilha(f, (planos && planos[f]) || ler(id)); });
  }
  if (extras) delete extras.planos;
  const g = Object.assign({ PLANILHAS, SpreadsheetApp: { openById: id => arquivos[id] } }, extras || {});
  const src = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Api.gs'), 'utf8');
  return new Function(...Object.keys(g), src + '\nreturn {' + NOMES.join(',') + '};')(...Object.values(g));
};
module.exports.ler = ler;
