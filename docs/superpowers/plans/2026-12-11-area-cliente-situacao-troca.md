# Situação de cada contrato na troca de contrato — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** cada linha da folha «Trocar contrato» mostra a pendência mais urgente daquele contrato, as linhas
pendentes sobem, e o botão do topo ganha um ponto quando outro contrato tem pendência.

**Architecture:** uma função pura no domínio (`pendenciaDoContrato`) decide a pendência a partir da
`Locacao`, do papel, de `hoje` e de um booleano de vistoria. O mapper do resumo a chama; `minhasLocacoes`
fornece o booleano com uma consulta de vistorias só para os vínculos de inquilino. Na tela, funções puras
em `shared/utils/portal-navegacao.ts` ordenam as opções e decidem o ponto; o componente só desenha.

**Tech Stack:** Nuxt 4, Vue 3 SFC, TypeScript, Supabase (service_role no servidor), Vitest em Node puro.

**Spec:** `docs/superpowers/specs/2026-12-11-area-cliente-situacao-troca-design.md`

## Global Constraints

- Sem migration, sem flag nova (entra com a flag `portal`), sem mudança na política de privacidade.
- Rótulos exatos: «Vistoria para conferir», «Comprovante recusado», «Aluguel em atraso».
- Códigos exatos: `PendenciaContrato = 'vistoria' | 'comprovante-recusado' | 'atraso'`.
- Ordem do inquilino: vistoria > comprovante recusado > atraso. Proprietário e fiador: só atraso.
- Texto escondido do botão com ponto: «, trocar contrato, outro contrato tem pendência» (sem ponto: «, trocar contrato», como hoje).
- Rótulo da pendência em `--danger`, numa linha própria, abaixo da linha do papel.
- Toda query pela service_role leva `tenant_id` no `where` (CLAUDE.md, invariante 2).
- A demo não grava nada e não toca no banco: dados só em `layers/gestao/mocks/portal-demo.ts`.
- Comentários em português, no estilo do repositório (o porquê e a alternativa descartada).
- Validação: `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json` (o `pnpm typecheck` quebra neste ambiente). Nada de e2e. Nada de commit: cada tarefa aprovada só faz `git add` dos seus arquivos.

## Review Focus

1. Parcial vencida: o domínio a mantém como `parcial`, não `atrasada`; ela precisa contar como atraso para os três papéis (teste na Tarefa 1).
2. Inquilino com comprovante em conferência numa cobrança vencida: sem marca para ele, «Aluguel em atraso» para proprietário e fiador da mesma locação (teste na Tarefa 1).
3. Cliente só com vínculos de proprietário/fiador: nenhuma consulta de vistoria e nenhuma leitura da flag (teste na Tarefa 3).
4. Consulta de vistoria falhando: a lista volta inteira, só sem a marca de vistoria (teste na Tarefa 3).
5. Contrato aberto é o único pendente: ponto apagado; outro pendente: ponto aceso (teste na Tarefa 4).

---

### Task 1: a regra de pendência

**Files:**
- Modify: `shared/models/portal-gestao.ts` (tipo e rótulos, ao lado de `ROTULO_PAPEL`)
- Create: `layers/gestao/domain/portal-pendencia.ts`
- Test: `test/server/portal-pendencia.test.ts`

**Interfaces:**
- Produces:
  - `export type PendenciaContrato = 'vistoria' | 'comprovante-recusado' | 'atraso'` em `shared/models/portal-gestao.ts`
  - `export const ROTULO_PENDENCIA: Record<PendenciaContrato, string>` no mesmo arquivo
  - `export function pendenciaDoContrato(l: Locacao, papel: PapelPortal, hoje: string, temVistoriaParaConferir: boolean): PendenciaContrato | null`

- [ ] **Step 1: Escrever os testes** em `test/server/portal-pendencia.test.ts`, montando `Locacao` com cobranças fictícias (siga os helpers de `test/server/portal-locacao-recorte.test.ts` ou do seed). `HOJE = '2026-12-11'`. Casos, cada um um `test`:
  - `ROTULO_PENDENCIA` tem exatamente os três rótulos da seção Global Constraints.
  - sem cobrança e sem vistoria → `null` nos três papéis.
  - boleto em aberto com vencimento `2026-12-20` → `null` nos três papéis.
  - cobrança vencida (`2026-12-05`) não paga → `'atraso'` nos três papéis.
  - parcial vencida (pagamento parcial, vencimento `2026-12-05`) → `'atraso'` nos três papéis.
  - cobrança paga → `null`.
  - vencida com comprovante `pendente` → `null` para o inquilino, `'atraso'` para proprietário e fiador.
  - comprovante mais recente `recusado` numa cobrança no prazo → `'comprovante-recusado'` para o inquilino, `null` para proprietário e fiador.
  - recusado seguido de um `pendente` mais novo na mesma cobrança, no prazo → `null` para o inquilino (vale o último).
  - recusado + vencida → `'comprovante-recusado'` para o inquilino.
  - `temVistoriaParaConferir = true` com recusado e vencida → `'vistoria'` para o inquilino; `'atraso'` para proprietário e fiador (o booleano é ignorado fora do inquilino).
  - locação `Encerrada` com cobrança vencida → `'atraso'` nos três papéis.
  - locação `Encerrada` com recusado numa cobrança vencida → `'atraso'` para o inquilino (recusado não conta em encerrada).
  - locação `Encerrada` com `temVistoriaParaConferir = true` → `'vistoria'` para o inquilino.
  - repasse não feito numa cobrança paga → `null` para o proprietário.

- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run test/server/portal-pendencia.test.ts` → FAIL (módulo inexistente).

- [ ] **Step 3: Implementar** o tipo, os rótulos e `pendenciaDoContrato`. «Vencida e não paga» é `devidoDaCobranca(c, hoje).vencida && situacao !== 'paga'` (a mesma expressão de `paraProprietario`/`paraFiador` em `server/mappers/portal-locacao.mapper.ts`); «em conferência» é `situacaoParaCliente(c, hoje) === 'em-conferencia'`; «recusado» é o último de `c.comprovantesCliente` com `estado === 'recusado'`; «encerrada» é `locacaoFinal(l.status)`. Comentário no topo citando a spec B2 e o anti-objetivo (boleto no prazo não conta).

- [ ] **Step 4: Rodar e ver passar.** Mesmo comando → PASS. Depois `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json` → exit 0.

- [ ] **Step 5: Stage.** `git add shared/models/portal-gestao.ts layers/gestao/domain/portal-pendencia.ts test/server/portal-pendencia.test.ts`

### Task 2: a pendência no resumo, na lista e na demo (sem vistoria real ainda)

**Files:**
- Modify: `shared/models/portal-gestao.ts` (`ResumoLocacaoPortal`)
- Modify: `server/mappers/portal-locacao.mapper.ts` (`resumoParaPortal`)
- Modify: `server/utils/portal-gestao.ts` (`minhasLocacoes`)
- Modify: `layers/gestao/mocks/portal-demo.ts` (`listaDemo`)
- Test: `test/server/portal-gestao.test.ts`, `test/server/portal-locacao-recorte.test.ts`, `test/app/portal-demo.test.ts`, fixtures em `test/shared/portal-selecao.test.ts` e `test/shared/portal-navegacao.test.ts`

**Interfaces:**
- Consumes: `pendenciaDoContrato`, `PendenciaContrato` (Tarefa 1).
- Produces:
  - `ResumoLocacaoPortal.pendencia: PendenciaContrato | null` (com o JSDoc da spec, seção 2)
  - `resumoParaPortal(l: Locacao, papel: PapelPortal, ctx: { hoje: string; temVistoriaParaConferir: boolean }): ResumoLocacaoPortal`
  - `listaDemo(hoje = hojeISO(), agora = new Date()): ResumoLocacaoPortal[]`

- [ ] **Step 1: Testes.**
  - `portal-gestao.test.ts`: a expectativa existente de `minhasLocacoes` (linha ~203) passa a ter `pendencia: null`; caso novo: vínculo de fiador numa locação com cobrança vencida → `pendencia: 'atraso'`.
  - `portal-locacao-recorte.test.ts`: caso novo, «o resumo leva só o código da pendência»: para proprietário e fiador de uma locação com atraso e comprovante, o JSON de `resumoParaPortal` tem exatamente as chaves `id, papel, imovel, encerrada, disponivelAte, pendencia`, e não contém o valor da cobrança nem o nome do comprovante.
  - `portal-demo.test.ts`: caso novo, com `HOJE = '2026-12-02'` e `agora` no mesmo dia: `listaDemo` dá `'vistoria'` para `L-2026-0001:inquilino`, `'atraso'` para `L-2026-0001:proprietario` e `L-2026-0001:fiador` (o seed tem aluguel vencido há 3 dias) e `null` para `L-2026-0002:proprietario`.
  - Fixtures que montam `ResumoLocacaoPortal` ganham `pendencia: null`.

- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run test/server/portal-gestao.test.ts test/server/portal-locacao-recorte.test.ts test/app/portal-demo.test.ts` → FAIL.

- [ ] **Step 3: Implementar.**
  - `resumoParaPortal` chama `pendenciaDoContrato(l, papel, ctx.hoje, ctx.temVistoriaParaConferir)`.
  - `minhasLocacoes` calcula `hoje = hojeISO(agoraBrasil())` uma vez e passa `temVistoriaParaConferir: false` por enquanto (a Tarefa 3 liga). Comentário dizendo que a pendência é calculada no papel do vínculo da linha.
  - `listaDemo` deriva o booleano de `vistoriasDemo(v.locacaoId, 'inquilino', agora)?.some((x) => x.estado === 'publicada')` só para o vínculo de inquilino. **Ruling do plano:** a spec previa uma locação fictícia nova com atraso, mas o seed já deixa a ativa com aluguel vencido há 3 dias, que mostra a marca de atraso para proprietário e fiador; não se cria locação nova. O comentário do arquivo diz que na demo a marca não some depois de agir, porque nada é gravado.

- [ ] **Step 4: Rodar e ver passar.** Mesmo comando → PASS; `pnpm test` → tudo verde; vue-tsc → exit 0.

- [ ] **Step 5: Stage** dos arquivos da lista acima.

### Task 3: a marca de vistoria no servidor

**Files:**
- Modify: `server/repositories/gestao-vistoria.repository.ts` (`FiltroVistorias`, `listarVistorias`)
- Modify: `server/utils/portal-gestao.ts` (`minhasLocacoes`)
- Test: `test/server/gestao-vistoria-repository.test.ts`, `test/server/portal-gestao.test.ts`

**Interfaces:**
- Consumes: `resumoParaPortal` com `ctx.temVistoriaParaConferir` (Tarefa 2); `vistoriasAtiva(tenantId)` de `server/utils/entitlement.ts`; `estadoEfetivo` de `layers/gestao/domain/vistoria-estados.ts`.
- Produces: `FiltroVistorias.locacaoIds?: string[]`.

- [ ] **Step 1: Testes.**
  - Repository (`fakeSupabase`): com `locacaoIds: ['a','b']` a query tem `eq('tenant_id', T)` e `in('locacao_id', ['a','b'])`; com `locacaoIds: []` devolve `[]` sem chamar o banco.
  - `minhasLocacoes`, mockando `vistoriasAtiva` como em `test/server/portal-vistorias.test.ts`:
    - só vínculos de proprietário/fiador → nenhuma consulta a `gestao_vistorias` e `vistoriasAtiva` não chamada;
    - inquilino com a flag desligada → nenhuma consulta a `gestao_vistorias`;
    - inquilino com vistoria `publicada`, `publicadaEm` preenchido e prazo futuro → `pendencia: 'vistoria'`;
    - vistoria `publicada` com prazo vencido (`estadoEfetivo` vira `aprovada_por_decurso`) → sem marca de vistoria;
    - vistoria de outra locação do mesmo tenant não marca esta;
    - a consulta de vistorias falha → a lista volta com as mesmas linhas, sem `'vistoria'`, e `logError` é chamado com `'portal.locacoes.vistoria_falhou'`.

- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run test/server/gestao-vistoria-repository.test.ts test/server/portal-gestao.test.ts` → FAIL.

- [ ] **Step 3: Implementar.**
  - `listarVistorias`: `locacaoIds` vazio devolve `[]` antes da query (mesmo raciocínio do `vistoriadorId` vazio, comentado ali); não vazio aplica `.in('locacao_id', ids)`.
  - `minhasLocacoes`: depois de filtrar os vínculos válidos, se houver vínculo `inquilino`, chama `vistoriasAtiva(ctx.tenant.id)`; se ligada, uma chamada a `listarVistorias(ctx.db, ctx.tenant.id, { estado: 'publicada', locacaoIds })` com os ids das locações de inquilino; monta o conjunto de locações com vistoria `publicadaEm` preenchido e `estadoEfetivo(v, agora) === 'publicada'`. Erro nessa etapa vira `logError('portal.locacoes.vistoria_falhou', { tenantId, motivo: errMessage(e) })` e conjunto vazio. Comentário com o porquê (sem a lista não há troca de contrato).

- [ ] **Step 4: Rodar e ver passar.** Mesmo comando → PASS; `pnpm test` → verde (inclui `portal-payload-guardrail.test.ts`); vue-tsc → exit 0.

- [ ] **Step 5: Stage** dos arquivos da lista acima.

### Task 4: a folha e o botão

**Files:**
- Modify: `shared/utils/portal-navegacao.ts` (`OpcaoContrato`, `opcoesDeContrato`, função nova do ponto)
- Modify: `app/components/portal/PortalTrocaContrato.vue`
- Test: `test/shared/portal-navegacao.test.ts`

**Interfaces:**
- Consumes: `ResumoLocacaoPortal.pendencia`, `ROTULO_PENDENCIA`.
- Produces:
  - `OpcaoContrato.pendencia: string | null` (o rótulo pronto, ou `null`)
  - `export function outroTemPendencia(lista: readonly ResumoLocacaoPortal[], chaveAtual: string): boolean`

- [ ] **Step 1: Testes** em `portal-navegacao.test.ts`:
  - `opcoesDeContrato` ordena em três grupos: pendentes (em curso ou encerradas), depois em curso, depois encerradas; dentro do grupo mantém a ordem de entrada. Ex.: entrada `[A em curso, B encerrada com atraso, C em curso com vistoria, D encerrada]` → `[B, C, A, D]`.
  - a opção traz `pendencia: 'Aluguel em atraso'` quando o resumo tem `'atraso'`, e `null` sem pendência.
  - `outroTemPendencia`: só a atual pendente → `false`; outra pendente → `true`; nenhuma → `false`; `chaveAtual` vazia com uma pendente → `true`.

- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run test/shared/portal-navegacao.test.ts` → FAIL.

- [ ] **Step 3: Implementar.**
  - `opcoesDeContrato`: chave de ordenação numérica (0 pendente, 1 em curso, 2 encerrada) com `sort` estável; atualizar o JSDoc.
  - `PortalTrocaContrato.vue`: dentro de `.opcao-txt`, um terceiro `<span class="opcao-pendencia">` com o rótulo quando houver, cor `var(--danger)`. No botão, `<span class="troca-ponto" aria-hidden="true">` quando `outroTemPendencia(lista, atual)`, e o `.sr` passa a «, trocar contrato, outro contrato tem pendência». O ponto não pode empurrar o nome do imóvel para fora do botão a 188 px.

- [ ] **Step 4: Rodar e ver passar.** Mesmo comando → PASS; `pnpm test` → verde; vue-tsc → exit 0.

- [ ] **Step 5: Conferir no navegador com a demo** (`?tenant=` da demo, sem gravar nada): a 188 px e a 375 px, com a folha aberta e fechada. Esperado: o inquilino da ativa vê o ponto (proprietário e fiador da ativa têm atraso); as três linhas da ativa aparecem antes da encerrada, cada uma com o rótulo em vermelho; nada transborda. Restaurar o tamanho da janela e parar o servidor no fim.

- [ ] **Step 6: Stage** dos arquivos da lista acima.

### Task 5: a lista fica em dia depois de agir

**Files:**
- Modify: `app/composables/usePortalLocacao.ts` (`recarregarLista`)
- Modify: `app/pages/area-cliente/financeiro.vue` (`aoEnviar`)
- Modify: `app/pages/area-cliente/vistorias/[vistoriaId]/index.vue` (depois de aceitar e de contestar)
- Test: teste de fonte em `test/app/` (crie `test/app/portal-recarregar-lista.test.ts`), no padrão dos outros testes que leem o `.vue` como texto

**Interfaces:**
- Produces: `recarregarLista(): Promise<void>` no retorno de `usePortalLocacao`.

- [ ] **Step 1: Testes** (leitura do fonte):
  - o corpo de `recarregarLista` em `usePortalLocacao.ts` atribui `lista.value` e não menciona `pendente`, `erro`, `falhaLista` nem `carregarDetalhe`;
  - `financeiro.vue` chama `recarregarLista()` em `aoEnviar`;
  - `vistorias/[vistoriaId]/index.vue` chama `recarregarLista` do `usePortalLocacao` (e não só o `recarregarLista` de `usePortalVistorias`) depois de aceitar e de contestar. Renomeie o import local de `usePortalVistorias` se o nome colidir.

- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run test/app/portal-recarregar-lista.test.ts` → FAIL.

- [ ] **Step 3: Implementar.** `recarregarLista` faz só `lista.value = await portalFetch<ResumoLocacaoPortal[]>('/api/portal/locacoes')` dentro de `try`, e engole o erro (a lista antiga fica). JSDoc dizendo por que não é `recarregar()` (pisca a tela e, se falhar, esconde uma lista boa). Nas duas telas a chamada é `void recarregarLista()`, sem esperar.

- [ ] **Step 4: Rodar e ver passar.** Mesmo comando → PASS; `pnpm test` → verde; vue-tsc → exit 0.

- [ ] **Step 5: Stage** dos arquivos da lista acima.
