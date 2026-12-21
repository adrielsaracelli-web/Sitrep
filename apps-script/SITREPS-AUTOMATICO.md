# Atualização automática das planilhas SITREP

O script `AtualizarSitreps.gs` lê de hora em hora os e-mails do Tesouro Gerencial que chegam no gns40
(`naoresponda@serpro.gov.br`) e atualiza **no lugar** as planilhas SITREP, com as mesmas abas, cores e colunas.

| Planilha | E-mail do TG | O que o script faz | O que ele **não** toca |
|---|---|---|---|
| SITREP Empenhos 2026 | EMPENHOS À LIQ, LIQ E PG 2026 | atualiza empenhado, liq. a pagar e pago de cada NE; NE nova entra no fim do bloco do recurso | recurso, PI e descrição das NE que já estão lá |
| SITREP Restos a Pagar | RESTOS A PAGAR | atualiza inscrito, reinscrito, cancelado, pago e liq. a pagar; pinta de salmão quem tem a liquidar | descrição e OBSERVAÇÃO |
| SITREP Saldos | CRÉDITO DISPONÍVEL | troca o SALDO de cada célula, a data do título ("SALDO DO TG DE ddMMM") e o TOTAL. Quando o saldo muda, pinta a linha de salmão e escreve na observação "⚠ TG de ddMMM: saldo de R$ x para R$ y – conferir residual, empenhado e em processo". Célula nova no TG entra antes do TOTAL com ⚠; célula zerada ganha "⚠ Zerado no TG de ddMMM (era R$ x)" | residual, SOLEMP/empenhado, em processo e movimentação sugerida |
| Histórico de Recursos | — | nada | tudo |

## Atualizar à mão continua fácil

- **Os totais são fórmulas.** O quadro por recurso, a linha TOTAL e o RESUMO de Empenhos e de RP somam a lista
  com SUMIF, e o TOTAL do Saldos virou `=SUM(...)`. Corrigiu um valor à mão: o total já muda.
- **Os valores do Saldos viram números** com o formato `R$ 1.234,56` (zero aparece como "–"). Digite só o número.
- **Pode inserir uma NE à mão** em qualquer ponto da lista: ela entra nos totais e o script não a apaga. Se depois
  ela vier no TG, o script só atualiza os valores dela.
- **Para não esperar a hora cheia:** menu **SITREP › Atualizar agora pelo último e-mail do TG** em cada planilha
  (precisa estar logado no gns40).
- Rodar de novo com o mesmo e-mail não muda nada.

## Instalação (uns 15 minutos, logado no gns40.log)

**0. Acesso:** as 3 planilhas (Saldos, Empenhos, Restos a Pagar) estão na conta pessoal do 2T Adriel. Compartilhe
cada uma com gns40.log@gmail.com como **Editor** (ou transfira a propriedade).

**1. Projeto principal**
1. script.google.com › Novo projeto › nome *SITREP Logística – automação*.
2. Três arquivos (Arquivos › + › Script), colando o conteúdo de cada um:
   `Api.gs` (no `Código.gs` que já vem), `BaseTesouro.gs` e `AtualizarSitreps.gs`.
3. Serviços › + › **Drive API** › Adicionar.
4. Escolha `atualizarSitrepsAgora` › ▶ Executar › autorize (Avançado › Acessar › Permitir).
   O log mostra o que mudou em cada aba. Confira as planilhas.
5. Escolha `ativarSitrepsAutomatico` › ▶ Executar (gatilho de hora em hora; aparece no relógio, à esquerda).
6. Engrenagem (Configurações do projeto) › copie o **ID do script**.

**2. Menu em cada planilha** (repetir nas 3)
1. Abra a planilha › Extensões › Apps Script.
2. Bibliotecas › + › cole o ID do script › Pesquisar › versão "HEAD (modo de desenvolvimento)" › identificador `Sitrep` › Adicionar.
3. Serviços › + › Drive API › Adicionar.
4. Apague o que vier no `Código.gs`, cole `apps-script/MenuDasPlanilhas.gs` e salve. Recarregue a planilha: aparece o menu **SITREP**.

## Testes

```
node testes/teste_sitreps.js   # 83 conferências, planilha de mentira com as planilhas reais + anexos do TG de 21/12
```
Confere, por aba: NE da lista = TG + as que só existem na planilha; quadro, TOTAL e RESUMO (avaliando as fórmulas)
iguais aos totais do TG; observação e descrição do RP preservadas; salmão no RP; no Saldos, TOTAL = Crédito
Disponível do TG e residual/empenhado/em processo intactos; correção à mão recalcula os totais; 2ª execução não muda nada.
