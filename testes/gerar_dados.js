// Gera testes/saida/dados.json = { auto, anos: {ano: pacote} } com o Api.gs real sobre as cópias das planilhas.
// uso: node testes/gerar_dados.js [pasta de 2027 em fixtures/: 2027-vazia (padrão) ou 2027-carga]
const fs = require('fs'), path = require('path'), carregar = require('./carregar_api.js');
const api = carregar({ '2027': process.argv[2] || '2027-vazia', '2026': '2026' });
const pronto = a => Object.assign(api.lerDados_(a), { ok: true, versao: 4 });
const auto = pronto(''), anos = {};
auto.exercicios.filter(x => x.temDados).forEach(x => { anos[x.ano] = pronto(x.ano); });
fs.mkdirSync(path.join(__dirname, 'saida'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'saida', 'dados.json'), JSON.stringify({ auto, anos }));
console.log('dados.json: abre em', auto.exercicio, '· anos com dados:', Object.keys(anos).join(', '), '·', JSON.stringify(auto).length, 'caracteres por pacote');
