# Trava de limites por plano

Data: 2026-12-22 · Status: **aprovada em 2026-12-22** · Depende do PR 209, que cria `LIMITES` e `ADICIONAIS`.

## Motivo

A landing do PR 209 publica limites de imóveis, usuários e contratos por plano, e nada no sistema os
aplica: quem paga R$ 39,90 pode publicar 500 imóveis. Falta a trava, sem bloquear de surpresa o cliente que
já paga nem as imobiliárias que hoje não têm plano registrado.

## Escopo

1. Registro do plano de cada imobiliária, com adicionais e limites combinados.
2. Trava ao publicar ou reativar imóvel, adicionar usuário e criar ou reativar contrato, no `/admin` e no `/gestao`.
3. Mensagem clara no limite e aviso a partir de 80%.
4. Uma fonte de limites para landing, chat e servidor.

| Plano | Imóveis ativos | Usuários | Contratos ativos |
|---|---|---|---|
| Corretor | 30 | 1 | não inclui |
| Essencial | 150 | 3 | 50 |
| Imobiliária | 500 | 8 | 200 |
| Sob medida | combinado | combinado | combinado |

## O que conta

| Recurso | Conta | Não conta |
|---|---|---|
| Imóvel | `properties.status = 'active'` | rascunho, vendido, alugado |
| Usuário | cada pessoa com acesso ao `/admin` ou ao `/gestao`, **uma vez só** mesmo que use os dois; convite pendente também conta | cadastro de corretor (`brokers`) sem login; cliente da Área do Cliente |
| Contrato | locação do gestão `Ativa` e não arquivada, mais contrato `ativo` do `/admin` | processo de **venda**; proposta de locação em andamento; contrato encerrado |

- **Venda não conta**. A landing diz "contratos ativos" ao falar de vendas e
  locações, então o texto admite as duas leituras. Os planos concorrentes citados na spec de planos limitam
  contratos de locação, e na dúvida a trava deve errar a favor do cliente.
- Proposta de locação só passa a contar quando vira `Ativa`, e a trava age nessa passagem. A primeira versão contava
  toda locação não encerrada, mas proposta abandonada não pode ser encerrada nem arquivada, e prendia a vaga
  (mudança aprovada em 2026-12-22). Consequência: no limite, a proposta avança até o contrato e só a última
  conclusão é recusada.
- Contrato do `/admin` cujo imóvel já tem locação `Ativa` no gestão não soma de novo: os dois painéis têm bases
  separadas, e o mesmo aluguel pode estar nas duas.
- Convite pendente conta mesmo vencido, até ser removido. Sem isso, renovar convites vencidos furaria o limite.

## Comportamento

- **Sem plano registrado:** nada muda. Não bloqueia nem avisa.
- **Cliente sem limite combinado:** fica sem linha em `tenant_planos`, ou com `sob_medida` e os três máximos vazios.
  Nunca registrar para ele um plano com número. Quem está nesse caso fica anotado fora do repositório, que é público.
- **Já acima do limite:** nada é despublicado, removido ou encerrado. Editar o que está ativo, despublicar e
  remover continuam livres. Só o próximo item novo é recusado, até o uso ficar abaixo do limite.
- **De 80% até o limite:** aviso nas telas de imóveis, usuários e contratos, sem bloquear.
- **No limite:** o servidor responde 422 com `data.motivo = 'limite_plano'`, e a tela mostra a mensagem.

Textos:

> Você usa 25 de 30 imóveis ativos do plano Corretor.

> Seu plano Corretor permite 30 imóveis ativos, e você já tem 30. Salve como rascunho, despublique outro
> imóvel ou fale com a Moradi para ampliar o plano.

> O plano Corretor não inclui contratos. Fale com a Moradi para mudar de plano.

422 e não 409: `criarImovel` e `criarLocacao` tratam 409 como código repetido e tentam de novo.

## Onde fica o plano

Tabela nova `tenant_planos`, uma linha por imobiliária:

| Coluna | Uso |
|---|---|
| `tenant_id` | chave, FK para `tenants` |
| `plano` | `corretor`, `essencial`, `imobiliaria` ou `sob_medida` |
| `pacotes_imoveis` | pacotes de +50 imóveis; sempre 0 no Corretor |
| `usuarios_extras` | usuários extras; sempre 0 no Corretor |
| `imoveis_max`, `usuarios_max`, `contratos_max` | limite combinado; preenchido, vale no lugar do limite do plano e dos adicionais |

No Sob medida, limite combinado vazio significa sem limite. RLS ligada sem policy e `revoke all` de `anon` e
`authenticated`: a imobiliária não pode mudar o próprio plano. Preço não vai para o banco, como a spec de planos
decidiu. O registro é feito por SQL pela Moradi, como já acontece com `tenant_features`.

## Entrada em produção

A trava e o aviso só valem para quem tem a flag `limites` em `tenant_features`. A migration não registra plano
nem liga a flag para ninguém, então aplicá-la não muda nada para quem já usa o sistema.

Ordem: aplicar a migration, registrar o plano da demo e ligar a flag nela, testar. Para cada cliente
com limite, registrar o plano, conferir o uso com a consulta que acompanha a migration, avisá-lo e só então ligar a flag.

## Abordagens para a trava

| Abordagem | Prós | Contras |
|---|---|---|
| **A. Trigger no banco, com o servidor traduzindo o erro** (recomendada) | Conta e grava na mesma transação; cobre todo caminho de escrita, inclusive o membro que grava direto pela API do Supabase | Os números existem também em SQL; um teste garante que são iguais |
| B. Contar no servidor e depois gravar | Sem SQL novo | Duas publicações simultâneas leem o mesmo total e passam as duas |
| C. Uma função SQL por operação, com o limite por parâmetro | Números só no TypeScript | Reescreve toda gravação de imóvel, membro e contrato; escrita direta escapa |

Na A, o trigger pega um `pg_advisory_xact_lock` por imobiliária, conta e recusa. A segunda publicação espera a
primeira terminar e já enxerga o total novo. Uma imobiliária não espera a outra.

O servidor também confere **antes** em dois fluxos que têm efeito colateral anterior à gravação: o convite do
`/admin` (cria a conta no Auth) e o assistente de locação (cadastra pessoas). O trigger continua com a palavra final.

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Tabela `tenant_planos` | Coluna `plan` em `tenants` | `tenants` é lida pelo site público e editável pelo painel; plano é dado comercial interno |
| Limites em `shared/models/planos.ts`; landing e chat importam de lá | Servidor importar de `app/utils/moradi-roteiro.ts` | O servidor não deve depender de arquivo da landing |
| Função SQL `limites_do_plano` com os números, e teste que a compara com `shared/models/planos.ts` | Copiar os números para a linha de cada cliente | Mudar o limite de um plano exigiria atualizar cliente a cliente. Com o teste, mudar só um dos lados quebra a suíte |
| `tenant_id` do trigger vem da linha gravada, e o do servidor vem da sessão | Aceitar do corpo | Invariante 1 do `CLAUDE.md` |
| Flag `limites` além da linha do plano | A linha do plano já ligar a trava | Permite registrar o plano de um cliente e conferir o uso antes de travar |
| Falha ao ler a flag não bloqueia, e é registrada em log | Bloquear na dúvida | Mesma regra de `entitlement.ts`; erro de leitura não pode parar a imobiliária |

## Fora do escopo, por decisão

- Ligar ou desligar recursos conforme o plano (Área do Cliente, vistoria, IA). Continua em `tenant_features`.
- Tela para a Moradi editar planos, cobrança e troca de plano pelo próprio cliente.
- Permissões de quem pode publicar. A trava não muda papéis.
- Política de privacidade: nenhum dado novo de pessoa é coletado.

## Testes

- Limites: abaixo, em 80%, no limite, acima dele, com adicionais, limite combinado, Sob medida sem limite e Corretor sem contratos.
- Sem plano e sem flag: não bloqueia nem avisa.
- Isolamento: o uso de uma imobiliária não altera o da outra, e `tenantId` no corpo é ignorado.
- Guardrails: números do SQL iguais aos do TypeScript; triggers presentes em cada tabela; RLS e `revoke` na tabela nova.
- Simultaneidade: exige Postgres de verdade, que a suíte não tem. Vai um roteiro SQL para rodar em duas sessões
  num banco que não seja o de produção. Rodado em 2026-12-22 em Docker; resultado no runbook.

## Arquivos

- `supabase/migrations/0084_limites_por_plano.sql` e o rollback. O número pula 0081 a 0083, já usados na branch de classificados.
- `shared/models/planos.ts`; `app/utils/moradi-roteiro.ts` passa a importar dele.
- `server/repositories/plano.repository.ts`, `server/utils/limites-plano.ts`, flag `limites` em `entitlement.ts`.
- `GET /api/admin/plano` e `GET /api/gestao/plano`, para o aviso.
- Tradução do erro nos repositories de imóvel, membros e contratos; aviso nas telas dos dois painéis.
