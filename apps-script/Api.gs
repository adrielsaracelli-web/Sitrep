/**
 * Api.gs — SITREP Logística · API do app de recursos (v1, 19/12/2026)
 *
 * O app (site no GitHub Pages) pede os dados a este script e recebe um JSON.
 * O script só LÊ as planilhas de fechamento que a Logística já mantém:
 *   SITREP Saldos · SITREP Empenhos 2026 · SITREP Restos a Pagar · Histórico de Recursos,
 *   ou, com PLANILHAS.base preenchido, só SITREP Saldos + SITREP Base – Tesouro (BaseTesouro.gs,
 *   que precisa estar no mesmo projeto).
 * Nada é gravado nas planilhas.
 *
 * INSTALAÇÃO (uma vez, na conta dona das planilhas):
 *  1. script.google.com › Novo projeto › nome "SITREP Logística – API" › colar este arquivo.
 *  2. Trocar CODIGO_INICIAL (mínimo 8 caracteres) e rodar uma vez  definirCodigoDoApp  (▶ Executar) e autorizar.
 *  3. Rodar  testarLeitura  e conferir no log os totais por OM.
 *  4. Implantar › Nova implantação › App da Web
 *       Executar como: Eu        Quem pode acessar: Qualquer pessoa
 *     Copiar o URL que termina em /exec e colar no arquivo docs/config.js do app.
 *  5. Para mudar o código depois: alterar CODIGO_INICIAL e rodar definirCodigoDoApp de novo
 *     (todos os aparelhos pedem o código novo na próxima abertura).
 *
 * Segurança: sem o código certo o script devolve só {ok:false}. Depois de 20 erros em
 * 10 minutos ele fica 10 minutos sem responder a ninguém (freio contra tentativa e erro).
 *
 * As funções marcadas "pura" não usam serviços do Google: são testadas em Node (pasta testes/).
 */

var CODIGO_INICIAL = 'TROCAR-ANTES-DE-RODAR';
var API_VERSAO = 2;
var API_CACHE_SEG = 60;

var PLANILHAS = {
  saldos: '1Jl4m1z2PPv1wvPH8fAiaEHjDbMYAKX3NkQi20voSHhU',     // SITREP Saldos – GPNSUL e Navios
  empenhos: '1eDpgBjuBrvna6LwioUXUpZtjz1NwRmsml9qS90XUQw4',   // SITREP Empenhos 2026 – GPNSUL e Navios
  rp: '11pSAPxsUDHsHzJNBwNq7he99jRxYAOSOPL4r7Nct2aM',         // SITREP Restos a Pagar – GPNSUL e Navios
  historico: '1u8hJL4G4DtgIXCohrXslRO7ioHvyE8WPtm5__Qgk6zo',  // Histórico de Recursos
  // Base única do Tesouro (BaseTesouro.gs). Com o ID preenchido, Empenhos, RP e Histórico saem
  // dela e as 3 planilhas acima deixam de ser lidas; só a de Saldos continua. Vazio = modo antigo.
  base: ''
};

/* Ordem fixa das OM (a mesma dos SITREPs). "abas" = nomes possíveis da aba em cada planilha. */
var OMS = [
  { id: 'gpnsul', nome: 'ComGptPatNavS', curto: 'GPNSUL', ug: '785100', abas: ['GPNSUL', 'ComGptPatNavS (GPNSUL)', 'ComGptPatNavS'] },
  { id: 'tritao', nome: 'RbAM Tritão', curto: 'Tritão', ug: '785101', abas: ['RbAM Tritão'] },
  { id: 'benevente', nome: 'NPa Benevente', curto: 'Benevente', ug: '785106', abas: ['NPa Benevente'] },
  { id: 'babitonga', nome: 'NPa Babitonga', curto: 'Babitonga', ug: '785107', abas: ['NPa Babitonga'] },
  { id: 'mearim', nome: 'NApOc Mearim', curto: 'Mearim', ug: '785120', abas: ['NApOc Mearim'] }
];

function definirCodigoDoApp() {
  if (!CODIGO_INICIAL || CODIGO_INICIAL.length < 8 || CODIGO_INICIAL === 'TROCAR-ANTES-DE-RODAR')
    throw new Error('Escreva um código de pelo menos 8 caracteres em CODIGO_INICIAL.');
  PropertiesService.getScriptProperties().setProperty('CODIGO_APP', CODIGO_INICIAL);
  CacheService.getScriptCache().removeAll(['api_dados', 'api_erros']);
  Logger.log('Código do app definido. Informe-o só a quem pode ver o app.');
}

/** Roda pelo editor para conferir a leitura antes de implantar. */
function testarLeitura() {
  var d = montarDadosApp_(lerPlanilhas_(), new Date());
  d.oms.forEach(function (o) {
    Logger.log(o.curto + ': disponível ' + o.saldo.saldo + ' · empenhado ' + o.empenhado.empenhado + ' · RP a liquidar ' + o.rp.aLiquidar);
  });
  Logger.log('Alertas: ' + d.alertas.length + ' · tamanho do JSON: ' + JSON.stringify(d).length + ' caracteres');
  Logger.log(d.sitrep);
}

/* ---------- entrada HTTP ---------- */

function doGet(e) { return responderApi_(e && e.parameter ? e.parameter : {}); }

function doPost(e) {
  var p = {};
  try { p = JSON.parse(e.postData.contents || '{}'); } catch (err) { p = {}; }
  return responderApi_(p);
}

function responderApi_(p) {
  var saida;
  try { saida = tratarPedido_(p); }
  catch (err) { saida = { ok: false, erro: 'falha', detalhe: String(err && err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(saida)).setMimeType(ContentService.MimeType.JSON);
}

function tratarPedido_(p) {
  var cache = CacheService.getScriptCache();
  var erros = Number(cache.get('api_erros') || 0);
  if (erros >= 20) return { ok: false, erro: 'bloqueado' };
  var codigo = PropertiesService.getScriptProperties().getProperty('CODIGO_APP');
  if (!codigo) return { ok: false, erro: 'sem_codigo' };
  if (!codigoConfere_(String(p.k || ''), codigo)) {
    cache.put('api_erros', String(erros + 1), 600);
    return { ok: false, erro: 'codigo' };
  }
  if (p.acao === 'entrar') return { ok: true, versao: API_VERSAO };
  if (!p.fresco) {
    var c = cache.get('api_dados');
    if (c) { var o = JSON.parse(c); o.doCache = true; return o; }
  }
  var dados = montarDadosApp_(lerPlanilhas_(), new Date());
  dados.ok = true;
  dados.versao = API_VERSAO;
  try { cache.put('api_dados', JSON.stringify(dados), API_CACHE_SEG); } catch (err) { /* grande demais para o cache: segue sem */ }
  return dados;
}

/* compara sem atalho (mesmo tempo para qualquer erro) */
function codigoConfere_(a, b) {
  if (a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Lê as 4 planilhas como texto (o mesmo que aparece na tela). */
function lerPlanilhas_() {
  var t = {}, ids = {};
  if (PLANILHAS.base) ids = { saldos: PLANILHAS.saldos, base: PLANILHAS.base };
  else Object.keys(PLANILHAS).forEach(function (k) { if (k !== 'base' && PLANILHAS[k]) ids[k] = PLANILHAS[k]; });
  Object.keys(ids).forEach(function (k) {
    var ss = SpreadsheetApp.openById(ids[k]), abas = {};
    ss.getSheets().forEach(function (sh) { var r = sh.getDataRange(); abas[sh.getName()] = k === 'base' ? r.getValues() : r.getDisplayValues(); }); // base: números crus
    t[k] = abas;
  });
  if (t.base) {
    var conv = matrizesDaBase_(t.base);
    t.empenhos = conv.empenhos; t.rp = conv.rp; t.historico = conv.historico;
    delete t.base;
  }
  return t;
}

/* ====================================================================================
   Funções puras (sem Google): recebem as matrizes de texto e montam o JSON do app.
   ==================================================================================== */

/** pura · "R$ 1.234,56" / "-R$ 0,01" / "–" / "12,9%" → número */
function num_(v) {
  if (typeof v === 'number') return v;
  var s = String(v == null ? '' : v).trim();
  if (!s || s === '–' || s === '-' || s === '—') return 0;
  var neg = /^-|^\(|−/.test(s);
  s = s.replace(/[^\d,.]/g, '').replace(/\./g, '').replace(',', '.');
  var n = parseFloat(s);
  if (isNaN(n)) return 0;
  return neg ? -n : n;
}
function r2_(n) { return Math.round(n * 100) / 100; }
function norm_(s) { return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim(); }

/** pura · PI sem pontos (G471FC501L0) → com pontos (G.471.FC.5.0.1.L0). PI já pontuado ou curto volta igual. */
function piPontos_(pi) {
  var s = String(pi || '').trim();
  if (s.indexOf('.') >= 0 || s.length !== 11) return s;
  return [s[0], s.slice(1, 4), s.slice(4, 6), s[6], s[7], s[8], s.slice(9)].join('.');
}

/** pura · recurso pelo PI, nos mesmos rótulos da planilha de Empenhos. */
function recursoDoPi_(pi) {
  var s = String(pi || '').replace(/\./g, '').toUpperCase();
  if (/^P3DR/.test(s)) return 'PROGEM – PDR (docagem)';
  if (/^(P|Y3E2|L4A1)/.test(s)) return 'PROGEM – Manutenção corrente';
  if (/^G471FC/.test(s)) return 'FC – Funcionamento';
  if (/^G471MN/.test(s)) return 'MN – Manutenção';
  if (/^Z4C3SL/.test(s)) return 'SL – Sobras lícitas';
  if (/^Z4C3HB/.test(s)) return 'HB – Habitabilidade';
  if (/^X488DV/.test(s)) return 'DV – Despesas variadas';
  if (/^X488DP/.test(s)) return 'Diárias';
  if (/^X488MM/.test(s)) return 'Manobras (ComOpNav)';
  if (/^B441MR/.test(s)) return 'B.MR – Manutenção de rancho';
  if (/^B44101/.test(s)) return 'B.441.01 – Alimentação (rancho)';
  if (/^O427/.test(s)) return 'O.427 – Comunicação institucional';
  if (/^OCS9/.test(s)) return 'O.CS9 – Emprego conjunto';
  if (/^Y3E9/.test(s)) return 'IACIT';
  if (/^Z470/.test(s)) return 'Combustível';
  return 'Outros';
}

/** pura · sigla curta do recurso para o selo da tela */
function siglaRecurso_(rec) {
  var r = String(rec || '');
  if (/PDR/.test(r)) return 'PDR';
  if (/^PROGEM/.test(r)) return 'PROGEM';
  if (/^B\.441\.01/.test(r)) return 'ALIM';
  if (/^Opera/.test(r)) return 'TAQ';
  var fixas = { 'IACIT': 'IACIT', 'Diárias': 'DIÁR.', 'Combustível': 'COMB.', 'Manobras (ComOpNav)': 'MANOB.', 'Outros': 'OUTR.' };
  if (fixas[r]) return fixas[r];
  var m = r.match(/^([A-Z][A-Z.0-9]*)\s+–/);
  if (m) return m[1];
  return r.slice(0, 4).toUpperCase();
}

function abaDaOm_(abas, om) {
  for (var i = 0; i < om.abas.length; i++) if (abas[om.abas[i]]) return abas[om.abas[i]];
  var alvo = norm_(om.nome);
  for (var k in abas) if (norm_(k).indexOf(alvo) >= 0 || alvo.indexOf(norm_(k)) >= 0) return abas[k];
  return null;
}

/** pura · índices das colunas pelo nome do cabeçalho (início do nome, sem acento). */
function colunas_(cab, mapa) {
  var c = cab.map(norm_), out = {};
  Object.keys(mapa).forEach(function (k) {
    var alvos = [].concat(mapa[k]).map(norm_), idx = -1;
    for (var a = 0; a < alvos.length && idx < 0; a++)
      for (var i = 0; i < c.length; i++) if (c[i] && c[i].indexOf(alvos[a]) === 0) { idx = i; break; }
    out[k] = idx;
  });
  return out;
}
function cel_(linha, i) { return i >= 0 && i < linha.length ? linha[i] : ''; }

/** pura · posição do TG no título ("SALDO DO TG DE 09DEZ (… recebidos em 10DEZ)") */
function posicaoTG_(titulo) {
  var m = String(titulo || '').match(/TG DE (\d{2}[A-Z]{3})/i);
  var r = String(titulo || '').match(/recebid\w* em (\d{2}[A-Z]{3})/i);
  return { tg: m ? m[1].toUpperCase() : '', recebido: r ? r[1].toUpperCase() : '' };
}

/* ---------- SITREP Saldos ---------- */
/** pura */
function lerSaldosOm_(m) {
  var out = { titulo: cel_(m[0] || [], 0), celulas: [], total: { saldo: 0, residual: 0, ceimrg: 0, emProcesso: 0 } };
  var h = -1;
  for (var i = 0; i < m.length; i++) if (norm_(cel_(m[i], 1)) === 'PTRES') { h = i; break; }
  if (h < 0) return out;
  var c = colunas_(m[h], { esf: 'ESF', ptres: 'PTRES', fr: 'FR', nd: 'ND', ug: 'UGR', pi: 'PI', rp: 'RP', saldo: 'SALDO', residual: 'SALDO RESIDUAL', ceimrg: 'SOLEMP', proc: 'EM PROCESSO', obs: 'OBSERV', mov: 'MOVIMENT' });
  for (var j = h + 1; j < m.length; j++) {
    var l = m[j], pi = String(cel_(l, c.pi)).trim();
    if (norm_(pi) === 'TOTAL') {
      out.total = { saldo: num_(cel_(l, c.saldo)), residual: num_(cel_(l, c.residual)), ceimrg: num_(cel_(l, c.ceimrg)), emProcesso: num_(cel_(l, c.proc)) };
      break;
    }
    if (!pi) continue;
    var rpTxt = String(cel_(l, c.rp));
    out.celulas.push({
      ptres: String(cel_(l, c.ptres)).trim(), fr: String(cel_(l, c.fr)).trim(), nd: String(cel_(l, c.nd)).trim(),
      pi: piPontos_(pi), recurso: recursoDoPi_(pi), rp: /RP 1/.test(rpTxt) ? 1 : /RP 2/.test(rpTxt) ? 2 : 0,
      saldo: num_(cel_(l, c.saldo)), residual: num_(cel_(l, c.residual)), ceimrg: num_(cel_(l, c.ceimrg)), emProcesso: num_(cel_(l, c.proc)),
      obs: String(cel_(l, c.obs)).trim(), mov: String(cel_(l, c.mov)).trim()
    });
  }
  return out;
}

/* ---------- quadro "RECURSO ... TOTAL" (Empenhos e RP) + lista de NE ---------- */
/** pura · devolve {quadro:[linhas], total:linha, cabQuadro, lista:[linhas], cabLista} */
function blocos_(m) {
  var hs = [];
  for (var i = 0; i < m.length; i++) if (norm_(cel_(m[i], 0)) === 'RECURSO') hs.push(i);
  var out = { cabQuadro: [], quadro: [], total: null, cabLista: [], lista: [] };
  if (hs.length) {
    out.cabQuadro = m[hs[0]];
    for (var j = hs[0] + 1; j < m.length; j++) {
      var a = norm_(cel_(m[j], 0));
      if (!a) break;
      if (a.indexOf('TOTAL') === 0) { out.total = m[j]; break; }
      out.quadro.push(m[j]);
    }
  }
  if (hs.length > 1) {
    out.cabLista = m[hs[1]];
    for (var k = hs[1] + 1; k < m.length; k++) if (String(cel_(m[k], 2)).trim()) out.lista.push(m[k]);
  }
  return out;
}

/* ---------- SITREP Empenhos ---------- */
/** pura */
function lerEmpenhosOm_(m) {
  var b = blocos_(m);
  var cq = colunas_(b.cabQuadro, { rec: 'RECURSO', pis: 'PI', n: 'N', emp: 'EMPENHADO', lap: 'LIQUIDADO A PAGAR', pago: 'PAGO', aliq: 'A LIQUIDAR' });
  var lin = function (l) { return { empenhado: num_(cel_(l, cq.emp)), liqAPagar: num_(cel_(l, cq.lap)), pago: num_(cel_(l, cq.pago)), aLiquidar: num_(cel_(l, cq.aliq)), nNE: num_(cel_(l, cq.n)) }; };
  var porRecurso = b.quadro.map(function (l) { var o = lin(l); o.recurso = String(cel_(l, cq.rec)).trim(); o.pis = String(cel_(l, cq.pis)).trim(); return o; });
  var total = b.total ? lin(b.total) : { empenhado: 0, liqAPagar: 0, pago: 0, aLiquidar: 0, nNE: 0 };
  var cl = colunas_(b.cabLista, { rec: 'RECURSO', pi: 'PI', ne: 'NE', em: 'EMISSAO', uge: 'UGE', d: 'DESCRICAO', emp: 'EMPENHADO', lap: 'LIQUIDADO A PAGAR', pago: 'PAGO', aliq: 'A LIQUIDAR' });
  var nes = b.lista.map(function (l) {
    return { recurso: String(cel_(l, cl.rec)).trim(), pi: piPontos_(cel_(l, cl.pi)), ne: String(cel_(l, cl.ne)).trim(), emissao: dataIso_(cel_(l, cl.em)),
      d: String(cel_(l, cl.d)).trim(), emp: num_(cel_(l, cl.emp)), lap: num_(cel_(l, cl.lap)), pago: num_(cel_(l, cl.pago)), aliq: num_(cel_(l, cl.aliq)) };
  });
  return { porRecurso: porRecurso, total: total, nes: nes, fonte: cel_(m[1] || [], 0) };
}

/** pura · "03/03/2026" → "2026-03-03" */
function dataIso_(v) {
  var m = String(v || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? m[3] + '-' + m[2] + '-' + m[1] : String(v || '');
}

/* ---------- SITREP Restos a Pagar ---------- */
/** pura */
function lerRpOm_(m) {
  var b = blocos_(m);
  var cq = colunas_(b.cabQuadro, { rec: 'RECURSO', n: 'N', ins: 'INSCRITO', can: 'CANCELADO', pago: 'PAGO', lap: 'LIQUIDADO A PAGAR', aliq: 'A LIQUIDAR' });
  var lin = function (l) { return { nNE: num_(cel_(l, cq.n)), inscrito: num_(cel_(l, cq.ins)), cancelado: num_(cel_(l, cq.can)), pago: num_(cel_(l, cq.pago)), liqAPagar: num_(cel_(l, cq.lap)), aLiquidar: num_(cel_(l, cq.aliq)) }; };
  var porRecurso = b.quadro.map(function (l) { var o = lin(l); o.recurso = String(cel_(l, cq.rec)).trim(); return o; });
  var total = b.total ? lin(b.total) : { nNE: 0, inscrito: 0, cancelado: 0, pago: 0, liqAPagar: 0, aLiquidar: 0 };
  var cl = colunas_(b.cabLista, { rec: 'RECURSO', pi: 'PI', ne: 'NE', ano: 'ANO', d: 'DESCRICAO', ins: 'INSCRITO', reins: 'REINSCRITO', can: 'CANCELADO', pago: 'PAGO', lap: 'LIQUIDADO A PAGAR', aliq: 'A LIQUIDAR', obs: 'OBSERV' });
  var nes = b.lista.map(function (l) {
    return { recurso: String(cel_(l, cl.rec)).trim(), ne: String(cel_(l, cl.ne)).trim(), ano: String(cel_(l, cl.ano)).trim(), d: String(cel_(l, cl.d)).trim(),
      inscrito: r2_(num_(cel_(l, cl.ins)) + num_(cel_(l, cl.reins))), cancelado: num_(cel_(l, cl.can)), pago: num_(cel_(l, cl.pago)),
      lap: num_(cel_(l, cl.lap)), aliq: num_(cel_(l, cl.aliq)), obs: String(cel_(l, cl.obs)).trim() };
  }).filter(function (x) { return x.aliq > 0.004 || x.lap > 0.004 || x.obs; });
  return { porRecurso: porRecurso, total: total, nes: nes };
}

/* ---------- Histórico de Recursos ---------- */
/** pura */
function lerHistoricoOm_(m) {
  var h = -1;
  for (var i = 0; i < m.length; i++) if (norm_(cel_(m[i], 0)) === 'GRUPO') { h = i; break; }
  if (h < 0) return { anos: [], linhas: [], total: null };
  var anos = [];
  for (var c = 1; c < m[h].length; c++) if (/^\d{4}$/.test(String(m[h][c]).trim())) anos.push({ ano: String(m[h][c]).trim(), col: c });
  var linhas = [], total = null;
  for (var j = h + 1; j < m.length; j++) {
    var g = String(cel_(m[j], 0)).trim();
    if (!g) continue;
    var vals = anos.map(function (a) { return num_(cel_(m[j], a.col)); });
    var soma = r2_(vals.reduce(function (s, x) { return s + x; }, 0));
    var o = { grupo: g.replace(/^GD – Gastos diversos/, 'DV – Despesas variadas'), valores: vals, total: soma, taquari: /TAQUARI|AGATA/.test(norm_(g)) };
    if (norm_(g).indexOf('TOTAL') === 0) { total = o; break; }
    if (soma > 0.004) linhas.push(o);
  }
  return { anos: anos.map(function (a) { return a.ano; }), linhas: linhas, total: total };
}

/* ---------- alertas: linhas "⚠" das observações do SITREP Saldos ---------- */
/** pura */
function alertasDasCelulas_(om, celulas) {
  var out = [];
  celulas.forEach(function (c) {
    String(c.obs || '').split('\n').forEach(function (t) {
      t = t.trim();
      if (t.charAt(0) === '⚠') out.push({ om: om.id, omNome: om.curto, pi: c.pi, nd: c.nd, recurso: c.recurso, texto: t.replace(/^⚠\s*/, '') });
    });
  });
  return out;
}

/* ---------- formatação para o SITREP de WhatsApp ---------- */
function brl_(n) {
  var neg = n < 0, s = Math.abs(n).toFixed(2).split('.');
  s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (neg ? '-' : '') + 'R$ ' + s[0] + ',' + s[1];
}
function dataBr_(d) { var p = function (x) { return (x < 10 ? '0' : '') + x; }; return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear(); }

/** pura · texto pronto do WhatsApp (formato do 2T Adriel, adaptado ao v1) */
function montarSitrep_(d, agora) {
  var L = [];
  L.push('*SITREP DE RECURSOS – GPNSUL E NAVIOS*');
  L.push('_Posição ' + dataBr_(agora) + ' · Tesouro: TG de ' + (d.posicao.tg || '–') + '_');
  L.push('');
  L.push('*DISPONÍVEL POR OM – total ' + brl_(d.totais.disponivel) + ':*');
  d.oms.forEach(function (o) {
    if (o.saldo.saldo < 0.005) return;
    var p = [];
    if (o.saldo.residual > 0.004) p.push('residual ' + brl_(o.saldo.residual));
    if (o.saldo.emProcesso > 0.004) p.push('em processo ' + brl_(o.saldo.emProcesso));
    if (o.saldo.ceimrg > 0.004) p.push('CeIMRG ' + brl_(o.saldo.ceimrg));
    L.push('-> ' + o.curto + ' – ' + brl_(o.saldo.saldo) + (p.length ? ' (' + p.join(' · ') + ')' : ''));
  });
  L.push('');
  L.push('*PROGEM 2026 – empenhado ' + brl_(d.totais.progem.pdr.empenhado + d.totais.progem.corrente.empenhado) + ':*');
  L.push('-> PDR (docagem) – ' + brl_(d.totais.progem.pdr.empenhado) + ' (pago ' + brl_(d.totais.progem.pdr.pago) + ')');
  L.push('-> Manutenção corrente – ' + brl_(d.totais.progem.corrente.empenhado) + ' (pago ' + brl_(d.totais.progem.corrente.pago) + ')');
  L.push('');
  L.push('*Restos a pagar a liquidar:* ' + brl_(d.totais.rpALiquidar));
  d.oms.forEach(function (o) { if (o.rp.aLiquidar > 0.004) L.push('-> ' + o.curto + ' – ' + brl_(o.rp.aLiquidar)); });
  if (d.alertas.length) {
    L.push('');
    L.push('*⚠ Pendências:* ' + d.alertas.length + ' itens');
    d.oms.forEach(function (o) {
      var n = d.alertas.filter(function (a) { return a.om === o.id; }).length;
      if (n) L.push('-> ' + o.curto + ' – ' + n);
    });
  }
  return L.join('\n');
}

/* ---------- Base única do Tesouro → as mesmas matrizes das planilhas SITREP ---------- */
var ORDEM_RECURSOS_ = ['FC – Funcionamento', 'MN – Manutenção', 'SL – Sobras lícitas', 'DV – Despesas variadas', 'B.MR – Manutenção de rancho',
  'HB – Habitabilidade', 'PROGEM – PDR (docagem)', 'PROGEM – Manutenção corrente', 'B.441.01 – Alimentação (rancho)'];
var TAQUARI_RP_ = 'Operação Taquari (créd. extraordinário)';

/** pura · recurso de uma NE de RP: crédito extraordinário da Op. Taquari à parte, o resto pelo PI */
function recursoRp_(pi, desc) {
  var s = String(pi || '').replace(/\./g, '').toUpperCase();
  if (/^OCS7/.test(s) || /Z9RX$/.test(s) || /TAQUARI/.test(norm_(desc))) return TAQUARI_RP_;
  return recursoDoPi_(pi);
}
function ordemRecurso_(a, b) {
  var ia = ORDEM_RECURSOS_.indexOf(a), ib = ORDEM_RECURSOS_.indexOf(b);
  if (ia < 0) ia = a === TAQUARI_RP_ ? 98 : 50; if (ib < 0) ib = b === TAQUARI_RP_ ? 98 : 50;
  return ia - ib || (a < b ? -1 : a > b ? 1 : 0);
}
/** pura · linhas de dados de uma aba da base (linha 1 = título, linha 2 = cabeçalho) como objetos */
function linhasDaBase_(m) {
  if (!m || m.length < 3) return [];
  var cab = m[1].map(norm_);
  return m.slice(2).filter(function (l) { return String(l[0] || '').trim(); }).map(function (l) {
    var o = {}; cab.forEach(function (c, i) { o[c] = l[i]; }); return o;
  });
}

/**
 * pura · base = {EMPENHOS: matriz, RP: matriz, HISTORICO: matriz} (como a planilha SITREP Base – Tesouro)
 * → {empenhos:{aba:matriz}, rp:{RESUMO, aba:matriz}, historico:{aba:matriz}} no formato das planilhas SITREP,
 * para os mesmos leitores (lerEmpenhosOm_, lerRpOm_, lerHistoricoOm_) montarem o app.
 * grupoFn = grupoHistorico_ do BaseTesouro.gs (2026 do Histórico sai da aba EMPENHOS).
 */
function matrizesDaBase_(base, grupoFn) {
  grupoFn = grupoFn || (typeof grupoHistorico_ === 'function' ? grupoHistorico_ : function () { return 'Outros'; });
  var tituloEmp = String(((base.EMPENHOS || [])[0] || [])[0] || ''), tituloRp = String(((base.RP || [])[0] || [])[0] || '');
  var emp = linhasDaBase_(base.EMPENHOS), rp = linhasDaBase_(base.RP), hist = linhasDaBase_(base.HISTORICO);
  var out = { empenhos: {}, rp: {}, historico: {} };
  var resumoRp = {}, nomesOm = [];
  var quadro = function (lista, campos) {
    var g = {};
    lista.forEach(function (x) {
      if (!g[x.recurso]) { g[x.recurso] = { pis: {}, n: 0, v: campos.map(function () { return 0; }) }; }
      g[x.recurso].pis[x.pi] = 1; g[x.recurso].n++;
      campos.forEach(function (c, i) { g[x.recurso].v[i] = r2_(g[x.recurso].v[i] + x[c]); });
    });
    return Object.keys(g).sort(ordemRecurso_).map(function (k) { return { recurso: k, pis: Object.keys(g[k]).sort().join(', '), n: g[k].n, v: g[k].v }; });
  };
  OMS.forEach(function (om) {
    var aba = om.abas[0]; nomesOm.push(om.curto === 'GPNSUL' ? 'GPNSUL' : om.nome);
    // Empenhos do exercício
    var le = emp.filter(function (x) { return String(x.UGR) === om.ug; }).map(function (x) {
      return { recurso: recursoDoPi_(x.PI), pi: String(x.PI || ''), ne: String(x.NE || ''), em: x['EMISSAO'] instanceof Date ? dataBr_(x['EMISSAO']) : String(x['EMISSAO'] || ''), uge: String(x.UGE || ''), d: String(x['DESCRICAO'] || ''),
        emp: num_(x.EMPENHADO), lap: num_(x['LIQUIDADO A PAGAR']), pago: num_(x.PAGO), aliq: num_(x['A LIQUIDAR']) };
    }).sort(function (a, b) { return ordemRecurso_(a.recurso, b.recurso) || (a.ne < b.ne ? -1 : 1); });
    var qe = quadro(le, ['emp', 'lap', 'pago', 'aliq']), te = [0, 0, 0, 0], ne = 0;
    qe.forEach(function (q) { ne += q.n; q.v.forEach(function (v, i) { te[i] = r2_(te[i] + v); }); });
    var me = [[om.nome.toUpperCase() + ' (UGR ' + om.ug + ') – SITREP DE EMPENHOS'], ['Fonte: SITREP Base – Tesouro (e-mails do TG) · ' + tituloEmp], [''],
      ['RECURSO', 'PI(s)', 'Nº DE NE', 'EMPENHADO', 'LIQUIDADO A PAGAR', 'PAGO', 'A LIQUIDAR']];
    qe.forEach(function (q) { me.push([q.recurso, q.pis, q.n].concat(q.v)); });
    me.push(['TOTAL', '', ne].concat(te), [''], ['RECURSO', 'PI', 'NE', 'EMISSÃO', 'UGE', 'DESCRIÇÃO DA NE', 'EMPENHADO', 'LIQUIDADO A PAGAR', 'PAGO', 'A LIQUIDAR']);
    le.forEach(function (x) { me.push([x.recurso, x.pi, x.ne, x.em, x.uge, x.d, x.emp, x.lap, x.pago, x.aliq]); });
    out.empenhos[aba] = me;

    // Restos a pagar
    var lr = rp.filter(function (x) { return String(x.UGR) === om.ug; }).map(function (x) {
      var o = { recurso: recursoRp_(x.PI, x['DESCRICAO']), pi: String(x.PI || ''), ne: String(x.NE || ''), ano: String(x.ANO || ''), uge: String(x.UGE || ''), d: String(x['DESCRICAO'] || ''),
        ins: num_(x.INSCRITO), reins: num_(x.REINSCRITO), can: num_(x.CANCELADO), pago: num_(x.PAGO), lap: num_(x['LIQUIDADO A PAGAR']), aliq: num_(x['A LIQUIDAR']), obs: String(x['OBSERVACAO'] || '') };
      o.insTot = r2_(o.ins + o.reins); return o;
    }).sort(function (a, b) { return ordemRecurso_(a.recurso, b.recurso) || (a.ne < b.ne ? -1 : 1); });
    var qr = quadro(lr, ['insTot', 'can', 'pago', 'lap', 'aliq']), tr = [0, 0, 0, 0, 0], nr = 0;
    qr.forEach(function (q) { nr += q.n; q.v.forEach(function (v, i) { tr[i] = r2_(tr[i] + v); }); resumoRp[q.recurso] = resumoRp[q.recurso] || {}; resumoRp[q.recurso][om.id] = q.v[4]; });
    var mr = [[om.nome.toUpperCase() + ' (UGR ' + om.ug + ') – SITREP DE RESTOS A PAGAR'], ['Fonte: SITREP Base – Tesouro (e-mails do TG) · ' + tituloRp], [''],
      ['RECURSO', 'PI(s)', 'Nº DE NE', 'INSCRITO + REINSCRITO', 'CANCELADO', 'PAGO', 'LIQUIDADO A PAGAR', 'A LIQUIDAR']];
    qr.forEach(function (q) { mr.push([q.recurso, q.pis, q.n].concat(q.v)); });
    mr.push(['TOTAL', '', nr].concat(tr), [''], ['RECURSO', 'PI', 'NE', 'ANO', 'UGE', 'DESCRIÇÃO DA NE', 'INSCRITO', 'REINSCRITO', 'CANCELADO', 'PAGO', 'LIQUIDADO A PAGAR', 'A LIQUIDAR', 'OBSERVAÇÃO']);
    lr.forEach(function (x) { mr.push([x.recurso, x.pi, x.ne, x.ano, x.uge, x.d, x.ins, x.reins, x.can, x.pago, x.lap, x.aliq, x.obs]); });
    out.rp[aba] = mr;

    // Histórico: anos fechados da aba HISTORICO + exercício calculado das NE
    var anoAtual = '', porGrupo = {};
    le.forEach(function (x) { if (/^\d{4}/.test(x.ne)) anoAtual = anoAtual > x.ne.slice(0, 4) ? anoAtual : x.ne.slice(0, 4); });
    var put = function (g, a, v) { porGrupo[g] = porGrupo[g] || {}; porGrupo[g][a] = r2_((porGrupo[g][a] || 0) + v); };
    hist.forEach(function (h) { if (String(h.UGR) === om.ug && String(h.ANO) !== anoAtual) put(String(h.GRUPO), String(h.ANO), num_(h.EMPENHADO)); });
    le.forEach(function (x) { if (x.emp) put(grupoFn(x.pi, x.d, x.ne.slice(0, 4), om.ug), x.ne.slice(0, 4), x.emp); });
    var anos = {}; Object.keys(porGrupo).forEach(function (g) { Object.keys(porGrupo[g]).forEach(function (a) { anos[a] = 1; }); });
    anos = Object.keys(anos).sort();
    var ordemG = ['FC – Funcionamento', 'MN – Manutenção', 'SL – Sobra lícita', 'DV – Despesas variadas', 'B.MR – Manutenção de rancho', 'HB – Habitabilidade', 'PROGEM', 'B.441.01 – Alimentação', 'Outros'];
    var gs = Object.keys(porGrupo).sort(function (a, b) {
      var ia = ordemG.indexOf(a), ib = ordemG.indexOf(b); ia = ia < 0 ? 90 : ia; ib = ib < 0 ? 90 : ib; return ia - ib || (a < b ? -1 : 1);
    });
    var mh = [[om.nome + ' – empenhado por grupo de PI e ano'], ['SITREP Base – Tesouro: anos fechados da aba HISTORICO; ' + (anoAtual || 'exercício') + ' calculado das NE da aba EMPENHOS.'],
      ['GRUPO'].concat(anos, ['TOTAL'])];
    var tot = anos.map(function () { return 0; });
    gs.forEach(function (g) {
      var vals = anos.map(function (a) { return porGrupo[g][a] || 0; });
      vals.forEach(function (v, i) { tot[i] = r2_(tot[i] + v); });
      mh.push([g].concat(vals, [r2_(vals.reduce(function (s, v) { return s + v; }, 0))]));
    });
    mh.push(['TOTAL EMPENHADO'].concat(tot, [r2_(tot.reduce(function (s, v) { return s + v; }, 0))]));
    out.historico[aba] = mh;
  });
  // RESUMO do RP: a liquidar por recurso × OM
  var res = [['SITREP DE RESTOS A PAGAR (RPNP) – COMGPTPATNAVS E NAVIOS SUBORDINADOS'], ['Fonte: SITREP Base – Tesouro · ' + tituloRp], [''],
    ['A LIQUIDAR POR RECURSO'].concat(nomesOm, ['TOTAL'])];
  var totOm = OMS.map(function () { return 0; });
  Object.keys(resumoRp).sort(ordemRecurso_).forEach(function (k) {
    var vals = OMS.map(function (om) { return resumoRp[k][om.id] || 0; });
    vals.forEach(function (v, i) { totOm[i] = r2_(totOm[i] + v); });
    res.push([k].concat(vals, [r2_(vals.reduce(function (s, v) { return s + v; }, 0))]));
  });
  res.push(['TOTAL'].concat(totOm, [r2_(totOm.reduce(function (s, v) { return s + v; }, 0))]));
  out.rp.RESUMO = res;
  return out;
}

/** pura · monta o pacote do app. t = {saldos:{aba:matriz}, empenhos:{...}, rp:{...}, historico:{...}} */
function montarDadosApp_(t, agora) {
  agora = agora || new Date();
  var d = { geradoEm: agora.toISOString(), posicao: { tg: '', recebido: '', titulo: '' }, oms: [], alertas: [], rpResumo: null, fontes: {} };
  var PG = ['PROGEM – PDR (docagem)', 'PROGEM – Manutenção corrente'];
  OMS.forEach(function (om) {
    var ms = abaDaOm_(t.saldos || {}, om), me = abaDaOm_(t.empenhos || {}, om), mr = abaDaOm_(t.rp || {}, om), mh = abaDaOm_(t.historico || {}, om);
    var s = ms ? lerSaldosOm_(ms) : { titulo: '', celulas: [], total: { saldo: 0, residual: 0, ceimrg: 0, emProcesso: 0 } };
    var e = me ? lerEmpenhosOm_(me) : { porRecurso: [], total: { empenhado: 0, liqAPagar: 0, pago: 0, aLiquidar: 0, nNE: 0 }, nes: [] };
    var r = mr ? lerRpOm_(mr) : { porRecurso: [], total: { nNE: 0, inscrito: 0, cancelado: 0, pago: 0, liqAPagar: 0, aLiquidar: 0 }, nes: [] };
    var h = mh ? lerHistoricoOm_(mh) : { anos: [], linhas: [], total: null };
    if (om.id === 'gpnsul') { var p = posicaoTG_(s.titulo); d.posicao = { tg: p.tg, recebido: p.recebido, titulo: s.titulo }; d.fontes.empenhos = e.fonte || ''; }

    // Recebido em 2026 por recurso = empenhado no ano + saldo disponível (decisão de 19/12/2026)
    var rec = {};
    var add = function (k, campo, v) { if (!rec[k]) rec[k] = { recurso: k, empenhado: 0, saldo: 0 }; rec[k][campo] = r2_(rec[k][campo] + v); };
    e.porRecurso.forEach(function (x) { add(x.recurso, 'empenhado', x.empenhado); });
    s.celulas.forEach(function (c) { if (c.saldo) add(c.recurso, 'saldo', c.saldo); });
    var recursos = Object.keys(rec).map(function (k) { var o = rec[k]; o.recebido = r2_(o.empenhado + o.saldo); o.sigla = siglaRecurso_(k); return o; })
      .filter(function (o) { return o.recebido > 0.004; }).sort(function (a, b) { return b.recebido - a.recebido; });

    var prog = function (nome) {
      var x = e.porRecurso.filter(function (q) { return q.recurso === nome; })[0];
      return x ? { empenhado: x.empenhado, liqAPagar: x.liqAPagar, pago: x.pago, aLiquidar: x.aLiquidar, nNE: x.nNE } : { empenhado: 0, liqAPagar: 0, pago: 0, aLiquidar: 0, nNE: 0 };
    };
    var progNes = e.nes.filter(function (n) { return PG.indexOf(n.recurso) >= 0; })
      .map(function (n) { return { cat: /PDR/.test(n.recurso) ? 'pdr' : 'corrente', pi: n.pi, ne: n.ne, emissao: n.emissao, d: n.d.slice(0, 140), emp: n.emp, lap: n.lap, pago: n.pago, aliq: n.aliq }; })
      .sort(function (a, b) { return b.emp - a.emp; });

    var o = {
      id: om.id, nome: om.nome, curto: om.curto, ug: om.ug,
      saldo: s.total, celulas: s.celulas,
      empenhado: e.total, recursos: recursos,
      recebido: r2_(e.total.empenhado + s.total.saldo),
      progem: { pdr: prog(PG[0]), corrente: prog(PG[1]), saldoPdr: 0, saldoCorrente: 0, nes: progNes },
      rp: { nNE: r.total.nNE, inscrito: r.total.inscrito, cancelado: r.total.cancelado, pago: r.total.pago, liqAPagar: r.total.liqAPagar, aLiquidar: r.total.aLiquidar,
        porRecurso: r.porRecurso.filter(function (x) { return x.aLiquidar > 0.004 || x.liqAPagar > 0.004; }).map(function (x) { return { recurso: x.recurso, sigla: siglaRecurso_(x.recurso), aLiquidar: x.aLiquidar, liqAPagar: x.liqAPagar, nNE: x.nNE }; }),
        nes: r.nes.sort(function (a, b) { return b.aliq - a.aliq; }) },
      historico: h
    };
    s.celulas.forEach(function (c) {
      if (c.recurso === PG[0]) o.progem.saldoPdr = r2_(o.progem.saldoPdr + c.saldo);
      if (c.recurso === PG[1]) o.progem.saldoCorrente = r2_(o.progem.saldoCorrente + c.saldo);
    });
    d.oms.push(o);
    d.alertas = d.alertas.concat(alertasDasCelulas_(om, s.celulas));
  });

  // RESUMO do RP (matriz recurso × OM), como está na planilha
  var rr = (t.rp || {}).RESUMO;
  if (rr) {
    // a 1ª coluna do quadro do RESUMO se chama "A LIQUIDAR POR RECURSO": trata como "RECURSO"
    var b = blocos_(rr.map(function (l) { return /^A LIQUIDAR POR RECURSO/.test(norm_(l[0])) ? ['RECURSO'].concat(l.slice(1)) : l; }));
    var nomes = (b.cabQuadro || []).slice(1);
    d.rpResumo = { colunas: nomes.filter(String), linhas: b.quadro.map(function (l) { return { recurso: String(l[0]).trim(), sigla: siglaRecurso_(l[0]), valores: l.slice(1, nomes.length + 1).map(num_) }; }),
      total: b.total ? b.total.slice(1, nomes.length + 1).map(num_) : [] };
  }

  var soma = function (f) { return r2_(d.oms.reduce(function (a, o) { return a + f(o); }, 0)); };
  d.totais = {
    disponivel: soma(function (o) { return o.saldo.saldo; }),
    disponivelGpnsul: d.oms[0] ? d.oms[0].saldo.saldo : 0,
    disponivelNavios: soma(function (o) { return o.id === 'gpnsul' ? 0 : o.saldo.saldo; }),
    empenhado: soma(function (o) { return o.empenhado.empenhado; }),
    recebido: soma(function (o) { return o.recebido; }),
    rpALiquidar: soma(function (o) { return o.rp.aLiquidar; }),
    progem: {
      pdr: { empenhado: soma(function (o) { return o.progem.pdr.empenhado; }), pago: soma(function (o) { return o.progem.pdr.pago; }), liqAPagar: soma(function (o) { return o.progem.pdr.liqAPagar; }), aLiquidar: soma(function (o) { return o.progem.pdr.aLiquidar; }) },
      corrente: { empenhado: soma(function (o) { return o.progem.corrente.empenhado; }), pago: soma(function (o) { return o.progem.corrente.pago; }), liqAPagar: soma(function (o) { return o.progem.corrente.liqAPagar; }), aLiquidar: soma(function (o) { return o.progem.corrente.aLiquidar; }) }
    }
  };
  d.sitrep = montarSitrep_(d, agora);
  return d;
}
