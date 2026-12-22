// Testes da leitura dos relatórios do TG (LeituraTG.gs) com os anexos reais dos e-mails de 21/12/2026.
//   node testes/teste_leitura.js
const fs = require('fs'), path = require('path'), api = require('./carregar_api.js')();
const F = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8'));
let ok = 0, falhas = 0;
function igual(a, b, msg) {
  const passa = typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 0.011 : JSON.stringify(a) === JSON.stringify(b);
  if (passa) ok++; else { falhas++; console.log('FALHOU:', msg, '→ obtido', JSON.stringify(a), '· esperado', JSON.stringify(b)); }
}
const r2 = n => Math.round(n * 100) / 100, UGRS = ['785100', '785101', '785106', '785107', '785120'];
// soma direta de colunas da matriz por UGR (sem passar pelo script), preenchendo a mescla vertical da 1ª coluna
const somaBruta = (m, conta) => { const o = {}; let u = ''; m.forEach(l => { if (/^\d{6}$/.test(String(l[0]))) u = String(l[0]); if (u) o[u] = r2((o[u] || 0) + conta(l.map(c => typeof c === 'number' ? c : 0))); }); return o; };

igual(api.partesNe_('785810000012026NE002070'), { ne: '2026NE002070', uge: '785810' }, 'NE longa do SIAFI');
igual(api.partesNe_('2026NE002070'), { ne: '2026NE002070', uge: '' }, 'NE curta');
igual(api.partesNe_('-9'), null, 'NE -9');
igual(api.numB_('1.234,56'), 1234.56, 'número com vírgula');
igual(api.numB_('-4064.85'), -4064.85, 'número negativo do csv');
igual(api.numB_(''), 0, 'vazio');
[['40 | RESTOS A PAGAR NAO PROCESSADOS INSCRITOS | Saldo Atual', 'rp_ins'], ['RESTOS A PAGAR NAO PROCESSADOS REINSCRITOS', 'rp_reins'], ['RESTOS A PAGAR NAO PROCESSADOS CANCELADOS', 'rp_can'],
  ['RESTOS A PAGAR NAO PROCES. LIQUIDADOS A PAGAR', 'rp_lap'], ['RESTOS A PAGAR NAO PROCESSADOS PAGOS', 'rp_pago'], ['DESPESAS EMPENHADAS (CONTROLE EMPENHO)', 'emp'],
  ['DESPESAS EMPENHADAS A LIQUIDAR (CONTROLE EMP)', 'aliq'], ['DESPESAS LIQUIDADAS A PAGAR(CONTROLE EMPENHO)', 'lap'], ['DESPESAS LIQUIDADAS (CONTROLE EMPENHO)', 'liq'],
  ['DESPESAS PAGAS (CONTROLE EMPENHO)', 'pago'], ['CREDITO DISPONIVEL', '']].forEach(([t, m]) => igual(api.metricaDaColuna_(t), m, 'métrica: ' + t));

const mE = F('tg_emp_21dez.json'), e = api.interpretarTG_(mE);
igual(e.tipo, 'empenhos', 'Empenhos: tipo'); igual(e.ugrs, UGRS, 'Empenhos: 5 OM'); igual(e.empenhos.length, 613, 'Empenhos: 613 NE');
[[7, 'emp'], [8, 'lap'], [9, 'pago']].forEach(([c, k]) => { const b = somaBruta(mE, l => l[c]); UGRS.forEach(u => igual(r2(e.empenhos.filter(x => x.ugr === u).reduce((s, x) => s + x[k], 0)), b[u], `Empenhos: ${k} ${u} = soma da coluna`)); });
igual(e.empenhos.every(x => x.emissao && x.d && x.pi && x.uge), true, 'Empenhos: emissão, descrição, PI e UGE em todas as NE');

const mR = F('tg_rp_21dez.json'), r = api.interpretarTG_(mR), bR = somaBruta(mR, l => l[6] + l[7] - l[8] - l[10] - l[11]), b43 = somaBruta(mR, l => l[9]);
igual(r.tipo, 'rp', 'RP: tipo'); igual(r.rp.length, 295, 'RP: 295 NE');
UGRS.forEach(u => { const s = r2(r.rp.filter(x => x.ugr === u).reduce((t, x) => t + x.aliq, 0)); igual(s, bR[u], 'RP: a liquidar ' + u + ' = conta nas colunas'); igual(s, b43[u], 'RP: a liquidar ' + u + ' = coluna 43 do TG'); });

const mC = F('tg_credito_21dez.json'), c = api.interpretarCreditoTG_(mC);
igual(c.ugrs, UGRS, 'Crédito: 5 OM'); igual(api.interpretarTG_(mC).tipo, 'outro', 'Crédito não é confundido com empenhos');
igual(api.interpretarCreditoTG_(mE), null, 'Empenhos não é confundido com Crédito');
igual(api.interpretarTG_(F('tg_hist_21dez.json')).tipo, 'historico', 'Histórico não é confundido com empenhos');
igual(api.interpretarTG_([['X'], [], ['UG Responsável', '', 'PI', '', 'NE CCor', '23'], ['785100', 'UG', 'G471FC501L0', '', '-9', 10]]).tipo, 'outro', 'NE = -9 é recusado');
console.log(`${ok} testes ok, ${falhas} falharam`);
process.exit(falhas ? 1 : 0);
