# Time de agents: do backlog ao PR pronto para aprovar

Status: aprovada em 2026-12-29. Entrega 1 (homologação) feita; ver
`docs/runbooks/homologacao-docker.md`.

## Motivo

O tempo de quem aprova é o gargalo, não a escrita de código. O desenvolvimento
precisa andar sozinho até o ponto em que resta uma decisão de poucos minutos:
entra ou não entra.

**Sucesso do piloto:** PRs aprovados sem abrir o código, nenhum PR na fila sem
verify verde, nada quebrado para cliente no ar.

**Fracasso, mesmo funcionando:** fila de PRs grandes esperando leitura, ou agent
gravando no banco de produção durante um teste.

## Peças

| Papel | O que é | Onde mora |
|---|---|---|
| Orquestrador | Sessão agendada na nuvem: pega o próximo item, escreve a spec curta, monta a fila | Tarefa agendada, criada só depois do verify pronto |
| Construtor | A mesma sessão, uma tarefa por vez, em branch própria | `.claude/skills/rodada-construcao/` |
| Produto | Sessão semanal que traz até 3 propostas | `.claude/skills/rodada-produto/` |
| Pesquisador e crítico | Um busca fatos com fonte; o outro tenta derrubar a proposta | `.claude/agents/` |
| Tech lead | Divide o que foi aprovado em entregas e separa a dúvida que é do dono | `.claude/agents/tech-lead.md` |
| Revisores de código e de experiência | Um procura defeito; o outro usa a tela na homologação | `.claude/agents/` |
| Verificador | Subagent sem ferramenta de edição, com contexto limpo | `.claude/agents/verificador.md` |
| Segurança | `tenant-security-reviewer`, já existente | `.claude/agents/` |
| Verify | Um comando e a skill que o interpreta | `.claude/skills/verify/` |
| CI | Typecheck, testes, E2E no Docker e build em todo PR | `.github/workflows/` |
| Princípios | O `CLAUDE.md`, com uma seção curta sobre o fluxo | raiz |
| Backlog e fila | Quadro privado, fora deste repositório, com só os campos que o fluxo usa | Artefato do Claude |

O repositório é público: preço em negociação, dado de cliente e prioridade
comercial não entram em spec, PR nem commit.

## Homologação em Docker

Banco descartável com as imagens do Supabase (Postgres, Auth, PostgREST e
Storage), versionado no repo e igual na máquina do dono, na nuvem e no CI.
Conferido em 2026-12-29: `supabase/postgres` 17.6 sobe no ambiente de nuvem com
os schemas `auth` e `storage` e os papéis `anon`, `authenticated` e
`service_role`. As outras três imagens baixam, mas ainda não foram ligadas entre si.

- **O esquema vem de um retrato da produção, só estrutura, sem nenhum dado.**
  `supabase/migrations/README.md` explica por que a pasta sozinha não serve:
  ela e o banco divergiram. Migrations ainda não aplicadas rodam por cima do
  retrato, que é exatamente o que acontecerá em produção.
- **O retrato é conferido** contra a produção em policies, grants, índices e
  triggers. Foi o que faltou comparar no teste da 0084.
- **Dados fictícios:** uma imobiliária demo e uma por plano.
- **O E2E recusa rodar fora de `localhost`.** Hoje ele grava em produção; a
  trava fica no código porque instrução em texto um agent pode não seguir.
- **O preview da Vercel não é homologação:** usa o banco de produção. Agent não
  grava por ele; prints e fluxos saem do Docker.
- **A conferência final do dono é em `dev.usemoradi.com.br`** (branch `develop`),
  só na imobiliária demo. O código ali é o novo, o banco é o de produção: o que
  depende de migration só funciona depois dela aplicada, com ok próprio.
  Descartado um segundo projeto Supabase só para o preview: mais um banco para
  manter igual à produção, sem cobrir nada que o Docker e a demo não cubram.

## Fluxo

1. O dono prioriza a lista.
2. O orquestrador pega o próximo item. Dúvida de requisito, preço ou promessa a
   cliente volta para a fila, e ele segue para o item seguinte.
3. O construtor abre PR para a `develop` com testes, evidência, risco e como reverter.
4. O verificador roda o verify e lê o diff. Falhou, volta, no máximo duas vezes.
5. A fila recebe até 5 linhas por PR, com prints do Docker.
6. O dono aprova no quadro, e o agent faz o merge na `develop` **daquele commit**;
   commit novo derruba a aprovação. O dono confere na demo em
   `dev.usemoradi.com.br` e autoriza no chat a ida para a `main` e, depois, a
   tag que publica em produção (`docs/runbooks/release.md`). **Migration, cobrança, login, permissão, flag e dado de cliente pedem
   um ok próprio, no chat, antes até do merge na `develop`.**

Nenhum agent leva para a `main`, aplica migration em produção ou liga flag de
cliente por conta própria. O quadro é gravável pelo agent, então a aprovação nele
vale por regra, não por trava: por isso ela só alcança a `develop`.

## Prova dos revisores

Revisor que aprova tudo parece bom até o dia do problema. Antes de valer, cada um
recebe às cegas um PR com erros plantados e um PR limpo: tem de devolver o
primeiro pelo motivo certo e aprovar o segundo. Repetir quando mudar o que um
revisor procura ou o modelo por trás dele.

O gabarito não fica neste repositório: os revisores leem a pasta inteira.

## Tetos do piloto

- 3 execuções por semana, 1 PR por execução.
- 3 PRs esperando: o time para.
- Cerca de 400 linhas por PR, sem contar testes e arquivos gerados.
- Custo medido na primeira semana; o teto em dinheiro sai dessa medida.

## Ordem de entrega

1. **Feita.** Homologação em Docker e trava do E2E.
2. **Feita.** Verify, verificador e CI; proteção da `main` exigindo o CI (o dono liga).
3. **Feita em 2026-12-29.** Limites por plano: testar a 0084 no Docker pelo runbook, aplicar em produção
   com ok, ligar na demo. O código já está na `main`.
4. Tarefa agendada e primeira fila.

Cada entrega é um PR ou mais, dentro do teto de linhas.

## Abordagens

| Abordagem | Custo |
|---|---|
| **Uma sessão que constrói, mais um verificador isolado** (proposta) | Uma tarefa por vez |
| Três sessões permanentes conversando | Triplica o contexto pago e acelera a parte que não é gargalo |
| Tudo em GitHub Actions | Exige guardar chave no repositório público e dificulta retomar conversa |

## Fora do escopo por decisão

- Frontend e backend separados, triagem diária e rotinas de manutenção: só
  depois de o piloto provar o fluxo.
- PRs 124, 203 e 206, já abertos: a decisão sobre eles é do dono.
- Caixa de entrada unificada: precisa de spec aprovada antes.

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Homologação em Docker | Segundo projeto Supabase | Descartável, sem custo fixo e isolado por execução; duas tarefas não disputam o mesmo banco |
| Retrato da estrutura | Rodar as migrations do zero | A pasta não reproduz o banco real |
| Verificador não edita | Mesmo agent constrói e confere | Quem escreveu tende a confirmar o próprio raciocínio |
| Princípios no `CLAUDE.md` | Documento novo | Duas fontes divergem, e ele já é lido em toda sessão |
| Quatro revisores com papéis separados | Um revisor geral | Tela e isolamento entre clientes pedem um olhar só para isso. Verificador e código se sobrepuseram bastante na prova; depois de um mês, ver se compensa manter os dois |
| Merge na `develop` pelo agent, com aprovação no quadro | O dono faz cada merge no GitHub | Um toque no celular em vez de abrir o PR. A `main` continua travada pelo ok no chat |
| Crítico antes do dono | O dono filtra as propostas | O gasto a evitar é a atenção dele, e a proposta errada mais cara é a que já existe pronta |
| Parar com 3 PRs na fila | Seguir produzindo | PR parado envelhece, conflita e aumenta a leitura |
