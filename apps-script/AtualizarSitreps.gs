/**
 * AtualizarSitreps.gs — SITREP Logística · atualização automática das planilhas SITREP pelos e-mails do TG (v1, 21/12/2026)
 *
 * De hora em hora lê os e-mails novos do Tesouro Gerencial (naoresponda@serpro.gov.br) no Gmail do gns40 e
 * atualiza no lugar, mantendo abas, cores e colunas digitadas:
 *   - SITREP Empenhos 2026      ← "EMPENHOS À LIQ, LIQ E PG 2026"
 *   - SITREP Restos a Pagar     ← "RESTOS A PAGAR"   (descrição e OBSERVAÇÃO não são tocadas)
 *   - SITREP Saldos             ← "CRÉDITO DISPONÍVEL" (só a coluna SALDO, o título e o TOTAL; mudança = linha salmão com ⚠)
 *   O Histórico de Recursos não é tocado.
 *
 * Usa as funções de leitura do TG do BaseTesouro.gs (interpretarTG_, matrizDoXlsx_) e as de classificação
 * do Api.gs (recursoDoPi_, piPontos_): os três arquivos ficam no mesmo projeto do Apps Script.
 *
 * Regras:
 *   - NE que já está na aba: troca só os valores (empenhado, liq. a pagar, pago / inscrito … liq. a pagar).
 *     O RECURSO, a descrição e a observação da linha ficam como estão.
 *   - NE nova: entra no fim do bloco do seu recurso, com a fórmula do A LIQUIDAR e a formatação da linha de cima.
 *   - NE que sumiu do TG: a linha fica (rastro).
 *   - Quadro por recurso, linha TOTAL e RESUMO são refeitos com fórmulas (SUMIF) sobre a lista inteira: valor corrigido
 *     à mão ou NE digitada em qualquer ponto da lista entram nos totais na hora, sem esperar o script.
 *   - RP: linhas com saldo a liquidar ficam em salmão.
 */

var SITREP_CFG = {
  empenhos: '1eDpgBjuBrvna6LwioUXUpZtjz1NwRmsml9qS90XUQw4',
  rp: '11pSAPxsUDHsHzJNBwNq7he99jRxYAOSOPL4r7Nct2aM',
  consultaGmail: 'from:naoresponda@serpro.gov.br has:attachment (filename:xlsx OR filename:csv) newer_than:10d',
  propUltima: 'SITREP_ULTIMA_MSG',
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

/** Menu / botão: relê o e-mail mais recente de cada relatório, mesmo que já tenha sido lido. */
function atualizarSitrepsAgora() { atualizarSitreps_(true); }

function ativarSitrepsAutomatico() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'atualizarSitreps_') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('atualizarSitreps_').timeBased().everyHours(1).create();
  Logger.log('Atualização automática das planilhas SITREP ativada (de hora em hora).');
}

function atualizarSitreps_(forcar) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    var props = PropertiesService.getScriptProperties(), ultima = forcar === true ? 0 : Number(props.getProperty(SITREP_CFG.propUltima) || 0);
    var msgs = [];
    GmailApp.search(SITREP_CFG.consultaGmail, 0, 50).forEach(function (t) { t.getMessages().forEach(function (m) { if (m.getDate().getTime() > ultima) msgs.push(m); }); });
    msgs.sort(function (a, b) { return a.getDate() - b.getDate(); });
    // só o retrato mais novo de cada tipo interessa
    var maisNovo = {};
    msgs.forEach(function (m) {
      m.getAttachments().forEach(function (a) {
        if (!/\.(xlsx|csv)$/i.test(a.getName())) return;
        try {
          var matriz = /\.csv$/i.test(a.getName()) ? Utilities.parseCsv(a.getDataAsString('UTF-8')) : matrizDoXlsx_(a.copyBlob());
          var cred = interpretarCreditoTG_(matriz);
          if (cred) { maisNovo.credito = { r: cred, data: m.getDate() }; return; }
          var r = interpretarTG_(matriz);
          if (r.tipo === 'empenhos' || r.tipo === 'rp') maisNovo[r.tipo] = { r: r, data: m.getDate() };
        } catch (err) { Logger.log('Erro no anexo ' + a.getName() + ': ' + err); }
      });
    });
    if (maisNovo.empenhos) Logger.log(JSON.stringify(atualizarPlanilhaLista_('empenhos', maisNovo.empenhos.r.empenhos, maisNovo.empenhos.data)));
    if (maisNovo.credito) Logger.log(JSON.stringify(atualizarSaldos_(maisNovo.credito.r, maisNovo.credito.data)));
    if (maisNovo.rp) Logger.log(JSON.stringify(atualizarPlanilhaLista_('rp', maisNovo.rp.r.rp, maisNovo.rp.data)));
    if (msgs.length) props.setProperty(SITREP_CFG.propUltima, String(msgs[msgs.length - 1].getDate().getTime()));
  } finally { lock.releaseLock(); }
}

/** Atualiza uma planilha (Empenhos ou RP) inteira com as NE do TG. Devolve um resumo do que mudou. */
function atualizarPlanilhaLista_(tipo, nesTG, dataEmail, ss) {
  ss = ss || SpreadsheetApp.openById(SITREP_CFG[tipo]);
  var res = { tipo: tipo, abas: {} }, somas = {};
  ABAS_OM_.forEach(function (om) {
    var sh = ss.getSheetByName(om.aba);
    if (!sh) return;
    var r = atualizarAbaLista_(sh, tipo, nesTG.filter(function (x) { return x.ugr === om.ug; }));
    res.abas[om.aba] = { novas: r.novas, mudaram: r.mudaram, total: r.nTotal };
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
  // 2) lista: mesmo número de linhas que o plano
  ajustarLinhas_(sh, pos.lista1 + 1, pos.listaFim - pos.lista1 + 1, plano.linhas.length);
  var l1 = pos.lista1 + 1, lN = pos.lista1 + plano.linhas.length; // 1-based
  if (plano.linhas.length) {
    sh.getRange(l1, 1, plano.linhas.length, L.ncol).setValues(plano.linhas.map(function (x) { return linhaParaPlanilha_(tipo, x); }));
    sh.getRange(l1, L.colAliq, plano.linhas.length, 1).setFormulas(plano.linhas.map(function (x, i) { return [formulaAliq_(tipo, l1 + i)]; }));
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
  return { novas: plano.novas, mudaram: plano.mudaram, nTotal: plano.linhas.length, quadro: { linha1: q1, linhaN: tl - 1, recursos: recursos, somas: somasPorRecurso_(plano.linhas, recursos) } };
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

/** RESUMO: Empenhos = valores (empenhado por recurso × OM); RP = fórmulas SUMIF nos quadros de cada aba. */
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
      return q && q.linhaN >= q.linha1 ? '=SUMIF(' + refAba_(om.aba) + '!$A$' + q.linha1 + ':$A$' + q.linhaN + ',$A' + (r1 + i) + ',' + refAba_(om.aba) + '!$' + c + '$' + q.linha1 + ':$' + c + '$' + q.linhaN + ')' : '=0';
    }).concat(['=SUM(B' + (r1 + i) + ':F' + (r1 + i) + ')']);
  });
  sh.getRange(r1, 2, todos.length, 6).setFormulas(linhas);
  var tot = ['B', 'C', 'D', 'E', 'F', 'G'].map(function (c) { return '=SUM(' + c + r1 + ':' + c + rN + ')'; });
  sh.getRange(rN + 1, 2, 1, 6).setFormulas([tot]);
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

/** pura · linhas 0-based: quadro1 (1ª linha do quadro), total (linha TOTAL), lista1 (1ª NE), listaFim (última NE) */
function acharBlocos_(m) {
  var hs = [];
  for (var i = 0; i < m.length; i++) if (normB_(m[i][0]) === 'RECURSO') hs.push(i);
  if (hs.length < 2) throw new Error('aba sem os dois cabeçalhos RECURSO (quadro e lista)');
  var total = -1;
  for (var j = hs[0] + 1; j < hs[1]; j++) if (normB_(m[j][0]) === 'TOTAL') { total = j; break; }
  if (total < 0) throw new Error('quadro sem linha TOTAL');
  var fim = hs[1];
  for (var k = hs[1] + 1; k < m.length; k++) if (String(m[k][2] || '').trim()) fim = k;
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
 * pura · lista nova da aba: as linhas atuais (na ordem) com os valores do TG, e as NE novas no fim do bloco do recurso.
 * atual = linhas da planilha (getValues) a partir da 1ª NE; nesTG = saída de interpretarTG_ (só a UGR da aba).
 */
function planejarLista_(tipo, atual, nesTG) {
  var L = LAYOUT_[tipo], tg = {}, usado = {}, novas = 0, mudaram = 0;
  nesTG.forEach(function (x) { tg[x.ne] = x; });
  var linhas = atual.filter(function (l) { return String(l[2] || '').trim(); }).map(function (l) {
    var o = {}; L.cols.forEach(function (c, i) { o[c] = l[i]; });
    o.ne = String(o.ne).trim();
    var x = tg[o.ne];
    if (x) {
      usado[o.ne] = 1;
      var campos = tipo === 'rp' ? ['ins', 'reins', 'can', 'pago', 'lap'] : ['emp', 'lap', 'pago'];
      var mudou = campos.some(function (c) { return Math.abs(nB_(o[c]) - x[c]) > 0.004; });
      if (mudou) mudaram++;
      campos.forEach(function (c) { o[c] = x[c]; });
    } else {
      ['emp', 'lap', 'pago', 'ins', 'reins', 'can'].forEach(function (c) { if (c in o) o[c] = nB_(o[c]); });
    }
    o.aliq = tipo === 'rp' ? r2b_(nB_(o.ins) + nB_(o.reins) - nB_(o.can) - nB_(o.pago) - nB_(o.lap)) : r2b_(nB_(o.emp) - nB_(o.lap) - nB_(o.pago));
    return o;
  });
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
  return { linhas: linhas, novas: novas, mudaram: mudaram };
}

/** pura · recursos do quadro: os que já estão (na ordem) e têm NE, mais os novos no fim (na ordem de ORDEM_RECURSOS_) */
function planejarQuadro_(quadroAtual, linhas) {
  var tem = {};
  linhas.forEach(function (x) { tem[x.recurso] = 1; });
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

/** pura · fórmulas C.. do quadro (sintaxe do Apps Script: vírgula como separador) */
function formulasQuadro_(tipo, r, l1, lN) {
  var A = '$A$' + l1 + ':$A$' + lN, col = function (c) { return '$' + c + '$' + l1 + ':$' + c + '$' + lN; };
  var sumif = function (c) { return 'SUMIF(' + A + ',$A' + r + ',' + col(c) + ')'; };
  if (tipo === 'rp') return ['=COUNTIF(' + A + ',A' + r + ')', '=' + sumif('G') + '+' + sumif('H'), '=' + sumif('I'), '=' + sumif('J'), '=' + sumif('K'), '=' + sumif('L'), '=IF(D' + r + '=0,"",F' + r + '/D' + r + ')'];
  return ['=COUNTIF(' + A + ',A' + r + ')', '=' + sumif('G'), '=' + sumif('H'), '=' + sumif('I'), '=' + sumif('J'), '=IF(D' + r + '=0,"",F' + r + '/D' + r + ')'];
}

function formulasTotal_(tipo, r, q1, qN) {
  var cols = tipo === 'rp' ? ['C', 'D', 'E', 'F', 'G', 'H'] : ['C', 'D', 'E', 'F', 'G'];
  return cols.map(function (c) { return qN >= q1 ? '=SUM(' + c + q1 + ':' + c + qN + ')' : '=0'; }).concat(['=IF(D' + r + '=0,"",F' + r + '/D' + r + ')']);
}

function refAba_(nome) { return "'" + String(nome).replace(/'/g, "''") + "'"; }

/** pura · "(recebido em 21DEZ; posição 20DEZ)": a posição do TG é o dia anterior ao e-mail */
function textoFonte_(dataEmail) {
  var d = new Date(dataEmail.getTime()), p = new Date(dataEmail.getTime() - 864e5);
  var f = function (x) { return (x.getDate() < 10 ? '0' : '') + x.getDate() + MESES_[x.getMonth()]; };
  return '(recebido em ' + f(d) + '; posição ' + f(p) + ' – atualizado automaticamente)';
}
function trocarFonte_(texto, novo) {
  if (/\(recebido em [^)]*\)/.test(texto)) return texto.replace(/\(recebido em [^)]*\)/, novo);
  return texto.replace(/("[^"]*")/, '$1 ' + novo);
}

/* ====================================================================================
   SITREP Saldos ← CRÉDITO DISPONÍVEL (decisão de 21/12/2026: o script mexe só no SALDO e marca ⚠)
   ==================================================================================== */

SITREP_CFG.saldos = '1Jl4m1z2PPv1wvPH8fAiaEHjDbMYAKX3NkQi20voSHhU';
SITREP_CFG.formatoMoeda = '"R$ "#,##0.00;"-R$ "#,##0.00;"–"';
var RP_POR_PTRES_ = { '174713': 'OBRIGATÓRIA (RP 1)', '236855': 'OBRIGATÓRIA (RP 1)', '216820': 'OBRIGATÓRIA (RP 1)' };

/**
 * pura · CRÉDITO DISPONÍVEL do TG → {celulas:{'UGR|PTRES|FR|ND|PI': {…, saldo}}, ugrs:[…]} ou null se não for esse relatório.
 * Atributos com código e nome em colunas vizinhas e mescla vertical; alimentação (B.441.01 / B.441.05) fica fora, como na planilha.
 */
function interpretarCreditoTG_(m) {
  m = (m || []).map(function (l) { return (l || []).map(function (c) { return c == null ? '' : c; }); });
  var h = -1;
  for (var i = 0; i < Math.min(m.length, 12); i++) if (/UG RESP/.test(normB_(m[i][0])) && m[i].some(function (c) { return /SALDO/.test(normB_(c)); })) { h = i; break; }
  if (h < 0) return null;
  var c = {}, cab = m[h].map(normB_);
  cab.forEach(function (t, j) {
    if (/^UG RESP/.test(t)) c.ugr = j; else if (/^ESFERA/.test(t)) c.esf = j; else if (/^FONTE/.test(t)) c.fr = j;
    else if (t === 'PI' || /^PLANO INTERNO/.test(t)) c.pi = j; else if (/^PTRES/.test(t)) c.ptres = j; else if (/^NATUREZA/.test(t)) c.nd = j; else if (/^SALDO/.test(t)) c.saldo = j;
  });
  if ([c.ugr, c.fr, c.pi, c.ptres, c.nd, c.saldo].some(function (x) { return x == null; })) return null;
  var ult = {}, out = { celulas: {}, ugrs: [] }, ugrs = {};
  for (var r = h + 1; r < m.length; r++) {
    var l = m[r], g = function (k) { var v = String(l[c[k]] == null ? '' : l[c[k]]).trim(); if (v) ult[k] = v; return ult[k] || ''; };
    var ugr = g('ugr'), esf = c.esf != null ? g('esf') : '', fr = g('fr'), pi = g('pi'), ptres = g('ptres'), nd = g('nd');
    if (!/^\d{6}$/.test(ugr) || !pi || !nd) continue;
    if (/^B4410[15]/.test(pi.replace(/\./g, ''))) continue;
    var k = [ugr, ptres, fr, nd, pi.replace(/\./g, '')].join('|');
    if (!out.celulas[k]) out.celulas[k] = { ugr: ugr, esf: esf, ptres: ptres, fr: fr, nd: nd, pi: pi.replace(/\./g, ''), saldo: 0 };
    out.celulas[k].saldo = r2b_(out.celulas[k].saldo + numB_(l[c.saldo]));
    ugrs[ugr] = 1;
  }
  out.ugrs = Object.keys(ugrs).sort();
  return out;
}

function brlB_(n) {
  var s = Math.abs(n).toFixed(2).split('.'), i = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (n < 0 ? '-' : '') + 'R$ ' + i + ',' + s[1];
}

/**
 * pura · plano de uma aba do Saldos. m = getValues() da aba (linha 4 = cabeçalho, dados até a linha TOTAL).
 * Devolve {mudancas:[{linha (0-based), saldo, obs}], novas:[{…linha A:L}], linhaTotal, h, dataTxt}
 */
function planejarSaldos_(m, celulasDaUgr, dataTxt) {
  var h = -1, t = -1;
  for (var i = 0; i < m.length; i++) {
    if (h < 0 && normB_(m[i][1]) === 'PTRES') h = i;
    else if (h >= 0 && normB_(m[i][5]) === 'TOTAL') { t = i; break; }
  }
  if (h < 0 || t < 0) throw new Error('aba do Saldos sem cabeçalho PTRES ou sem linha TOTAL');
  var vistas = {}, mudancas = [];
  for (var j = h + 1; j < t; j++) {
    var l = m[j], pi = String(l[5] || '').replace(/\./g, '').trim();
    if (!pi) continue;
    var k = [String(l[4]).trim(), String(l[1]).trim(), String(l[2]).trim(), String(l[3]).trim(), pi].join('|');
    vistas[k] = 1;
    var tg = celulasDaUgr[k] ? celulasDaUgr[k].saldo : 0, antes = nB_(l[7]);
    if (Math.abs(tg - antes) <= 0.004) continue;
    var aviso = tg === 0 ? '⚠ Zerado no TG de ' + dataTxt + ' (era ' + brlB_(antes) + ')'
      : '⚠ TG de ' + dataTxt + ': saldo ' + (antes ? 'de ' + brlB_(antes) + ' ' : '') + 'para ' + brlB_(tg) + ' – conferir residual, empenhado e em processo';
    mudancas.push({ linha: j, saldo: tg, obs: aviso + (String(l[11] || '').trim() ? '\n' + String(l[11]).trim() : '') });
  }
  var novas = Object.keys(celulasDaUgr).sort().filter(function (k) { return !vistas[k] && Math.abs(celulasDaUgr[k].saldo) > 0.004; }).map(function (k) {
    var x = celulasDaUgr[k];
    return [x.esf || '1', x.ptres, x.fr, x.nd, x.ugr, x.pi, RP_POR_PTRES_[x.ptres] || 'DISCRICIONÁRIA (RP 2)', x.saldo, 0, 0, 0,
      '⚠ Célula nova no TG de ' + dataTxt + ' – classificar em residual, empenhado ou em processo', ''];
  });
  return { h: h, linhaTotal: t, mudancas: mudancas, novas: novas };
}

/** pura · título A1: troca a data do TG e mantém o resto */
function tituloSaldos_(titulo, dataTxt) {
  var s = String(titulo || '');
  return /SALDO DO TG DE \w+/.test(s) ? s.replace(/SALDO DO TG DE \w+/, 'SALDO DO TG DE ' + dataTxt) : s + ' – SALDO DO TG DE ' + dataTxt;
}

/** Atualiza as 5 abas do SITREP Saldos com o CRÉDITO DISPONÍVEL do TG. */
function atualizarSaldos_(cred, dataEmail, ss) {
  ss = ss || SpreadsheetApp.openById(SITREP_CFG.saldos);
  var p = new Date(dataEmail.getTime() - 864e5), dataTxt = (p.getDate() < 10 ? '0' : '') + p.getDate() + MESES_[p.getMonth()];
  var res = {};
  ABAS_OM_.forEach(function (om) {
    if (cred.ugrs.indexOf(om.ug) < 0) return;
    var sh = ss.getSheetByName(om.aba);
    if (!sh) return;
    var daUgr = {};
    Object.keys(cred.celulas).forEach(function (k) { if (cred.celulas[k].ugr === om.ug) daUgr[k] = cred.celulas[k]; });
    var m = sh.getDataRange().getValues();
    var plano = planejarSaldos_(m, daUgr, dataTxt);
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
    var d1 = plano.h + 2, n = t - d1;
    if (n > 0) {
      var faixa = sh.getRange(d1, 8, n, 4), v = faixa.getValues();
      faixa.setValues(v.map(function (l) { return l.map(function (c) { return typeof c === 'number' ? c : nB_(c); }); })).setNumberFormat(SITREP_CFG.formatoMoeda);
    }
    sh.getRange(t, 8, 1, 4).setFormulas([['H', 'I', 'J', 'K'].map(function (c) { return n > 0 ? '=SUM(' + c + d1 + ':' + c + (t - 1) + ')' : '=0'; })]).setNumberFormat(SITREP_CFG.formatoMoeda);
    sh.getRange(1, 1).setValue(tituloSaldos_(sh.getRange(1, 1).getValue(), dataTxt));
    res[om.aba] = { mudaram: plano.mudancas.length, novas: plano.novas.length };
  });
  return res;
}
