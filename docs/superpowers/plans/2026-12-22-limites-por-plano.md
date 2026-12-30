# Trava de limites por plano: plano de implementação

**Objetivo:** aplicar no servidor os limites que a landing publica, sem bloquear quem não tem plano registrado.
**Arquitetura:** trigger no Postgres conta e recusa na mesma transação (`LP001`); o servidor traduz para 422 e serve o aviso de 80%.
**Spec:** `docs/superpowers/specs/2026-12-22-limites-por-plano-design.md`
**Execução:** nativa, nesta sessão, autorizada pelo dono junto com a spec.

## Restrições

- `tenant_id` sai da sessão ou da linha gravada, nunca do corpo.
- A migration não é aplicada por quem implementa; não registra plano nem liga flag.
- Sem a flag `limites` ou sem linha em `tenant_planos`, nada bloqueia nem avisa.
- Erro de limite é 422 com `data.motivo = 'limite_plano'` (409 dispara nova tentativa de código).

## Tarefas

- [x] **1. Fonte única.** `shared/models/planos.ts`: `LIMITES`, `ADICIONAIS`, `UsoRecurso`, `emAviso(u)`, `textoAviso(u)`, `mensagemLimite(u)`. `moradi-roteiro.ts` reexporta. Teste: 80%, limite, acima, zero, sem limite.
- [x] **2. Migration 0084 e rollback.** `tenant_planos`, `limites_do_plano`, `pessoas_do_tenant`, `uso_do_plano`, `entrar_na_trava`, `recusar_se_cheio` e triggers em `properties`, `tenant_members`, `gestao_members`, `contracts`, `gestao_locacoes`. Teste: números iguais aos do TypeScript, RLS e revoke, trigger em cada tabela, lista de flags preservada.
- [x] **3. Servidor.** `plano.repository.ts` (`lerUsoDoPlano`), `limites-plano.ts` (`recusarPorLimite`, `usoDoPlano`, `recursoEsgotado`, `erroDeLimite`); tradução nos repositories; conferência prévia no convite do `/admin` e no assistente de locação.
- [x] **4. Telas.** `GET /api/admin/plano`, `GET /api/gestao/plano` e aviso em imóveis, usuários e contratos dos dois painéis.
- [x] **5. Validação.** Revisão de tenant, `pnpm typecheck`, `pnpm test`, roteiro SQL de simultaneidade.

## Pontos de atenção na revisão

- Imobiliária já acima do limite edita imóvel ativo sem ser recusada.
- Pessoa que já usa o outro painel não gasta segundo usuário.
- Locação do gestão para imóvel que já tem contrato no `/admin` não soma duas vezes.
- Convite recusado não deixa conta criada no Auth.
- Flags de outras branches no mesmo banco não somem da constraint.
