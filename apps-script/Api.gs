/**
 * Api.gs — SITREP Logística · API do app de recursos (v2, 29/12/2026)
 *
 * O app (site no GitHub Pages) pede os dados a este script e recebe um JSON.
 * O script só LÊ as planilhas que a Logística já mantém; nada é gravado nelas:
 *   por exercício (2027 vivas, 2026 para consulta): SITREP Saldos · Empenhos · Restos a Pagar;
 *   para todos os anos: Histórico de Recursos;
 *   planos do ano: PAR (só as 10 primeiras prioridades), Funcionamento (FC) e Aquisições Periódicas.
 * Os endereços ficam em Planilhas.gs, que não vai para o GitHub (o repositório é público).
 *
 * Qual ano aparece: o mais novo que já tiver relatório do Tesouro. Até a 1ª carga de 2027 o app
 * mostra 2026; quando a data entrar em COLAR TG!C2, passa sozinho para 2027.
 *
 * INSTALAÇÃO (uma vez, na conta dona das planilhas):
 *  1. script.google.com › Novo projeto › nome "SITREP Logística – API" › colar este arquivo e,
 *     em Arquivos › + › Script, o Planilhas.gs preenchido (modelo: Planilhas.exemplo.gs).
 *  2. Trocar CODIGO_INICIAL (mínimo 8 caracteres) e rodar uma vez  definirCodigoDoApp  (▶ Executar) e autorizar.
 *  3. Rodar  testarLeitura  e conferir no log os totais por OM.
 *  4. Implantar › Nova implantação › App da Web
 *       Executar como: Eu        Quem pode acessar: Qualquer pessoa
 *     Copiar o URL que termina em /exec e colar no arquivo docs/config.js do app.
 *  5. Para mudar o código depois: alterar CODIGO_INICIAL e rodar definirCodigoDoApp de novo
 *     (todos os aparelhos pedem o código novo na próxima abertura).
 *  6. Exercício novo: acrescentar o ano em Planilhas.gs, trocar o bloco "planos" e publicar nova versão da implantação.
 *
 * Segurança: sem o código certo o script devolve só {ok:false}. Depois de 20 erros em
 * 10 minutos ele fica 10 minutos sem responder a ninguém (freio contra tentativa e erro).
 *
 * As funções marcadas "pura" não usam serviços do Google: são testadas em Node (pasta testes/).
 */

var CODIGO_INICIAL = 'TROCAR-ANTES-DE-RODAR';
var API_VERSAO = 4;
var API_CACHE_SEG = 60;

var FONTES = ['saldos', 'empenhos', 'rp'];
var NOME_FONTE = { saldos: 'Saldos', empenhos: 'Empenhos', rp: 'Restos a Pagar' };
var PLANOS = ['par', 'fc', 'periodicas'];
var NOME_PLANO = { par: 'PAR', fc: 'Funcionamento (FC)', periodicas: 'Aquisições Periódicas' };
var PAR_QUANTOS = 10;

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
  CacheService.getScriptCache().removeAll(['api_erros', 'api_dados_auto'].concat(anos_().map(function (a) { return 'api_dados_' + a; })));
  Logger.log('Código do app definido. Informe-o só a quem pode ver o app.');
}

/** Roda pelo editor para conferir a leitura antes de implantar. */
function testarLeitura() {
  var d = lerDados_('');
  Logger.log('Exercício mostrado: ' + d.exercicio + ' · anos com dados: ' + d.exercicios.filter(function (x) { return x.temDados; }).map(function (x) { return x.ano; }).join(', '));
  FONTES.forEach(function (f) { Logger.log(NOME_FONTE[f] + ': ' + (d.fontes[f].posicao || 'aguardando o relatório') + ' ' + d.fontes[f].aviso); });
  d.oms.forEach(function (o) {
    Logger.log(o.curto + ': disponível ' + o.saldo.saldo + ' · empenhado ' + o.empenhado.empenhado + ' · RP a liquidar ' + o.rp.aLiquidar);
  });
  if (d.planos) Logger.log('Planos ' + d.planos.ano + ': ' + d.planos.par.itens.length + ' prioridades do PAR · FC ' + d.planos.fc.linhas.length + ' linhas · ' + d.planos.periodicas.itens.length + ' aquisições periódicas ' + d.planos.avisos.join(' | '));
  Logger.log('Alertas: ' + d.alertas.length + ' · avisos: ' + d.avisos.length + ' · tamanho do JSON: ' + JSON.stringify(d).length + ' caracteres');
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
  var ano = PLANILHAS.exercicios[String(p.ano || '')] ? String(p.ano) : '';
  var chave = 'api_dados_' + (ano || 'auto');
  if (!p.fresco) {
    var c = cache.get(chave);
    if (c) { var o = JSON.parse(c); o.doCache = true; return o; }
  }
  var dados = lerDados_(ano);
  dados.ok = true;
  dados.versao = API_VERSAO;
  try { cache.put(chave, JSON.stringify(dados), API_CACHE_SEG); } catch (err) { /* grande demais para o cache: segue sem */ }
  return dados;
}

/* compara sem atalho (mesmo tempo para qualquer erro) */
function codigoConfere_(a, b) {
  if (a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Anos cadastrados em Planilhas.gs, do mais novo para o mais antigo. */
function anos_() { return Object.keys(PLANILHAS.exercicios).sort().reverse(); }

/** Lê e monta um exercício. ano vazio = o mais novo que já tem relatório do Tesouro. */
function lerDados_(ano) {
  var anos = anos_(), abertas = {}, situacao = anos.map(function (a) {
    abertas[a] = abrirExercicio_(a);
    return { ano: a, temDados: temRelatorio_(abertas[a], a) };
  });
  var escolhido = ano || exercicioPadrao_(situacao);
  var t = {};
  FONTES.forEach(function (f) { t[f] = lerAbas_(abertas[escolhido][f]); });
  t.historico = lerAbas_(SpreadsheetApp.openById(PLANILHAS.historico));
  var d = montarDadosApp_(t, new Date(), escolhido, situacao);
  d.planos = lerPlanos_();
  return d;
}
/** PAR, FC e Aquisições Periódicas: não dependem do exercício escolhido. Uma planilha com problema vira aviso e não derruba o app. */
function lerPlanos_() {
  var P = PLANILHAS.planos;
  if (!P) return null;
  var t = {}, falhas = [];
  PLANOS.forEach(function (k) {
    try {
      var sh = SpreadsheetApp.openById(P[k]).getSheets()[0];   // a 1ª aba é a que vale nas três
      t[k] = sh.getRange(1, 1, sh.getLastRow(), Math.min(sh.getLastColumn(), { par: 13, fc: 6, periodicas: 24 }[k])).getDisplayValues();
    } catch (err) { falhas.push(NOME_PLANO[k] + ': não consegui abrir a planilha'); }
  });
  return montarPlanos_(t, P.ano, falhas);
}
function abrirExercicio_(ano) {
  var o = {};
  FONTES.forEach(function (f) { o[f] = SpreadsheetApp.openById(PLANILHAS.exercicios[ano][f]); });
  return o;
}
/** 2027 em diante: há data do próprio ano em COLAR TG!C2 de alguma das três. 2026 (sem essa aba): sempre tem dados. */
function temRelatorio_(planilhas, ano) {
  return FONTES.some(function (f) {
    var sh = planilhas[f].getSheetByName('COLAR TG');
    return !sh || dataBrDe_(sh.getRange('C2').getDisplayValue(), ano).slice(-4) === String(ano);
  });
}
/** Texto das abas (o mesmo que aparece na tela), só o pedaço que o app usa. */
function lerAbas_(ss) {
  var abas = {};
  ss.getSheets().forEach(function (sh) {
    var n = sh.getName(), linhas = sh.getLastRow(), cols = sh.getLastColumn();
    if (/^SIPLAD/.test(n) || !linhas || !cols) return;
    if (n === 'BASE') { linhas = Math.min(linhas, 40); }                      // só a tabela de regras de PI
    if (n === 'COLAR TG') { linhas = Math.min(linhas, 40); cols = Math.min(cols, 23); }   // data, situação e células novas
    if (/HIST[ÓO]RICO/i.test(ss.getName())) linhas = Math.min(linhas, 40);    // o quadro; a lista de NE não vai ao app
    abas[n] = sh.getRange(1, 1, linhas, cols).getDisplayValues();
  });
  return abas;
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

/* Regras de PI, na ordem em que valem: [recurso, posição do trecho no PI, trecho].
   São as mesmas da aba BASE das planilhas de Empenhos e RP de 2027; quando a BASE pode ser lida, vale a da planilha. */
var REGRAS_PI = [
  ['Operação Taquari (créd. extraordinário)', 1, 'OCS7'], ['Operação Taquari (créd. extraordinário)', 10, 'RX'],
  ['PROGEM – PDR (docagem)', 1, 'P3DR'], ['PROGEM – Manutenção corrente', 1, 'P'], ['PROGEM – Manutenção corrente', 1, 'Y3E2'], ['PROGEM – Manutenção corrente', 1, 'L4A1'],
  ['FC – Funcionamento', 5, 'FC'], ['MN – Manutenção', 5, 'MN'], ['SL – Sobras lícitas', 5, 'SL'], ['DV – Despesas variadas', 5, 'DV'],
  ['B.MR – Manutenção de rancho', 5, 'MR'], ['HB – Habitabilidade', 5, 'HB'],
  ['B.441.01 – Alimentação (rancho)', 1, 'B44101'], ['B.441.01 – Alimentação (rancho)', 1, 'B44105'],
  ['O.427 – Comunicação institucional', 1, 'O427'], ['O.CS9 – Emprego conjunto', 1, 'OCS9'],
  ['Diárias', 5, 'DP'], ['Manobras (ComOpNav)', 5, 'MM'], ['IACIT', 1, 'Y3E9'], ['Combustível', 1, 'Z470']
];
/** pura · recurso pelo PI, nos mesmos rótulos da planilha de Empenhos. */
function recursoDoPi_(pi, regras) {
  var s = String(pi || '').replace(/\./g, '').toUpperCase(), r = regras && regras.length ? regras : REGRAS_PI;
  for (var i = 0; i < r.length; i++) if (s.substr(r[i][1] - 1, r[i][2].length) === r[i][2]) return r[i][0];
  return 'Outros recursos';
}
/** pura · acha a tabela "recurso | posição | trecho | ordem" na aba BASE. Sem ela, devolve [] (valem as REGRAS_PI). */
function regrasDaBase_(m) {
  var out = [];
  (m || []).forEach(function (l) {
    for (var c = 0; c + 3 < l.length; c++)
      if (/[A-Za-z]{2}/.test(l[c]) && /^\d{1,2}$/.test(l[c + 1]) && /^[A-Z][A-Z0-9]{0,10}$/.test(l[c + 2]) && /^\d{1,2}$/.test(l[c + 3])) { out.push([String(l[c]).trim(), Number(l[c + 1]), l[c + 2]]); break; }
  });
  return out;
}
/** pura · rótulo antigo da planilha de 2026 → o de hoje */
function rotuloRecurso_(r) {
  r = String(r || '').trim();
  return r === 'PROGEM – Manutenção' ? 'PROGEM – Manutenção corrente' : r === 'Outros' ? 'Outros recursos' : r;
}

/** pura · sigla curta do recurso para o selo da tela */
function siglaRecurso_(rec) {
  var r = String(rec || '');
  if (/PDR/.test(r)) return 'PDR';
  if (/^PROGEM/.test(r)) return 'PROGEM';
  if (/^B\.441\.01/.test(r)) return 'ALIM';
  if (/^Opera/.test(r)) return 'TAQ';
  var fixas = { 'IACIT': 'IACIT', 'Diárias': 'DIÁR.', 'Combustível': 'COMB.', 'Manobras (ComOpNav)': 'MANOB.', 'Outros': 'OUTR.', 'Outros recursos': 'OUTR.' };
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

var MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
/** pura · acha uma data em "05/01/2027", "09DEZ" ou "posição 26DEZ" → "dd/mm/aaaa" ('' se não houver) */
function dataBrDe_(txt, ano) {
  var s = String(txt || ''), m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return m[0];
  m = s.toUpperCase().match(/(?:POSIÇÃO|TG DE) (\d{2})([A-Z]{3})\b/);
  var i = m ? MESES.indexOf(m[2]) : -1;
  return i >= 0 ? m[1] + '/' + (i < 9 ? '0' : '') + (i + 1) + '/' + ano : '';
}
/** pura · posição e situação da carga de uma planilha: COLAR TG (2027 em diante) ou os títulos (2026) */
function lerFonte_(abas, ano) {
  var c = (abas || {})['COLAR TG'], out = { posicao: '', aviso: '', novas: [] };
  if (!c) {
    var g = (abas || {}).GPNSUL || [];
    out.posicao = dataBrDe_(cel_(g[0] || [], 0), ano) || dataBrDe_(cel_(g[1] || [], 0), ano);
    return out;
  }
  var l2 = c[1] || [], sit = String(cel_(l2, 4)).trim();
  out.posicao = dataBrDe_(cel_(l2, 2), ano);
  if (out.posicao && out.posicao.slice(-4) !== String(ano)) out.aviso = 'a data em COLAR TG é ' + out.posicao + ', fora do exercício de ' + ano;
  else if (sit.charAt(0) === '⚠') out.aviso = sit.replace(/^⚠\s*/, '');
  // células de crédito que o TG trouxe e ainda não estão nas abas (Saldos, P4:W)
  if (/CÉLULAS NOVAS/.test(cel_(c[2] || [], 15))) for (var i = 3; i < c.length && String(cel_(c[i], 20)).trim(); i++)
    out.novas.push({ ptres: c[i][16], fr: c[i][17], nd: c[i][18], ugr: String(c[i][19]), pi: piPontos_(c[i][20]), saldo: num_(c[i][22]) });
  return out;
}

/* ---------- SITREP Saldos ---------- */
/** pura */
function lerSaldosOm_(m, regras) {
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
      pi: piPontos_(pi), recurso: recursoDoPi_(pi, regras), rp: /RP 1/.test(rpTxt) ? 1 : /RP 2/.test(rpTxt) ? 2 : 0,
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

/** pura · soma a lista de NE por recurso. O quadro de cada aba junta em "Outros recursos" o que não tem linha própria
    (ex.: HB ou Taquari no GPNSUL); a lista traz o recurso certo. Se a soma não fechar com o TOTAL, vale o quadro. */
function porRecurso_(lista, quadro, campos, total, campoTotal) {
  var mapa = {}, ordem = [];
  lista.forEach(function (n) {
    if (!mapa[n.recurso]) { mapa[n.recurso] = { recurso: n.recurso, nNE: 0 }; campos.forEach(function (c) { mapa[n.recurso][c] = 0; }); ordem.push(n.recurso); }
    mapa[n.recurso].nNE++;
    campos.forEach(function (c) { mapa[n.recurso][c] = r2_(mapa[n.recurso][c] + n[c]); });
  });
  var L = ordem.map(function (k) { return mapa[k]; });
  var soma = L.reduce(function (s, x) { return s + x[campoTotal]; }, 0);
  return Math.abs(soma - total[campoTotal]) < 0.01 ? { linhas: L, fecha: true } : { linhas: quadro, fecha: false };
}

/* ---------- SITREP Empenhos ---------- */
/** pura */
function lerEmpenhosOm_(m) {
  var b = blocos_(m);
  var cq = colunas_(b.cabQuadro, { rec: 'RECURSO', pis: 'PI', n: 'N', emp: 'EMPENHADO', lap: 'LIQUIDADO A PAGAR', pago: 'PAGO', aliq: 'A LIQUIDAR' });
  var lin = function (l) { return { empenhado: num_(cel_(l, cq.emp)), liqAPagar: num_(cel_(l, cq.lap)), pago: num_(cel_(l, cq.pago)), aLiquidar: num_(cel_(l, cq.aliq)), nNE: num_(cel_(l, cq.n)) }; };
  var porRecurso = b.quadro.map(function (l) { var o = lin(l); o.recurso = rotuloRecurso_(cel_(l, cq.rec)); o.pis = String(cel_(l, cq.pis)).trim(); return o; });
  var total = b.total ? lin(b.total) : { empenhado: 0, liqAPagar: 0, pago: 0, aLiquidar: 0, nNE: 0 };
  var cl = colunas_(b.cabLista, { rec: 'RECURSO', pi: 'PI', ne: 'NE', em: 'EMISSAO', uge: 'UGE', d: 'DESCRICAO', emp: 'EMPENHADO', lap: 'LIQUIDADO A PAGAR', pago: 'PAGO', aliq: 'A LIQUIDAR' });
  var nes = b.lista.map(function (l) {
    return { recurso: rotuloRecurso_(cel_(l, cl.rec)), pi: piPontos_(cel_(l, cl.pi)), ne: String(cel_(l, cl.ne)).trim(), emissao: dataIso_(cel_(l, cl.em)),
      d: String(cel_(l, cl.d)).trim(), emp: num_(cel_(l, cl.emp)), lap: num_(cel_(l, cl.lap)), pago: num_(cel_(l, cl.pago)), aliq: num_(cel_(l, cl.aliq)) };
  });
  var pr = porRecurso_(nes.map(function (n) { return { recurso: n.recurso, empenhado: n.emp, liqAPagar: n.lap, pago: n.pago, aLiquidar: n.aliq }; }),
    porRecurso, ['empenhado', 'liqAPagar', 'pago', 'aLiquidar'], total, 'empenhado');
  return { porRecurso: pr.linhas, fecha: pr.fecha, total: total, nes: nes };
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
  var porRecurso = b.quadro.map(function (l) { var o = lin(l); o.recurso = rotuloRecurso_(cel_(l, cq.rec)); return o; });
  var total = b.total ? lin(b.total) : { nNE: 0, inscrito: 0, cancelado: 0, pago: 0, liqAPagar: 0, aLiquidar: 0 };
  var cl = colunas_(b.cabLista, { rec: 'RECURSO', pi: 'PI', ne: 'NE', ano: 'ANO', d: 'DESCRICAO', ins: 'INSCRITO', reins: 'REINSCRITO', can: 'CANCELADO', pago: 'PAGO', lap: 'LIQUIDADO A PAGAR', aliq: 'A LIQUIDAR', obs: 'OBSERV' });
  var nes = b.lista.map(function (l) {
    return { recurso: rotuloRecurso_(cel_(l, cl.rec)), ne: String(cel_(l, cl.ne)).trim(), ano: String(cel_(l, cl.ano)).trim(), d: String(cel_(l, cl.d)).trim(),
      inscrito: r2_(num_(cel_(l, cl.ins)) + num_(cel_(l, cl.reins))), cancelado: num_(cel_(l, cl.can)), pago: num_(cel_(l, cl.pago)),
      lap: num_(cel_(l, cl.lap)), aliq: num_(cel_(l, cl.aliq)), obs: String(cel_(l, cl.obs)).trim() };
  });
  var pr = porRecurso_(nes.map(function (n) { return { recurso: n.recurso, inscrito: n.inscrito, cancelado: n.cancelado, pago: n.pago, liqAPagar: n.lap, aLiquidar: n.aliq }; }),
    porRecurso, ['inscrito', 'cancelado', 'pago', 'liqAPagar', 'aLiquidar'], total, 'aLiquidar');
  return { porRecurso: pr.linhas, fecha: pr.fecha, total: total, nes: nes.filter(function (x) { return x.aliq > 0.004 || x.lap > 0.004 || x.obs; }) };
}

/* ---------- Histórico de Recursos ---------- */
/** pura */
function lerHistoricoOm_(m) {
  var h = -1;
  for (var i = 0; i < m.length; i++) if (norm_(cel_(m[i], 0)) === 'GRUPO') { h = i; break; }
  if (h < 0) return { anos: [], linhas: [], total: null };
  var anos = [];
  for (var c = 1; c < m[h].length; c++) if (/^\d{4}$/.test(String(m[h][c]).trim())) anos.push({ ano: String(m[h][c]).trim(), col: c });
  var linhas = [], total = null, cTotal = m[h].map(norm_).indexOf('TOTAL');
  for (var j = h + 1; j < m.length; j++) {
    var g = String(cel_(m[j], 0)).trim();
    if (!g) continue;
    var vals = anos.map(function (a) { return num_(cel_(m[j], a.col)); });
    var soma = cTotal > 0 ? num_(cel_(m[j], cTotal)) : r2_(vals.reduce(function (s, x) { return s + x; }, 0));   // total da planilha: não acumula arredondamento
    var o = { grupo: g.replace(/^GD – Gastos diversos/, 'DV – Despesas variadas'), valores: vals, total: soma, taquari: /TAQUARI|AGATA/.test(norm_(g)) };
    if (norm_(g).indexOf('TOTAL') === 0) { total = o; break; }
    if (soma > 0.004) linhas.push(o);
  }
  return { anos: anos.map(function (a) { return a.ano; }), linhas: linhas, total: total };
}

/* ---------- planos do ano: PAR, FC e Aquisições Periódicas ---------- */
/** pura · linha do cabeçalho: a que começa com a e tem b na coluna seguinte pedida */
function linhaCab_(m, a, col, b) {
  for (var i = 0; i < m.length; i++) if (norm_(cel_(m[i], 0)) === a && norm_(cel_(m[i], col)).indexOf(b) === 0) return i;
  return -1;
}
/* Itens que descrevem a segurança física da OM: o app mostra só "Item de segurança"; a descrição não sai da planilha. */
var RE_SEGURANCA = /\b(PAIOL|PAIOIS|VULNERAVE(L|IS)|ARMAMENTOS?|PISTOLAS?|FUZI(L|S)|COLDRES?|MUNICAO|MUNICOES|GRADES?|GRADEAMENTO|CFTV|CAMERAS?|COFRES?|PORTA ABERTA|CERCAS?)\b/;
function reservado_(item, secao) { return RE_SEGURANCA.test(norm_(item)) || /^SEGURANCA/.test(norm_(secao)); }
function nomeNoApp_(item, secao) { return reservado_(item, secao) ? 'Item de segurança (ver na planilha)' : item; }

var ORDEM_PRIORIDADE = { URGENTE: 0, ALTA: 1, MEDIA: 2, BAIXA: 3 };
/** pura · as primeiras prioridades ainda não adquiridas: Urgente, Alta, Média, Baixa; no empate, a ordem da planilha.
    Não leva ao app a justificativa nem a observação. */
function lerPar_(m) {
  var out = { itens: [], pendentes: 0 }, h = linhaCab_(m, 'Nº', 1, 'SECAO');
  if (h < 0) return null;
  var c = colunas_(m[h], { sec: 'SECAO', item: 'ITEM', tipo: 'TIPO', pri: 'PRIORIDADE', qtd: 'QTD', obs: 'OBSERVACAO', total: 'VALOR TOTAL', sit: 'SITUACAO' }), L = [];
  for (var i = h + 1; i < m.length; i++) {
    var l = m[i], n = String(cel_(l, 0)).trim(), item = String(cel_(l, c.item)).trim(), sit = String(cel_(l, c.sit)).trim();
    if (!/^\d+$/.test(n) || !item || /^ADQUIRIDO/.test(norm_(sit))) continue;
    var sec = String(cel_(l, c.sec)).trim(), pri = String(cel_(l, c.pri)).trim(), o = ORDEM_PRIORIDADE[norm_(pri)];
    L.push({ n: n, secao: sec, item: nomeNoApp_(item, sec), tipo: String(cel_(l, c.tipo)).trim(), prioridade: pri, qtd: String(cel_(l, c.qtd)).trim(), valor: num_(cel_(l, c.total)),
      situacao: sit.replace(/^⚠\s*/, ''), falta: sit.charAt(0) === '⚠', conferir: /CONFER/.test(norm_(cel_(l, c.obs))), ordem: (o === undefined ? 4 : o) * 10000 + i });
  }
  L.sort(function (a, b) { return a.ordem - b.ordem; });
  out.pendentes = L.length;
  out.itens = L.slice(0, PAR_QUANTOS).map(function (x) { delete x.ordem; return x; });
  return out;
}

/** pura · quadro por linha (Claro, água, luz, apoio de base, material) e NE com saldo */
function lerFc_(m) {
  var h = linhaCab_(m, 'LINHA', 1, 'DISPONIVEL');
  if (h < 0) return null;
  var out = { posicao: dataBrDe_(cel_(m[1] || [], 0), ''), anoIndicado: (String(cel_(m[h], 5)).match(/\d{4}/) || [''])[0], linhas: [], total: null, nes: [], avisos: [] }, i;
  for (i = h + 1; i < m.length && String(cel_(m[i], 0)).trim(); i++) {
    var o = { linha: String(m[i][0]).trim(), disponivel: num_(m[i][1]), aLiquidar: num_(m[i][2]), rp: num_(m[i][3]), total: num_(m[i][4]), indicado: num_(m[i][5]) };
    if (norm_(o.linha) === 'TOTAL') { out.total = o; break; }
    out.linhas.push(o);
  }
  var h2 = linhaCab_(m, 'LINHA', 1, 'TIPO');
  for (i = h + 1; i < (h2 < 0 ? m.length : h2); i++) { var t = String(cel_(m[i], 0)).trim(); if (t.charAt(0) === '⚠') out.avisos.push(t.replace(/^⚠\s*/, '')); }
  if (h2 >= 0) for (i = h2 + 1; i < m.length; i++) if (/\d{4}NE\d+/.test(cel_(m[i], 2)))
    out.nes.push({ linha: String(m[i][0]).trim(), rp: /RESTO/.test(norm_(m[i][1])), ne: String(m[i][2]).trim(), saldo: num_(m[i][3]), emissao: dataIso_(m[i][4]), d: String(m[i][5]).trim().slice(0, 140) });
  return out;
}

/** pura · uma linha por aquisição e o previsto em cada mês (● = contratar ou renovar, ▷ = começar o processo) */
function lerPeriodicas_(m) {
  var h = linhaCab_(m, 'Nº', 1, 'AQUISICAO');
  if (h < 0) return null;
  var c = colunas_(m[h], { item: 'AQUISICAO', sec: 'SECAO', per: 'PERIODICIDADE', valor: 'VALOR DE CADA VEZ', prox: 'PROXIMA', ini: 'COMECAR', total: 'TOTAL EM', jan: 'JAN' });
  var out = { itens: [], meses: MESES.map(function (x) { return { mes: x, valor: 0, n: 0 }; }), total: 0 };
  for (var i = h + 1; i < m.length; i++) {
    var l = m[i], item = String(cel_(l, c.item)).trim();
    if (!item) continue;
    var v = num_(cel_(l, c.valor)), prox = dataIso_(cel_(l, c.prox)), tem = /^\d{4}-/.test(prox), meses = [];
    for (var k = 0; k < 12 && c.jan >= 0; k++) if (String(cel_(l, c.jan + k)).trim() === '●') { meses.push(k); out.meses[k].n++; out.meses[k].valor = r2_(out.meses[k].valor + v); }
    var sec = String(cel_(l, c.sec)).trim();
    out.itens.push({ item: nomeNoApp_(item, sec), secao: sec, periodicidade: String(cel_(l, c.per)).trim(), valor: v, total: num_(cel_(l, c.total)),
      proxima: tem ? prox : '', comecar: tem ? dataIso_(cel_(l, c.ini)) : '', falta: tem ? '' : prox.replace(/^⚠\s*/, '') || 'falta preencher', meses: meses });
  }
  out.total = r2_(out.meses.reduce(function (s, x) { return s + x.valor; }, 0));
  return out;
}

/** pura · t = {par, fc, periodicas}: matriz da 1ª aba de cada planilha */
function montarPlanos_(t, ano, falhas) {
  var d = { ano: String(ano || ''), avisos: (falhas || []).slice() }, ler = { par: lerPar_, fc: lerFc_, periodicas: lerPeriodicas_ };
  PLANOS.forEach(function (k) {
    d[k] = t[k] ? ler[k](t[k]) : null;
    if (t[k] && !d[k]) d.avisos.push(NOME_PLANO[k] + ': o cabeçalho da planilha mudou e o app não conseguiu ler');
    if (t[k] && t[k].some(function (l) { return l.some(function (x) { return /^#(REF|N\/A|VALUE|VALOR|ERROR|NAME|NOME|DIV)/.test(x); }); })) d.avisos.push(NOME_PLANO[k] + ': há célula com erro de fórmula na planilha; os valores podem estar incompletos');
  });
  d.par = d.par || { itens: [], pendentes: 0 };
  d.fc = d.fc || { posicao: '', anoIndicado: '', linhas: [], total: null, nes: [], avisos: [] };
  d.periodicas = d.periodicas || { itens: [], meses: [], total: 0 };
  return d;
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

/** pura · o que o usuário precisa saber sobre as cargas do Tesouro */
function avisosDasFontes_(d) {
  var pos = FONTES.map(function (f) { return d.fontes[f].posicao; });
  FONTES.forEach(function (f) {
    var x = d.fontes[f];
    if (!x.posicao) d.avisos.push(NOME_FONTE[f] + ' ' + d.exercicio + ': aguardando o relatório do Tesouro');
    if (x.novas.length) x.novas.forEach(function (n) {
      var om = OMS.filter(function (o) { return o.ug === n.ugr; })[0];
      d.avisos.push('Célula nova no TG, ainda fora da aba de ' + (om ? om.curto : n.ugr) + ': ' + n.pi + ' · ND ' + n.nd + ' · ' + brl_(n.saldo));
    });
    else if (x.aviso) d.avisos.push(NOME_FONTE[f] + ': ' + x.aviso);
  });
  if (pos[0] && pos[1] && pos[0] !== pos[1]) d.avisos.push('Saldos (' + pos[0].slice(0, 5) + ') e Empenhos (' + pos[1].slice(0, 5) + ') estão em dias diferentes: o recebido pode contar em dobro o que foi empenhado entre as duas datas');
}

/** pura · "Tesouro 05/01" ou, com dias diferentes, "Saldos 05/01 · Empenhos 05/01 · RP 04/01" */
function textoPosicao_(fontes) {
  var p = FONTES.map(function (f) { return fontes[f].posicao; });
  if (p[0] && p[0] === p[1] && p[1] === p[2]) return 'Tesouro ' + p[0];
  return FONTES.map(function (f, i) { return (f === 'rp' ? 'RP' : NOME_FONTE[f]) + ' ' + (p[i] ? p[i].slice(0, 5) : 'aguardando'); }).join(' · ');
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
  L.push('_Posição ' + dataBr_(agora) + ' · ' + d.posicaoTexto + '_');
  L.push('');
  if (!d.fontes.saldos.posicao) L.push('*DISPONÍVEL POR OM:* aguardando o relatório do Tesouro');
  else L.push('*DISPONÍVEL POR OM – total ' + brl_(d.totais.disponivel) + ':*');
  d.oms.forEach(function (o) {
    if (o.saldo.saldo < 0.005) return;
    var p = [];
    if (o.saldo.residual > 0.004) p.push('residual ' + brl_(o.saldo.residual));
    if (o.saldo.emProcesso > 0.004) p.push('em processo ' + brl_(o.saldo.emProcesso));
    if (o.saldo.ceimrg > 0.004) p.push('CeIMRG ' + brl_(o.saldo.ceimrg));
    L.push('-> ' + o.curto + ' – ' + brl_(o.saldo.saldo) + (p.length ? ' (' + p.join(' · ') + ')' : ''));
  });
  L.push('');
  if (!d.fontes.empenhos.posicao) L.push('*PROGEM ' + d.exercicio + ':* aguardando o relatório do Tesouro');
  else {
    L.push('*PROGEM ' + d.exercicio + ' – empenhado ' + brl_(d.totais.progem.pdr.empenhado + d.totais.progem.corrente.empenhado) + ':*');
    L.push('-> PDR (docagem) – ' + brl_(d.totais.progem.pdr.empenhado) + ' (pago ' + brl_(d.totais.progem.pdr.pago) + ')');
    L.push('-> Manutenção corrente – ' + brl_(d.totais.progem.corrente.empenhado) + ' (pago ' + brl_(d.totais.progem.corrente.pago) + ')');
  }
  L.push('');
  L.push('*Restos a pagar a liquidar:* ' + (d.fontes.rp.posicao ? brl_(d.totais.rpALiquidar) : 'aguardando o relatório do Tesouro'));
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

/** pura · o ano mais novo com relatório; se nenhum tiver, o mais novo cadastrado */
function exercicioPadrao_(situacao) {
  var com = situacao.filter(function (x) { return x.temDados; });
  return (com[0] || situacao[0]).ano;
}

/** pura · monta o pacote do app. t = {saldos:{aba:matriz}, empenhos:{...}, rp:{...}, historico:{...}} de um exercício */
function montarDadosApp_(t, agora, exercicio, exercicios) {
  agora = agora || new Date();
  var d = { geradoEm: agora.toISOString(), exercicio: String(exercicio), exercicios: exercicios || [{ ano: String(exercicio), temDados: true }],
    fontes: {}, avisos: [], oms: [], alertas: [], rpResumo: null, historicoTodas: null };
  FONTES.forEach(function (f) { d.fontes[f] = lerFonte_(t[f], exercicio); });
  var regras = regrasDaBase_((t.empenhos || {}).BASE);
  avisosDasFontes_(d);
  var PG = ['PROGEM – PDR (docagem)', 'PROGEM – Manutenção corrente'];
  OMS.forEach(function (om) {
    var ms = abaDaOm_(t.saldos || {}, om), me = abaDaOm_(t.empenhos || {}, om), mr = abaDaOm_(t.rp || {}, om), mh = abaDaOm_(t.historico || {}, om);
    var s = ms ? lerSaldosOm_(ms, regras) : { titulo: '', celulas: [], total: { saldo: 0, residual: 0, ceimrg: 0, emProcesso: 0 } };
    var e = me ? lerEmpenhosOm_(me) : { porRecurso: [], total: { empenhado: 0, liqAPagar: 0, pago: 0, aLiquidar: 0, nNE: 0 }, nes: [] };
    var r = mr ? lerRpOm_(mr) : { porRecurso: [], total: { nNE: 0, inscrito: 0, cancelado: 0, pago: 0, liqAPagar: 0, aLiquidar: 0 }, nes: [] };
    var h = mh ? lerHistoricoOm_(mh) : { anos: [], linhas: [], total: null };
    [['saldos', ms], ['empenhos', me], ['rp', mr]].forEach(function (x) { if (!x[1]) d.avisos.push(NOME_FONTE[x[0]] + ': aba de ' + om.curto + ' não encontrada'); });
    if (e.fecha === false) d.avisos.push('Empenhos: a lista de NE de ' + om.curto + ' não soma o TOTAL da aba');
    if (r.fecha === false) d.avisos.push('Restos a Pagar: a lista de NE de ' + om.curto + ' não soma o TOTAL da aba');

    // Recebido no exercício por recurso = empenhado no ano + saldo disponível (decisão de 19/12/2026)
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

  // RP a liquidar: matriz recurso × OM, somada das abas de OM
  var recs = [];
  d.oms.forEach(function (o) { o.rp.porRecurso.forEach(function (x) { if (recs.indexOf(x.recurso) < 0) recs.push(x.recurso); }); });
  var comTotal = function (v) { return v.concat([r2_(v.reduce(function (a, b) { return a + b; }, 0))]); };
  d.rpResumo = { colunas: d.oms.map(function (o) { return o.curto; }).concat(['TOTAL']),
    linhas: recs.map(function (rec) {
      return { recurso: rec, sigla: siglaRecurso_(rec), valores: comTotal(d.oms.map(function (o) { return o.rp.porRecurso.reduce(function (a, x) { return x.recurso === rec ? r2_(a + x.aLiquidar) : a; }, 0); })) };
    }).sort(function (a, b) { return b.valores[b.valores.length - 1] - a.valores[a.valores.length - 1]; }) };
  var hc = (t.historico || {}).CONSOLIDADO;
  if (hc) d.historicoTodas = lerHistoricoOm_(hc);
  d.fontes.historico = { posicao: dataBrDe_(cel_((hc || [])[1] || [], 0), '') };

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
  d.posicaoTexto = textoPosicao_(d.fontes);
  d.sitrep = montarSitrep_(d, agora);
  return d;
}
