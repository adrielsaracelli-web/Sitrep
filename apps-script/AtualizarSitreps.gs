/**
 * AtualizarSitreps.gs — SITREP Logística · atualização automática das planilhas SITREP pelos e-mails do TG (v2, 22/12/2026)
 *
 * De hora em hora lê os e-mails novos do Tesouro Gerencial (naoresponda@serpro.gov.br) no Gmail do gns40 e
 * atualiza no lugar, mantendo abas, cores e colunas digitadas:
 *   - SITREP Empenhos           ← "EMPENHOS À LIQ, LIQ E PG"
 *   - SITREP Restos a Pagar     ← "RESTOS A PAGAR"   (descrição e OBSERVAÇÃO não são tocadas)
 *   - SITREP Saldos             ← "CRÉDITO DISPONÍVEL" (só a coluna SALDO, o título e o TOTAL; mudança = linha salmão com ⚠)
 *   O Histórico de Recursos não é tocado.
 *
 * No mesmo projeto do Apps Script precisam estar o LeituraTG.gs (lê o anexo) e o Recursos.gs (recurso de cada PI).
 *
 * Regras:
 *   - Cada planilha é de um exercício (EXERCICIOS). O TG com posição de 2027 nunca entra na planilha de 2026: sem
 *     planilha de 2027 cadastrada, nada é gravado e fica um aviso.
 *   - E-mail só é dado como lido depois de gravado. Se falhar, tenta de novo na hora seguinte (até 5 vezes), escreve o
 *     erro na aba ATUALIZAÇÕES da planilha e a execução termina com erro, para o Google avisar o dono do script.
 *   - E-mail mais antigo nunca sobrescreve um mais novo.
 *   - NE que já está na aba: troca só os valores (empenhado, liq. a pagar, pago / inscrito … liq. a pagar).
 *     O RECURSO, a descrição e a observação da linha ficam como estão.
 *   - NE nova: entra no fim do bloco do seu recurso, com a fórmula do A LIQUIDAR e a formatação da linha de cima.
 *   - NE que sumiu do TG e linha digitada sem NE: ficam como estão.
 *   - Quadro por recurso, linha TOTAL e RESUMO são refeitos com fórmulas (SUMIF) sobre a lista inteira: valor corrigido
 *     à mão ou NE digitada em qualquer ponto da lista entram nos totais na hora, sem esperar o script.
 *   - RP: linhas com saldo a liquidar ficam em salmão.
 */

/**
 * Planilhas de cada exercício (o ID é o trecho do endereço entre /d/ e /edit).
 * Em janeiro: criar as planilhas de 2027 e acrescentar aqui  '2027': { empenhos: '…', rp: '…', saldos: '…' }
 */
var EXERCICIOS = {
  '2026': {
    empenhos: '1eDpgBjuBrvna6LwioUXUpZtjz1NwRmsml9qS90XUQw4',
    rp: '11pSAPxsUDHsHzJNBwNq7he99jRxYAOSOPL4r7Nct2aM',
    saldos: '1Jl4m1z2PPv1wvPH8fAiaEHjDbMYAKX3NkQi20voSHhU'
  }
};

var SITREP_CFG = {
  consultaGmail: 'from:naoresponda@serpro.gov.br has:attachment (filename:xlsx OR filename:csv) newer_than:10d',
  propEstado: 'SITREP_ESTADO',
  tentativas: 5,
  abaLog: 'ATUALIZAÇÕES',
  linhasLog: 60,
  salmao: '#fce4d6'
};
var ABAS_OM_ = [
  { ug: '785100', aba: 'GPNSUL' }, { ug: '785101', aba: 'RbAM Tritão' }, { ug: '785106', aba: 'NPa Benevente' },
  { ug: '785107', aba: 'NPa Babitonga' }, { ug: '785120', aba: 'NApOc Mearim' }
];
var MESES_ = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];

/* ====================================================================================
   Execução (Google)
   ==================================================================================== */

/** Menu / botão: relê o e-mail mais recente de cada relatório, mesmo que já tenha sido lido. Devolve o texto do resultado. */
function atualizarSitrepsAgora() {
  var r = atualizarSitreps_(true);
  Logger.log(r.texto);
  return r.texto;
}

/** Gatilho de hora em hora. Com erro, termina em falha: o Google manda o aviso por e-mail ao dono do script. */
function atualizarSitrepsAutomatico() {
  var r = atualizarSitreps_(false);
  Logger.log(r.texto);
  if (r.erros.length) throw new Error(r.erros.join(' | '));
}

function ativarSitrepsAutomatico() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (/^atualizarSitreps/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('atualizarSitrepsAutomatico').timeBased().everyHours(1).create();
  Logger.log('Atualização automática das planilhas SITREP ativada (de hora em hora).');
}

/** Devolve {feitos:[], avisos:[], erros:[], texto}. */
function atualizarSitreps_(forcar) {
  var out = { feitos: [], avisos: [], erros: [], texto: '' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { out.avisos.push('Outra atualização está em andamento. Tente de novo em alguns minutos.'); out.texto = textoResultado_(out); return out; }
  try {
    var props = PropertiesService.getScriptProperties();
    var estado = lerEstado_(props.getProperty(SITREP_CFG.propEstado), Date.now());
    var msgs = [];
    GmailApp.search(SITREP_CFG.consultaGmail, 0, 50).forEach(function (t) {
      t.getMessages().forEach(function (m) { msgs.push({ id: m.getId(), data: m.getDate(), assunto: m.getSubject(), m: m }); });
    });
    if (!msgs.length) out.avisos.push('Nenhum e-mail do TG nos últimos 10 dias no Gmail desta conta. O menu só funciona para quem está logado no gns40.');
    var plano = escolherMensagens_(msgs, estado, forcar === true);
    plano.superadas.forEach(function (x) { estado.lidos[x.id] = x.data.getTime(); });
    plano.ler.forEach(function (x) {
      try {
        lerMensagem_(x, estado, out);
        estado.lidos[x.id] = x.data.getTime();
        delete estado.falhas[x.id];
      } catch (err) {
        estado.falhas[x.id] = { n: ((estado.falhas[x.id] || {}).n || 0) + 1, t: x.data.getTime() };
        var texto = x.assunto + ' (' + dataCurta_(x.data) + '): ' + String(err && err.message || err);
        out.erros.push(texto);
        registrarErro_(x, 'ERRO, tentativa ' + estado.falhas[x.id].n + ' de ' + SITREP_CFG.tentativas + ': ' + String(err && err.message || err));
      }
      props.setProperty(SITREP_CFG.propEstado, JSON.stringify(estado));
    });
    props.setProperty(SITREP_CFG.propEstado, JSON.stringify(estado));
  } finally { lock.releaseLock(); }
  out.texto = textoResultado_(out);
  return out;
}

/** Lê os anexos de um e-mail e grava. Qualquer problema vira erro (quem chama registra e tenta de novo). */
function lerMensagem_(x, estado, out) {
  var esperado = tipoPeloAssunto_(x.assunto), achou = false;
  if (esperado === 'historico') return;
  x.m.getAttachments().forEach(function (a) {
    if (!/\.(xlsx|csv)$/i.test(a.getName())) return;
    var matriz = /\.csv$/i.test(a.getName()) ? Utilities.parseCsv(a.getDataAsString('UTF-8')) : matrizDoXlsx_(a.copyBlob());
    var cred = interpretarCreditoTG_(matriz), r = cred ? null : interpretarTG_(matriz);
    var tipo = cred ? 'saldos' : r.tipo;
    if (tipo === 'historico') { achou = true; return; }
    if (tipo === 'outro') { if (esperado) throw new Error('relatório não reconhecido (' + r.aviso + ')'); return; }
    achou = true;
    gravarRelatorio_(tipo, cred || r[tipo], x, estado, out);
  });
  if (esperado && !achou) throw new Error('e-mail sem anexo que o script reconheça');
}

/** Grava um relatório na planilha do exercício dele. */
function gravarRelatorio_(tipo, dados, x, estado, out) {
  var ex = exercicioDaPosicao_(x.data), chave = tipo + '|' + ex, id = (EXERCICIOS[ex] || {})[tipo];
  if (!id) {
    var aviso = NOMES_TIPO_[tipo] + ': o TG já é do exercício ' + ex + ' e não há planilha cadastrada para ele. Nada foi gravado.';
    out.avisos.push(aviso);
    if (!estado.avisados[chave]) { registrarErro_(x, aviso); estado.avisados[chave] = 1; }
    return;
  }
  if ((estado.aplicados[chave] || 0) > x.data.getTime()) return; // já há um retrato mais novo gravado
  if (tipo !== 'saldos') validarExercicio_(tipo, dados, ex);
  var ss = SpreadsheetApp.openById(id);
  var res = tipo === 'saldos' ? atualizarSaldos_(dados, x.data, ss) : atualizarPlanilhaLista_(tipo, dados, x.data, ss);
  estado.aplicados[chave] = x.data.getTime();
  var linha = NOMES_TIPO_[tipo] + ' (posição ' + posicaoTexto_(x.data) + '): ' + resumoAbas_(res.abas);
  out.feitos.push(linha);
  res.avisos.forEach(function (a) { out.avisos.push(NOMES_TIPO_[tipo] + ': ' + a); });
  registrarNaPlanilha_(ss, x, linha + (res.avisos.length ? '\n⚠ ' + res.avisos.join('\n⚠ ') : ''), res.avisos.length > 0);
}

/** Aba ATUALIZAÇÕES da planilha: a execução mais nova em cima. */
function registrarNaPlanilha_(ss, x, texto, alerta) {
  var sh = ss.getSheetByName(SITREP_CFG.abaLog);
  if (!sh) {
    sh = ss.insertSheet(SITREP_CFG.abaLog, ss.getSheets().length);
    sh.getRange(1, 1, 1, 3).setValues([['LIDO EM', 'E-MAIL DO TG', 'RESULTADO']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.setColumnWidth(1, 130); sh.setColumnWidth(2, 330); sh.setColumnWidth(3, 700);
  }
  sh.insertRowsAfter(1, 1);
  sh.getRange(2, 1, 1, 3).setValues([[dataHora_(new Date()), x.assunto + ' (' + dataHora_(x.data) + ')', texto]])
    .setFontWeight('normal').setWrap(true).setBackground(alerta ? SITREP_CFG.salmao : null);
  var n = sh.getLastRow();
  if (n > SITREP_CFG.linhasLog + 1) sh.deleteRows(SITREP_CFG.linhasLog + 2, n - SITREP_CFG.linhasLog - 1);
}

/** Erro: na planilha do relatório; se ela não abrir, em outra do mesmo exercício. */
function registrarErro_(x, texto) {
  var anos = Object.keys(EXERCICIOS).sort(), cfg = EXERCICIOS[exercicioDaPosicao_(x.data)] || EXERCICIOS[anos[anos.length - 1]];
  var ids = [cfg[tipoPeloAssunto_(x.assunto)], cfg.saldos, cfg.empenhos, cfg.rp].filter(Boolean);
  for (var i = 0; i < ids.length; i++) {
    try { registrarNaPlanilha_(SpreadsheetApp.openById(ids[i]), x, texto, true); return; }
    catch (err) { Logger.log('Não consegui registrar em ' + ids[i] + ': ' + err); }
  }
}

/** Confere o TOTAL que a planilha calculou com a soma feita pelo script. */
function conferirTotal_(sh, linha, coluna, esperado) {
  SpreadsheetApp.flush();
  var v = sh.getRange(linha, coluna).getValue();
  if (typeof v !== 'number' || Math.abs(v - esperado) > 0.011)
    throw new Error('aba ' + sh.getName() + ': o TOTAL calculado pela planilha (' + v + ') não bate com o do script (' + brlB_(esperado) + ')');
}

/* ====================================================================================
   Funções puras da execução (testadas em Node)
   ==================================================================================== */

var NOMES_TIPO_ = { empenhos: 'Empenhos', rp: 'Restos a Pagar', saldos: 'Saldos' };

/** pura · qual relatório o assunto anuncia ('' = desconhecido) */
function tipoPeloAssunto_(assunto) {
  var a = normB_(assunto);
  if (/HISTORICO/.test(a)) return 'historico';
  if (/CREDITO DISPONIVEL/.test(a)) return 'saldos';
  if (/RESTOS A PAGAR/.test(a)) return 'rp';
  if (/EMPENHOS/.test(a)) return 'empenhos';
  return '';
}

/** pura · data e hora de Brasília (UTC−3, sem horário de verão), qualquer que seja o fuso do projeto */
function emBrasilia_(d) {
  var x = new Date(d.getTime() - 3 * 36e5);
  return { ano: x.getUTCFullYear(), mes: x.getUTCMonth(), dia: x.getUTCDate(), hora: x.getUTCHours(), min: x.getUTCMinutes() };
}
function dois_(n) { return (n < 10 ? '0' : '') + n; }
function dataCurta_(d) { var b = emBrasilia_(d); return dois_(b.dia) + MESES_[b.mes]; }
function dataHora_(d) { var b = emBrasilia_(d); return dois_(b.dia) + '/' + dois_(b.mes + 1) + '/' + b.ano + ' ' + dois_(b.hora) + ':' + dois_(b.min); }

/** pura · a posição do TG é o dia anterior ao do e-mail */
function posicao_(dataEmail) { return new Date(dataEmail.getTime() - 864e5); }
function posicaoTexto_(dataEmail) { return dataCurta_(posicao_(dataEmail)); }
function exercicioDaPosicao_(dataEmail) { return String(emBrasilia_(posicao_(dataEmail)).ano); }

/** pura · recusa relatório de outro exercício (ex.: filtro do TG virou o ano antes ou depois da planilha) */
function validarExercicio_(tipo, nes, ex) {
  if (!nes.length) throw new Error('relatório sem nenhuma NE');
  var fora = nes.filter(function (x) { var a = x.ne.slice(0, 4); return tipo === 'rp' ? a >= ex : a !== ex; });
  if (fora.length) throw new Error(fora.length + ' NE não são do exercício ' + ex + ' (ex.: ' + fora[0].ne + '). Nada foi gravado');
}

/** pura · estado guardado entre execuções; esquece e-mails com mais de 15 dias */
function lerEstado_(json, agora) {
  var e;
  try { e = JSON.parse(json || '{}') || {}; } catch (err) { e = {}; }
  ['lidos', 'falhas', 'aplicados', 'avisados'].forEach(function (k) { e[k] = e[k] || {}; });
  var limite = agora - 15 * 864e5;
  Object.keys(e.lidos).forEach(function (id) { if (e.lidos[id] < limite) delete e.lidos[id]; });
  Object.keys(e.falhas).forEach(function (id) { if (e.falhas[id].t < limite) delete e.falhas[id]; });
  return e;
}

/**
 * pura · de cada relatório e exercício só interessa o e-mail mais novo; os anteriores estão superados.
 * Sem forçar, ficam de fora os já lidos e os que falharam o número máximo de vezes.
 */
function escolherMensagens_(msgs, estado, forcar) {
  var novo = {}, out = { ler: [], superadas: [] };
  msgs.slice().sort(function (a, b) { return a.data - b.data; }).forEach(function (x) {
    var k = normB_(x.assunto) + '|' + exercicioDaPosicao_(x.data);
    if (novo[k]) out.superadas.push(novo[k]);
    novo[k] = x;
  });
  Object.keys(novo).forEach(function (k) {
    var x = novo[k];
    if (forcar || (!estado.lidos[x.id] && ((estado.falhas[x.id] || {}).n || 0) < SITREP_CFG.tentativas)) out.ler.push(x);
  });
  out.ler.sort(function (a, b) { return a.data - b.data; });
  return out;
}

function resumoAbas_(abas) {
  var novas = 0, mudaram = 0;
  Object.keys(abas).forEach(function (a) { novas += abas[a].novas; mudaram += abas[a].mudaram; });
  return novas || mudaram ? mudaram + ' linhas com valor novo e ' + novas + ' linhas novas' : 'nenhuma mudança';
}

function textoResultado_(out) {
  var l = [];
  if (out.erros.length) l.push('NÃO ATUALIZOU:\n' + out.erros.join('\n'));
  if (out.feitos.length) l.push('Atualizado:\n' + out.feitos.join('\n'));
  if (out.avisos.length) l.push('Atenção:\n' + out.avisos.join('\n'));
  return l.length ? l.join('\n\n') : 'Nenhum e-mail novo do TG.';
}

/* ====================================================================================
   Empenhos e Restos a Pagar
   ==================================================================================== */

/** Atualiza uma planilha (Empenhos ou RP) inteira com as NE do TG. Devolve {abas, avisos}. */
function atualizarPlanilhaLista_(tipo, nesTG, dataEmail, ss) {
  var res = { tipo: tipo, abas: {}, avisos: [] }, somas = {};
  ABAS_OM_.forEach(function (om) {
    var daOm = nesTG.filter(function (x) { return x.ugr === om.ug; }), sh = ss.getSheetByName(om.aba);
    if (!sh) { res.avisos.push('a planilha não tem a aba ' + om.aba); return; }
    if (!daOm.length) res.avisos.push(om.aba + ' não veio no relatório: valores mantidos como estavam');
    var r = atualizarAbaLista_(sh, tipo, daOm);
    res.abas[om.aba] = { novas: r.novas, mudaram: r.mudaram, total: r.nTotal };
    r.avisos.forEach(function (a) { res.avisos.push(om.aba + ': ' + a); });
    somas[om.aba] = r.quadro;
  });
  var resumo = ss.getSheetByName('RESUMO');
  if (resumo) atualizarResumo_(resumo, tipo, somas);
  var texto = textoFonte_(dataEmail);
  ss.getSheets().forEach(function (sh) {
    var c = sh.getRange(2, 1), v = String(c.getValue() || '');
    if (/^Fonte:/.test(v)) c.setValue(trocarFonte_(v, texto));
  });
  return res;
}

/** Uma aba de OM: ajusta o nº de linhas do quadro e da lista, grava valores, fórmulas e cores. */
function atualizarAbaLista_(sh, tipo, nesTG) {
  var L = LAYOUT_[tipo];
  var m = sh.getDataRange().getValues();
  var pos = acharBlocos_(m);
  var atual = m.slice(pos.lista1, pos.listaFim + 1);
  var plano = planejarLista_(tipo, atual, nesTG);
  var quadroAtual = m.slice(pos.quadro1, pos.total).map(function (l) { return String(l[0]).trim(); });
  var recursos = planejarQuadro_(quadroAtual, plano.linhas);

  // 1) quadro: mesmo número de linhas que recursos
  var dq = recursos.length - (pos.total - pos.quadro1);
  ajustarLinhas_(sh, pos.quadro1 + 1, pos.total - pos.quadro1, recursos.length);
  pos = deslocar_(pos, dq, pos.quadro1);
  // 2) lista: cada NE nova ganha a sua linha no lugar certo, para cor e comentário das outras não saírem do lugar
  var l1 = pos.lista1 + 1, lN = pos.lista1 + plano.linhas.length; // 1-based
  for (var i = 0; i < plano.linhas.length; i++) {
    if (!plano.linhas[i].nova) continue;
    var n = 1;
    while (i + n < plano.linhas.length && plano.linhas[i + n].nova) n++;
    sh.insertRowsAfter(l1 + i - 1, n);
    i += n - 1;
  }
  if (plano.linhas.length) {
    sh.getRange(l1, 1, plano.linhas.length, L.ncol).setValues(plano.linhas.map(function (x) { return linhaParaPlanilha_(tipo, x); }));
    sh.getRange(l1, L.colAliq, plano.linhas.length, 1).setFormulas(plano.linhas.map(function (x, i) { return [x.vazia ? '' : formulaAliq_(tipo, l1 + i)]; }));
    if (tipo === 'rp') sh.getRange(l1, 1, plano.linhas.length, L.ncol).setBackgrounds(plano.linhas.map(function (x) {
      var cor = x.aliq > 0.004 ? SITREP_CFG.salmao : null; return L.cols.map(function () { return cor; });
    }));
  }
  // 3) quadro e TOTAL com fórmulas sobre a lista inteira
  var q1 = pos.quadro1 + 1;
  if (recursos.length) {
    sh.getRange(q1, 1, recursos.length, 2).setValues(recursos.map(function (rec) { return [rec, pisDoRecurso_(plano.linhas, rec)]; }));
    sh.getRange(q1, 3, recursos.length, L.formQuadro.length).setFormulas(recursos.map(function (rec, i) { return formulasQuadro_(tipo, q1 + i, l1, Math.max(lN, l1)); }));
  }
  var tl = q1 + recursos.length;
  sh.getRange(tl, 3, 1, L.formQuadro.length).setFormulas([formulasTotal_(tipo, tl, q1, tl - 1)]);
  // 4) o TOTAL que a planilha calculou tem de ser o do script
  var somas = somasPorRecurso_(plano.linhas, recursos), campo = tipo === 'rp' ? 'aliq' : 'emp';
  conferirTotal_(sh, tl, tipo === 'rp' ? 8 : 4, recursos.reduce(function (s, r) { return s + somas[r][campo]; }, 0));
  return { novas: plano.novas, mudaram: plano.mudaram, avisos: plano.avisos, nTotal: plano.linhas.length, quadro: { linha1: q1, linhaN: tl - 1, recursos: recursos, somas: somas } };
}

/** Insere ou apaga linhas para um bloco que começa em `primeira` (1-based) ter `quero` linhas (formatação herdada). */
function ajustarLinhas_(sh, primeira, tenho, quero) {
  if (quero > tenho) {
    if (tenho > 0) sh.insertRowsAfter(primeira + tenho - 1, quero - tenho);
    else sh.insertRowsBefore(primeira, quero);
  } else if (quero < tenho && quero >= 0) {
    sh.deleteRows(primeira + Math.max(quero, 0), tenho - quero);
  }
}

/** RESUMO: fórmulas SUMIF nos quadros de cada aba (Empenhos = empenhado; RP = a liquidar). */
function atualizarResumo_(sh, tipo, somas) {
  var m = sh.getDataRange().getValues(), h = -1, t = -1;
  for (var i = 0; i < m.length; i++) { var a = normB_(m[i][0]); if (h < 0 && (a === 'RECURSO' || a.indexOf('A LIQUIDAR POR RECURSO') === 0)) h = i; else if (h >= 0 && a === 'TOTAL') { t = i; break; } }
  if (h < 0 || t < 0) return;
  var atuais = m.slice(h + 1, t).map(function (l) { return String(l[0]).trim(); });
  var todos = [];
  atuais.forEach(function (r) { todos.push(r); });
  ABAS_OM_.forEach(function (om) { ((somas[om.aba] || {}).recursos || []).forEach(function (r) { if (todos.indexOf(r) < 0) todos.push(r); }); });
  todos = todos.filter(function (r) { return atuais.indexOf(r) >= 0 || ABAS_OM_.some(function (om) { return ((somas[om.aba] || {}).recursos || []).indexOf(r) >= 0; }); });
  ajustarLinhas_(sh, h + 2, t - h - 1, todos.length);
  var r1 = h + 2, rN = h + 1 + todos.length;
  sh.getRange(r1, 1, todos.length, 1).setValues(todos.map(function (r) { return [r]; }));
  var linhas = todos.map(function (rec, i) {
    return ABAS_OM_.map(function (om) {
      var q = somas[om.aba];
      // fórmula sobre o quadro da aba (Empenhos: coluna D EMPENHADO; RP: coluna H A LIQUIDAR): correção à mão já reflete aqui
      var c = tipo === 'rp' ? 'H' : 'D';
      return q && q.linhaN >= q.linha1 ? '=SUMIF(' + refAba_(om.aba) + '!$A$' + q.linha1 + ':$A$' + q.linhaN + ';$A' + (r1 + i) + ';' + refAba_(om.aba) + '!$' + c + '$' + q.linha1 + ':$' + c + '$' + q.linhaN + ')' : '=0';
    }).concat(['=SUM(B' + (r1 + i) + ':F' + (r1 + i) + ')']);
  });
  sh.getRange(r1, 2, todos.length, 6).setFormulas(linhas);
  var tot = ['B', 'C', 'D', 'E', 'F', 'G'].map(function (c) { return '=SUM(' + c + r1 + ':' + c + rN + ')'; });
  sh.getRange(rN + 1, 2, 1, 6).setFormulas([tot]);
  var campo = tipo === 'rp' ? 'aliq' : 'emp', esperado = 0;
  Object.keys(somas).forEach(function (aba) { Object.keys(somas[aba].somas).forEach(function (r) { esperado += somas[aba].somas[r][campo]; }); });
  conferirTotal_(sh, rN + 1, 7, esperado);
}

/* ====================================================================================
   Funções puras (testadas em Node: testes/teste_sitreps.js)
   ==================================================================================== */

var LAYOUT_ = {
  empenhos: {
    ncol: 10, colAliq: 10,
    cols: ['recurso', 'pi', 'ne', 'emissao', 'uge', 'd', 'emp', 'lap', 'pago', 'aliq'],
    formQuadro: ['n', 'emp', 'lap', 'pago', 'aliq', 'pct']
  },
  rp: {
    ncol: 13, colAliq: 12,
    cols: ['recurso', 'pi', 'ne', 'ano', 'uge', 'd', 'ins', 'reins', 'can', 'pago', 'lap', 'aliq', 'obs'],
    formQuadro: ['n', 'ins', 'can', 'pago', 'lap', 'aliq', 'pct']
  }
};

/**
 * pura · linhas 0-based: quadro1 (1ª linha do quadro), total (linha TOTAL), lista1 (1ª linha da lista), listaFim (última).
 * A lista vai até a última NE e continua pelas linhas coladas nela que tenham descrição ou valor (digitadas sem NE).
 */
function acharBlocos_(m) {
  var hs = [];
  for (var i = 0; i < m.length; i++) if (normB_(m[i][0]) === 'RECURSO') hs.push(i);
  if (hs.length < 2) throw new Error('aba sem os dois cabeçalhos RECURSO (quadro e lista)');
  var total = -1;
  for (var j = hs[0] + 1; j < hs[1]; j++) if (normB_(m[j][0]) === 'TOTAL') { total = j; break; }
  if (total < 0) throw new Error('quadro sem linha TOTAL');
  var fim = hs[1];
  for (var k = hs[1] + 1; k < m.length; k++) if (String(m[k][2] || '').trim()) fim = k;
  while (fim + 1 < m.length && (String(m[fim + 1][5] || '').trim() || m[fim + 1].slice(6, 9).some(function (v) { return typeof v === 'number' && v !== 0; }))) fim++;
  return { quadro1: hs[0] + 1, total: total, cabLista: hs[1], lista1: hs[1] + 1, listaFim: fim };
}

/** pura · posições depois de inserir/apagar `d` linhas no quadro (tudo abaixo do quadro desce `d`) */
function deslocar_(pos, d, aPartirDe) {
  return { quadro1: pos.quadro1, total: pos.total + d, cabLista: pos.cabLista + d, lista1: pos.lista1 + d, listaFim: pos.listaFim + d };
}

function nB_(v) { return typeof v === 'number' ? v : numB_(String(v == null ? '' : v).replace('R$', '')); }

/** pura · recurso de uma NE nova, nos rótulos de cada planilha */
function recursoSitrep_(tipo, pi, d) {
  if (tipo === 'rp') {
    var r = recursoRp_(pi, d);
    return /^PROGEM/.test(r) ? 'PROGEM – Manutenção' : r;
  }
  return recursoDoPi_(pi);
}

/** pura · data dd/mm/aaaa → Date (meio-dia, para não virar o dia no fuso) */
function dataDeTexto_(s) {
  var m = String(s || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 12) : s;
}

/**
 * pura · lista nova da aba: as linhas atuais (todas, na ordem) com os valores do TG, e as NE novas no fim do bloco do recurso.
 * atual = linhas da planilha (getValues) a partir da 1ª da lista; nesTG = saída de interpretarTG_ (só a UGR da aba).
 * Linha sem NE é de quem digitou: fica como está e só ganha a fórmula do A LIQUIDAR.
 */
function planejarLista_(tipo, atual, nesTG) {
  var L = LAYOUT_[tipo], tg = {}, usado = {}, novas = 0, mudaram = 0, avisos = [], semRecurso = 0;
  var campos = tipo === 'rp' ? ['ins', 'reins', 'can', 'pago', 'lap'] : ['emp', 'lap', 'pago'];
  nesTG.forEach(function (x) { tg[x.ne] = x; });
  var linhas = atual.map(function (l) {
    var o = {}; L.cols.forEach(function (c, i) { o[c] = l[i]; });
    o.ne = String(o.ne == null ? '' : o.ne).trim();
    o.recurso = String(o.recurso == null ? '' : o.recurso).trim();
    o.vazia = L.cols.every(function (c) { return c === 'aliq' || String(o[c] == null ? '' : o[c]).trim() === ''; });
    var x = tg[o.ne];
    if (x && usado[o.ne]) {
      avisos.push(o.ne + ' está em mais de uma linha: o valor ficou só na primeira');
      campos.forEach(function (c) { o[c] = 0; });
    } else if (x) {
      usado[o.ne] = 1;
      if (campos.some(function (c) { return Math.abs(nB_(o[c]) - x[c]) > 0.004; })) mudaram++;
      campos.forEach(function (c) { o[c] = x[c]; });
    } else {
      campos.forEach(function (c) { if (String(o[c] == null ? '' : o[c]).trim() !== '') o[c] = nB_(o[c]); });
    }
    if (!o.recurso && o.pi) o.recurso = recursoSitrep_(tipo, o.pi, o.d);
    if (!o.recurso && campos.some(function (c) { return nB_(o[c]); })) semRecurso++;
    o.aliq = tipo === 'rp' ? r2b_(nB_(o.ins) + nB_(o.reins) - nB_(o.can) - nB_(o.pago) - nB_(o.lap)) : r2b_(nB_(o.emp) - nB_(o.lap) - nB_(o.pago));
    return o;
  });
  if (semRecurso) avisos.push(semRecurso + ' linha(s) digitada(s) sem RECURSO: não entram no quadro nem no TOTAL');
  var novasNes = nesTG.filter(function (x) { return !usado[x.ne]; }).sort(function (a, b) {
    var da = String(a.emissao || '').split('/').reverse().join(''), db = String(b.emissao || '').split('/').reverse().join('');
    return da < db ? -1 : da > db ? 1 : (a.ne < b.ne ? -1 : 1);
  });
  novasNes.forEach(function (x) {
    novas++;
    var o = tipo === 'rp'
      ? { recurso: recursoSitrep_('rp', x.pi, x.d), pi: piPontos_(x.pi), ne: x.ne, ano: Number(x.ano), uge: x.uge, d: x.d, ins: x.ins, reins: x.reins, can: x.can, pago: x.pago, lap: x.lap, obs: '' }
      : { recurso: recursoSitrep_('empenhos', x.pi, x.d), pi: x.pi, ne: x.ne, emissao: dataDeTexto_(x.emissao), uge: x.uge, d: x.d, emp: x.emp, lap: x.lap, pago: x.pago };
    o.aliq = tipo === 'rp' ? r2b_(o.ins + o.reins - o.can - o.pago - o.lap) : r2b_(o.emp - o.lap - o.pago);
    o.nova = true;
    // fim do bloco do mesmo recurso; recurso novo vai para o fim da lista
    var ult = -1;
    for (var i = 0; i < linhas.length; i++) if (linhas[i].recurso === o.recurso) ult = i;
    if (ult < 0) linhas.push(o); else linhas.splice(ult + 1, 0, o);
  });
  return { linhas: linhas, novas: novas, mudaram: mudaram, avisos: avisos };
}

/** pura · recursos do quadro: os que já estão (na ordem) e têm linha na lista, mais os novos no fim (na ordem de ORDEM_RECURSOS_) */
function planejarQuadro_(quadroAtual, linhas) {
  var tem = {};
  linhas.forEach(function (x) { if (x.recurso) tem[x.recurso] = 1; });
  var out = quadroAtual.filter(function (r) { return r && tem[r]; });
  Object.keys(tem).sort(ordemRecurso_).forEach(function (r) { if (out.indexOf(r) < 0) out.push(r); });
  return out;
}

function pisDoRecurso_(linhas, rec) {
  var p = {};
  linhas.forEach(function (x) { if (x.recurso === rec && x.pi) p[String(x.pi)] = 1; });
  return Object.keys(p).sort().join(', ');
}

function somasPorRecurso_(linhas, recursos) {
  var s = {};
  recursos.forEach(function (r) { s[r] = { n: 0, emp: 0, aliq: 0 }; });
  linhas.forEach(function (x) { var o = s[x.recurso]; if (!o) return; o.n++; o.emp = r2b_(o.emp + nB_(x.emp || 0)); o.aliq = r2b_(o.aliq + x.aliq); });
  return s;
}

/** pura · linha como vai para a planilha (a coluna do A LIQUIDAR recebe fórmula depois) */
function linhaParaPlanilha_(tipo, x) {
  return LAYOUT_[tipo].cols.map(function (c) { return c === 'aliq' ? '' : (x[c] == null ? '' : x[c]); });
}

function formulaAliq_(tipo, r) {
  return tipo === 'rp' ? '=G' + r + '+H' + r + '-I' + r + '-J' + r + '-K' + r : '=G' + r + '-H' + r + '-I' + r;
}

/** pura · fórmulas C.. do quadro (separador ";", o das planilhas em português) */
function formulasQuadro_(tipo, r, l1, lN) {
  var A = '$A$' + l1 + ':$A$' + lN, col = function (c) { return '$' + c + '$' + l1 + ':$' + c + '$' + lN; };
  var sumif = function (c) { return 'SUMIF(' + A + ';$A' + r + ';' + col(c) + ')'; };
  if (tipo === 'rp') return ['=COUNTIF(' + A + ';A' + r + ')', '=' + sumif('G') + '+' + sumif('H'), '=' + sumif('I'), '=' + sumif('J'), '=' + sumif('K'), '=' + sumif('L'), '=IF(D' + r + '=0;"";F' + r + '/D' + r + ')'];
  return ['=COUNTIF(' + A + ';A' + r + ')', '=' + sumif('G'), '=' + sumif('H'), '=' + sumif('I'), '=' + sumif('J'), '=IF(D' + r + '=0;"";F' + r + '/D' + r + ')'];
}

function formulasTotal_(tipo, r, q1, qN) {
  var cols = tipo === 'rp' ? ['C', 'D', 'E', 'F', 'G', 'H'] : ['C', 'D', 'E', 'F', 'G'];
  return cols.map(function (c) { return qN >= q1 ? '=SUM(' + c + q1 + ':' + c + qN + ')' : '=0'; }).concat(['=IF(D' + r + '=0;"";F' + r + '/D' + r + ')']);
}

function refAba_(nome) { return "'" + String(nome).replace(/'/g, "''") + "'"; }

/** pura · "(recebido em 21DEZ; posição 20DEZ)": a posição do TG é o dia anterior ao e-mail */
function textoFonte_(dataEmail) {
  return '(recebido em ' + dataCurta_(dataEmail) + '; posição ' + posicaoTexto_(dataEmail) + ' – atualizado automaticamente)';
}
function trocarFonte_(texto, novo) {
  if (/\(recebido em [^)]*\)/.test(texto)) return texto.replace(/\(recebido em [^)]*\)/, novo);
  return texto.replace(/("[^"]*")/, '$1 ' + novo);
}

/* ====================================================================================
   SITREP Saldos ← CRÉDITO DISPONÍVEL (decisão de 21/12/2026: o script mexe só no SALDO e marca ⚠)
   ==================================================================================== */

SITREP_CFG.formatoMoeda = '"R$ "#,##0.00;"-R$ "#,##0.00;"–"';
var RP_POR_PTRES_ = { '174713': 'OBRIGATÓRIA (RP 1)', '236855': 'OBRIGATÓRIA (RP 1)', '216820': 'OBRIGATÓRIA (RP 1)' };

function brlB_(n) {
  var s = Math.abs(n).toFixed(2).split('.'), i = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (n < 0 ? '-' : '') + 'R$ ' + i + ',' + s[1];
}

/**
 * pura · plano de uma aba do Saldos. m = getValues() da aba (linha 4 = cabeçalho, dados até a linha TOTAL).
 * Devolve {mudancas:[{linha (0-based), saldo, obs}], novas:[{…linha A:L}], linhaTotal, h, avisos}
 * Célula em mais de uma linha: se a soma já é a do TG, não mexe; senão o saldo vai para a primeira e as outras zeram.
 */
function planejarSaldos_(m, celulasDaUgr, dataTxt) {
  var h = -1, t = -1;
  for (var i = 0; i < m.length; i++) {
    if (h < 0 && normB_(m[i][1]) === 'PTRES') h = i;
    else if (h >= 0 && normB_(m[i][5]) === 'TOTAL') { t = i; break; }
  }
  if (h < 0 || t < 0) throw new Error('aba do Saldos sem cabeçalho PTRES ou sem linha TOTAL');
  var linhasDe = {}, mudancas = [], avisos = [];
  for (var j = h + 1; j < t; j++) {
    var l = m[j], pi = String(l[5] || '').replace(/\./g, '').trim();
    if (!pi) continue;
    var k = [String(l[4]).trim(), String(l[1]).trim(), String(l[2]).trim(), String(l[3]).trim(), pi].join('|');
    (linhasDe[k] = linhasDe[k] || []).push(j);
  }
  Object.keys(linhasDe).forEach(function (k) {
    var ls = linhasDe[k], tg = celulasDaUgr[k] ? celulasDaUgr[k].saldo : 0;
    var soma = ls.reduce(function (s, j) { return s + nB_(m[j][7]); }, 0);
    if (ls.length > 1) avisos.push('célula ' + k.split('|')[4] + ' ND ' + k.split('|')[3] + ' repetida nas linhas ' + ls.map(function (j) { return j + 1; }).join(' e ') + ': juntar numa só');
    if (Math.abs(tg - soma) <= 0.004) return;
    ls.forEach(function (j, i) {
      var novo = i ? 0 : tg, antes = nB_(m[j][7]);
      if (Math.abs(novo - antes) <= 0.004) return;
      var aviso = i ? '⚠ Célula repetida: o saldo do TG de ' + dataTxt + ' está na linha ' + (ls[0] + 1) + ' (aqui era ' + brlB_(antes) + ')'
        : tg === 0 ? '⚠ Zerado no TG de ' + dataTxt + ' (era ' + brlB_(antes) + ')'
        : '⚠ TG de ' + dataTxt + ': saldo ' + (antes ? 'de ' + brlB_(antes) + ' ' : '') + 'para ' + brlB_(tg) + ' – conferir residual, empenhado e em processo';
      mudancas.push({ linha: j, saldo: novo, obs: aviso + (String(m[j][11] || '').trim() ? '\n' + String(m[j][11]).trim() : '') });
    });
  });
  var novas = Object.keys(celulasDaUgr).sort().filter(function (k) { return !linhasDe[k] && Math.abs(celulasDaUgr[k].saldo) > 0.004; }).map(function (k) {
    var x = celulasDaUgr[k];
    return [x.esf || '1', x.ptres, x.fr, x.nd, x.ugr, x.pi, RP_POR_PTRES_[x.ptres] || 'DISCRICIONÁRIA (RP 2)', x.saldo, 0, 0, 0,
      '⚠ Célula nova no TG de ' + dataTxt + ' – classificar em residual, empenhado ou em processo', ''];
  });
  return { h: h, linhaTotal: t, mudancas: mudancas, novas: novas, avisos: avisos };
}

/** pura · título A1: troca a data do TG e mantém o resto. Com `ausente`, a data fica e entra o aviso de que a OM não veio. */
function tituloSaldos_(titulo, dataTxt, ausente) {
  var s = String(titulo || '').replace(/ ⚠ OM NÃO VEIO NO TG DE \w+ \(saldo antigo\)/, '');
  if (ausente) return s + ' ⚠ OM NÃO VEIO NO TG DE ' + dataTxt + ' (saldo antigo)';
  return /SALDO DO TG DE \w+/.test(s) ? s.replace(/SALDO DO TG DE \w+/, 'SALDO DO TG DE ' + dataTxt) : s + ' – SALDO DO TG DE ' + dataTxt;
}

/** Atualiza as 5 abas do SITREP Saldos com o CRÉDITO DISPONÍVEL do TG. Devolve {abas, avisos}. */
function atualizarSaldos_(cred, dataEmail, ss) {
  if (!cred.ugrs.length) throw new Error('Crédito Disponível sem nenhuma célula');
  var dataTxt = posicaoTexto_(dataEmail), res = { abas: {}, avisos: [] };
  ABAS_OM_.forEach(function (om) {
    var sh = ss.getSheetByName(om.aba);
    if (!sh) { res.avisos.push('a planilha não tem a aba ' + om.aba); return; }
    if (cred.ugrs.indexOf(om.ug) < 0) {
      sh.getRange(1, 1).setValue(tituloSaldos_(sh.getRange(1, 1).getValue(), dataTxt, true));
      res.avisos.push(om.aba + ' não veio no Crédito Disponível: saldo antigo mantido, com aviso no título da aba');
      return;
    }
    var daUgr = {};
    Object.keys(cred.celulas).forEach(function (k) { if (cred.celulas[k].ugr === om.ug) daUgr[k] = cred.celulas[k]; });
    var plano = planejarSaldos_(sh.getDataRange().getValues(), daUgr, dataTxt);
    plano.mudancas.forEach(function (x) {
      sh.getRange(x.linha + 1, 8).setValue(x.saldo);
      sh.getRange(x.linha + 1, 12).setValue(x.obs);
      sh.getRange(x.linha + 1, 1, 1, 13).setBackground(SITREP_CFG.salmao);
    });
    var t = plano.linhaTotal + 1; // 1-based
    if (plano.novas.length) {
      sh.insertRowsBefore(t, plano.novas.length);
      sh.getRange(t, 1, plano.novas.length, 13).setValues(plano.novas).setBackground(SITREP_CFG.salmao);
      t += plano.novas.length;
    }
    // valores em número (com "–" no zero pelo formato) e TOTAL com fórmula: corrigir à mão já recalcula
    var d1 = plano.h + 2, n = t - d1, soma = 0;
    if (n > 0) {
      var faixa = sh.getRange(d1, 8, n, 4), v = faixa.getValues().map(function (l) { return l.map(function (c) { return typeof c === 'number' ? c : nB_(c); }); });
      faixa.setValues(v).setNumberFormat(SITREP_CFG.formatoMoeda);
      soma = v.reduce(function (s, l) { return s + l[0]; }, 0);
    }
    sh.getRange(t, 8, 1, 4).setFormulas([['H', 'I', 'J', 'K'].map(function (c) { return n > 0 ? '=SUM(' + c + d1 + ':' + c + (t - 1) + ')' : '=0'; })]).setNumberFormat(SITREP_CFG.formatoMoeda);
    conferirTotal_(sh, t, 8, soma);
    sh.getRange(1, 1).setValue(tituloSaldos_(sh.getRange(1, 1).getValue(), dataTxt));
    res.abas[om.aba] = { mudaram: plano.mudancas.length, novas: plano.novas.length };
    plano.avisos.forEach(function (a) { res.avisos.push(om.aba + ': ' + a); });
  });
  return res;
}
