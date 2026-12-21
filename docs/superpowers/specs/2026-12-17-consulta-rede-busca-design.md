# Consulta cadastral real: Rede Busca WS v1.00 (Rede Acerta 28, Rede Define 29)

Data: 2026-12-17 · Status: **design, aguardando aprovação final**

Fonte: handoff "Integração Rede Busca WS v1.00" (17/12) e e-mail da TI da Rede Busca de 14/12, ambos
enviados pelo usuário fora do repositório. Fonte de verdade do protocolo: a documentação oficial do WS
v1.00 (já com POST) — **ainda não está no repositório** e bloqueia só o cliente HTTP e o parser (seção
"Depende da documentação").

## Motivo

A tela `/gestao/consulta` existe e funciona, mas o resultado é inventado
(`layers/gestao/domain/consulta.ts`, `simulada: true`). A Moradi vai oferecer às imobiliárias as consultas
Rede Acerta (28) e Rede Define (29) da Rede Busca, pagas por cada imobiliária com o **próprio login** — a
Moradi não tem conta central.

Sucesso: o primeiro cliente consulta de verdade, **sem pagar duas vezes pelo mesmo documento por
descuido**, e o registro de uso do mês bate com o extrato da Rede Busca.

## O que a Rede Busca confirmou (14/12)

| Tema | Resposta | Consequência aqui |
|---|---|---|
| Cobrança | Só a consulta com código de erro **0** é cobrada | `faturavel` sai do código de retorno, não de "deu certo na tela" |
| Repetição | Cada código 0 é cobrado, mesmo documento; não há como recuperar consulta antiga | Guardar o resultado e oferecer reaproveitar antes de pagar de novo |
| POST | Disponível e documentado; GET continua | Só POST. Credencial nunca na URL (e a senha com `_` deixa de quebrar) |
| Limites | Sem limite de consultas e sem restrição de IP | Nada a liberar; o controle de abuso é nosso (botão travado + confirmação) |
| Ambiente de testes | Não existe ainda | Todo código 0 em teste real é pago |
| Origem dos dados | Não informada (comercial) | Não exibir "SPC"/"Serasa" como fonte até o comercial responder |
| Tempo máximo | Sem resposta | Timeout nosso: 30 s |

## Escopo

1. Credencial da Rede Busca por imobiliária, cifrada, em Configurações do gestão.
2. Motor real no lugar do simulado, mesma tela, com seleção do produto (28 ou 29).
3. Reaproveitamento: antes de uma consulta paga, se a imobiliária já consultou aquele documento naquele
   produto nos últimos 6 meses, a tela oferece **usar a consulta já feita** ou **fazer uma nova avaliação
   (paga)**.
4. Toda chamada registrada (inclusive erro e timeout) com `faturavel`, para conferir a fatura.
5. Retenção de **6 meses** do conteúdo de crédito, com expurgo automático.
6. Política de privacidade e runbook de LGPD atualizados no mesmo PR.

## Fora do escopo, por decisão

- **Conta central da Moradi / revenda.** Cada imobiliária paga a sua; não há repasse de custo aqui.
- **Exibir a fonte (SPC/Serasa).** Até o comercial da Rede Busca responder.
- **Nova tentativa automática.** Nunca, nem em timeout: a Rede Busca pode ter concluído e cobrado.
- **Outros produtos da Rede Busca** além de 28 e 29.
- **Ambiente de homologação próprio** (mock servidor HTTP). Os testes usam o parser e o cliente com
  `fetch` falso, em Node puro, como o resto da suíte.
- **Consulta pelo `/admin`.** A consulta vive só no gestão, onde já está a permissão `consulta`.

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Chamada só no servidor (rota Nitro em `server/api/gestao/`) | Edge Function do Supabase | O gestão inteiro já roda em Nitro com `requireGestaoMember`, auditoria e `serviceSupabase()`; uma Edge Function duplicaria autenticação e escopo por tenant |
| Senha cifrada com `server/utils/cofre.ts` (AES-256-GCM), chave-mestra **própria** `NUXT_CONSULTA_ENCRYPTION_KEY` | Supabase Vault | O repositório já cifra a chave do Asaas assim (precedente testado e documentado); o Vault traria um segundo mecanismo e acesso por função SQL. Chave separada da de pagamentos: vazar uma não abre a outra |
| `cofre.ts` passa a receber qual chave usar (`'pagamentos' \| 'consulta'`) | Copiar o arquivo | Um algoritmo, dois segredos; a mensagem de 503 deixa de falar só em "cobrança" |
| Documento continua **só mascarado** em coluna legível; busca de repetição por `documento_hmac` (HMAC-SHA256 do documento só com dígitos, chave derivada da `NUXT_CONSULTA_ENCRYPTION_KEY`) | Guardar o CPF inteiro, cifrado ou não | Revê a 0063 com o mínimo: o HMAC acha "mesmo documento" sem permitir ler o número de volta sem a chave. O check da 0063 que recusa documento sem máscara continua valendo |
| XML bruto guardado **cifrado** (`xml_cifrado`) | XML em texto puro; não guardar o XML | O handoff quer o bruto para análise e conferência; ele traz nome, CPF e crédito inteiros, então não fica legível no banco |
| Retenção de 6 meses: o expurgo apaga `xml_cifrado`, `documento_hmac`, `score` e `restricoes` e **mantém a linha** (máscara, produto, quem, quando, finalidade, código, `faturavel`) | Apagar a linha inteira | A linha sem conteúdo de crédito é o registro de "quem consultou, quando e para quê" (accountability, LGPD art. 37) e a conferência da fatura. Sem HMAC, a consulta expurgada não é mais oferecida para reaproveitar |
| Prazo em constante `CONSULTA_RETENCAO_MESES = 6` em `shared/models/`, lida pela política e pelo expurgo | Número escrito na política | Mesmo padrão de `LEAD_RETENCAO_MESES`: o número que o titular lê é o que o código aplica |
| Expurgo no cron existente (`server/api/cron/`, `CRON_SECRET`), mesmo padrão do expurgo de leads | `pg_cron` numa migration | Fica no código, testável com `fakeSupabase`, e reaproveita o agendamento e o log que já existem |
| **Uma linha por chamada** em `gestao_consultas` (com `status`, `codigo_retorno`, `faturavel`) | Tabela separada de chamadas | Uma fonte só para a tela, o histórico e a conferência da fatura; duas tabelas podem discordar |
| `faturavel` é `sim` (código 0), `nao` (qualquer outro código) ou `indefinido` (timeout/rede) | Booleano | Timeout pode ter sido cobrado; precisa aparecer na conferência como "verificar", não como "não" |
| Reaproveitar não chama a Rede Busca e **não cria linha nova**: registra evento de auditoria "consulta C-NNNN reutilizada (finalidade)" | Criar linha de consulta com `faturavel = nao` | Não houve chamada; a fatura não deve ver uma linha a mais. A finalidade nova fica registrada no evento |
| Confirmação de nova consulta paga é **do servidor**: o POST sem `confirmarNova: true` responde 409 com a consulta existente | Só a tela perguntar | Dois cliques, duas abas ou um script não pagam duas vezes; a tela só exibe o 409 |
| Trava de concorrência: o servidor recusa (409) uma segunda chamada do mesmo tenant+documento+produto enquanto houver uma `em-andamento` de menos de 60 s | Só travar o botão | O botão travado não cobre duas abas |
| Timeout de 30 s com `AbortController`; estouro grava `status = nao-concluida`, `faturavel = indefinido` | Esperar indefinidamente | A Rede Busca não informou o tempo máximo; 30 s é o do handoff |
| Credencial: quem tem `admin` no gestão cadastra; a senha nunca volta na API (só "configurada em dd/mm por X" e o login) | Mostrar a senha mascarada | Não existe razão de o navegador receber nem parte da senha |
| Ao salvar a credencial, **não** se faz consulta de teste | Validar com uma consulta | Não há chamada gratuita garantida: um documento válido com código 0 é cobrado. A credencial é validada na primeira consulta real (código de credencial inválida → mensagem "revise as credenciais em Configurações") |

## Como fica para quem usa

**Configurações → Consulta cadastral (Rede Busca)** (só `admin`):

```
Login Rede Busca   [ imob123        ]
Senha              [ ••••••••       ]   (em branco = manter a atual)
Configurada em 17/12/2026 por Ana.                  [Salvar] [Remover]
```

**/gestao/consulta**:

```
Produto     (•) Rede Acerta   ( ) Rede Define
Documento   [ 123.456.789-09 ]
Finalidade  [ Locação ▾ ]      Contrato (opcional) [ L-2026-0012 ▾ ]
                                           [Consultar]   ← trava até a resposta
```

Se houver consulta do mesmo documento e produto nos últimos 6 meses:

```
Este documento já foi consultado em 02/12/2026 por Ana (Rede Acerta).
Uma nova consulta é cobrada pela Rede Busca.
        [Usar a consulta de 02/12]   [Fazer nova avaliação (paga)]
```

Sem credencial configurada: a tela mostra "Configure o login da Rede Busca em Configurações" e o botão fica
desabilitado. O aviso "consulta simulada" sai da tela quando o motor real está ativo.

Retornos:

| Retorno | `status` | `faturavel` | Mensagem |
|---|---|---|---|
| 0 | `concluida` | `sim` | Resultado na tela, salvo |
| 811, 855, 899 | `sem-dados` | `nao` | "Documento não disponível na base" |
| Credencial inválida (código da documentação) | `credencial-invalida` | `nao` | "Revise o login da Rede Busca em Configurações" |
| Outro ≠ 0 | `erro` | `nao` | Mensagem da Rede Busca |
| Timeout / rede | `nao-concluida` | `indefinido` | "Consulta não concluída. Ela pode ter sido cobrada; não repita sem conferir." |

O histórico mostra todas as linhas, com o produto e o status. Linha expurgada aparece como
"resultado apagado após 6 meses (LGPD)". A lista do histórico leva só a situação (com ou sem
restrições): score e restrições não saem dela, porque a listagem não registra quem a abriu.
O resultado inteiro só sai na consulta e no "usar a já feita", que gravam evento.

## Dados (migration 0076)

Comentário de topo explica a revisão da decisão da 0063 e por quê.

`gestao_consultas`, colunas novas (todas `if not exists`):

- `provedor text not null default 'simulado' check (in ('simulado','rede-busca'))` — `simulada` vira
  derivada; mantida por compatibilidade das linhas antigas.
- `produto smallint check (produto in (28, 29))` — nulo nas simuladas.
- `status text not null default 'concluida' check (in ('em-andamento','concluida','sem-dados','credencial-invalida','erro','nao-concluida'))`
- `codigo_retorno integer`, `mensagem_retorno text`
- `faturavel text check (in ('sim','nao','indefinido'))`
- `documento_hmac text` (nulo após expurgo) + índice `(tenant_id, produto, documento_hmac) where documento_hmac is not null`
- `xml_cifrado text` (nulo após expurgo)
- `expurgada_em timestamptz`
- `situacao` e `score` passam a aceitar nulo (só `concluida` os preenche); um check amarra isso.

`gestao_rede_busca_conta` (nova): `tenant_id uuid primary key`, `login text not null`,
`senha_cifrada text not null`, `atualizado_por uuid not null`, `atualizado_em timestamptz not null default now()`.
RLS ligada sem policy + `revoke all ... from anon, authenticated`, como a 0063: só a service role.

Guardrail de colunas internas: nenhuma das tabelas é lida por rota pública; o mapper do gestão **não**
seleciona `xml_cifrado` nem `documento_hmac` na listagem (lista explícita em `COLUNAS_CONSULTA`).

## Código

- `layers/gestao/domain/consulta.ts`: tipos ganham `produto`, `status`, `faturavel`, `provedor`; `Restricao.fonte`
  vira opcional e a tela não a exibe. `simularConsulta` continua para tenants sem credencial em ambiente de
  demonstração (o mock do gestão e o seed local seguem funcionando).
- `server/services/consulta/rede-busca.ts`: cliente (POST, timeout 30 s, nunca loga corpo nem URL com
  parâmetros) e parser XML → modelo, com tabela de códigos. Recebe `fetch` por parâmetro para testar.
- `server/utils/gestao-leituras.ts`: `consultar` ganha o fluxo checar-repetição → reservar linha
  `em-andamento` → chamar → atualizar linha → auditoria. Nova `reutilizarConsulta`.
- `server/api/gestao/consulta-conta.{get,put,delete}.ts` e `consultas/[id]/reutilizar.post.ts`.
- `server/plugins/segredos-no-arranque.ts`: inclui `CONSULTA_ENCRYPTION_KEY`.
- Cron de expurgo dos 6 meses.

## Logs e segredos

- Nunca logar corpo da requisição, URL com query, XML, documento inteiro nem senha. Log de erro leva
  tenant, id da consulta, produto e código.
- Antes de produção: conferir o log da Vercel de uma chamada real (critério de aceite).

## Privacidade (LGPD)

- **Runbook** `docs/runbooks/lgpd-site-publico.md`: seção nova "Painel de gestão: consulta cadastral",
  no formato da de documentos das partes — dado, onde fica, prazo (6 meses), quem acessa, operador
  (Rede Busca), base legal provável (art. 7º, X, proteção do crédito; e V, procedimento preliminar a
  contrato) e pendência da origem dos dados.
- **Política** `app/pages/privacidade.vue`: a pessoa consultada pode ser cliente da Área do Cliente
  (locatário). "Com quem compartilhamos" passa a citar a Rede Busca como fornecedora da consulta de
  crédito feita pela imobiliária, e "Por quanto tempo guardamos" lê `CONSULTA_RETENCAO_MESES`.
- `test/server/privacidade-guardrail.test.ts`: o host da Rede Busca entra na lista **junto** com a
  política.

## Testes (Node puro, sem custo)

- Parser: XML código 0 → resultado; 811/855/899 → `sem-dados`; credencial inválida; outro código.
- Cliente: timeout de 30 s com `fetch` que não responde → `nao-concluida`, **uma** chamada só; corpo e
  URL não aparecem em log (espiar `logError`); senha com `_` vai no corpo do POST.
- Fluxo com `fakeSupabase`: repetição em 6 meses → 409 com a existente; `confirmarNova` → chama;
  reaproveitar não chama e não cria linha; tenant A não acha a consulta do tenant B pelo mesmo HMAC.
- Expurgo: linha de 6 meses + 1 dia perde xml/hmac/score/restrições e mantém o resto.
- Cofre: chave de consulta ≠ chave de pagamentos (cifrado com uma não abre com a outra).

Testes reais (custam só com código 0), combinados com o primeiro cliente: credencial inválida; uma
consulta 28 e uma 29; conferência do mês com o extrato.

## Depende da documentação oficial

Sem o PDF do WS v1.00 não dá para escrever: URL e formato do POST (campos, encoding), esquema do XML de
28 e 29, lista completa de códigos e o código de credencial inválida. Até lá, o cliente e o parser
ficam como interface + testes com XML de exemplo marcados como provisórios.

## Pendências (não bloqueiam o desenvolvimento, bloqueiam liberar ao cliente)

| Pendência | Dono |
|---|---|
| PDF da documentação do WS v1.00 | Matheus |
| Tempo máximo de resposta (o timeout de 30 s exige função da Vercel com duração máxima acima disso — conferir o plano/config) | Matheus |
| Origem dos dados (SCPC, Serasa ou ambos) | Matheus → comercial Rede Busca |
| Ambiente de testes | Rede Busca |
| `NUXT_CONSULTA_ENCRYPTION_KEY` (32+ caracteres) na Vercel + redeploy | Matheus |

## Calls do design (não discutidos, revisáveis)

- Só se oferece reaproveitar consulta com `status = concluida` (a mais recente). `sem-dados` é grátis: repetir não custa.
- Linha `em-andamento` com mais de 60 s (função morta no meio) passa a ser lida como `nao-concluida` /
  `indefinido`, e o cron grava isso.
- Sem credencial, em produção, a tela pede a configuração e não simula mais; o simulado fica no dev e no
  mock do gestão.
- A política de privacidade **muda** (diferente dos documentos das partes, que não a mudaram): a Rede Busca
  é serviço externo novo recebendo dado de pessoa que pode ser cliente da Área do Cliente.
- Chave do HMAC derivada da `NUXT_CONSULTA_ENCRYPTION_KEY` por HKDF com rótulo próprio, para cifra e HMAC
  não usarem os mesmos bytes.

## Deixado para quem implementar

- Nome exato das rotas e dos componentes.
- Mensagens finais de erro após ver a lista de códigos.
- Formato de exibição dos campos de Rede Acerta vs. Rede Define (depende do XML).
