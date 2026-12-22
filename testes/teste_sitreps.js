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
const email = new Date('2026-12-21T06:03:00Z'); // 03:03 em Brasília, a hora em que o TG manda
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
igual(Object.values(de2S.abas).reduce((s, a) => s + a.mudaram + a.novas, 0), 0, 'Saldos: 2ª execução com o mesmo TG não muda nada');


/* ---------- 5. linha digitada sem NE, NE repetida, célula repetida, OM ausente ---------- */
{
  const f = F('empenhos.json'), m = f['GPNSUL'], cab = m.findIndex(l => l[0] === 'RECURSO' && l[2] === 'NE'), larg = m[0].length;
  const linha = o => { const l = Array(larg).fill(''); Object.keys(o).forEach(c => { l[c] = o[c]; }); return l; };
  m.splice(cab + 3, 0, linha({ 0: m[cab + 1][0], 5: 'AGUARDANDO NE – SOLEMP 170', 6: 1000 }));
  m.splice(cab + 5, 0, linha({}));                                      // linha em branco no meio
  m.push(linha({ 0: 'FC – Funcionamento', 5: 'SEM NE NO FIM DA LISTA', 6: 50 }));
  const ss = new Planilha(f), a = ss.getSheetByName('GPNSUL');
  a.l[cab + 3][5].bg = '#00ff00';
  const total = r2(emp.filter(x => x.ugr === '785100').reduce((s, x) => s + x.emp, 0));
  for (let vez = 1; vez <= 2; vez++) {
    const r = api.atualizarPlanilhaLista_('empenhos', emp, email, ss);
    igual(a.l.filter(l => l[5] && /AGUARDANDO NE|SEM NE NO FIM/.test(l[5].v)).map(l => num(l[6].v)), [1000, 50], 'linhas digitadas sem NE ficam, com o valor (' + vez + 'ª vez)');
    igual(a.valor(acha(a, 'TOTAL'), 4, ss), r2(total + 1050), 'linhas digitadas sem NE entram no TOTAL (' + vez + 'ª vez)');
    igual(r.avisos, [], 'sem avisos');
  }
}
{
  // NE nova entra no meio: a cor da linha de baixo desce junto com ela
  const ss = new Planilha(F('empenhos.json')), a = ss.getSheetByName('NPa Babitonga');
  const ultimas = listaNes(a), alvo = ultimas[ultimas.length - 1]; a.l[alvo.r - 1][5].bg = '#00ff00';
  api.atualizarPlanilhaLista_('empenhos', emp, email, ss);
  const depois = listaNes(a).find(x => x.ne === alvo.ne);
  igual(a.l[depois.r - 1][5].bg, '#00ff00', 'a cor acompanha a NE quando entra linha nova');
}
{
  const f = F('empenhos.json'), m = f['GPNSUL'], i = m.findIndex(l => /^2026NE/.test(l[2])); m.splice(i + 1, 0, m[i].slice());
  const ss = new Planilha(f), r = api.atualizarPlanilhaLista_('empenhos', emp, email, ss), a = ss.getSheetByName('GPNSUL');
  igual(a.valor(acha(a, 'TOTAL'), 4, ss), r2(emp.filter(x => x.ugr === '785100').reduce((s, x) => s + x.emp, 0)), 'NE repetida não conta em dobro');
  igual(r.avisos.length, 1, 'NE repetida gera aviso');
}
{
  const totalS = (ss, aba) => { const a = ss.getSheetByName(aba); return a.valor(a.l.findIndex(l => l[5] && l[5].v === 'TOTAL') + 1, 8, ss); };
  const chave = '785100|236885|3050000144|339039|G471MN501L0';
  const com = (saldo, ugrs) => { const c = JSON.parse(JSON.stringify(cred)); c.celulas[chave] = Object.assign({ ugr: '785100', esf: '1', ptres: '236885', fr: '3050000144', nd: '339039', pi: 'G471MN501L0' }, { saldo }); if (ugrs) { c.ugrs = ugrs; Object.keys(c.celulas).forEach(k => { if (ugrs.indexOf(k.slice(0, 6)) < 0) delete c.celulas[k]; }); } return c; };
  const base = r2(Object.values(cred.celulas).filter(c => c.ugr === '785100').reduce((s, c) => s + c.saldo, 0));
  const ss = new Planilha(F('saldos.json')), r = api.atualizarSaldos_(com(500), email, ss);
  igual(totalS(ss, 'GPNSUL'), r2(base + 500), 'célula repetida (linhas 26 e 27) conta uma vez só');
  igual(r.avisos.some(a => /linhas 26 e 27/.test(a)), true, 'célula repetida gera aviso com as linhas');
  const s2 = new Planilha(F('saldos.json')), a26 = s2.getSheetByName('GPNSUL'); a26.l[25][7].v = 200; a26.l[26][7].v = 300;
  api.atualizarSaldos_(com(500), email, s2);
  igual([a26.l[25][7].v, a26.l[26][7].v], [200, 300], 'célula dividida à mão que já soma o TG não é mexida');
  // OM ausente
  const s3 = new Planilha(F('saldos.json')), semM = com(0, ['785100', '785101', '785106', '785107']), r3 = api.atualizarSaldos_(semM, email, s3), mea = s3.getSheetByName('NApOc Mearim');
  igual(num(totalS(s3, 'NApOc Mearim')), 228.5, 'OM ausente: saldo antigo mantido');
  igual(/TG DE 09DEZ.* ⚠ OM NÃO VEIO NO TG DE 20DEZ/.test(mea.l[0][0].v), true, 'OM ausente: aviso no título');
  igual(r3.avisos.some(a => /Mearim não veio/.test(a)), true, 'OM ausente: aviso no resultado');
  api.atualizarSaldos_(semM, email, s3);
  igual(mea.l[0][0].v.split('NÃO VEIO').length, 2, 'OM ausente: o aviso não se repete');
  api.atualizarSaldos_(cred, email, s3);
  igual(/NÃO VEIO/.test(mea.l[0][0].v), false, 'OM voltou: o aviso sai do título');
}

/* ---------- 6. execução inteira, com Gmail e Drive de mentira ---------- */
function mundo() {
  const g = { props: {}, caixa: [], planilhas: {}, falhar: {}, log: [], conversoes: 0, tranca: true };
  const ids = carregar().EXERCICIOS['2026'];
  g.planilhas[ids.empenhos] = new Planilha(F('empenhos.json')); g.planilhas[ids.rp] = new Planilha(F('rp.json')); g.planilhas[ids.saldos] = new Planilha(F('saldos.json'));
  g.emp = g.planilhas[ids.empenhos]; g.rp = g.planilhas[ids.rp]; g.sal = g.planilhas[ids.saldos]; g.ids = ids;
  g.email = (id, quando, assunto, matriz) => g.caixa.push({ getId: () => id, getDate: () => new Date(quando), getSubject: () => assunto, getAttachments: () => [{ getName: () => assunto + '.xlsx', copyBlob: () => ({ setContentType() { }, matriz, id }) }] });
  g.api = carregar({
    LockService: { getScriptLock: () => ({ tryLock: () => g.tranca, releaseLock() { } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => g.props[k] || null, setProperty: (k, v) => { g.props[k] = v; } }) },
    GmailApp: { search: () => g.caixa.map(m => ({ getMessages: () => [m] })) },
    Drive: { Files: { create: (x, blob) => { g.conversoes++; if (g.falhar[blob.id]) throw new Error('conversão recusada'); g.planilhas['tmp' + blob.id] = { getSheets: () => [{ getDataRange: () => ({ getValues: () => blob.matriz }) }] }; return { id: 'tmp' + blob.id }; } } },
    DriveApp: { getFileById: () => ({ setTrashed() { } }) },
    SpreadsheetApp: { flush() { }, openById: id => { if (!g.planilhas[id]) throw new Error('sem acesso à planilha'); return g.planilhas[id]; } },
    Logger: { log: t => g.log.push(String(t)) }
  });
  g.auto = () => { try { g.api.atualizarSitrepsAutomatico(); return ''; } catch (e) { return e.message; } };
  g.registro = ss => { const a = ss.getSheetByName('ATUALIZAÇÕES'); return a ? a.l.slice(1).map(l => l[2].v) : []; };
  g.foto = ss => JSON.stringify(ss.abas.filter(a => a.nome !== 'ATUALIZAÇÕES').map(a => a.l.map(l => l.map(c => [c.v, c.f]))));
  return g;
}
const tE = F('tg_emp_21dez.json'), tR2 = F('tg_rp_21dez.json'), tC = F('tg_credito_21dez.json'), tH = F('tg_hist_21dez.json');
const A = { e: 'EMPENHOS À LIQ, LIQ E PG 2026 - GPNSUL E NAVIOS SUBORDINADOS', r: 'RESTOS A PAGAR - GPNSUL E NAVIOS', c: 'CRÉDITO DISPONÍVEL - GPNSUL E NAVIOS', h: 'HISTÓRICO DE RECURSOS EMPENHADOS - GPNSUL E NAVIOS' };
{
  const g = mundo();
  g.email('e20', '2026-12-20T06:03:58Z', A.e, tE); g.email('e21', '2026-12-21T06:03:58Z', A.e, tE);
  g.email('r21', '2026-12-21T06:03:07Z', A.r, tR2); g.email('c21', '2026-12-21T06:03:35Z', A.c, tC); g.email('h21', '2026-12-21T06:04:00Z', A.h, tH);
  igual(g.auto(), '', 'execução: sem erro');
  igual(g.conversoes, 3, 'execução: só abre o mais novo de cada relatório e pula o Histórico');
  igual([g.registro(g.emp).length, g.registro(g.rp).length, g.registro(g.sal).length], [1, 1, 1], 'execução: uma linha na aba ATUALIZAÇÕES de cada planilha');
  igual(/posição 20DEZ/.test(g.registro(g.emp)[0]), true, 'execução: a posição é a da véspera em Brasília');
  g.auto(); igual(g.conversoes, 3, 'hora seguinte: nada é relido');
  igual(/^Atualizado:/.test(g.api.atualizarSitrepsAgora()), true, 'menu: devolve o que fez');
  igual(g.conversoes, 6, 'menu: relê o mais novo de cada um');
}
{
  // anexo que falha: não é dado como lido, tenta de novo, registra e desiste na 5ª
  const g = mundo(); g.email('r21', '2026-12-21T06:03:07Z', A.r, tR2); g.email('c21', '2026-12-21T06:03:35Z', A.c, tC); g.falhar.r21 = true;
  const antes = g.foto(g.rp);
  igual(/conversão recusada/.test(g.auto()), true, 'falha: a execução termina com erro');
  igual(g.foto(g.rp), antes, 'falha: a planilha não muda');
  igual(/ERRO, tentativa 1 de 5/.test(g.registro(g.rp)[0]), true, 'falha: escrita na aba ATUALIZAÇÕES');
  igual(g.registro(g.sal).length, 1, 'falha num relatório não impede os outros');
  igual(/^NÃO ATUALIZOU/.test(g.api.atualizarSitrepsAgora()), true, 'falha: o menu diz que não atualizou');
  g.falhar = {}; igual(g.auto(), '', 'falha resolvida: a tentativa seguinte grava'); igual(/posição 20DEZ/.test(g.registro(g.rp)[0]), true, 'falha resolvida: registrada');
  const h = mundo(); h.email('r21', '2026-12-21T06:03:07Z', A.r, tR2); h.falhar.r21 = true;
  for (let i = 0; i < 8; i++) h.auto(); igual(h.conversoes, 5, 'falha: para depois de 5 tentativas');
}
{
  // sem acesso à planilha do RP: o erro aparece em outra planilha
  const g = mundo(); delete g.planilhas[g.ids.rp]; g.email('r21', '2026-12-21T06:03:07Z', A.r, tR2);
  igual(/sem acesso/.test(g.auto()), true, 'sem acesso: erro'); igual(/sem acesso/.test(g.registro(g.sal)[0]), true, 'sem acesso: registrado no Saldos');
  const v = mundo(); igual(/Nenhum e-mail do TG/.test(v.api.atualizarSitrepsAgora()), true, 'menu em conta sem os e-mails: avisa');
  v.tranca = false; igual(/em andamento/.test(v.api.atualizarSitrepsAgora()), true, 'menu com outra execução rodando: avisa');
  const w = mundo(); w.email('x', '2026-12-21T06:03:07Z', A.e, [['EMPENHOS'], [], ['UG Responsável', '', 'PI', '', 'NE CCor', '23'], ['785100', 'UG', 'G471FC501L0', '', '-9', 10]]);
  igual(/não reconhecido/.test(w.auto()), true, 'relatório com NE = -9: erro em vez de silêncio');
}
{
  // e-mail velho que só agora deu certo não passa por cima de um mais novo
  const g = mundo(); g.email('r21', '2026-12-21T06:03:07Z', A.r, tR2); g.auto(); const foto = g.foto(g.rp);
  g.caixa.length = 0; g.email('r20', '2026-12-20T06:03:07Z', A.r, tR2.map(l => l.map(c => typeof c === 'number' ? c * 2 : c)));
  g.auto(); igual(g.foto(g.rp), foto, 'e-mail mais antigo não sobrescreve o mais novo');
}
{
  // virada do ano
  const g = mundo(), v = (id, q) => { g.email('e' + id, q + 'T06:03:58Z', A.e, tE); g.email('r' + id, q + 'T06:03:07Z', A.r, tR2); g.email('c' + id, q + 'T06:03:35Z', A.c, tC); };
  v('0101', '2027-01-01'); igual(g.auto(), '', '1º de janeiro: sem erro');
  igual(/TG DE 31DEZ/.test(g.sal.getSheetByName('GPNSUL').l[0][0].v), true, '1º de janeiro: a posição 31DEZ ainda fecha 2026');
  const fotos = [g.emp, g.rp, g.sal].map(g.foto);
  v('0201', '2027-01-02'); v('0301', '2027-01-03'); igual(g.auto(), '', '3 de janeiro: sem erro');
  igual([g.emp, g.rp, g.sal].map(g.foto), fotos, '2027: nenhuma planilha de 2026 muda');
  igual(g.registro(g.sal)[0].indexOf('exercício 2027') > 0, true, '2027: aviso na aba ATUALIZAÇÕES');
  const n = g.registro(g.sal).length; v('0401', '2027-01-04'); g.auto(); igual(g.registro(g.sal).length, n, '2027: o aviso não se repete todo dia');
  igual(/Nada foi gravado/.test(g.api.atualizarSitrepsAgora()), true, '2027: o menu avisa');
  // com planilhas de 2027 cadastradas, relatório que ainda traz NE de 2026 é recusado
  g.api.EXERCICIOS['2027'] = { empenhos: 'E27', rp: 'R27', saldos: 'S27' }; g.planilhas.E27 = new Planilha(F('empenhos.json')); g.planilhas.R27 = new Planilha(F('rp.json')); g.planilhas.S27 = new Planilha(F('saldos.json'));
  v('0501', '2027-01-05'); igual(/não são do exercício 2027/.test(g.auto()), true, '2027: relatório de empenhos com filtro de 2026 é recusado');
  igual([g.emp, g.rp, g.sal].map(g.foto), fotos, '2027 cadastrado: 2026 continua congelada');
  igual(/TG DE 04JAN/.test(g.planilhas.S27.getSheetByName('GPNSUL').l[0][0].v), true, '2027 cadastrado: grava na planilha de 2027');
}

console.log(`${ok} testes ok, ${falhas} falharam`);
process.exit(falhas ? 1 : 0);
