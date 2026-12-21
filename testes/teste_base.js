// Testes da base única do Tesouro (BaseTesouro.gs + matrizesDaBase_ do Api.gs).
//   node testes/teste_base.js
// Usa testes/fixtures/ (fora do repositório): as 4 planilhas SITREP e o RESTOS A PAGAR real do TG de 06/11
// (tg_rp_06nov.json, convertido do .xlsx com openpyxl, + a soma independente em tg_rp_06nov_esperado.json).
const fs = require('fs'), path = require('path'), carregar = require('./carregar_api.js');
const api = carregar();
const fx = carregar.fixtures();
const F = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8'));

let ok = 0, falhas = 0;
function igual(a, b, msg, tol = 0.011) {
  const passa = typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= tol : JSON.stringify(a) === JSON.stringify(b);
  if (passa) ok++; else { falhas++; console.log('FALHOU:', msg, '→ obtido', JSON.stringify(a), '· esperado', JSON.stringify(b)); }
}
const r2 = n => Math.round(n * 100) / 100;

/* ---------- 1. funções pequenas ---------- */
igual(api.partesNe_('785810000012026NE002070'), { ne: '2026NE002070', uge: '785810' }, 'NE longa do SIAFI');
igual(api.partesNe_('2026NE002070'), { ne: '2026NE002070', uge: '' }, 'NE curta');
igual(api.partesNe_('-9'), null, 'NE -9');
igual(api.numB_('1.234,56'), 1234.56, 'número com vírgula');
igual(api.numB_('-4064.85'), -4064.85, 'número negativo do csv');
igual(api.numB_(''), 0, 'vazio');
igual(api.metricaDaColuna_('40 | RESTOS A PAGAR NAO PROCESSADOS INSCRITOS | Saldo Atual'), 'rp_ins', 'RP inscritos');
igual(api.metricaDaColuna_('RESTOS A PAGAR NAO PROCESSADOS REINSCRITOS'), 'rp_reins', 'RP reinscritos');
igual(api.metricaDaColuna_('RESTOS A PAGAR NAO PROCES. LIQUIDADOS A PAGAR'), 'rp_lap', 'RP liquidados a pagar');
igual(api.metricaDaColuna_('RESTOS A PAGAR NAO PROCESSADOS PAGOS'), 'rp_pago', 'RP pagos');
igual(api.metricaDaColuna_('DESPESAS EMPENHADAS (CONTROLE EMPENHO)'), 'emp', 'empenhadas');
igual(api.metricaDaColuna_('DESPESAS EMPENHADAS A LIQUIDAR (CONTROLE EMP)'), 'aliq', 'a liquidar');
igual(api.metricaDaColuna_('DESPESAS LIQUIDADAS A PAGAR(CONTROLE EMPENHO)'), 'lap', 'liquidadas a pagar');
igual(api.metricaDaColuna_('DESPESAS LIQUIDADAS (CONTROLE EMPENHO)'), 'liq', 'liquidadas');
igual(api.metricaDaColuna_('DESPESAS PAGAS (CONTROLE EMPENHO)'), 'pago', 'pagas');
igual(api.metricaDaColuna_('CREDITO DISPONIVEL'), '', 'crédito disponível não é métrica da base');
igual(api.grupoHistorico_('X488DV5Z9RX', '', '2024'), 'Operação Taquari II (2024)', 'Taquari por crédito extraordinário');
igual(api.grupoHistorico_('O.CS6.00.0.1.L0', 'APOIO TAQUARI', '2023'), 'Operação Taquari I (2023)', 'Taquari I pela descrição');
igual(api.grupoHistorico_('O.CS6.00.0.1.L0', 'FRONTEIRA', '2024'), 'Operação Ágata', 'Ágata');
igual(api.grupoHistorico_('P3DRBT001L0', '', '2026'), 'PROGEM', 'PDR no grupo PROGEM do histórico');

/* ---------- 2. RESTOS A PAGAR real do TG (06/11) ---------- */
const rpReal = api.interpretarTG_(F('tg_rp_06nov.json'));
const esperado = F('tg_rp_06nov_esperado.json');
igual(rpReal.tipo, 'rp', 'RP real: tipo');
igual(rpReal.ugrs, Object.keys(esperado).sort(), 'RP real: UGRs');
igual(rpReal.rp.length, 295, 'RP real: 295 NE depois de somar as linhas repetidas');
Object.keys(esperado).forEach(u => igual(r2(rpReal.rp.filter(x => x.ugr === u).reduce((s, x) => s + x.aliq, 0)), esperado[u], 'RP real: a liquidar ' + u));
igual(rpReal.rp.every(x => /^\d{6}$/.test(x.uge)), true, 'RP real: UGE tirada da NE longa');
igual(rpReal.rp.filter(x => x.uge === '785810').length, 294, 'RP real: 294 NE do CeIMRG');
igual(rpReal.rp.every(x => /^\d{4}NE\d{6}$/.test(x.ne)), true, 'RP real: NE curta');
igual(rpReal.rp.every(x => x.d && x.pi), true, 'RP real: descrição e PI preenchidos');
const ne2479 = rpReal.rp.find(x => x.ne === '2025NE002479');
igual(ne2479 && ne2479.aliq, 0, 'RP real: NE com linhas que se anulam (a liquidar 0)');

/* ---------- 3. relatórios do TG simulados a partir das planilhas SITREP ---------- */
// listas de NE das planilhas (fonte da verdade do teste)
function listas(planilha, cabNe) {
  const out = [];
  for (const om of api.OMS) {
    const m = planilha[om.abas[0]] || [];
    let cab = null;
    for (const l of m) {
      if (l[0] === 'RECURSO' && l[2] === 'NE') { cab = l; continue; }
      if (cab && /^\d{4}NE\d{6}$/.test(String(l[2]).trim())) {
        const o = { ugr: om.ug }; cab.forEach((c, i) => o[c] = l[i]); out.push(o);
      }
    }
  }
  return out;
}
const nesEmp = listas(fx.empenhos), nesRp = listas(fx.rp);
const n = v => api.num_(v);
// TG de empenhos no padrão MicroStrategy: atributos código+nome, mescla vertical (UG repetida em branco),
// métricas "(CONTROLE EMPENHO)" sem a de pagas (o script deriva pago = liquidadas − liquidadas a pagar)
const tgEmp = [['EMPENHOS À LIQ, LIQ E PG 2026 - GPNSUL E NAVIOS SUBORDINADOS'], [],
  ['UG Responsável', '', 'PI', '', 'NE CCor', 'Dia Emissão', 'Item Informação', '29', '31', '32'],
  ['', '', '', '', '', '', '', 'DESPESAS EMPENHADAS (CONTROLE EMPENHO)', 'DESPESAS LIQUIDADAS (CONTROLE EMPENHO)', 'DESPESAS LIQUIDADAS A PAGAR(CONTROLE EMPENHO)'],
  ['', '', '', '', '', '', 'NE CCor - Descrição', 'Movim. Líquido Acum.', 'Movim. Líquido Acum.', 'Movim. Líquido Acum.']];
let ugAnt = '';
nesEmp.forEach(x => {
  const emp = n(x['EMPENHADO']), lap = n(x['LIQUIDADO A PAGAR']), pago = n(x['PAGO']);
  // NE com valor partido em duas linhas (como o TG faz quando há reforço/anulação)
  const linha = (e, l, p) => [x.ugr === ugAnt ? '' : x.ugr, 'NOME DA UG', x['PI'], 'DESCRIÇÃO DO PI', (x['UGE'] || '785810') + '00001' + x['NE'], x['EMISSÃO'], x['DESCRIÇÃO DA NE'], e, l + p || '', l || ''];
  tgEmp.push(linha(r2(emp - 1), lap, pago)); ugAnt = x.ugr;
  tgEmp.push(linha(1, 0, 0));
});
const re = api.interpretarTG_(tgEmp);
igual(re.tipo, 'empenhos', 'TG empenhos: tipo');
igual(re.empenhos.length, nesEmp.length, 'TG empenhos: uma linha por NE');
let difEmp = 0;
nesEmp.forEach(x => {
  const y = re.empenhos.find(z => z.ugr === x.ugr && z.ne === x['NE']);
  if (!y || Math.abs(y.emp - n(x['EMPENHADO'])) > 0.01 || Math.abs(y.pago - n(x['PAGO'])) > 0.01 || Math.abs(y.lap - n(x['LIQUIDADO A PAGAR'])) > 0.01 ||
    Math.abs(y.aliq - n(x['A LIQUIDAR'])) > 0.01 || y.emissao !== x['EMISSÃO'] || y.uge !== (x['UGE'] || '785810')) difEmp++;
});
igual(difEmp, 0, 'TG empenhos: empenhado, liq. a pagar, pago, a liquidar, emissão e UGE de todas as NE batem com a planilha');

const tgRp = [['RESTOS A PAGAR - GPNSUL E NAVIOS'], [],
  ['UG Responsável', '', 'PI', '', 'NE CCor', 'Item Informação', '40', '41', '42', '43', '45', '46'],
  ['', '', '', '', '', '', 'RESTOS A PAGAR NAO PROCESSADOS INSCRITOS', 'RESTOS A PAGAR NAO PROCESSADOS REINSCRITOS', 'RESTOS A PAGAR NAO PROCESSADOS CANCELADOS', 'RESTOS A PAGAR NAO PROCESSADOS A LIQUIDAR', 'RESTOS A PAGAR NAO PROCES. LIQUIDADOS A PAGAR', 'RESTOS A PAGAR NAO PROCESSADOS PAGOS'],
  ['', '', '', '', '', 'NE CCor - Descrição', 'Saldo Atual', 'Saldo Atual', 'Saldo Atual', 'Saldo Atual', 'Saldo Atual', 'Saldo Atual']];
nesRp.forEach(x => tgRp.push([x.ugr, 'UG', x['PI'], '', (x['UGE'] || '785810') + '00001' + x['NE'], x['DESCRIÇÃO DA NE'],
  n(x['INSCRITO']), n(x['REINSCRITO']), n(x['CANCELADO']), n(x['A LIQUIDAR']), n(x['LIQUIDADO A PAGAR']), n(x['PAGO'])]));
const rr = api.interpretarTG_(tgRp);
igual(rr.tipo, 'rp', 'TG RP: tipo');
igual(rr.rp.length, nesRp.length, 'TG RP: uma linha por NE');

/* ---------- 4. base → app: os números do app têm de ser os mesmos das 3 planilhas ---------- */
const obs = {}; nesRp.forEach(x => { if (x['OBSERVAÇÃO']) obs[x.ugr + '|' + x['NE']] = x['OBSERVAÇÃO']; });
const hist = api.historicoDasAbas_(fx.historico, ['2022', '2023', '2024', '2025']);
const base = {
  EMPENHOS: [['EMPENHOS DO EXERCÍCIO – TG lido em 10/12/2026 08:00'], api.CAB_EMP].concat(api.linhasEmpenhos_(re.empenhos)),
  RP: [['RESTOS A PAGAR – TG lido em 10/12/2026 08:00'], api.CAB_RP].concat(api.linhasRp_(rr.rp, obs)),
  HISTORICO: [['HISTÓRICO'], api.CAB_HIST].concat(hist.map(h => [h.ugr, h.grupo, h.ano, h.valor]))
};
// a planilha devolve UGR como número (getValues): o adaptador tem de aceitar
base.EMPENHOS.slice(2).forEach(l => { l[0] = Number(l[0]); });
const conv = api.matrizesDaBase_(base);
const antes = api.montarDadosApp_(fx, new Date('2026-12-10T12:00:00Z'));
const depois = api.montarDadosApp_({ saldos: fx.saldos, empenhos: conv.empenhos, rp: conv.rp, historico: conv.historico }, new Date('2026-12-10T12:00:00Z'));
antes.oms.forEach((a, i) => {
  const d = depois.oms[i];
  ['empenhado', 'liqAPagar', 'pago', 'aLiquidar', 'nNE'].forEach(k => igual(d.empenhado[k], a.empenhado[k], a.curto + ': empenhos.' + k));
  igual(d.recebido, a.recebido, a.curto + ': recebido');
  ['pdr', 'corrente'].forEach(c => ['empenhado', 'pago', 'aLiquidar'].forEach(k => igual(d.progem[c][k], a.progem[c][k], a.curto + ': PROGEM ' + c + '.' + k)));
  igual(d.progem.nes.length, a.progem.nes.length, a.curto + ': NE de PROGEM');
  ['aLiquidar', 'liqAPagar', 'pago', 'cancelado', 'inscrito'].forEach(k => igual(d.rp[k], a.rp[k], a.curto + ': rp.' + k));
  igual(d.rp.nes.length, a.rp.nes.length, a.curto + ': NE de RP listadas');
  igual(d.recursos.map(x => x.recurso + '=' + x.empenhado).sort(), a.recursos.map(x => x.recurso + '=' + x.empenhado).sort(), a.curto + ': recursos do ano');
  // histórico: 2022–2025 iguais à planilha; 2026 recalculado das NE (a planilha Histórico parou em 08/11)
  const anos = ['2022', '2023', '2024', '2025'];
  const soma = (h, ano) => { const ix = h.anos.indexOf(ano); return r2(h.linhas.reduce((s, l) => s + (ix >= 0 ? l.valores[ix] : 0), 0)); };
  anos.forEach(ano => igual(soma(d.historico, ano), soma(a.historico, ano), a.curto + ': histórico ' + ano));
  igual(soma(d.historico, '2026'), a.empenhado.empenhado, a.curto + ': histórico 2026 = empenhado do ano');
});
igual(depois.totais.rpALiquidar, antes.totais.rpALiquidar, 'total RP a liquidar');
igual(depois.totais.empenhado, antes.totais.empenhado, 'total empenhado');
igual(depois.rpResumo.total[5], antes.rpResumo.total[5], 'RESUMO do RP: total geral');
igual(depois.sitrep.length > 100, true, 'SITREP de WhatsApp montado');

/* ---------- 5. gravação: troca só as UGRs do arquivo e preserva a observação ---------- */
const velhas = [['785100', '785810', 'X', '2025NE000001', '2025', '', 1, 0, 0, 0, 0, 1, 'nota do sargento'], ['785101', '785810', 'X', '2025NE000002', '2025', '', 5, 0, 0, 0, 0, 5, '']];
const novas = api.linhasRp_([{ ugr: '785100', uge: '785810', pi: 'X', ne: '2025NE000001', ano: '2025', d: '', ins: 1, reins: 0, can: 0, pago: 1, lap: 0, aliq: 0 }], api.observacoesPorNe_(velhas));
const m = api.mesclarPorUgr_(velhas, novas, ['785100']);
igual(m.length, 2, 'mescla: UGR fora do arquivo continua');
igual(m.find(l => l[0] === '785100')[12], 'nota do sargento', 'mescla: observação preservada');
igual(m.find(l => l[0] === '785100')[11], 0, 'mescla: valor novo gravado');

/* ---------- 6. relatório sem NE (-9) e Crédito Disponível são recusados ---------- */
const semNe = api.interpretarTG_([['X'], [], ['UG Responsável', '', 'PI', '', 'NE CCor', '23'], ['785100', 'UG', 'G471FC501L0', '', '-9', 10]]);
igual(semNe.tipo, 'outro', 'NE -9: não grava');
const cred = api.interpretarTG_([['CRÉDITO DISPONÍVEL'], [], ['UG Responsável', '', 'PI', 'NE CCor', 'CREDITO DISPONIVEL'], ['785100', 'UG', 'G471FC501L0', '2026NE000001', 10]]);
igual(cred.tipo, 'outro', 'Crédito Disponível: ignorado pela base');

// EMPENHOS À LIQ, LIQ E PG 2026 real (e-mail de 21/12): 613 NE; empenhado por UGR = soma independente da coluna 29 em Python
const empReal = api.interpretarTG_(F('tg_emp_21dez.json'));
igual(empReal.tipo, 'empenhos', 'Empenhos real: tipo');
igual(empReal.empenhos.length, 613, 'Empenhos real: 613 NE');
const somaEmp = { '785100': 1395862.23, '785101': 684177.27, '785106': 447723.22, '785107': 2526730.38, '785120': 266758.52 };
Object.keys(somaEmp).forEach(u => igual(r2(empReal.empenhos.filter(x => x.ugr === u).reduce((s, x) => s + x.emp, 0)), somaEmp[u], 'Empenhos real: empenhado ' + u));
igual(empReal.empenhos.every(x => x.emissao && x.d && x.pi && x.uge), true, 'Empenhos real: emissão, descrição, PI e UGE em todas as NE');
igual(empReal.empenhos.every(x => x.aliq >= -0.01 && Math.abs(x.emp - x.lap - x.pago - x.aliq) < 0.011), true, 'Empenhos real: empenhado = liq. a pagar + pago + a liquidar');
// RESTOS A PAGAR real (e-mail de 21/12)
const rp21 = api.interpretarTG_(F('tg_rp_21dez.json')), esp21 = F('tg_rp_21dez_esperado.json');
igual(rp21.tipo, 'rp', 'RP 21/12: tipo');
Object.keys(esp21).forEach(u => igual(r2(rp21.rp.filter(x => x.ugr === u).reduce((s, x) => s + x.aliq, 0)), esp21[u], 'RP 21/12: a liquidar ' + u));
// HISTÓRICO DE RECURSOS EMPENHADOS real (e-mail de 21/12): cada UGR × grupo × ano de 2022–2025 igual à planilha Histórico de Recursos
const hReal = api.interpretarTG_(F('tg_hist_21dez.json'));
igual(hReal.tipo, 'historico', 'Histórico real: tipo');
const gTG = {}, gPl = {};
hReal.historico.forEach(x => { gTG[x.ugr + '|' + x.grupo + '|' + x.ano] = x.valor; });
hist.forEach(x => { gPl[x.ugr + '|' + x.grupo + '|' + x.ano] = x.valor; });
const chavesH = [...new Set([...Object.keys(gTG), ...Object.keys(gPl)])];
igual(chavesH.filter(k => Math.abs((gTG[k] || 0) - (gPl[k] || 0)) > 0.02), [], 'Histórico real: todos os grupos e anos batem com a planilha (' + chavesH.length + ' células)');
const credReal = api.interpretarTG_(F('tg_credito_21dez.json'));
igual(credReal.tipo, 'outro', 'Crédito Disponível real (e-mail de 21/12): ignorado sem erro');
console.log(`${ok} testes ok, ${falhas} falharam`);
process.exit(falhas ? 1 : 0);
