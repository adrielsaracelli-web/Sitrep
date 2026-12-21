/**
 * BaseTesouro.gs — SITREP Logística · leitura automática dos e-mails do Tesouro Gerencial (v1, 21/12/2026)
 *
 * O que faz: de hora em hora procura no Gmail da conta (gns40.log) os e-mails do TG com anexo
 * .xlsx/.csv que ainda não têm o marcador "TG-base-importado", lê cada anexo e grava a planilha
 * "SITREP Base – Tesouro" (criada pelo próprio script na 1ª execução):
 *   EMPENHOS   uma linha por NE do exercício  (UGR · UGE · PI · NE · emissão · descrição · empenhado · liq. a pagar · pago · a liquidar)
 *   RP         uma linha por NE de restos a pagar (… inscrito · reinscrito · cancelado · pago · liq. a pagar · a liquidar · OBSERVAÇÃO)
 *   HISTORICO  empenhado por UGR × grupo × ano (2022–2025 congelado; 2026 o app calcula da aba EMPENHOS)
 *   IMPORTAÇÕES registro de cada anexo lido
 * A coluna OBSERVAÇÃO da aba RP é a única digitada à mão: o script a preserva pela NE.
 *
 * O tipo de cada anexo é reconhecido pelos nomes das métricas, não pelo assunto:
 *   - itens de RESTOS A PAGAR NAO PROCESSADOS (40–46)                  → RP
 *   - DESPESAS EMPENHADAS / LIQUIDADAS / PAGAS (de preferência "CONTROLE EMPENHO") → EMPENHOS
 *   - DESPESAS EMPENHADAS com várias colunas de ano (Histórico do TG)  → HISTORICO
 *   - outros (Crédito Disponível etc.)                                  → ignorado aqui (fica com a planilha de Saldos)
 *
 * INSTALAÇÃO (uma vez, na conta gns40.log, a mesma que recebe os e-mails do TG):
 *  1. No mesmo projeto do Api.gs: Arquivo › Novo › Script › "BaseTesouro" › colar este arquivo.
 *  2. Serviços (+) › Drive API › Adicionar (é o que converte o .xlsx do TG).
 *  3. Rodar  importarTesouroAgora  (▶) e autorizar Gmail, Drive e Planilhas. Conferir IMPORTAÇÕES.
 *  4. Rodar uma vez  carregarHistoricoInicial  (copia 2022–2025 da planilha Histórico de Recursos).
 *  5. Rodar  ativarLeituraAutomatica  (gatilho de hora em hora).
 *  6. Copiar o ID da planilha "SITREP Base – Tesouro" (está no log) para PLANILHAS.base no Api.gs.
 */

var BASE_CFG = {
  // e-mails agendados do TG: chegam do SERPRO no gns40.log, com o nome do relatório no assunto
  // (ex.: "CRÉDITO DISPONÍVEL - GPNSUL E NAVIOS", conferido no print de 21/12/2026)
  consultaGmail: 'from:naoresponda@serpro.gov.br has:attachment (filename:xlsx OR filename:csv) -label:TG-base-importado newer_than:30d',
  marcador: 'TG-base-importado',
  nomePlanilha: 'SITREP Base – Tesouro',
  historicoOrigem: '1u8hJL4G4DtgIXCohrXslRO7ioHvyE8WPtm5__Qgk6zo', // Histórico de Recursos (só para a carga inicial)
  ugrs: ['785100', '785101', '785106', '785107', '785120']
};

var CAB_EMP = ['UGR', 'UGE', 'PI', 'NE', 'EMISSÃO', 'DESCRIÇÃO', 'EMPENHADO', 'LIQUIDADO A PAGAR', 'PAGO', 'A LIQUIDAR'];
var CAB_RP = ['UGR', 'UGE', 'PI', 'NE', 'ANO', 'DESCRIÇÃO', 'INSCRITO', 'REINSCRITO', 'CANCELADO', 'PAGO', 'LIQUIDADO A PAGAR', 'A LIQUIDAR', 'OBSERVAÇÃO'];
var CAB_HIST = ['UGR', 'GRUPO', 'ANO', 'EMPENHADO'];
var CAB_LOG = ['DATA DA LEITURA', 'E-MAIL (ASSUNTO)', 'RECEBIDO EM', 'ANEXO', 'TIPO', 'NE', 'TOTAL PRINCIPAL', 'AVISO'];

/* ====================================================================================
   Execução (Google)
   ==================================================================================== */

function importarTesouroAgora() { importarTesouro_(); }

function ativarLeituraAutomatica() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'importarTesouro_') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('importarTesouro_').timeBased().everyHours(1).create();
  Logger.log('Leitura automática ativada (de hora em hora).');
}

function importarTesouro_() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    var ss = abrirBase_();
    var marcador = GmailApp.getUserLabelByName(BASE_CFG.marcador) || GmailApp.createLabel(BASE_CFG.marcador);
    var threads = GmailApp.search(BASE_CFG.consultaGmail, 0, 50);
    // do mais antigo para o mais novo: o retrato mais recente é o último a gravar
    var msgs = [];
    threads.forEach(function (t) { t.getMessages().forEach(function (m) { msgs.push(m); }); });
    msgs.sort(function (a, b) { return a.getDate() - b.getDate(); });
    // o Gmail junta os e-mails agendados do mesmo assunto numa conversa só: lê só as mensagens novas
    var props = PropertiesService.getScriptProperties(), ultima = Number(props.getProperty('TG_ULTIMA_MSG') || 0);
    msgs = msgs.filter(function (m) { return m.getDate().getTime() > ultima; });
    msgs.forEach(function (m) {
      m.getAttachments().forEach(function (a) {
        var nome = a.getName();
        if (!/\.(xlsx|csv)$/i.test(nome)) return;
        try {
          var matriz = /\.csv$/i.test(nome) ? Utilities.parseCsv(a.getDataAsString('UTF-8')) : matrizDoXlsx_(a.copyBlob());
          var r = interpretarTG_(matriz);
          var res = gravarNaBase_(ss, r);
          registrar_(ss, [new Date(), m.getSubject(), m.getDate(), nome, r.tipo, res.n, res.total, r.aviso || '']);
        } catch (err) {
          registrar_(ss, [new Date(), m.getSubject(), m.getDate(), nome, 'ERRO', 0, 0, String(err && err.message || err)]);
        }
      });
      m.getThread().addLabel(marcador);
      props.setProperty('TG_ULTIMA_MSG', String(m.getDate().getTime()));
    });
    CacheService.getScriptCache().remove('api_dados'); // o app pega os dados novos na próxima abertura
  } finally { lock.releaseLock(); }
}

/** .xlsx → matriz (converte numa planilha temporária pela Drive API avançada e apaga). */
function matrizDoXlsx_(blob) {
  var f = Drive.Files.create({ name: 'tmp-TG-' + Date.now(), mimeType: 'application/vnd.google-apps.spreadsheet' }, blob);
  try { return SpreadsheetApp.openById(f.id).getSheets()[0].getDataRange().getValues(); }
  finally { DriveApp.getFileById(f.id).setTrashed(true); }
}

function abrirBase_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('BASE_TESOURO_ID'), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create(BASE_CFG.nomePlanilha);
    p.setProperty('BASE_TESOURO_ID', ss.getId());
    Logger.log('Planilha criada: ' + ss.getUrl() + '  · ID para o Api.gs: ' + ss.getId());
  }
  [['EMPENHOS', CAB_EMP], ['RP', CAB_RP], ['HISTORICO', CAB_HIST], ['IMPORTAÇÕES', CAB_LOG]].forEach(function (x) {
    var sh = ss.getSheetByName(x[0]);
    if (!sh) { sh = ss.insertSheet(x[0]); sh.getRange(2, 1, 1, x[1].length).setValues([x[1]]).setFontWeight('bold'); sh.setFrozenRows(2); }
  });
  var s1 = ss.getSheetByName('Sheet1') || ss.getSheetByName('Página1');
  if (s1 && ss.getSheets().length > 1) ss.deleteSheet(s1);
  return ss;
}

function lerAba_(ss, nome) {
  var sh = ss.getSheetByName(nome), n = sh.getLastRow();
  return n > 2 ? sh.getRange(3, 1, n - 2, sh.getLastColumn()).getValues() : [];
}

function escreverAba_(ss, nome, cab, linhas, titulo) {
  var sh = ss.getSheetByName(nome);
  sh.getRange(1, 1).setValue(titulo);
  sh.getRange(2, 1, 1, cab.length).setValues([cab]);
  var n = sh.getLastRow();
  if (n > 2) sh.getRange(3, 1, n - 2, Math.max(cab.length, sh.getLastColumn())).clearContent();
  if (linhas.length) sh.getRange(3, 1, linhas.length, cab.length).setValues(linhas);
}

function gravarNaBase_(ss, r) {
  var quando = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm');
  if (r.tipo === 'empenhos') {
    var e = mesclarPorUgr_(lerAba_(ss, 'EMPENHOS'), linhasEmpenhos_(r.empenhos), r.ugrs);
    escreverAba_(ss, 'EMPENHOS', CAB_EMP, e, 'EMPENHOS DO EXERCÍCIO – TG lido em ' + quando);
    return { n: r.empenhos.length, total: r2b_(r.empenhos.reduce(function (s, x) { return s + x.emp; }, 0)) };
  }
  if (r.tipo === 'rp') {
    var antigas = lerAba_(ss, 'RP');
    var novas = linhasRp_(r.rp, observacoesPorNe_(antigas));
    escreverAba_(ss, 'RP', CAB_RP, mesclarPorUgr_(antigas, novas, r.ugrs), 'RESTOS A PAGAR – TG lido em ' + quando);
    return { n: r.rp.length, total: r2b_(r.rp.reduce(function (s, x) { return s + x.aliq; }, 0)) };
  }
  if (r.tipo === 'historico') {
    var anos = {}; r.historico.forEach(function (h) { anos[h.ano] = 1; });
    var mantidas = lerAba_(ss, 'HISTORICO').filter(function (l) { return !(r.ugrs.indexOf(String(l[0])) >= 0 && anos[String(l[2])]); });
    var h = mantidas.concat(r.historico.map(function (x) { return [x.ugr, x.grupo, x.ano, x.valor]; }));
    escreverAba_(ss, 'HISTORICO', CAB_HIST, h, 'HISTÓRICO DE EMPENHOS – TG lido em ' + quando);
    return { n: r.historico.length, total: r2b_(r.historico.reduce(function (s, x) { return s + x.valor; }, 0)) };
  }
  return { n: 0, total: 0 };
}

function registrar_(ss, linha) { ss.getSheetByName('IMPORTAÇÕES').appendRow(linha); }

/** Carga única: copia 2022–2025 das abas da planilha Histórico de Recursos para a aba HISTORICO. */
function carregarHistoricoInicial() {
  var ss = abrirBase_(), orig = SpreadsheetApp.openById(BASE_CFG.historicoOrigem), abas = {};
  orig.getSheets().forEach(function (sh) { abas[sh.getName()] = sh.getDataRange().getDisplayValues(); });
  var linhas = historicoDasAbas_(abas, ['2022', '2023', '2024', '2025']);
  escreverAba_(ss, 'HISTORICO', CAB_HIST, linhas.map(function (x) { return [x.ugr, x.grupo, x.ano, x.valor]; }),
    'HISTÓRICO DE EMPENHOS – carga inicial da planilha Histórico de Recursos em ' + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'dd/MM/yyyy'));
  Logger.log(linhas.length + ' linhas de histórico copiadas.');
}

/* ====================================================================================
   Funções puras (testadas em Node: testes/teste_base.js)
   ==================================================================================== */

function r2b_(n) { return Math.round(n * 100) / 100; }
function normB_(s) { return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim(); }

/** pura · número do TG: 1234.5 (planilha) ou "1.234,50" / "-1.234,50" (csv) */
function numB_(v) {
  if (typeof v === 'number') return v;
  var s = String(v == null ? '' : v).trim();
  if (!s || s === '-' || s === '–') return 0;
  var neg = /^-|^\(|−/.test(s);
  s = s.replace(/[^\d,.]/g, '');
  if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
  var n = parseFloat(s);
  return isNaN(n) ? 0 : (neg ? -n : n);
}

/** pura · "785810000012026NE002070" → {ne:"2026NE002070", uge:"785810"}; "2026NE002070" → {ne, uge:""} */
function partesNe_(v) {
  var s = String(v == null ? '' : v).trim().toUpperCase();
  var m = s.match(/^(\d{6})\d{5}(\d{4}NE\d{6})$/);
  if (m) return { ne: m[2], uge: m[1] };
  m = s.match(/(\d{4}NE\d{6})/);
  return m ? { ne: m[1], uge: '' } : null;
}

/** pura · data do TG (Date, "dd/mm/aaaa" ou número de série do Excel) → "dd/mm/aaaa" */
function dataB_(v) {
  if (v instanceof Date) { var p = function (x) { return (x < 10 ? '0' : '') + x; }; return p(v.getDate()) + '/' + p(v.getMonth() + 1) + '/' + v.getFullYear(); }
  if (typeof v === 'number' && v > 30000 && v < 80000) return dataB_(new Date(Math.round((v - 25569) * 864e5) + 12 * 36e5));
  var m = String(v || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? m[0] : '';
}

/** pura · qual métrica é a coluna, pelo texto do cabeçalho (ordem importa: o mais específico primeiro) */
function metricaDaColuna_(t) {
  t = normB_(t);
  if (/RESTOS A PAGAR|\bRP\b|RPNP/.test(t)) {
    if (/REINSCRIT/.test(t)) return 'rp_reins';
    if (/INSCRIT/.test(t)) return 'rp_ins';
    if (/CANCELAD/.test(t)) return 'rp_can';
    if (/LIQUIDADOS? A PAGAR/.test(t)) return 'rp_lap';
    if (/A LIQUIDAR/.test(t)) return 'rp_aliq';
    if (/PAGOS?\b/.test(t)) return 'rp_pago';
    return '';
  }
  if (/CREDITO DISPONIVEL|DOTACAO|PROVISAO|DESTAQUE/.test(t)) return '';
  if (/EMPENHADAS? A LIQUIDAR|A LIQUIDAR/.test(t)) return 'aliq';
  if (/LIQUIDADAS? A PAGAR/.test(t)) return 'lap';
  if (/EMPENHADAS?/.test(t)) return 'emp';
  if (/LIQUIDADAS?/.test(t)) return 'liq';
  if (/PAGAS?\b|PAGAMENTOS?/.test(t)) return 'pago';
  return '';
}

/**
 * pura · lê um relatório do TG (matriz como vem do xlsx/csv) e devolve
 * {tipo:'empenhos'|'rp'|'historico'|'outro', ugrs:[...], empenhos:[...], rp:[...], historico:[...], aviso}
 * Padrão do TG: título, linha dos atributos, 2–3 linhas com código/nome/"Saldo Atual"/ano das métricas,
 * atributos com código e nome em colunas vizinhas e mescla vertical (célula vazia = valor de cima).
 */
function interpretarTG_(m, grupoFn) {
  grupoFn = grupoFn || grupoHistorico_;
  var out = { tipo: 'outro', ugrs: [], empenhos: [], rp: [], historico: [], aviso: '' };
  m = (m || []).map(function (l) { return (l || []).map(function (c) { return c == null ? '' : c; }); });
  // 1ª linha de dados = 1ª linha com NE ou com UGR de 6 dígitos na 1ª coluna
  var ini = -1;
  for (var i = 0; i < m.length && ini < 0; i++) {
    if (/^\d{6}$/.test(String(m[i][0]).trim())) { ini = i; break; }
    for (var c0 = 0; c0 < m[i].length; c0++) if (partesNe_(m[i][c0]) && /NE\d{6}$/.test(String(m[i][c0]).trim())) { ini = i; break; }
  }
  if (ini < 1) { out.aviso = 'sem linhas de dados reconhecíveis'; return out; }
  // linha dos atributos = a mais alta do bloco com texto na 1ª coluna
  var hAttr = ini - 1;
  for (var k = ini - 1; k >= 0 && k >= ini - 6; k--) if (String(m[k][0]).trim()) hAttr = k;
  var ncol = 0; m.forEach(function (l) { ncol = Math.max(ncol, l.length); });
  // texto de cada coluna no bloco (mescla horizontal: célula vazia herda da esquerda, só nas colunas de métrica)
  var bloco = [];
  for (var r = hAttr; r < ini; r++) {
    var linha = [];
    for (var c = 0; c < ncol; c++) {
      var v = String(m[r][c] == null ? '' : m[r][c]).trim();
      linha.push(v);
    }
    bloco.push(linha);
  }
  var textoCol = [];
  for (var c1 = 0; c1 < ncol; c1++) textoCol.push(bloco.map(function (l) { return l[c1]; }).filter(String).join(' | '));
  // atributos pelo conteúdo da 1ª linha de dados + cabeçalho
  var cols = { ugr: -1, uge: -1, pi: -1, ne: -1, desc: -1, emis: -1 };
  var dados0 = m[ini];
  for (var c2 = 0; c2 < ncol; c2++) {
    var tc = normB_(textoCol[c2]), v0 = String(dados0[c2] == null ? '' : dados0[c2]).trim();
    if (cols.ne < 0 && partesNe_(v0) && /NE\d{6}$/.test(v0)) { cols.ne = c2; continue; }
    if (/^\d{6}$/.test(v0)) {
      if (/EMITENTE|UGE|EXECUTORA/.test(tc) && cols.uge < 0) cols.uge = c2;
      else if (cols.ugr < 0) cols.ugr = c2;
      continue;
    }
    if (cols.pi < 0 && /^[A-Z][A-Z0-9]{10}$/.test(v0.replace(/\./g, '')) && /\d/.test(v0)) { cols.pi = c2; continue; }
    if (cols.emis < 0 && (/EMISS|DIA/.test(tc) || dataB_(dados0[c2]) && dados0[c2] instanceof Date)) { if (dataB_(dados0[c2])) { cols.emis = c2; continue; } }
  }
  for (var c3 = 0; c3 < ncol; c3++) if (/DESCRI/.test(normB_(textoCol[c3])) && c3 > cols.ne && cols.ne >= 0) { cols.desc = c3; break; }
  if (cols.desc < 0 && cols.ne >= 0 && cols.ne + 1 < ncol && !metricaDaColuna_(textoCol[cols.ne + 1])) cols.desc = cols.ne + 1;
  if (cols.ne < 0 || cols.ugr < 0) { out.aviso = 'sem coluna de NE (Crédito Disponível, ou NE = -9): ignorado'; return out; }
  // métricas: herdam o nome da coluna à esquerda quando o TG mescla na horizontal
  var mets = [], nomeAnt = '';
  for (var c4 = Math.max(cols.ne, cols.desc, cols.pi, cols.emis) + 1; c4 < ncol; c4++) {
    var tx = textoCol[c4];
    var semAno = tx.replace(/\b(19|20)\d{2}\b/g, '').replace(/\|/g, ' ').replace(/\b\d{1,3}\b/g, '').replace(/SALDO ATUAL|MOVIM\.? LIQUIDO ACUM\.?/gi, '').trim();
    var nome = metricaDaColuna_(semAno) || (!semAno ? nomeAnt : '');
    var ano = (tx.match(/\b(20\d{2}|19\d{2})\b/) || [])[1] || '';
    if (nome) { mets.push({ c: c4, met: nome, ano: ano }); nomeAnt = nome; }
  }
  var temRp = mets.some(function (x) { return /^rp_/.test(x.met); });
  var anosEmp = {}; mets.forEach(function (x) { if (x.met === 'emp' && x.ano) anosEmp[x.ano] = 1; });
  var ehHist = !temRp && Object.keys(anosEmp).length > 1;
  if (!mets.length) { out.aviso = 'nenhuma métrica de empenho ou RP (ex.: Crédito Disponível): ignorado'; return out; }
  out.tipo = temRp ? 'rp' : ehHist ? 'historico' : 'empenhos';

  // linhas de dados, com mescla vertical preenchida, somadas por UGR × NE
  var acc = {}, ordem = [], ultimo = {}, ugrs = {};
  for (var j = ini; j < m.length; j++) {
    var l = m[j];
    var get = function (c) {
      if (c < 0) return '';
      var v = l[c];
      if (v === '' || v == null) return ultimo[c] || '';
      ultimo[c] = v; return v;
    };
    var ugr = String(get(cols.ugr)).trim();
    if (!/^\d{6}$/.test(ugr)) continue; // linha de total/rodapé
    var pn = partesNe_(get(cols.ne));
    if (!pn) continue;
    var uge = cols.uge >= 0 ? String(get(cols.uge)).trim() : pn.uge;
    var chave = ugr + '|' + pn.ne;
    var x = acc[chave];
    if (!x) {
      x = acc[chave] = { ugr: ugr, uge: uge, pi: String(get(cols.pi)).trim().replace(/\./g, ''), ne: pn.ne, ano: pn.ne.slice(0, 4),
        emissao: cols.emis >= 0 ? dataB_(get(cols.emis)) : '', d: cols.desc >= 0 ? String(get(cols.desc)).trim() : '', v: {}, porAno: {} };
      ordem.push(chave);
    }
    ugrs[ugr] = 1;
    mets.forEach(function (mt) {
      var n = numB_(l[mt.c]);
      if (!n) return;
      if (ehHist) x.porAno[mt.ano] = (x.porAno[mt.ano] || 0) + n;
      else x.v[mt.met] = (x.v[mt.met] || 0) + n;
    });
  }
  out.ugrs = Object.keys(ugrs).sort();
  ordem.forEach(function (k2) {
    var x = acc[k2], v = x.v, g = function (n) { return r2b_(v[n] || 0); };
    if (out.tipo === 'empenhos') {
      var emp = g('emp'), lap = g('lap');
      var pago = v.pago != null ? g('pago') : (v.liq != null ? r2b_(g('liq') - lap) : 0);
      var aliq = v.liq != null ? r2b_(emp - g('liq')) : (v.aliq != null ? g('aliq') : r2b_(emp - lap - pago));
      out.empenhos.push({ ugr: x.ugr, uge: x.uge, pi: x.pi, ne: x.ne, emissao: x.emissao, d: x.d, emp: emp, lap: lap, pago: pago, aliq: aliq });
    } else if (out.tipo === 'rp') {
      var ins = g('rp_ins'), re = g('rp_reins'), can = g('rp_can'), pg = g('rp_pago'), lp = g('rp_lap');
      out.rp.push({ ugr: x.ugr, uge: x.uge, pi: x.pi, ne: x.ne, ano: x.ano, d: x.d, ins: ins, reins: re, can: can, pago: pg, lap: lp,
        aliq: r2b_(ins + re - can - pg - lp) });
    } else {
      Object.keys(x.porAno).forEach(function (a) { x.porAno[a] = r2b_(x.porAno[a]); });
      x.grupo = grupoFn(x.pi, x.d, x.ano, x.ugr);
      out.historico.push(x);
    }
  });
  if (out.tipo === 'historico') {
    // agrega NE → UGR × grupo × ano
    var ag = {}, lista = [];
    out.historico.forEach(function (x) {
      Object.keys(x.porAno).forEach(function (a) {
        var g2 = grupoFn(x.pi, x.d, a, x.ugr), k3 = x.ugr + '|' + g2 + '|' + a;
        if (!ag[k3]) { ag[k3] = { ugr: x.ugr, grupo: g2, ano: a, valor: 0 }; lista.push(ag[k3]); }
        ag[k3].valor = r2b_(ag[k3].valor + x.porAno[a]);
      });
    });
    out.historico = lista.filter(function (h) { return Math.abs(h.valor) > 0.004; });
  }
  return out;
}

/**
 * pura · grupo do Histórico pelo PI (mesmas regras da aba "PIs por grupo").
 * Taquari: PI O.CS7, PI de crédito extraordinário terminado em Z.9.RX, ou NE cuja descrição cite TAQUARI.
 * O.CS6 sem TAQUARI na descrição = Operação Ágata.
 */
function grupoHistorico_(pi, desc, ano, ugr) {
  var s = String(pi || '').replace(/\./g, '').toUpperCase(), d = normB_(desc), navio = ugr && String(ugr) !== '785100';
  var taq = /^OCS7/.test(s) || /Z9RX$/.test(s) || /TAQUARI/.test(d);
  if (taq) return String(ano) === '2023' ? 'Operação Taquari I (2023)' : 'Operação Taquari II (2024)';
  if (/^OCS6/.test(s)) return 'Operação Ágata';
  // manutenção de navio em PI de outro grupo (aba "PIs por grupo"): nos navios, G.471.MN, X.488.DV e L.4A1 são PROGEM;
  // no GPNSUL, L.4A1 é PROGEM salvo viatura, e X.404 (meios e embarcações) é PROGEM
  if (navio && /^(G471MN|X488DV|L4A1)/.test(s)) return 'PROGEM';
  if (/^L4A1/.test(s)) return /VIATURA|VEICULO|AUTOMOVEL|CAMINH|ONIBUS|MOTOCICLETA/.test(d) ? 'Outros' : 'PROGEM';
  if (/^G471FC/.test(s)) return 'FC – Funcionamento';
  if (/^G471MN/.test(s)) return 'MN – Manutenção';
  if (/^Z4C3SL/.test(s)) return 'SL – Sobra lícita';
  if (/^Z4C3HB/.test(s)) return 'HB – Habitabilidade';
  if (/^X488DV/.test(s)) return 'DV – Despesas variadas';
  if (/^B441MR/.test(s)) return 'B.MR – Manutenção de rancho';
  if (/^B44101/.test(s)) return 'B.441.01 – Alimentação';
  if (/^(P|Y3E2|X404)/.test(s)) return 'PROGEM';
  return 'Outros';
}

/** pura · linhas da aba EMPENHOS / RP (na ordem das colunas) */
function linhasEmpenhos_(lista) {
  return lista.map(function (x) { return [x.ugr, x.uge, x.pi, x.ne, x.emissao, x.d, x.emp, x.lap, x.pago, x.aliq]; });
}
function observacoesPorNe_(linhasRp) {
  var o = {};
  linhasRp.forEach(function (l) { if (String(l[12] || '').trim()) o[String(l[0]) + '|' + String(l[3])] = String(l[12]); });
  return o;
}
function linhasRp_(lista, obs) {
  obs = obs || {};
  return lista.map(function (x) { return [x.ugr, x.uge, x.pi, x.ne, x.ano, x.d, x.ins, x.reins, x.can, x.pago, x.lap, x.aliq, obs[x.ugr + '|' + x.ne] || '']; });
}

/** pura · troca só as UGRs que vieram no arquivo; as outras ficam como estavam. */
function mesclarPorUgr_(antigas, novas, ugrsDoArquivo) {
  return antigas.filter(function (l) { return ugrsDoArquivo.indexOf(String(l[0])) < 0; }).concat(novas);
}

/** pura · abas do Histórico de Recursos (planilha atual) → [{ugr, grupo, ano, valor}] para os anos pedidos */
function historicoDasAbas_(abas, anosQueQuero) {
  var mapa = { 'GPNSUL': '785100', 'TRITAO': '785101', 'BENEVENTE': '785106', 'BABITONGA': '785107', 'MEARIM': '785120' };
  var out = [];
  Object.keys(abas).forEach(function (nome) {
    var ugr = '';
    Object.keys(mapa).forEach(function (k) { if (normB_(nome).indexOf(k) >= 0) ugr = mapa[k]; });
    if (!ugr) return;
    var m = abas[nome], h = -1;
    for (var i = 0; i < m.length; i++) if (normB_(m[i][0]) === 'GRUPO') { h = i; break; }
    if (h < 0) return;
    for (var j = h + 1; j < m.length; j++) {
      var g = String(m[j][0] || '').trim();
      if (!g || normB_(g).indexOf('TOTAL') === 0) continue;
      g = g.replace(/^GD – Gastos diversos/, 'DV – Despesas variadas');
      for (var c = 1; c < m[h].length; c++) {
        var ano = String(m[h][c]).trim();
        if (anosQueQuero.indexOf(ano) < 0) continue;
        var v = numB_(String(m[j][c] || '').replace('R$', ''));
        if (Math.abs(v) > 0.004) out.push({ ugr: ugr, grupo: g, ano: ano, valor: r2b_(v) });
      }
    }
  });
  return out;
}
