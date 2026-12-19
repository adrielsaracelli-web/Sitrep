// Gera testes/saida/dados.json com o Api.gs real sobre as planilhas reais (fixtures).
const fs = require('fs'), path = require('path'), carregar = require('./carregar_api.js');
const d = carregar().montarDadosApp_(carregar.fixtures(), new Date(process.argv[2] || Date.now()));
d.ok = true; d.versao = 2;
fs.writeFileSync(path.join(__dirname, 'saida', 'dados.json'), JSON.stringify(d));
console.log('dados.json', JSON.stringify(d).length, 'caracteres');
