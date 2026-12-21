# Base única do Tesouro (leitura automática dos e-mails do TG)

Com esta peça o app deixa de depender das planilhas **SITREP Empenhos**, **SITREP Restos a Pagar** e
**Histórico de Recursos**. Ficam só:

- a planilha **SITREP Saldos**, que continua como está porque tem as observações e as movimentações digitadas;
- a planilha **SITREP Base – Tesouro**, que o script `BaseTesouro.gs` cria e mantém sozinho a partir
  dos e-mails do Tesouro Gerencial que já chegam na caixa do gns40.

```
TG (e-mail agendado) ──▶ Gmail gns40 ──▶ BaseTesouro.gs (de hora em hora) ──▶ SITREP Base – Tesouro
                                                                                   │
                                     SITREP Saldos ──┬─────────────────────────────┘
                                                     ▼
                                                  Api.gs ──▶ app (GitHub Pages)
```

## 1. Quais e-mails do TG o script usa

O script lê o **anexo** e reconhece o relatório pelos nomes das métricas, não pelo assunto do e-mail.

| Relatório do TG | Já chega por e-mail? | O que precisa ter | Vira a aba |
|---|---|---|---|
| RESTOS A PAGAR - GPNSUL E NAVIOS | sim | UG Responsável · PI · NE CCor (+ descrição) · itens 40, 41, 42, 45 e 46 | **RP** |
| EMPENHOS À LIQ, LIQ E PG 2026 | sim (cai na aba Promoções do Gmail, o que não atrapalha: a busca do script olha todas as abas) | UG Responsável · PI · NE CCor (+ descrição) · Dia de emissão · DESPESAS EMPENHADAS, LIQUIDADAS e LIQUIDADAS A PAGAR, **as versões "(CONTROLE EMPENHO)"** | **EMPENHOS** |
| HISTÓRICO DE RECURSOS EMPENHADOS - GPNSUL E NAVIOS | sim, diário | UG Responsável · PI · NE CCor (+ descrição) · DESPESAS EMPENHADAS (CONTROLE EMPENHO) com uma coluna por ano | **HISTORICO** (troca os anos que vierem no arquivo; o ano corrente o app soma da aba EMPENHOS) |
| CRÉDITO DISPONÍVEL | sim | nada: o script ignora, porque o saldo continua na planilha SITREP Saldos | — |

Cuidados com o relatório de empenhos, que já foram aprendidos na prática:

- As métricas têm que ser as **"(CONTROLE EMPENHO)"** (29 empenhadas, 32 liquidadas a pagar etc.). As
  versões comuns (23, 24, 26, 28) vêm com NE = -9, e aí o script recusa o arquivo e registra o aviso.
- A métrica de pagas é opcional. Sem ela, o script calcula pago = liquidadas − liquidadas a pagar.
- O formato do anexo tem que ser **Excel (.xlsx)**, nunca PDF. CSV também funciona.
- O relatório não precisa vir sozinho: um e-mail pode trazer vários anexos.

### Como agendar o envio por e-mail no TG (se o de empenhos ainda não chega)

Faça do mesmo jeito que já está feito para o Crédito Disponível e o Restos a Pagar:

1. No TG, abra o relatório "EMPENHOS À LIQ, LIQ E PG 2026 – GPNSUL E NAVIOS SUBORDINADOS".
2. Use a opção de agendar a entrega por e-mail (assinatura).
3. Escolha o formato **Excel**, a frequência **diária** (de manhã, depois da carga do TG) e o destinatário
   **gns40.log@gmail.com**.
4. Se o e-mail chegar numa caixa da Marinha e não no Gmail, crie uma regra que encaminhe para o gns40.

## 2. A planilha "SITREP Base – Tesouro"

O script cria a planilha na 1ª execução. Linha 1 = quando o TG foi lido, linha 2 = cabeçalho, dados a partir da linha 3.

| Aba | Uma linha por | Colunas |
|---|---|---|
| EMPENHOS | NE do exercício | UGR · UGE · PI · NE · EMISSÃO · DESCRIÇÃO · EMPENHADO · LIQUIDADO A PAGAR · PAGO · A LIQUIDAR |
| RP | NE de anos anteriores | UGR · UGE · PI · NE · ANO · DESCRIÇÃO · INSCRITO · REINSCRITO · CANCELADO · PAGO · LIQUIDADO A PAGAR · A LIQUIDAR · **OBSERVAÇÃO** |
| HISTORICO | UGR × grupo × ano | UGR · GRUPO · ANO · EMPENHADO |
| IMPORTAÇÕES | anexo lido | data · assunto · recebido em · anexo · tipo · nº de NE · total · aviso |

Regras:

- **Só a coluna OBSERVAÇÃO da aba RP é digitada.** O script guarda a observação pela NE e a mantém
  quando regrava a aba. O resto não deve ser editado à mão, porque é reescrito a cada e-mail.
- **RP: as linhas são somadas por NE.** O TG mostra a NE liquidada ou paga no ano em 2 linhas que se
  anulam. A liquidar = inscrito + reinscrito − cancelado − pago − liquidado a pagar (a mesma conta da planilha
  SITREP Restos a Pagar).
- **NE longa do SIAFI** (785810000012026NE000123) vira 2026NE000123, e os 6 primeiros dígitos viram a UGE.
- Cada arquivo troca só as UGRs que vieram nele. As outras ficam como estavam.
- **Histórico:** 2022 a 2025 são copiados uma vez da planilha Histórico de Recursos (`carregarHistoricoInicial`).
  O ano corrente não fica gravado: o app soma da aba EMPENHOS, então está sempre em dia.
- O recurso (FC, SL, B.MR, PROGEM PDR × corrente…) não é gravado: o app classifica pelo PI, com as mesmas
  regras de antes. Op. Taquari no RP = PI O.CS7, PI terminado em Z.9.RX ou descrição com TAQUARI.

## 3. Instalação (conta gns40.log, no mesmo projeto do Api.gs)

1. No projeto "SITREP Logística – API": Arquivo › Novo › Script › `BaseTesouro` › colar `apps-script/BaseTesouro.gs`.
   Colar também a versão nova do `Api.gs`.
2. Serviços (+) › **Drive API** › Adicionar. É o que converte o .xlsx do TG.
3. Rodar `importarTesouroAgora` (▶) e autorizar Gmail, Drive e Planilhas. O log mostra o endereço e o
   **ID** da planilha criada. Conferir a aba IMPORTAÇÕES: cada anexo com tipo e total, sem ERRO.
4. (Opcional) Rodar `carregarHistoricoInicial`. Não é preciso se o e-mail diário do Histórico já tiver sido lido no passo 3.
5. Rodar `ativarLeituraAutomatica` (gatilho de hora em hora).
6. No `Api.gs`, colar o ID em `PLANILHAS.base` e fazer **Implantar › Gerenciar implantações › Editar › Nova versão**
   (o endereço /exec continua o mesmo).
7. Rodar `testarLeitura` e comparar os totais por OM com os das planilhas SITREP. Batendo, as planilhas SITREP
   Empenhos, Restos a Pagar e Histórico deixam de ser necessárias para o app.

Para voltar ao modo antigo, basta apagar o ID de `PLANILHAS.base` e implantar de novo.

**Consulta do Gmail** (`BASE_CFG.consultaGmail`): e-mails de `naoresponda@serpro.gov.br` com anexo .xlsx/.csv dos
últimos 30 dias, que é como os relatórios agendados do TG chegam no gns40.log (assunto = nome do relatório).
Se o remetente mudar, ajuste só o `from:`.

## 4. Testes

```
node testes/teste_base.js   # 190 conferências
```

O teste usa os anexos reais do TG (Restos a Pagar de 06/11 e de 21/12; Empenhos, Histórico e Crédito Disponível de 21/12) e monta relatórios do TG a partir das planilhas SITREP atuais.
Depois compara o app montado pela base com o app montado pelas 3 planilhas: empenhado, pago, a liquidar,
PROGEM, RP e histórico por OM têm que ser iguais. Os arquivos ficam em `testes/fixtures/`, fora do repositório.
