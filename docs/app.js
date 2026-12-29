/* SITREP Logística · app de recursos v2 · 29/12/2026
   Lê o JSON do Api.gs (planilhas SITREP do exercício e Histórico). Guarda no aparelho só o código de acesso
   e a última cópia dos dados (abre na hora e funciona sem sinal). Só leitura. */
'use strict';
const API = window.SITREP_API || '';
const $ = id => document.getElementById(id);
const brl = v => (v == null ? 0 : v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brlK = v => { const a = Math.abs(v || 0); return a >= 1e6 ? 'R$ ' + (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi' : a >= 1e3 ? 'R$ ' + Math.round(v / 1e3).toLocaleString('pt-BR') + ' mil' : brl(v); };
const pct = (a, b) => b > 0 ? Math.max(0, Math.min(100, a / b * 100)) : 0;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const corta = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const dataBr = iso => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '/' + m[2] : String(iso || ''); };
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { } }
};
const VERSAO_DADOS = 4;
let D = null, carregando = false, anoSel = '';   // anoSel vazio = o ano mais novo com relatório
try { D = JSON.parse(ls.get('sitrep-dados') || 'null'); if (D && (!D.oms || D.versao !== VERSAO_DADOS)) D = null; } catch (e) { D = null; }

/* ---------- conversa com o script ---------- */
async function api(acao, extra) {
  if (window.SITREP_FAKE) return window.SITREP_FAKE(acao, Object.assign({ k: ls.get('sitrep-k') || '' }, extra || {}));
  if (!API || API.indexOf('/exec') < 0) throw new Error('config');
  const corpo = Object.assign({ acao, k: ls.get('sitrep-k') || '' }, extra || {});
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(corpo), redirect: 'follow', cache: 'no-store' });
  if (!r.ok) throw new Error('rede');
  return r.json();
}
const MSG = {
  codigo: 'Código incorreto.', bloqueado: 'Muitas tentativas erradas. Aguarde 10 minutos.',
  sem_codigo: 'O código do app ainda não foi definido no script.', config: 'Endereço da API não configurado (config.js).',
  rede: 'Sem conexão com as planilhas.', falha: 'O script respondeu com erro.',
  versao: 'O script e o app estão em versões diferentes: publique o Api.gs novo.'
};
async function atualizar(fresco) {
  if (carregando) return;
  carregando = true; $('refresh').classList.add('busy'); $('refT').textContent = '…';
  try {
    const r = await api('dados', Object.assign(anoSel ? { ano: anoSel } : {}, fresco ? { fresco: 1 } : {}));
    if (!r.ok) {
      if (r.erro === 'codigo') { ls.del('sitrep-k'); pedirCodigo(MSG.codigo); return; }
      throw new Error(r.erro || 'falha');
    }
    if (r.versao !== VERSAO_DADOS) throw new Error('versao');
    D = r; ls.set('sitrep-dados', JSON.stringify(r));
    desenhar(); if (fresco) aviso('Dados atualizados às ' + hora(new Date()));
  } catch (e) {
    aviso((MSG[e.message] || MSG.rede) + (D ? ' Mostrando a última cópia.' : ''));
  } finally {
    carregando = false; $('refresh').classList.remove('busy'); marcarHora();
  }
}
const hora = d => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function marcarHora() {
  const t = D && D.geradoEm ? new Date(D.geradoEm) : null;
  $('refT').textContent = t ? hora(t) : '--:--';
  $('refresh').title = t ? 'Dados de ' + t.toLocaleString('pt-BR') + ' · toque para atualizar' : 'Atualizar';
}
function aviso(txt) {
  const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = txt;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
}

/* ---------- código de acesso ---------- */
function pedirCodigo(msg) {
  $('welcome').hidden = false; document.body.style.overflow = 'hidden';
  $('enter').hidden = true; $('codeForm').hidden = false;
  $('codeMsg').textContent = msg || 'Digite o código de acesso da Logística.';
  setTimeout(() => $('code').focus(), 50);
}
$('codeForm').addEventListener('submit', async e => {
  e.preventDefault();
  const k = $('code').value.trim(); if (!k) return;
  const b = $('codeGo'); b.disabled = true; b.textContent = 'Conferindo…';
  ls.set('sitrep-k', k);
  try {
    const r = await api('entrar');
    if (!r.ok) { ls.del('sitrep-k'); $('codeMsg').textContent = MSG[r.erro] || MSG.falha; return; }
    $('code').value = ''; $('codeForm').hidden = true; $('enter').hidden = false;
    location.hash = 'resumo'; route(); atualizar(true);
  } catch (err) { ls.del('sitrep-k'); $('codeMsg').textContent = MSG[err.message] || MSG.rede; }
  finally { b.disabled = false; b.textContent = 'Entrar'; }
});
$('refresh').addEventListener('click', () => atualizar(true));
document.addEventListener('click', e => { if (e.target.closest('[data-sair]')) { ls.del('sitrep-k'); ls.del('sitrep-dados'); D = null; pedirCodigo('Código removido deste aparelho.'); } });

/* ---------- peças comuns ---------- */
const IC = {
  warn: '<svg viewBox="0 0 24 24"><path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/></svg>',
  ship: '<svg viewBox="0 0 24 24"><path d="M3 15l2 5h14l2-5zM6 15V9h12v6M12 9V4"/></svg>',
  om: '<svg viewBox="0 0 24 24"><path d="M4 21V9l8-5 8 5v12"/><path d="M9 21v-6h6v6"/></svg>'
};
const omIc = o => o.id === 'gpnsul' ? IC.om : IC.ship;
const seg = (grupo, itens, atual) => itens.map(([k, t]) => `<button type="button" data-${grupo}="${esc(k)}" aria-pressed="${k === atual}">${esc(t)}</button>`).join('');
const obsHtml = t => esc(t).split('\n').map(l => l.trim().startsWith('⚠') ? `<span class="w">${l}</span>` : l).join('\n').replace(/<\/span>\n/g, '</span>');
const tri = (pago, lap, emp) => `<div class="tri" title="pago · liquidado a pagar · a liquidar"><i class="p" style="width:${pct(pago, emp)}%"></i><i class="a" style="width:${pct(lap, emp)}%"></i><i class="l" style="width:${pct(emp - pago - lap, emp)}%"></i></div>`;
const fonte = f => (D && D.fontes && D.fontes[f]) || { posicao: '' };
const posDe = f => fonte(f).posicao ? 'Tesouro ' + fonte(f).posicao.slice(0, 5) : 'aguardando o relatório';
const ano = () => D ? D.exercicio : '';
const VAZIO = f => `<div class="empty"><b>Aguardando o relatório do Tesouro</b>A planilha ${f} ${esc(ano())} ainda não recebeu a 1ª carga.</div>`;

/* ---------- Resumo ---------- */
let alTodos = false;
function desenharResumo() {
  const T = D.totais;
  $('kRec').textContent = brl(T.recebido); $('kEmp').textContent = brl(T.empenhado);
  $('kEmpS').textContent = pct(T.empenhado, T.recebido).toFixed(1).replace('.', ',') + '% do recebido';
  $('kProg').textContent = brl(T.progem.pdr.empenhado + T.progem.corrente.empenhado); $('kRp').textContent = brl(T.rpALiquidar);
  $('omPos').textContent = posDe('saldos');
  document.querySelectorAll('[data-ano]').forEach(e => e.textContent = ano());
  $('avisos').innerHTML = D.avisos.map(a => `<div class="li"><span class="ic warn">${IC.warn}</span><div class="l"><div class="t" style="font-size:13.5px">${esc(a)}</div></div></div>`).join('');
  $('avisosC').hidden = !D.avisos.length;
  $('omResumo').innerHTML = D.oms.map(o => `<a class="li" href="#om-${esc(o.id)}" style="color:inherit;text-decoration:none"><span class="ic" style="background:var(--blue-soft);color:var(--blue)">${omIc(o)}</span><div class="l"><div class="t">${esc(o.nome)}</div><div class="s">${o.saldo.emProcesso > 0.004 ? 'em processo ' + brlK(o.saldo.emProcesso) + ' · ' : ''}residual ${brlK(o.saldo.residual)}</div></div><div class="r"><b class="n">${brl(o.saldo.saldo)}</b></div></a>`).join('');
  const A = D.alertas, l = alTodos ? A : A.slice(0, 5);
  $('pendN').textContent = A.length ? A.length + ' itens ⚠' : 'nenhuma';
  $('alertas').innerHTML = A.length ? l.map(alertaRow).join('') : '<div class="empty"><b>Conferido sem problema</b>Nenhuma observação com ⚠ no SITREP de Saldos.</div>';
  $('moreAl').hidden = A.length <= 5; $('moreAl').textContent = alTodos ? 'Mostrar menos' : `Ver as ${A.length} pendências`;
}
const alertaRow = a => `<div class="li cel"><span class="alert-om">${esc(a.omNome)}</span><div class="l"><div class="t" style="font-size:13.5px">${esc(a.texto)}</div><div class="s">${esc(a.pi)} · ND ${esc(a.nd)}</div></div></div>`;
$('moreAl').addEventListener('click', () => { alTodos = !alTodos; desenharResumo(); });

/* ---------- Recursos por OM ---------- */
function desenharOms() {
  $('omList').innerHTML = D.oms.map(o => `<a class="card shipcard" href="#om-${esc(o.id)}" style="text-decoration:none"><div class="ship"><div class="hd"><span class="ic">${omIc(o)}</span><div class="l"><b>${esc(o.nome)}</b><small>UGR ${esc(o.ug)}</small></div><div class="v n">${brl(o.saldo.saldo)}</div></div></div>
    <div class="split3"><div><span>Residual</span><b class="n">${brl(o.saldo.residual)}</b></div><div><span>Em processo</span><b class="n">${brl(o.saldo.emProcesso)}</b></div><div><span>CeIMRG</span><b class="n">${brl(o.saldo.ceimrg)}</b></div></div>
    <div class="metaline"><div class="row"><span>Recebido em ${esc(ano())}</span><span class="n">${brl(o.recebido)}</span></div><div class="dual"><i class="b" style="width:${pct(o.empenhado.empenhado, o.recebido)}%"></i></div>
    <div class="s" style="margin-top:6px">empenhado ${brl(o.empenhado.empenhado)} (${pct(o.empenhado.empenhado, o.recebido).toFixed(1).replace('.', ',')}%) · disponível ${brl(o.saldo.saldo)}</div></div>
    <div class="open"><span>Abrir ${o.id === 'gpnsul' ? 'GPNSUL' : 'navio'}</span><span>›</span></div></a>`).join('');
}
let abaOm = 'rec', ver0 = false;
function desenharOm(id) {
  const o = D.oms.find(x => x.id === id); if (!o) return null;
  const al = D.alertas.filter(a => a.om === o.id);
  const tabs = [['rec', 'Por recurso'], ['cel', 'Células de crédito'], ['pend', 'Pendências' + (al.length ? ' (' + al.length + ')' : '')]];
  let body = '';
  if (abaOm === 'rec') {
    body = (o.recursos.length ? '' : VAZIO('de Empenhos')) + o.recursos.map(r => `<div class="li grp"><span class="code">${esc(r.sigla)}</span><div class="l"><div class="t">${esc(r.recurso)}</div><div class="s n">empenhado ${brl(r.empenhado)}${r.saldo ? ' · disponível ' + brl(r.saldo) : ''}</div><div class="mini"><i style="width:${pct(r.empenhado, r.recebido)}%"></i></div></div><div class="r"><b class="n">${brl(r.recebido)}</b><span class="s">recebido</span></div></div>`).join('')
      + `<div class="li grp" style="background:var(--soft)"><span class="code" style="background:var(--navy);color:#fff">Σ</span><div class="l"><div class="t" style="font-weight:600">Total recebido em ${esc(ano())}</div><div class="s n">empenhado ${brl(o.empenhado.empenhado)} · disponível ${brl(o.saldo.saldo)}</div></div><div class="r"><b class="n">${brl(o.recebido)}</b></div></div>`
      + `<div class="d1"><b>Recebido</b> = empenhado no ano (SITREP de Empenhos) + saldo disponível no Tesouro (SITREP de Saldos). ${esc(D.posicaoTexto)}.</div>`;
  } else if (abaOm === 'cel') {
    const com = o.celulas.filter(c => c.saldo > 0.004), sem = o.celulas.filter(c => !(c.saldo > 0.004));
    const row = c => `<div class="li cel"><span class="code">${esc(siglaDe(c.recurso))}</span><div class="l"><div class="t">${esc(c.pi)} · ND ${esc(c.nd)}</div><div class="s">PTRES ${esc(c.ptres)} · FR ${esc(c.fr)}${c.rp ? ' · RP ' + c.rp : ''}${c.saldo > 0.004 ? ' · residual ' + brl(c.residual) + (c.emProcesso ? ' · em processo ' + brl(c.emProcesso) : '') + (c.ceimrg ? ' · CeIMRG ' + brl(c.ceimrg) : '') : ''}</div>${c.obs ? `<div class="obs">${obsHtml(c.obs)}</div>` : ''}</div><div class="r">${c.saldo > 0.004 ? `<b class="n">${brl(c.saldo)}</b>` : '<span class="s" style="color:var(--muted)">zerado</span>'}</div></div>`;
    body = (com.length ? com.map(row).join('') : '<div class="empty"><b>Sem saldo disponível</b>Todas as células estão zeradas no Tesouro.</div>')
      + (sem.length ? `<button class="ver0" type="button" data-ver0 aria-expanded="${ver0}">${ver0 ? '▾' : '▸'} Sem saldo (${sem.length} células)</button>` + (ver0 ? sem.map(row).join('') : '') : '')
      + `<div class="d1">SITREP de Saldos · ${esc(posDe('saldos'))}</div>`;
  } else {
    body = al.length ? al.map(alertaRow).join('') : '<div class="empty"><b>Conferido sem problema</b>Nenhuma observação com ⚠ nesta OM.</div>';
  }
  $('omDetail').innerHTML = `<div class="card full"><div class="kpis k4"><div class="kpi"><div class="k">Disponível</div><div class="v n">${brl(o.saldo.saldo)}</div></div><div class="kpi"><div class="k">Residual</div><div class="v n">${brl(o.saldo.residual)}</div></div><div class="kpi"><div class="k">Em processo</div><div class="v n">${brl(o.saldo.emProcesso)}</div></div><div class="kpi"><div class="k">CeIMRG</div><div class="v n">${brl(o.saldo.ceimrg)}</div></div></div></div>
    <div class="card full"><div class="seg" role="group" aria-label="Seções da OM">${seg('aba', tabs, abaOm)}</div>${body}</div>`;
  return o;
}
const SIG = { 'PROGEM – PDR (docagem)': 'PDR', 'PROGEM – Manutenção corrente': 'PROGEM', 'B.441.01 – Alimentação (rancho)': 'ALIM', 'IACIT': 'IACIT', 'Diárias': 'DIÁR.', 'Combustível': 'COMB.', 'Outros': 'OUTR.', 'Outros recursos': 'OUTR.', 'Manobras (ComOpNav)': 'MANOB.', 'PROGEM – PDR': 'PDR', 'Operação Taquari (créd. extraordinário)': 'TAQ' };
const siglaDe = r => SIG[r] || (String(r).match(/^([A-Z][A-Z.0-9]*)\s+–/) || [, String(r).slice(0, 4)])[1];
document.addEventListener('click', e => {
  const a = e.target.closest('[data-aba]'); if (a) { abaOm = a.dataset.aba; desenharOm(location.hash.slice(4)); return; }
  if (e.target.closest('[data-ver0]')) { ver0 = !ver0; desenharOm(location.hash.slice(4)); }
});

/* ---------- PROGEM ---------- */
let pOm = 'todas', pCat = 'todas', pTodos = false;
function desenharProgem() {
  const P = D.totais.progem, tot = P.pdr.empenhado + P.corrente.empenhado;
  $('pPdr').textContent = brl(P.pdr.empenhado); $('pPdrS').textContent = 'pago ' + brl(P.pdr.pago) + ' · a liquidar ' + brl(P.pdr.aLiquidar);
  $('pCor').textContent = brl(P.corrente.empenhado); $('pCorS').textContent = 'pago ' + brl(P.corrente.pago) + ' · a liquidar ' + brl(P.corrente.aLiquidar);
  const pago = P.pdr.pago + P.corrente.pago, lap = P.pdr.liqAPagar + P.corrente.liqAPagar, aliq = tot - pago - lap;
  $('pBar').innerHTML = `<i style="width:${pct(pago, tot)}%;background:var(--ok)"></i><i style="width:${pct(lap, tot)}%;background:var(--c4)"></i><i style="width:${pct(aliq, tot)}%;background:var(--c3)"></i>`;
  $('pLeg').innerHTML = [['Pago', pago, 'var(--ok)'], ['Liquidado a pagar', lap, 'var(--c4)'], ['A liquidar', aliq, 'var(--c3)']].map(([t, v, c]) => `<div><span class="sw" style="background:${c}"></span><span><b>${t}</b><span class="s n">${brl(v)}</span></span></div>`).join('');
  $('pOm').innerHTML = D.oms.map(o => { const p = o.progem, t = p.pdr.empenhado + p.corrente.empenhado;
    return `<div class="li"><div class="l"><div class="t">${esc(o.nome)}</div><div class="s n">${p.pdr.empenhado ? 'PDR ' + brl(p.pdr.empenhado) + ' · ' : ''}corrente ${brl(p.corrente.empenhado)}</div>${tri(p.pdr.pago + p.corrente.pago, p.pdr.liqAPagar + p.corrente.liqAPagar, t)}</div><div class="r"><b class="n">${brl(t)}</b><span class="s" style="font-size:12px;color:var(--muted)">pago ${pct(p.pdr.pago + p.corrente.pago, t).toFixed(0)}%</span></div></div>`; }).join('');
  const sp = D.oms.reduce((a, o) => a + o.progem.saldoPdr, 0), sc = D.oms.reduce((a, o) => a + o.progem.saldoCorrente, 0);
  $('pSaldo').innerHTML = `<b>Ainda disponível em PROGEM</b> (${esc(posDe('saldos'))}): PDR ${brl(sp)} · manutenção corrente ${brl(sc)}. PDR = PI P.3DR (docagem); manutenção corrente = demais PIs de PROGEM.`;
  $('pSegOm').innerHTML = seg('pom', [['todas', 'Todas']].concat(D.oms.map(o => [o.id, o.curto])), pOm);
  $('pSegCat').innerHTML = seg('pcat', [['todas', 'PDR e corrente'], ['pdr', 'PDR'], ['corrente', 'Corrente']], pCat);
  desenharPNes();
}
function desenharPNes() {
  let L = [];
  D.oms.forEach(o => { if (pOm === 'todas' || pOm === o.id) o.progem.nes.forEach(n => { if (pCat === 'todas' || n.cat === pCat) L.push(Object.assign({ om: o.curto }, n)); }); });
  L.sort((a, b) => b.emp - a.emp);
  $('pNeN').textContent = L.length + ' NE · ' + brl(L.reduce((a, n) => a + n.emp, 0));
  const l = pTodos ? L : L.slice(0, 10);
  $('pNes').innerHTML = l.map(n => `<div class="li"><div class="l"><div class="t" style="font-size:13.5px">${esc(corta(n.d, 90))}</div><div class="s ne">${esc(n.ne)} · ${dataBr(n.emissao)} · ${esc(n.om)} · <span class="tag ${n.cat === 'pdr' ? 'pdr' : 'cor'}">${n.cat === 'pdr' ? 'PDR' : 'corrente'}</span></div>${tri(n.pago, n.lap, n.emp)}</div><div class="r"><span class="n">${brl(n.emp)}</span><span class="s" style="font-size:11.5px;color:var(--muted)">${n.emp > 0 ? 'pago ' + pct(n.pago, n.emp).toFixed(0) + '%' : 'zerada'}</span></div></div>`).join('') || (fonte('empenhos').posicao ? '<div class="empty">Nenhuma NE neste filtro.</div>' : VAZIO('de Empenhos'));
  $('morePNe').hidden = L.length <= 10; $('morePNe').textContent = pTodos ? 'Mostrar menos' : `Ver as ${L.length} NE`;
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-pom]'), b = e.target.closest('[data-pcat]');
  if (a) { pOm = a.dataset.pom; pTodos = false; desenharProgem(); }
  if (b) { pCat = b.dataset.pcat; pTodos = false; desenharProgem(); }
});
$('morePNe').addEventListener('click', () => { pTodos = !pTodos; desenharPNes(); });

/* ---------- Restos a pagar ---------- */
let rOm = 'gpnsul';
function desenharRp() {
  const s = f => D.oms.reduce((a, o) => a + o.rp[f], 0);
  $('rAl').textContent = brl(s('aLiquidar')); $('rAp').textContent = brl(s('liqAPagar')); $('rPg').textContent = brl(s('pago')); $('rCn').textContent = brl(s('cancelado'));
  const R = D.rpResumo;
  $('rRec').innerHTML = R && R.linhas.length ? R.linhas.filter(l => l.valores[l.valores.length - 1] > 0.004).map(l => {
    const partes = R.colunas.slice(0, -1).map((c, i) => [c, l.valores[i]]).filter(x => x[1] > 0.004).map(([c, v]) => esc(c.replace(/^(RbAM|NPa|NApOc) /, '')) + ' ' + brlK(v));
    return `<div class="li grp"><span class="code">${esc(l.sigla)}</span><div class="l"><div class="t">${esc(l.recurso)}</div><div class="s n">${partes.join(' · ')}</div></div><div class="r"><b class="n">${brl(l.valores[l.valores.length - 1])}</b></div></div>`; }).join('') : fonte('rp').posicao ? '<div class="empty">Nenhum resto a pagar a liquidar.</div>' : VAZIO('de Restos a Pagar');
  $('rOm').innerHTML = D.oms.map(o => `<div class="li"><div class="l"><div class="t">${esc(o.nome)}</div><div class="s n">${o.rp.nNE} NE · inscrito ${brlK(o.rp.inscrito)} · pago ${brlK(o.rp.pago)} · cancelado ${brlK(o.rp.cancelado)}</div>${tri(o.rp.pago, o.rp.liqAPagar, o.rp.inscrito - o.rp.cancelado)}</div><div class="r"><b class="n">${brl(o.rp.aLiquidar)}</b><span class="s" style="font-size:12px;color:var(--muted)">a liquidar</span></div></div>`).join('');
  $('rSeg').innerHTML = seg('rom', D.oms.map(o => [o.id, o.curto]), rOm);
  const o = D.oms.find(x => x.id === rOm) || D.oms[0], L = o.rp.nes;
  $('rNeN').textContent = o.curto + ' · ' + L.filter(n => n.aliq > 0.004).length + ' a liquidar';
  $('rNes').innerHTML = L.length ? L.map(n => `<div class="li cel"><span class="code">${esc(siglaDe(n.recurso))}</span><div class="l"><div class="t" style="font-size:13.5px">${esc(corta(n.d, 90))}</div><div class="s ne">${esc(n.ne)} · inscrito ${brl(n.inscrito)}${n.pago ? ' · pago ' + brl(n.pago) : ''}${n.cancelado ? ' · cancelado ' + brl(n.cancelado) : ''}</div>${n.obs ? `<div class="obs">${obsHtml(n.obs)}</div>` : ''}</div><div class="r">${n.aliq > 0.004 ? `<span class="n">${brl(n.aliq)}</span><span class="tag alta">a liquidar</span>` : ''}${n.lap > 0.004 ? `<span class="n">${brl(n.lap)}</span><span class="tag info">a pagar</span>` : ''}</div></div>`).join('')
    : fonte('rp').posicao ? '<div class="empty"><b>Nenhum resto a pagar com saldo</b>Todas as NE desta OM estão pagas ou canceladas.</div>' : VAZIO('de Restos a Pagar');
}
document.addEventListener('click', e => { const a = e.target.closest('[data-rom]'); if (a) { rOm = a.dataset.rom; desenharRp(); } });

/* ---------- Planos do ano: PAR (10 prioridades), FC e Aquisições Periódicas ---------- */
let plano = 'par';
const kpi = (k, v, s) => `<div class="kpi"><div class="k">${esc(k)}</div><div class="v n">${v}</div>${s ? `<div class="s">${esc(s)}</div>` : ''}</div>`;
const dataLonga = iso => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
const FC_SIGLA = { 'Conta da Claro': 'CLARO', 'Conta de água': 'ÁGUA', 'Conta de luz': 'LUZ', 'Apoio de base': 'APOIO', 'Material de funcionamento': 'MAT.' };
function telaPar(p) {
  const L = p.itens;
  return {
    topo: '', t: 'Prioridades do PAR', n: L.length + ' de ' + p.pendentes + ' pendentes · ' + brl(L.reduce((a, x) => a + x.valor, 0)),
    lista: L.map((x, i) => `<div class="li cel"><span class="code">${i + 1}º</span><div class="l"><div class="t">${esc(x.item)}</div><div class="s">${esc(['PAR nº ' + x.n, x.secao, x.tipo, x.qtd && 'qtd. ' + x.qtd].filter(Boolean).join(' · '))}</div><div class="s">${esc(x.situacao)}${x.conferir ? ' · a planilha pede para conferir este item' : ''}</div></div><div class="r">${x.valor ? `<b class="n">${brl(x.valor)}</b>` : '<span class="s">sem valor</span>'}<span class="tag ${x.prioridade === 'Urgente' ? 'bad' : x.prioridade === 'Alta' ? 'alta' : 'info'}">${esc(x.prioridade || 'sem prioridade')}</span></div></div>`).join('') || '<div class="empty"><b>Nada pendente no PAR</b>Todos os itens constam como adquiridos.</div>',
    nota: 'Itens ainda não adquiridos, de Urgente a Baixa. Na mesma prioridade, vale a ordem da planilha. O valor é a estimativa do PAR.'
  };
}
function telaFc(f) {
  const T = f.total || { disponivel: 0, aLiquidar: 0, rp: 0, indicado: 0 };
  return {
    topo: f.linhas.length ? `<div class="kpis k4">${kpi('Disponível', brl(T.disponivel))}${kpi('A liquidar', brl(T.aLiquidar), 'empenhos do ano')}${kpi('Restos a pagar', brl(T.rp))}${kpi('Por ALTCRED', brl(T.indicado), 'indicado em ' + f.anoIndicado)}</div>`
      + f.avisos.map(a => `<div class="li"><div class="obs" style="margin:0">${obsHtml('⚠ ' + a)}</div></div>`).join('')
      + f.linhas.map(l => { const p = [['disponível', l.disponivel], ['a liquidar', l.aLiquidar], ['RP', l.rp], ['por ALTCRED', l.indicado]].filter(x => Math.abs(x[1]) > 0.004);
        return `<div class="li grp"><span class="code">${esc(FC_SIGLA[l.linha] || l.linha.slice(0, 5).toUpperCase())}</span><div class="l"><div class="t">${esc(l.linha)}</div><div class="s n">${p.map(x => x[0] + ' ' + brl(x[1])).join(' · ') || 'sem movimento'}</div></div></div>`; }).join('') : '',
    t: 'NE com saldo', n: f.nes.length + ' NE · ' + brl(f.nes.reduce((a, n) => a + n.saldo, 0)),
    lista: f.nes.map(n => `<div class="li"><span class="code">${esc(FC_SIGLA[n.linha] || n.linha.slice(0, 5).toUpperCase())}</span><div class="l"><div class="t" style="font-size:13.5px">${esc(corta(n.d, 60))}</div><div class="s ne">${esc(n.ne)}${n.rp ? ' · resto a pagar' : ' · ' + dataBr(n.emissao)}</div></div><div class="r"><span class="n">${brl(n.saldo)}</span></div></div>`).join('') || '<div class="empty">Nenhuma NE de funcionamento com saldo.</div>',
    nota: (f.posicao ? 'Posição de ' + esc(f.posicao) + '. ' : '') + 'Água, luz e apoio de base não geram NE: saem por ALTCRED.'
  };
}
function telaPeriodicas(p) {
  const hoje = String(D.geradoEm).slice(0, 10), agora = x => x.comecar && x.comecar <= hoje;
  const L = p.itens.slice().sort((a, b) => (a.comecar || '9') < (b.comecar || '9') ? -1 : (a.comecar || '9') > (b.comecar || '9') ? 1 : 0), n = L.filter(agora).length;
  return {
    topo: p.meses.length ? `<div class="kpis mes">${p.meses.map(m => `<div class="kpi${m.n ? '' : ' zero'}"><div class="k">${m.mes}</div><div class="v n">${m.n ? brlK(m.valor) : '–'}</div><div class="s">${m.n ? m.n + (m.n > 1 ? ' compras' : ' compra') : ''}</div></div>`).join('')}</div><div class="d1"><b>Previsto em ${esc(D.planos.ano)}: ${brl(p.total)}</b>, pelo mês de contratar ou renovar.</div>` : '',
    t: 'Aquisições periódicas', n: n ? n + ' para começar agora' : L.length + ' aquisições',
    lista: L.map(x => `<div class="li cel"><div class="l"><div class="t">${esc(x.item)}</div><div class="s">${esc([x.secao, x.periodicidade].filter(Boolean).join(' · '))}${x.proxima ? ' · próxima ' + dataLonga(x.proxima) : ''}</div>${x.comecar ? `<div class="s">começar o processo até ${dataLonga(x.comecar)}</div>` : ''}</div><div class="r">${x.valor ? `<span class="n">${brl(x.valor)}</span>` : ''}${agora(x) ? '<span class="tag bad">começar agora</span>' : x.falta ? `<span class="tag alta">${esc(x.falta)}</span>` : ''}</div></div>`).join('') || '<div class="empty">Nenhuma aquisição lançada na planilha.</div>',
    nota: '"Começar agora" = a data de início do processo já passou. O valor é o de cada vez.'
  };
}
function desenharPlanos() {
  const P = D.planos;
  $('plSeg').innerHTML = P ? seg('plano', [['par', 'PAR'], ['fc', 'FC'], ['periodicas', 'Periódicas']], plano) : '';
  $('plAvisos').innerHTML = P ? P.avisos.map(a => `<div class="li"><div class="obs" style="margin:0">${obsHtml('⚠ ' + a)}</div></div>`).join('') : '';
  const x = !P ? { topo: '', t: 'Planos do ano', n: '', lista: '<div class="empty"><b>Planilhas ainda não cadastradas</b>Falta o bloco "planos" em Planilhas.gs.</div>', nota: '' }
    : plano === 'fc' ? telaFc(P.fc) : plano === 'periodicas' ? telaPeriodicas(P.periodicas) : telaPar(P.par);
  $('plTopo').innerHTML = x.topo; $('plT').textContent = x.t; $('plN').textContent = x.n; $('plLista').innerHTML = x.lista;
  $('plNota').innerHTML = x.nota; $('plNota').hidden = !x.nota;
}
document.addEventListener('click', e => { const a = e.target.closest('[data-plano]'); if (a) { plano = a.dataset.plano; desenharPlanos(); } });

/* ---------- Histórico ---------- */
let hOm = 'todas', hAno = 'total';
function desenharHist() {
  $('hSeg').innerHTML = seg('hom', (D.historicoTodas ? [['todas', 'Todas']] : []).concat(D.oms.map(o => [o.id, o.curto])), hOm);
  const o = D.oms.find(x => x.id === hOm) || D.oms[0], H = hOm === 'todas' && D.historicoTodas ? D.historicoTodas : o.historico;
  if (!H || !H.anos.length) { $('hBars').innerHTML = ''; $('hX').innerHTML = ''; $('hLin').innerHTML = '<div class="empty">Sem histórico para esta OM.</div>'; return; }
  const tot = H.total ? H.total.valores : H.anos.map((_, i) => H.linhas.reduce((a, l) => a + l.valores[i], 0));
  const tq = H.anos.map((_, i) => H.linhas.filter(l => l.taquari).reduce((a, l) => a + l.valores[i], 0));
  const mx = Math.max(...tot, 1);
  $('hTot').textContent = H.anos[0] + '–' + H.anos[H.anos.length - 1] + ' · ' + brlK(tot.reduce((a, b) => a + b, 0));
  $('hBars').innerHTML = tot.map((v, i) => `<div class="b${tq[i] ? ' tq' : ''}" style="--tq:${pct(tq[i], v)}%"><span>${brlK(v)}</span><i style="height:${Math.max(2, v / mx * 100)}%"></i></div>`).join('');
  $('hX').innerHTML = H.anos.map(a => `<span>${esc(a)}</span>`).join('');
  $('hNote').innerHTML = (tq.some(Boolean) ? '<b>Parte clara da barra</b> = operações (Taquari/Ágata), separadas dos grupos. ' : '') + 'Tesouro Gerencial' + (fonte('historico').posicao ? ', posição de ' + esc(fonte('historico').posicao) : '') + '.' + (H.anos.indexOf(ano()) < 0 ? ' O ano de ' + esc(ano()) + ' está nas telas Recursos e PROGEM.' : '');
  $('hAno').innerHTML = seg('hano', H.anos.map(a => [a, a]).concat([['total', 'Total']]), hAno);
  const idx = H.anos.indexOf(hAno), val = l => idx >= 0 ? l.valores[idx] : l.total;
  const L = H.linhas.filter(l => val(l) > 0.004).sort((a, b) => (a.taquari - b.taquari) || (val(b) - val(a))), m2 = Math.max(...L.map(val), 1);
  $('hAnoT').textContent = (idx >= 0 ? hAno : 'todos os anos') + ' · ' + brl(L.reduce((a, l) => a + val(l), 0));
  $('hLin').innerHTML = L.map(l => `<div class="li grp"><span class="code${l.taquari ? '" style="background:var(--soft);color:var(--muted)' : ''}">${esc(l.taquari ? 'OP' : siglaDe(l.grupo))}</span><div class="l"><div class="t">${esc(l.grupo)}${l.taquari ? ' <span class="tag tq">operação</span>' : ''}</div><div class="mini"><i style="width:${val(l) / m2 * 100}%${l.taquari ? ';background:var(--c3)' : ''}"></i></div></div><div class="r"><b class="n">${brl(val(l))}</b></div></div>`).join('') || '<div class="empty">Nada empenhado neste ano.</div>';
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-hom]'), b = e.target.closest('[data-hano]');
  if (a) { hOm = a.dataset.hom; desenharHist(); }
  if (b) { hAno = b.dataset.hano; desenharHist(); }
});

/* ---------- SITREP ---------- */
$('copy').addEventListener('click', e => {
  const b = e.currentTarget, t = $('txt').textContent;
  (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => { b.textContent = 'Copiado'; setTimeout(() => b.textContent = 'Copiar texto', 1500); })
    .catch(() => { const r = document.createRange(); r.selectNodeContents($('txt')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); b.textContent = 'Texto selecionado'; });
});

function desenhar() {
  if (!D) return;
  desenharResumo(); desenharOms(); desenharProgem(); desenharRp(); desenharPlanos(); desenharHist();
  $('txt').textContent = D.sitrep || ''; $('sitPos').textContent = D.posicaoTexto;
  $('pill').innerHTML = '<i></i>' + esc(ano()) + ' · ' + esc(posDe('saldos'));
  $('upd').textContent = 'Dados de ' + new Date(D.geradoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' · ' + D.posicaoTexto;
  route(true); marcarHora();
}

/* ---------- navegação ---------- */
const HEAD = {
  recursos: () => `<div class="view-title">Recursos por OM</div><div class="view-sub">Exercício de ${esc(ano())} · ${esc(posDe('saldos'))} · toque numa OM</div>`,
  progem: () => `<div class="view-title">PROGEM ${esc(ano())}</div><div class="view-sub">PDR (docagem) e manutenção corrente · empenhado ${D ? brl(D.totais.progem.pdr.empenhado + D.totais.progem.corrente.empenhado) : ''}</div>`,
  rp: () => `<div class="view-title">Restos a pagar</div><div class="view-sub">NE de anos anteriores a ${esc(ano())} · ${esc(posDe('rp'))}</div>`,
  planos: () => `<div class="view-title">Planos ${esc(D && D.planos ? D.planos.ano : '')}</div><div class="view-sub">10 prioridades do PAR, funcionamento e aquisições periódicas</div>`,
  historico: () => `<div class="view-title">Histórico de recursos</div><div class="view-sub">Empenhado por grupo e ano</div>`,
  sitrep: () => `<div class="view-title">SITREP ${esc(ano())}</div><div class="view-sub">${D ? esc(D.posicaoTexto) : ''}</div>`
};
function cabecalho(v, om) {
  if (v === 'resumo') {
    const T = D && D.totais;
    return `<div class="hero"><div class="k">Disponível ${esc(ano())} · GPNSUL e navios</div><div class="v">${T ? `<span class="n">${brl(T.disponivel)}</span>` : '–'}</div>${T ? `<div class="split"><span>GPNSUL <b class="n">${brl(T.disponivelGpnsul)}</b></span><span>Navios <b class="n">${brl(T.disponivelNavios)}</b></span><span><b>${esc(D.posicaoTexto)}</b></span></div>` : ''}</div>`;
  }
  if (v === 'recursos' && om) return `<a class="back" href="#recursos"><svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>Recursos por OM</a><div class="view-title">${esc(om.nome)}</div><div class="view-sub">UGR ${esc(om.ug)} · ${esc(posDe('saldos'))} · recebido em ${esc(ano())} ${brl(om.recebido)}</div>`;
  return HEAD[v] ? HEAD[v]() : '';
}
/* Exercício: aparece quando há mais de um ano cadastrado; ano sem relatório fica desligado */
function seletorAno() {
  if (!D || !D.exercicios || D.exercicios.length < 2) return '';
  return `<div class="anos" role="group" aria-label="Exercício">${D.exercicios.map(x => `<button type="button" data-exerc="${esc(x.ano)}" aria-pressed="${x.ano === D.exercicio}"${x.temDados ? '' : ' disabled title="Aguardando o primeiro relatório do Tesouro"'}>${esc(x.ano)}${x.temDados ? '' : ' · aguardando'}</button>`).join('')}</div>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-exerc]'); if (!b || b.disabled || carregando || b.dataset.exerc === ano()) return;
  const antes = anoSel; anoSel = b.dataset.exerc;
  atualizar(false).then(() => { if (ano() !== anoSel) anoSel = antes; });
});
const views = [...document.querySelectorAll('[data-view]')], tabsNav = [...document.querySelectorAll('[data-tab]')];
let ultimaOm = '';
function route(manter) {
  const h = (location.hash || '#inicio').slice(1), ehOm = h.startsWith('om-');
  const valida = ehOm || views.some(x => x.dataset.view === h);
  if (!ls.get('sitrep-k')) { pedirCodigo(); return; }
  $('welcome').hidden = h !== 'inicio' && valida;
  if (!$('welcome').hidden) { document.body.style.overflow = 'hidden'; return; }
  document.body.style.overflow = '';
  const v = ehOm ? 'recursos' : (valida ? h : 'resumo');
  views.forEach(x => x.hidden = x.dataset.view !== v);
  let om = null;
  if (v === 'recursos' && D) {
    const id = ehOm ? h.slice(3) : '';
    if (id !== ultimaOm) { abaOm = 'rec'; ver0 = false; ultimaOm = id; }
    om = id ? desenharOm(id) : null;
    $('omList').hidden = !!om; $('omDetail').hidden = !om;
  }
  $('hd').innerHTML = cabecalho(v, om) + (v === 'historico' || v === 'planos' ? '' : seletorAno());
  $('vazio').hidden = !!D; views.forEach(x => { if (!D) x.hidden = true; });
  tabsNav.forEach(t => t.dataset.tab === v ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current'));
  if (!manter) scrollTo(0, 0);
}
addEventListener('hashchange', () => route());

/* ---------- tema, saudação, início ---------- */
const SUN = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24"><path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/></svg>';
const temaAtual = () => document.documentElement.getAttribute('data-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
function pintarTema() {
  const t = temaAtual();
  document.querySelectorAll('[data-theme-toggle]').forEach(b => { b.innerHTML = t === 'dark' ? SUN + 'Modo claro' : MOON + 'Modo escuro'; b.setAttribute('aria-label', t === 'dark' ? 'Mudar para modo claro' : 'Mudar para modo escuro'); });
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = t === 'dark' ? '#0A1E33' : '#0E2A47';
}
const temaSalvo = ls.get('sitrep-tema'); if (temaSalvo) document.documentElement.setAttribute('data-theme', temaSalvo);
document.addEventListener('click', e => { if (!e.target.closest('[data-theme-toggle]')) return; const n = temaAtual() === 'dark' ? 'light' : 'dark'; document.documentElement.setAttribute('data-theme', n); ls.set('sitrep-tema', n); pintarTema(); });
pintarTema();
(() => { const h = new Date().getHours(); $('greet').textContent = (h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite') + '.'; })();
$('enter').addEventListener('click', () => { location.hash = 'resumo'; });

if (D) desenhar(); else route();
if (ls.get('sitrep-k')) atualizar(false);
let saiuEm = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saiuEm = Date.now();
  else if (ls.get('sitrep-k') && Date.now() - saiuEm > 5 * 60 * 1000) atualizar(false);
});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
