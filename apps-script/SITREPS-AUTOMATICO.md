# Atualização automática das planilhas SITREP

O script `AtualizarSitreps.gs` lê de hora em hora os e-mails do Tesouro Gerencial que chegam no gns40
(`naoresponda@serpro.gov.br`) e atualiza **no lugar** as planilhas SITREP, com as mesmas abas, cores e colunas.

| Planilha | E-mail do TG | O que o script faz | O que ele **não** toca |
|---|---|---|---|
| SITREP Empenhos | EMPENHOS À LIQ, LIQ E PG | atualiza empenhado, liq. a pagar e pago de cada NE; NE nova entra no fim do bloco do recurso | recurso, PI e descrição das NE que já estão lá |
| SITREP Restos a Pagar | RESTOS A PAGAR | atualiza inscrito, reinscrito, cancelado, pago e liq. a pagar; pinta de salmão quem tem a liquidar | descrição e OBSERVAÇÃO |
| SITREP Saldos | CRÉDITO DISPONÍVEL | troca o SALDO de cada célula, a data do título e o TOTAL. Saldo que muda: linha salmão e "⚠ TG de ddMMM: saldo de R$ x para R$ y" na observação. Célula nova entra antes do TOTAL com ⚠; célula zerada ganha "⚠ Zerado no TG de ddMMM (era R$ x)" | residual, SOLEMP/empenhado, em processo e movimentação sugerida |
| Histórico de Recursos | — | nada | tudo |

## Como saber se atualizou

Cada planilha ganha a aba **ATUALIZAÇÕES**, com a execução mais nova em cima: e-mail lido, o que mudou e, em salmão,
os avisos e erros.

- **Erro:** o e-mail não é dado como lido. O script tenta de novo a cada hora, até 5 vezes, e o Google avisa o gns40
  por e-mail que a execução falhou. Depois da 5ª, use o menu ou espere o e-mail do dia seguinte.
- **OM que não veio no Crédito Disponível:** o saldo antigo fica e o título da aba ganha
  "⚠ OM NÃO VEIO NO TG DE ddMMM (saldo antigo)". O aviso sai sozinho quando a OM voltar.
- **Célula ou NE em duas linhas:** o valor fica só na primeira, para não somar em dobro, e aparece um aviso para juntar.
- **TOTAL conferido:** depois de gravar, o script compara o TOTAL da planilha com a própria conta. Se não bater, é erro.

## Atualizar à mão continua fácil

- **Os totais são fórmulas.** Corrigiu um valor à mão: o quadro, o TOTAL e o RESUMO já mudam. O próximo e-mail do TG
  volta a escrever o valor do TG naquela NE.
- **Os valores do Saldos viram números** com o formato `R$ 1.234,56` (zero aparece como "–"). Digite só o número.
- **Pode digitar uma linha na lista**, com ou sem NE (ex.: "aguardando NE – SOLEMP 170"). O script não apaga.
  Preencha o RECURSO, para ela entrar no quadro e no TOTAL. Quando a NE sair, escreva o número dela nessa linha, ou
  apague a linha: senão o valor conta duas vezes, na linha digitada e na NE nova.
- **Para não esperar a hora cheia:** menu **SITREP › Atualizar agora pelo último e-mail do TG** (logado no gns40).

## Instalação (uns 20 minutos, logado no gns40.log)

**0. Acesso.** Compartilhe as 3 planilhas (Saldos, Empenhos, Restos a Pagar) com gns40.log@gmail.com como **Editor**
e deixe o acesso geral **Restrito**.

**1. Cópias para o primeiro teste.** Em cada uma das 3 planilhas: Arquivo › Fazer uma cópia. Guarde o ID de cada
cópia (o trecho do endereço entre `/d/` e `/edit`).

**2. Projeto principal**
1. script.google.com › Novo projeto › nome *SITREP Logística – automação*.
2. Três arquivos (Arquivos › + › Script), colando o conteúdo de cada um: `Recursos.gs` (no `Código.gs` que já vem),
   `LeituraTG.gs` e `AtualizarSitreps.gs`.
3. Serviços › + › **Drive API** › Adicionar.
4. No `AtualizarSitreps.gs`, em `EXERCICIOS`, troque os 3 IDs pelos das cópias. Salve.
5. Escolha `atualizarSitrepsAgora` › ▶ Executar › autorize (Avançado › Acessar › Permitir).
6. Confira as cópias: TOTAL e RESUMO com números, datas certas e a aba ATUALIZAÇÕES sem erro.

**3. Ligar nas planilhas reais**
1. Volte os IDs originais em `EXERCICIOS`, salve e execute `atualizarSitrepsAgora` de novo.
2. Escolha `ativarSitrepsAutomatico` › ▶ Executar (gatilho de hora em hora; aparece no relógio, à esquerda).
3. Apague as cópias.

**4. Menu em cada planilha** (repetir nas 3)
1. No projeto principal: engrenagem (Configurações do projeto) › copie o **ID do script**.
2. Abra a planilha › Extensões › Apps Script.
3. Bibliotecas › + › cole o ID › Pesquisar › versão "HEAD (modo de desenvolvimento)" › identificador `Sitrep` › Adicionar.
4. Serviços › + › Drive API › Adicionar.
5. Apague o que vier no `Código.gs`, cole `MenuDasPlanilhas.gs` e salve. Recarregue a planilha: aparece o menu **SITREP**.

## Virada do ano

Cada planilha é de um exercício. O e-mail de 1º de janeiro ainda traz a posição de 31/12 e fecha as planilhas de 2026.
Do dia 2 em diante o script **não grava mais nelas**: avisa que falta cadastrar as de 2027.

Em janeiro:
1. Crie as planilhas de 2027, com as mesmas abas e cabeçalhos e sem as linhas de 2026.
2. No TG, confira se o filtro de ano do relatório de empenhos passou para 2027. O script recusa relatório com NE de outro ano.
3. Em `EXERCICIOS`, acrescente a linha `'2027': { empenhos: '…', rp: '…', saldos: '…' }`.

## Testes

```
node testes/teste_leitura.js   # leitura dos 4 relatórios reais do TG de 21/12
node testes/teste_sitreps.js   # gravação numa planilha de mentira, erros, virada do ano, Gmail de mentira
```
Os dados ficam em `testes/fixtures/`, fora do repositório (cópia na pasta do projeto, em `app-sitrep/fixtures/`).
Só na instalação dá para conferir o Gmail, a conversão do Excel e as fórmulas no Google: por isso o passo das cópias.
