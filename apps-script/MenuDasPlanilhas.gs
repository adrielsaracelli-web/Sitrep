/**
 * MenuDasPlanilhas.gs — cola-se em CADA planilha SITREP (Saldos, Empenhos e Restos a Pagar):
 * Extensões › Apps Script › colar este arquivo. Antes, em Bibliotecas (+), adicionar o projeto
 * "SITREP Logística – automação" pelo ID do script, com o identificador  Sitrep .
 *
 * Cria o menu "SITREP" na planilha. O botão relê o e-mail mais recente do TG, atualiza as 3 planilhas e mostra
 * o resultado, inclusive o que deu errado.
 * Só funciona quando quem clica está logado no gns40.log (é o Gmail dele que tem os e-mails do TG).
 */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('SITREP')
    .addItem('Atualizar agora pelo último e-mail do TG', 'atualizarAgora')
    .addToUi();
}

function atualizarAgora() {
  SpreadsheetApp.getActive().toast('Lendo os e-mails do TG…', 'SITREP', 10);
  var ui = SpreadsheetApp.getUi(), texto;
  try { texto = Sitrep.atualizarSitrepsAgora(); }
  catch (err) { texto = 'NÃO ATUALIZOU:\n' + (err && err.message || err); }
  ui.alert('SITREP', texto, ui.ButtonSet.OK);
}
