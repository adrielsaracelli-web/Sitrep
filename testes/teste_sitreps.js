// Testes da atualização automática das planilhas SITREP (AtualizarSitreps.gs), numa planilha de mentira
// montada com as planilhas reais (testes/fixtures/) e os anexos reais do TG de 21/12.
//   node testes/teste_sitreps.js
const fs = require('fs'), path = require('path'), carregar = require('./carregar_api.js');
const { Planilha } = require('./fake_planilha.js');
const api = carregar();
const F = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8'));
let ok = 0, falhas = 0;
function igual(a, b, msg, tol = 0.011) {
  const passa = typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= tol : JSON.stringify(a) === JSON.stringify(b);
  if (passa) ok++; else { falhas++; console.log('FALHOU:', msg, '→ obtido', JSON.stringify(a), '· esperado', JSON.stringify(b)); }
}
const r2 = n => Math.round(n * 100) / 100;
const email = new Date(2026, 11, 21, 2, 57);
const num = v => typeof v === 'number' ? v : api.num_(v);

// linha (1-based) de um texto na coluna A
const acha = (aba, txt, desde = 1) => { for (let r = desde; r <= aba.l.length; r++) if (String((aba.l[r - 1][0] || {}).v || '').trim() === txt) return r; return -1; };
const listaNes = aba => { const h = acha(aba, 'RECURSO', acha(aba, 'TOTAL')); const o = []; for (let r = h + 1; r <= aba.l.length; r++) { const ne = String(((aba.l[r - 1] || [])[2] || {}).v || ''); if (/NE\d{6}/.test(ne)) o.push({ r, ne }); } return o; };

/* ---------- 1. textos ---------- */
igual(api.textoFonte_(email), '(recebido em 21DEZ; posição 20DEZ – atualizado automaticamente)', 'texto da fonte');
igual(api.trocarFonte_('Fonte: TG – "X" (recebido em 10DEZ; posição 09DEZ). Resto.', 'NOVO'), 'Fonte: TG – "X" NOVO. Resto.', 'troca a fonte');
igual(api.tituloSaldos_('NPA BABITONGA (UGR 785107) – SALDO DO TG DE 09DEZ (obs)', '20DEZ'), 'NPA BABITONGA (UGR 785107) – SALDO DO TG DE 20DEZ (obs)', 'título do Saldos');

/* ---------- 2. SITREP Empenhos ---------- */
const emp = api.interpretarTG_(F('tg_emp_21dez.json')).empenhos;
const ssE = new Planilha(F('empenhos.json'));
const antesE = {}; api.ABAS_OM_.forEach(om => { antesE[om.aba] = listaNes(ssE.getSheetByName(om.aba)).map(x => x.ne); });
const resE = api.atualizarPlanilhaLista_('empenhos', emp, email, ssE);
api.ABAS_OM_.forEach(om => {
  const aba = ssE.getSheetByName(om.aba), daUgr = emp.filter(x => x.ugr === om.ug);
  const nes = listaNes(aba);
  const soNaPlanilha = antesE[om.aba].filter(ne => !daUgr.some(x => x.ne === ne));
  igual(nes.length, daUgr.length + soNaPlanilha.length, om.aba + ': NE na lista = TG + só da planilha');
  const t = acha(aba, 'TOTAL');
  igual(aba.valor(t, 4, ssE), r2(daUgr.reduce((s, x) => s + x.emp, 0) + soNaPlanilha.length * 0), om.aba + ': TOTAL do quadro (fórmula) = empenhado do TG');
  igual(aba.valor(t, 7, ssE), r2(daUgr.reduce((s, x) => s + x.aliq, 0)), om.aba + ': TOTAL a liquidar = TG');
  igual(nes.every(x => aba.l[x.r - 1][9].f === '=G' + x.r + '-H' + x.r + '-I' + x.r), true, om.aba + ': fórmula do A LIQUIDAR em todas as linhas');
  igual(antesE[om.aba].every(ne => nes.some(x => x.ne === ne)), true, om.aba + ': nenhuma NE da planilha sumiu');
});
igual(resE.abas['NPa Babitonga'].novas, 1, 'Babitonga: 1 NE nova (2026NE004739)');
igual(resE.abas['NPa Babitonga'].mudaram >= 2, true, 'Babitonga: NE com valor novo contadas');
{ const b = ssE.getSheetByName('NPa Babitonga'), x = listaNes(b).find(y => y.ne === '2026NE004706'); igual(num(b.l[x.r - 1][6].v), 0, 'Babitonga: 2026NE004706 anulada no TG fica com empenhado 0'); }
const bab = ssE.getSheetByName('NPa Babitonga'), n4739 = listaNes(bab).find(x => x.ne === '2026NE004739');
igual(String(bab.l[n4739.r - 1][0].v), String(bab.l[n4739.r - 2][0].v), 'NE nova entra no fim do bloco do mesmo recurso');
igual(bab.l[n4739.r - 1][3].v instanceof Date, true, 'NE nova: emissão como data');
const resumoE = ssE.getSheetByName('RESUMO'), tR = acha(resumoE, 'TOTAL');
igual(resumoE.valor(tR, 7, ssE), r2(emp.reduce((s, x) => s + x.emp, 0)), 'RESUMO de Empenhos (fórmulas) = total do TG');
igual(/recebido em 21DEZ; posição 20DEZ/.test(bab.l[1][0].v), true, 'texto da fonte atualizado nas abas');
// correção à mão: muda um valor e o quadro e o RESUMO acompanham
const x0 = listaNes(bab)[0]; const antesTot = bab.valor(acha(bab, 'TOTAL'), 4, ssE), antesRes = resumoE.valor(tR, 7, ssE);
bab.l[x0.r - 1][6].v = num(bab.l[x0.r - 1][6].v) + 100;
igual(bab.valor(acha(bab, 'TOTAL'), 4, ssE), r2(antesTot + 100), 'correção à mão: TOTAL da aba recalcula');
igual(resumoE.valor(tR, 7, ssE), r2(antesRes + 100), 'correção à mão: RESUMO recalcula');
bab.l[x0.r - 1][6].v -= 100;
// rodar de novo com o mesmo TG não muda nada
const de2 = api.atualizarPlanilhaLista_('empenhos', emp, email, ssE);
igual(Object.values(de2.abas).reduce((s, a) => s + a.novas + a.mudaram, 0), 0, 'Empenhos: 2ª execução com o mesmo TG não muda nada');

/* ---------- 3. SITREP Restos a Pagar ---------- */
const rp = api.interpretarTG_(F('tg_rp_21dez.json')).rp;
const ssR = new Planilha(F('rp.json'));
const obsAntes = {}, descAntes = {};
api.ABAS_OM_.forEach(om => { const a = ssR.getSheetByName(om.aba); listaNes(a).forEach(x => { obsAntes[om.aba + x.ne] = a.l[x.r - 1][12] ? a.l[x.r - 1][12].v : ''; descAntes[om.aba + x.ne] = a.l[x.r - 1][5].v; }); });
const resR = api.atualizarPlanilhaLista_('rp', rp, email, ssR);
api.ABAS_OM_.forEach(om => {
  const aba = ssR.getSheetByName(om.aba), daUgr = rp.filter(x => x.ugr === om.ug), nes = listaNes(aba), t = acha(aba, 'TOTAL');
  const soPl = nes.filter(x => !daUgr.some(y => y.ne === x.ne));
  const aliqSoPl = soPl.reduce((s, x) => s + aba.valor(x.r, 12, ssR), 0);
  igual(aba.valor(t, 8, ssR), r2(daUgr.reduce((s, x) => s + x.aliq, 0) + aliqSoPl), om.aba + ': RP a liquidar (fórmula) = TG (+ NE só da planilha)');
  igual(nes.every(x => (obsAntes[om.aba + x.ne] === undefined) || ((aba.l[x.r - 1][12] || {}).v || '') === (obsAntes[om.aba + x.ne] || '')), true, om.aba + ': OBSERVAÇÃO preservada');
  igual(nes.every(x => descAntes[om.aba + x.ne] === undefined || aba.l[x.r - 1][5].v === descAntes[om.aba + x.ne]), true, om.aba + ': descrição preservada');
  igual(nes.every(x => (aba.valor(x.r, 12, ssR) > 0.004) === (aba.l[x.r - 1][0].bg === '#fce4d6')), true, om.aba + ': salmão = tem a liquidar');
});
const resumoR = ssR.getSheetByName('RESUMO'), tRR = acha(resumoR, 'TOTAL');
igual(resumoR.valor(tRR, 7, ssR) > 0, true, 'RESUMO do RP calcula');
console.log('RP:', JSON.stringify(resR.abas));

/* ---------- 4. SITREP Saldos ---------- */
const cred = api.interpretarCreditoTG_(F('tg_credito_21dez.json'));
igual(cred.ugrs, ['785100', '785101', '785106', '785107', '785120'], 'Crédito: 5 UGRs');
igual(Object.values(cred.celulas).some(c => /^B4410[15]/.test(c.pi)), false, 'Crédito: alimentação fora');
igual(api.interpretarCreditoTG_(F('tg_rp_21dez.json')), null, 'Crédito: RP não é confundido');
const ssS = new Planilha(F('saldos.json'));
const manual = {}; api.ABAS_OM_.forEach(om => { const a = ssS.getSheetByName(om.aba); a.l.forEach((l, i) => { if (l[5] && /^[A-Z0-9]{11}$/.test(String(l[5].v))) manual[om.aba + i] = [8, 9, 10, 12].map(c => l[c] ? l[c].v : ''); }); });
const resS = api.atualizarSaldos_(cred, email, ssS);
console.log('Saldos:', JSON.stringify(resS));
api.ABAS_OM_.forEach(om => {
  const aba = ssS.getSheetByName(om.aba);
  const t = aba.l.findIndex(l => l[5] && l[5].v === 'TOTAL') + 1;
  const tg = r2(Object.values(cred.celulas).filter(c => c.ugr === om.ug).reduce((s, c) => s + c.saldo, 0));
  igual(aba.valor(t, 8, ssS), tg, om.aba + ': TOTAL do SALDO (fórmula) = Crédito Disponível do TG');
  igual(/SALDO DO TG DE 20DEZ/.test(aba.l[0][0].v), true, om.aba + ': título com a data do TG');
  igual(aba.l[t - 1][7].f.indexOf('=SUM(H') === 0, true, om.aba + ': TOTAL com fórmula');
  // colunas digitadas (residual, empenhado, em processo, movimentação) não mudam de valor
  let mexeu = 0;
  aba.l.forEach((l, i) => { const k = om.aba + i; if (manual[k]) [8, 9, 10].forEach((c, j) => { if (Math.abs(num(l[c].v) - num(manual[k][j])) > 0.004) mexeu++; }); });
  igual(mexeu, 0, om.aba + ': residual, empenhado e em processo intactos');
});
const de2S = api.atualizarSaldos_(cred, email, ssS);
igual(Object.values(de2S).reduce((s, a) => s + a.mudaram + a.novas, 0), 0, 'Saldos: 2ª execução com o mesmo TG não muda nada');

console.log(`${ok} testes ok, ${falhas} falharam`);
process.exit(falhas ? 1 : 0);
