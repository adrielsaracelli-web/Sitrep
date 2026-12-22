/**
 * LeituraTG.gs — SITREP Logística · leitura dos relatórios do Tesouro Gerencial que chegam por e-mail
 *
 * Só lê: transforma o anexo .xlsx/.csv em listas. Quem grava nas planilhas é o AtualizarSitreps.gs.
 * O tipo do relatório é reconhecido pelas métricas do cabeçalho, não pelo assunto do e-mail:
 *   RESTOS A PAGAR (itens 40 a 46) · EMPENHOS À LIQ, LIQ E PG (29, 32, 34) · CRÉDITO DISPONÍVEL.
 * O HISTÓRICO DE RECURSOS EMPENHADOS (uma coluna por ano) é reconhecido só para não ser confundido com empenhos.
 */

/** .xlsx → matriz (converte numa planilha temporária pela Drive API avançada e apaga). */
function matrizDoXlsx_(blob) {
  // o TG manda o anexo como "application/x-msexcel"; o conteúdo é .xlsx
  blob.setContentType('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  var f = Drive.Files.create({ name: 'tmp-TG-' + Date.now(), mimeType: 'application/vnd.google-apps.spreadsheet' }, blob);
  try { return SpreadsheetApp.openById(f.id).getSheets()[0].getDataRange().getValues(); }
  finally { DriveApp.getFileById(f.id).setTrashed(true); }
}

function r2b_(n) { return Math.round(n * 100) / 100; }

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
 * {tipo:'empenhos'|'rp'|'historico'|'outro', ugrs:[...], empenhos:[...], rp:[...], aviso}
 * Padrão do TG: título, linha dos atributos, 2–3 linhas com código/nome/"Saldo Atual"/ano das métricas,
 * atributos com código e nome em colunas vizinhas e mescla vertical (célula vazia = valor de cima).
 */
function interpretarTG_(m) {
  var out = { tipo: 'outro', ugrs: [], empenhos: [], rp: [], aviso: '' };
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
  if (ehHist) { out.aviso = 'Histórico (uma coluna por ano): não alimenta as planilhas SITREP'; return out; }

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
        emissao: cols.emis >= 0 ? dataB_(get(cols.emis)) : '', d: cols.desc >= 0 ? String(get(cols.desc)).trim() : '', v: {} };
      ordem.push(chave);
    }
    ugrs[ugr] = 1;
    mets.forEach(function (mt) {
      var n = numB_(l[mt.c]);
      if (!n) return;
      x.v[mt.met] = (x.v[mt.met] || 0) + n;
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
    } else {
      var ins = g('rp_ins'), re = g('rp_reins'), can = g('rp_can'), pg = g('rp_pago'), lp = g('rp_lap');
      out.rp.push({ ugr: x.ugr, uge: x.uge, pi: x.pi, ne: x.ne, ano: x.ano, d: x.d, ins: ins, reins: re, can: can, pago: pg, lap: lp,
        aliq: r2b_(ins + re - can - pg - lp) });
    }
  });
  return out;
}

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
