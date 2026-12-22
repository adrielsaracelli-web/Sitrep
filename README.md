# SITREP Logística – app de recursos

App de celular e computador (PWA) da Seção de Logística do ComGptPatNavS. Mostra, a partir das
planilhas de fechamento que a Logística já mantém:

- **Resumo:** disponível hoje por OM, recebido e empenhado em 2026, PROGEM e restos a pagar, pendências (⚠);
- **Recursos:** saldo por OM, por recurso e por célula de crédito (planilha SITREP Saldos);
- **PROGEM:** tudo o que foi empenhado no ano, em duas categorias, PDR (P.3DR) e manutenção corrente;
- **RP:** restos a pagar a liquidar por recurso e por OM, com as observações;
- **Histórico:** empenhado por ano (2022–2026) e por grupo de recurso, com Operação Taquari/Ágata à parte;
- **SITREP:** texto pronto para o WhatsApp, com botão copiar.

## Como funciona

```
docs/  (GitHub Pages)  ──POST {acao, código}──▶  apps-script/Api.gs (App da Web)
                                                   └─ lê só: SITREP Saldos · Empenhos 2026 · Restos a Pagar · Histórico
```

O site não guarda dados: pede ao script, que lê as 4 planilhas (só leitura) e devolve um JSON.

Sem o código de acesso certo o script não devolve nada.

## Planilhas atualizadas sozinhas

`apps-script/AtualizarSitreps.gs` lê os e-mails do Tesouro Gerencial que chegam no gns40 e atualiza as planilhas
SITREP Saldos, Empenhos e Restos a Pagar. É um projeto do Apps Script separado do app. Regras e instalação em
[`apps-script/SITREPS-AUTOMATICO.md`](apps-script/SITREPS-AUTOMATICO.md).

| Arquivo | Projeto do Apps Script |
|---|---|
| `Recursos.gs` (recurso de cada PI) | automação **e** app |
| `LeituraTG.gs`, `AtualizarSitreps.gs` | automação |
| `MenuDasPlanilhas.gs` | dentro de cada planilha |
| `Api.gs` | app |

## Instalação do app

1. **Script:** seguir o passo a passo no início de `apps-script/Api.gs` (projeto novo no
   script.google.com, definir o código, `testarLeitura`, implantar como App da Web).
2. **Endereço:** colar o URL `/exec` em `docs/config.js`.
3. **Site:** Settings › Pages › Deploy from a branch › `main` / `/docs`.
4. No celular: abrir o endereço do Pages › menu › "Adicionar à tela inicial".

## Testes (Node + Python)

```
node testes/teste_leitura.js    # leitura dos relatórios do TG
node testes/teste_sitreps.js    # atualização das planilhas SITREP
node testes/gerar_dados.js      # roda o Api.gs com cópias das planilhas em testes/fixtures/ (fora do repositório)
python3 testes/telas.py         # telas em 360/390/1366 px, claro e escuro (Playwright)
python3 testes/montar_simulacao.py  # site num arquivo só, com dados fixos (código logistica-2026)
```
