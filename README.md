# SITREP Logística – app de recursos

App de celular e computador (PWA) da Seção de Logística do ComGptPatNavS. Mostra, a partir das
planilhas que a Logística já mantém:

- **Resumo:** disponível por OM, recebido e empenhado no ano, PROGEM e restos a pagar, avisos das planilhas e pendências (⚠);
- **Recursos:** saldo por OM, por recurso e por célula de crédito (SITREP Saldos);
- **PROGEM:** tudo o que foi empenhado no ano, em duas categorias, PDR (P.3DR) e manutenção corrente;
- **RP:** restos a pagar a liquidar por recurso e por OM, com as observações;
- **Planos:** as 10 primeiras prioridades do PAR ainda não adquiridas, o quadro de funcionamento (FC) e o calendário das aquisições periódicas;
- **Histórico:** empenhado por ano e por grupo de recurso, de todas as OM ou de uma, com as operações à parte;
- **SITREP:** texto pronto para o WhatsApp, com botão copiar.

## Como funciona

```
docs/  (GitHub Pages)  ──POST {acao, código, ano}──▶  apps-script/Api.gs (App da Web)
                                                        ├─ por ano: SITREP Saldos · Empenhos · Restos a Pagar
                                                        ├─ planos do ano: PAR · FC · Aquisições Periódicas
                                                        └─ todos os anos: Histórico de Recursos
```

O site não guarda dados: pede ao script, que só lê as planilhas e devolve um JSON.
Sem o código de acesso certo o script não devolve nada.

**Exercícios.** O app abre no ano mais novo que já tem relatório do Tesouro (data do próprio ano em
`COLAR TG!C2`) e deixa os outros para consulta. Antes da 1ª carga de 2027 ele mostra 2026.
Cada planilha tem a sua posição; quando os dias diferem, falta relatório ou o TG trouxe célula nova, o Resumo avisa.

**Recursos.** O nome do recurso vem da lista de NE e da tabela de regras de PI da aba BASE de Empenhos.
PI novo cadastrado na BASE passa a valer no app sem mexer no script.

**Planos.** Não dependem do exercício escolhido. O PAR vai de Urgente a Baixa e, no empate, segue a ordem da planilha;
itens de segurança física (paiol, grades, armamento, CFTV) aparecem só como "Item de segurança", e a justificativa e a
observação não saem da planilha. Planilha fora do ar ou com erro de fórmula vira aviso e não derruba o app.

**Endereços das planilhas.** Ficam em `apps-script/Planilhas.gs`, que não entra neste repositório público
(modelo: `Planilhas.exemplo.gs`).

## Instalação

1. **Script:** seguir o passo a passo no início de `apps-script/Api.gs` (projeto novo no script.google.com
   com `Api.gs` e `Planilhas.gs`, definir o código, `testarLeitura`, implantar como App da Web).
2. **Endereço:** colar o URL `/exec` em `docs/config.js`.
3. **Site:** Settings › Pages › Deploy from a branch › `main` / `/docs`.
4. No celular: abrir o endereço do Pages › menu › "Adicionar à tela inicial".

**Exercício novo:** acrescentar o ano em `Planilhas.gs`, trocar o bloco `planos` e publicar nova versão da implantação.

## Testes

As cópias das planilhas ficam em `testes/fixtures/` (`2026/`, `2027-vazia/`, `2027-carga/`, `2027-planos/` e `historico.json`), fora do repositório.

```
python3 testes/extrair_fixture.py planilha.xlsx testes/fixtures/2026/saldos.json   # planilha exportada → texto
node testes/teste_api.js                  # regras e leitura do Api.gs
node testes/gerar_dados.js [2027-carga]   # roda o Api.gs com as cópias
node testes/telas.js                      # telas em 360/390/1366 px, claro e escuro (Playwright)
python3 testes/montar_simulacao.py        # site num arquivo só, com dados fixos (código logistica-2026)
```
