// Confere o Api.gs com cópias reais das planilhas de 2026 e de 2027 (vazias e com uma carga de prova feita no Google).
const assert = require('assert'), carregar = require('./carregar_api.js');
let n = 0; const ok = (nome, f) => { f(); n++; console.log('ok', nome); };
const perto = (a, b, m) => assert(Math.abs(a - b) < 0.005, (m || '') + ' ' + a + ' ≠ ' + b);
const om = (d, id) => d.oms.find(o => o.id === id), rec = (l, r) => l.find(x => x.recurso === r);

const vazia = carregar({ '2027': '2027-vazia', '2026': '2026' }), carga = carregar({ '2027': '2027-carga', '2026': '2026' });

ok('sem relatório de 2027, abre em 2026', () => {
  const d = vazia.lerDados_('');
  assert.equal(d.exercicio, '2026'); assert.deepEqual(d.exercicios, [{ ano: '2027', temDados: false }, { ano: '2026', temDados: true }]);
});
ok('2026: valores iguais aos das planilhas', () => {
  const d = vazia.lerDados_('2026'), h = carregar.ler('historico').CONSOLIDADO;
  const hist = (nome, c) => vazia.num_(h.find(l => l[0] === nome)[c]);
  perto(d.totais.empenhado, 5287139.42); perto(d.totais.rpALiquidar, 1036985.30);
  ['GPNSUL', 'RbAM Tritão', 'NPa Benevente', 'NPa Babitonga', 'NApOc Mearim'].forEach((nome, i) => perto(d.oms[i].empenhado.empenhado, hist(nome, 5), nome));
  perto(d.oms.reduce((s, o) => s + o.rp.porRecurso.reduce((a, x) => a + x.aLiquidar, 0), 0), d.totais.rpALiquidar);
  assert.equal(d.fontes.saldos.posicao, '09/12/2026'); assert.equal(d.fontes.empenhos.posicao, '26/12/2026'); assert.equal(d.fontes.rp.posicao, '26/12/2026');
  assert(d.avisos.some(a => /dias diferentes/.test(a))); assert(!d.avisos.some(a => /não soma|não encontrada/.test(a)), d.avisos.join('|'));
});
ok('histórico: todas as OM e PDR separado', () => {
  const t = vazia.lerDados_('2026').historicoTodas;
  perto(t.total.total, 39911602.64); assert(Math.abs(t.linhas.reduce((s, l) => s + l.total, 0) - t.total.total) < 0.1); assert(t.linhas.some(l => l.grupo === 'PROGEM – PDR'));
});
ok('2027 vazia: zera sem erro e avisa', () => {
  const d = vazia.lerDados_('2027');
  assert.equal(d.totais.disponivel, 0); assert.equal(d.oms.every(o => o.progem.nes.length === 0 && o.rp.nes.length === 0), true);
  assert.equal(d.avisos.length, 3); assert(/aguardando/.test(d.sitrep));
});
ok('com relatório de 2027, abre em 2027', () => {
  const d = carga.lerDados_('');
  assert.equal(d.exercicio, '2027'); assert.equal(d.posicaoTexto, 'Saldos 05/01 · Empenhos 05/01 · RP 04/01');
  perto(om(d, 'gpnsul').saldo.saldo, 15500.5); perto(om(d, 'babitonga').saldo.saldo, 1500.25); perto(d.totais.empenhado, 33810.4); perto(d.totais.progem.pdr.empenhado, 20000);
  perto(om(d, 'gpnsul').rp.aLiquidar, 902050); perto(om(d, 'babitonga').rp.aLiquidar, 924337.9);
  assert.equal(om(d, 'gpnsul').progem.nes[0].emissao, '2027-01-04'); assert(/PROGEM 2027/.test(d.sitrep));
});
ok('2027: célula nova vira aviso com OM, PI e valor', () => {
  assert(carga.lerDados_('2027').avisos.some(a => /GPNSUL: Z\.4C3\.HB\.0\.0\.1\.B4 · ND 449052 · R\$ 7\.000,00/.test(a)));
});
ok('2027: recurso sem linha no quadro sai com o nome certo, não em "Outros recursos"', () => {
  const g = om(carga.lerDados_('2027'), 'gpnsul');
  perto(rec(g.recursos, 'HB – Habitabilidade').empenhado, 800); perto(rec(g.rp.porRecurso, 'Operação Taquari (créd. extraordinário)').aLiquidar, 2000); assert(!rec(g.recursos, 'Outros recursos'));
  perto(rec(om(carga.lerDados_('2027'), 'babitonga').recursos, 'Outros recursos').empenhado, 10);
});
ok('regras de PI vêm da BASE da planilha e concordam com as do script', () => {
  ['2027-vazia', '2027-carga'].forEach(p => {
    const r = carga.regrasDaBase_(carregar.ler(p + '/empenhos').BASE); assert.equal(r.length, 19, p + ' ' + r.length);
    ['G471FC501L0', 'P3DRBT001L0', 'P4N5ZZ0Z2KX', 'Z4C3SLA01B4', 'X488DV5Z9RX', 'OCS70015000', 'B44101002DD', 'X488MM001L0', 'Y3E904101OX', 'W9Z9XX001L0']
      .forEach(pi => assert.equal(carga.recursoDoPi_(pi, r), carga.recursoDoPi_(pi), pi));
  });
});
ok('data de outro ano em COLAR TG (relatório de 31/12) não abre 2027', () => {
  const t = carregar.ler('2027-carga/saldos'); t['COLAR TG'][1][2] = '31/12/2026';
  const f = carga.lerFonte_(t, '2027'); assert(/fora do exercício/.test(f.aviso));
});
ok('pedido: código, ano e cache por ano', () => {
  const m = {}, cache = { get: k => m[k] || null, put: (k, v) => { m[k] = v; }, removeAll: () => { } };
  const api = carregar({ '2027': '2027-carga', '2026': '2026' }, { CacheService: { getScriptCache: () => cache }, PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'codigo-de-teste' }) } });
  assert.equal(api.tratarPedido_({ acao: 'dados', k: 'errado' }).erro, 'codigo');
  assert.equal(api.tratarPedido_({ acao: 'dados', k: 'codigo-de-teste' }).exercicio, '2027');
  assert.equal(api.tratarPedido_({ acao: 'dados', k: 'codigo-de-teste', ano: '2026' }).exercicio, '2026');
  const c = api.tratarPedido_({ acao: 'dados', k: 'codigo-de-teste', ano: '2026' }); assert(c.doCache && c.exercicio === '2026');
  assert.equal(api.tratarPedido_({ acao: 'dados', k: 'codigo-de-teste', ano: '1999' }).exercicio, '2027');
});
ok('PAR: só as 10 primeiras pendentes, por prioridade e ordem da planilha', () => {
  const m = carregar.ler('2027-planos/par')['PAR 2027'], p = vazia.lerDados_('').planos.par, t = m.find(l => l[14] === 'TOTAL');
  const linhas = ['Urgente', 'Alta', 'Média', 'Baixa'].flatMap(q => m.filter(l => /^\d+$/.test(l[0]) && l[4] === q && !/^adquirido/.test(l[11]))).slice(0, 10);
  assert.deepEqual(p.itens.map(x => x.n), linhas.map(l => l[0])); p.itens.forEach((x, i) => perto(x.valor, vazia.num_(linhas[i][10])));
  assert.equal(p.itens.length, 10); assert.equal(p.pendentes, Number(t[15]) + Number(t[17]));
  // só estes campos vão ao app: a justificativa e a observação ficam na planilha
  p.itens.forEach(x => assert.deepEqual(Object.keys(x), ['n', 'secao', 'item', 'tipo', 'prioridade', 'qtd', 'valor', 'situacao', 'falta', 'conferir']));
});
ok('PAR e periódicas: item de segurança física sai sem descrição', () => {
  ['Grade no paiol', 'Munição de treino', 'Coldre', 'Câmera de CFTV', 'Cofre'].forEach(x => assert(/^Item de seg/.test(vazia.nomeNoApp_(x, 'CGS')), x));
  assert(/^Item de seg/.test(vazia.nomeNoApp_('Qualquer coisa', 'Segurança Orgânica')));
  ['Rádio para comunicação', 'Upgrade de computador', 'Balsa salva-vidas', 'Seguro de viatura'].forEach(x => assert.equal(vazia.nomeNoApp_(x, 'CGS'), x));
});
ok('FC: linhas e NE somam o TOTAL da planilha', () => {
  const f = vazia.lerDados_('').planos.fc, s = c => f.linhas.reduce((a, l) => a + l[c], 0);
  assert.equal(f.linhas.length, 5); ['disponivel', 'aLiquidar', 'rp', 'total', 'indicado'].forEach(c => perto(s(c), f.total[c], c));
  perto(f.nes.reduce((a, n) => a + n.saldo, 0), f.total.total); assert.equal(f.posicao, '26/12/2026'); assert.equal(f.anoIndicado, '2026'); assert.equal(f.avisos.length, 1);
});
ok('Periódicas: total e meses iguais aos da planilha', () => {
  const m = carregar.ler('2027-planos/periodicas')['PERIÓDICAS 2027'], p = vazia.lerDados_('').planos.periodicas;
  assert.equal(p.itens.length, 17); perto(p.total, vazia.num_(m[2][11])); p.meses.forEach((x, i) => perto(x.valor, vazia.num_(m[2][12 + i]), x.mes));
  assert.equal(p.itens[1].comecar, '2026-11-02'); assert.equal(p.itens[8].falta, 'falta a periodicidade');
});
ok('planos: sem cadastro, planilha vazia, cabeçalho mudado e #REF! não derrubam o app', () => {
  assert.equal(carregar({ '2026': '2026' }, { planos: null }).lerDados_('').planos, null);
  const p = vazia.montarPlanos_({ par: [['x']], fc: [['LINHA', 'DISPONÍVEL'], ['Conta de luz', '#REF!', '', '', '', '']], periodicas: [['Nº', 'AQUISIÇÃO']] }, '2027', []);
  assert.equal(p.par.itens.length, 0); assert.equal(p.periodicas.itens.length, 0); assert(/cabeçalho/.test(p.avisos.join()) && /erro de fórmula/.test(p.avisos.join()));
});
console.log(n + ' testes passaram');
