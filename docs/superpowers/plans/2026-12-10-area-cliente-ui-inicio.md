# Área do Cliente, fatia 2: Início — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refazer a Visão geral (`app/pages/area-cliente/index.vue`) como o «Início» aprovado no canvas: «O que fazer agora» na ordem D2, um papel só (D10), boas-vindas e abertura só com `?bemvindo=1` (D5, D6) e a ação principal na barra do pé.

**Architecture:** A decisão do que mostrar (ordem, título da seção, ação do pé, rótulo da região, contagem do prazo, frases) vai para funções puras em `shared/utils/`, testadas em Node. A página só monta o template a partir delas e usa a casca da fatia 1 (`PortalBarraAcao`, `usePortalCelular`). Nada muda no servidor.

**Tech Stack:** Nuxt 4, Vue 3.5, VueUse, Vitest em Node puro.

**Spec:** `docs/superpowers/specs/2026-12-10-area-cliente-ui-design.md`, seção «2. Início», e o quadro `Inicio` e o passo 5 do `PrimeiroAcesso` no canvas https://claude.ai/artifact/7eHyXkZYePxNva3Rc7wZX7 (textos copiados abaixo; não é preciso abrir o canvas).

## Global Constraints

- Corte do celular: `max-width: 767px`. Nunca `min-width` em `app/pages/area-cliente/**` (`test/shared/portal-mobile.test.ts`).
- No celular o amarelo da marca (`--brand`) só aparece na barra do pé (`PortalBarraAcao`). Cartão, atalho e «Entendi» não usam `--brand` como fundo.
- Nada novo gravado no navegador (sem `localStorage`, `sessionStorage` nem cookie): `?bemvindo=1` vive só na URL. `test/server/privacidade-guardrail.test.ts` tem de continuar passando sem mudar a lista dele.
- Datas do prazo no relógio da imobiliária (`FUSO_GESTAO`, `America/Campo_Grande`), com o texto «(horário de Mato Grosso do Sul)».
- Contagem do prazo sempre arredondada para baixo. Não recalcular o estado da vistoria na tela: ele chega efetivo do servidor.
- Comentários em português, explicando o porquê (ver `CLAUDE.md`). Identificadores em inglês ou português seguindo o arquivo.
- Dados fictícios em testes e commits (ex.: «Apartamento 12 · Edifício Aurora», R$ 1.800,00).
- **Sem commit**: o usuário pede commit e PR quando quiser. Cada tarefa aprovada vai para o índice (`git add`), e a revisão da tarefa seguinte lê só `git diff` (o que ainda não está no índice).
- Validação: `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json` (o `pnpm typecheck` quebra neste ambiente no plugin `vue-router/volar/sfc-route-blocks`). Não rodar e2e.

## Review Focus

1. Prazo da vistoria que vence com a tela aberta: a contagem não pode mostrar «Faltam 0» nem deixar «Conferir a vistoria» ativo; ao passar de `prazoAte` a tela recarrega a lista de vistorias (Task 3).
2. Vistoria publicada com `prazoAte` nulo: o cartão usa o texto jurídico «Publicada. O prazo de 5 dias não está correndo. Você já pode conferir e responder.», sem contagem (Task 1, teste `pendenciasDoInicio` + `frasePrazo`).
3. Locação encerrada com aluguel em aberto: não há «Ver boleto» no pé (só consulta), mas a vistoria de saída no prazo continua sendo «O que fazer agora» (Task 1).
4. Cobrança em aberto sem boleto anexado ou só «em conferência»: título «Resumo», sem ação amarela (Task 1).
5. «Entendi» com o foco: o cartão some, `?bemvindo` sai da URL por `router.replace` e o foco vai ao `h1`, não ao fim da página (Task 4).

---

### Task 1: Lógica pura do Início

**Files:**
- Create: `shared/utils/portal-inicio.ts`
- Modify: `shared/utils/portal-vistoria.ts` (acrescentar `contagemDoPrazo` e `frasePrazo`)
- Modify: `shared/utils/portal-visao.ts` (atalho «Solicitar serviço» na locação encerrada)
- Test: `test/shared/portal-inicio.test.ts` (novo), `test/shared/portal-vistoria.test.ts`, `test/shared/portal-visao.test.ts`

**Interfaces:**
- Consumes: `separarCobrancas` (`portal-financeiro.ts`), `ROTULO_TIPO_VISTORIA` e `rotuloQuando`/`FUSO_GESTAO` (já usados em `portal-vistoria.ts`), `mesPorExtenso` de `app/utils/portal-format.ts` (importar por `~~/app/utils/portal-format`; o arquivo não usa auto-import).
- Produces:
  ```ts
  // shared/utils/portal-vistoria.ts
  export function contagemDoPrazo(prazoAte: string, agora: Date): string | null
  export function frasePrazo(prazoAte: string): string
  // shared/utils/portal-inicio.ts
  export type PendenciaInicio =
    | { tipo: 'vistoria'; vistoria: ResumoVistoriaPortal }
    | { tipo: 'cobranca'; cobranca: CobrancaInquilino }
  export interface AcaoInicio { rotulo: 'Conferir a vistoria' | 'Ver boleto'; rota: string; regiao: string }
  export interface ResumoInicio { titulo: 'O que fazer agora' | 'Resumo'; pendencias: PendenciaInicio[]; acao: AcaoInicio | null }
  export function resumoDoInicio(d: LocacaoPortal, vistorias: readonly ResumoVistoriaPortal[]): ResumoInicio
  export function tituloDaPendencia(p: PendenciaInicio): string
  export interface LinhaBoasVindas { titulo: string; texto: string }
  export function linhasBoasVindas(papel: PapelPortal, temVistorias: boolean): LinhaBoasVindas[]
  export function acaoLegivel(acao: string): string
  ```

Regras (valores exatos):

- `contagemDoPrazo`: `null` se `agora >= prazoAte`. Abaixo de 24 h, horas inteiras arredondadas para baixo: «Faltam 8 horas» (8 h 59 min), «Falta 1 hora»; abaixo de 1 h, «Falta menos de 1 hora». A partir de 24 h, dias inteiros para baixo: «Faltam 5 dias», «Falta 1 dia» (24 h a 47 h 59 min).
- `frasePrazo('2026-12-15T21:00:00Z')` → `até 15/12 às 18:00 (horário de Mato Grosso do Sul)`. Usar o `diaEHora` que o arquivo já tem.
- `resumoDoInicio`:
  - Só o inquilino tem pendências. Proprietário e fiador: `{ titulo: 'Resumo', pendencias: [], acao: null }`.
  - Ordem (D2): primeiro a vistoria com `estado === 'publicada'` (a primeira da lista, se houver mais de uma), depois a cobrança de `separarCobrancas(d.cobrancas).emAberto[0]`, se existir. No máximo dois itens.
  - `acao`: com vistoria, `{ rotulo: 'Conferir a vistoria', rota: '/area-cliente/vistorias/<id>', regiao: 'Vistoria de saída' }` (o `ROTULO_TIPO_VISTORIA` do tipo). Sem vistoria, `'Ver boleto'` só quando a cobrança é `aberta` ou `atrasada`, tem `boleto !== null` e `d.encerrada` é falso. Rota `/area-cliente/financeiro`, região `Aluguel de dezembro de 2026` (`tituloDaPendencia`).
  - `titulo`: «O que fazer agora» quando `acao !== null`, senão «Resumo».
- `tituloDaPendencia`: vistoria → `ROTULO_TIPO_VISTORIA[tipo]`; cobrança → `Aluguel de ${mesPorExtenso(competencia)}`.
- `linhasBoasVindas` (textos do canvas para o inquilino; os de proprietário e fiador são decisão deste plano):
  - inquilino: «Boletos e pagamento» / «Baixe o boleto e envie o comprovante.»; «Documentos» / «Contrato e arquivos que a imobiliária liberou.»; e, só com `temVistorias`, «Vistorias» / «Leia o laudo e responda dentro do prazo.»
  - proprietário: «Repasses» / «Quanto foi repassado em cada mês.»; «Documentos» / mesmo texto; «Vistorias» / «Os laudos do imóvel e a resposta do inquilino.» só com `temVistorias`.
  - fiador: «Situação da locação» / «Se o aluguel está em dia.»; «Documentos» / mesmo texto. Nunca «Vistorias».
- `acaoLegivel`: troca cada `AAAA-MM` isolado por `mesPorExtenso` («Anexou o boleto de 2026-12» → «Anexou o boleto de dezembro de 2026»). Sem `AAAA-MM`, devolve igual.
- `acessosRapidos`: com `d.papel === 'inquilino' && d.encerrada`, o atalho `solicitacoes` vira `{ titulo: 'Falar com a imobiliária', linha: 'WhatsApp e e-mail', icone: 'mail' }` (imóvel devolvido não tem reparo).

- [ ] **Step 1: Escrever os testes que falham**

Em `test/shared/portal-inicio.test.ts`, com fábricas locais de `LocacaoInquilino` e `ResumoVistoriaPortal` (dados fictícios):
- `vistoria publicada vem antes do aluguel em atraso` → `pendencias.map(p => p.tipo)` é `['vistoria', 'cobranca']`, `acao.rotulo === 'Conferir a vistoria'`, `acao.regiao === 'Vistoria de saída'`, `titulo === 'O que fazer agora'`.
- `atraso com boleto: Ver boleto no pé` → `acao` igual a `{ rotulo: 'Ver boleto', rota: '/area-cliente/financeiro', regiao: 'Aluguel de dezembro de 2026' }`.
- `em aberto sem boleto vira Resumo` → `titulo === 'Resumo'`, `acao === null`, `pendencias.length === 1`.
- `em conferência não tem ação` → `acao === null`.
- `encerrada: sem Ver boleto, mas a vistoria no prazo segue` → com cobrança atrasada e boleto, sem vistoria: `acao === null`; com vistoria publicada: `acao.rotulo === 'Conferir a vistoria'`.
- `vistoria aceita ou por decurso não é pendência`.
- `proprietário e fiador: Resumo sem pendências`.
- `boas-vindas do fiador nunca tem Vistorias` e `inquilino sem vistorias tem 2 linhas, com vistorias 3`.
- `acaoLegivel troca a competência pelo mês por extenso` e `acaoLegivel sem competência devolve igual`.

Em `test/shared/portal-vistoria.test.ts`:
- `contagemDoPrazo` com `prazoAte = '2026-12-15T21:00:00Z'`: às `2026-12-10T21:00:00Z` → «Faltam 5 dias»; às `2026-12-15T12:01:00Z` (8 h 59 min antes) → «Faltam 8 horas»; às `2026-12-14T20:59:00Z` → «Falta 1 dia»; às `2026-12-15T20:30:00Z` → «Falta menos de 1 hora»; às `2026-12-15T21:00:00Z` → `null`.
- `frasePrazo('2026-12-15T21:00:00Z')` → `'até 15/12 às 18:00 (horário de Mato Grosso do Sul)'`.

Em `test/shared/portal-visao.test.ts`:
- `inquilino de locação encerrada: atalho fala com a imobiliária` → o item `solicitacoes` tem `titulo 'Falar com a imobiliária'` e `icone 'mail'`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm vitest run test/shared/portal-inicio.test.ts test/shared/portal-vistoria.test.ts test/shared/portal-visao.test.ts`
Expected: FAIL (módulo `portal-inicio` não existe; funções novas indefinidas).

- [ ] **Step 3: Implementar as funções de Interfaces nos três arquivos**

- [ ] **Step 4: Rodar e ver passar**

Run: o mesmo comando, e depois `pnpm test`.
Expected: PASS em tudo.

- [ ] **Step 5: Deixar no índice, sem commit**

`git add shared/utils/portal-inicio.ts shared/utils/portal-vistoria.ts shared/utils/portal-visao.ts test/shared/portal-inicio.test.ts test/shared/portal-vistoria.test.ts test/shared/portal-visao.test.ts`. Mensagem prevista para quando o usuário pedir o commit: «feat(area-cliente): ordem do «o que fazer agora» e contagem do prazo em funções puras».

---

### Task 2: Abertura só com `?bemvindo=1` (D5)

**Files:**
- Modify: `app/layouts/portal.vue` (onde renderiza `<PortalAbertura>`, linha ~142)
- Modify: `app/pages/area-cliente/definir-senha.vue:104`
- Modify: `e2e/definir-senha.spec.ts` só se ele conferir a URL exata `/area-cliente` depois de salvar (não rodar)

**Interfaces:**
- Produces: depois de criar a senha, o cliente chega em `/area-cliente?bemvindo=1`. A Task 4 lê `route.query.bemvindo === '1'`.

- [ ] **Step 1: No layout, decidir a abertura uma vez por carga**

`const comAbertura = route.query.bemvindo === '1'` no `setup` do layout (constante, não `computed`): o «Entendi» da Task 4 tira o parâmetro da URL, e a abertura não pode sumir no meio por isso. `<PortalAbertura v-if="comAbertura" … />`. O comentário diz o porquê (quem volta pelo e-mail do boleto pela décima vez não espera 1,8 s; nada gravado no navegador). Sem abertura, `fase` fica `pendente` e a entrada animada do Início não roda: é o comportamento certo, a tela aparece direto.

- [ ] **Step 2: `definir-senha.vue` leva para `/area-cliente?bemvindo=1`**

`await navigateTo({ path: '/area-cliente', query: { bemvindo: '1' } })`.

- [ ] **Step 3: Validar**

Run: `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json`
Expected: PASS e exit 0.

- [ ] **Step 4: Deixar no índice, sem commit**

`git add app/layouts/portal.vue app/pages/area-cliente/definir-senha.vue e2e/definir-senha.spec.ts`. Mensagem prevista para quando o usuário pedir o commit: «feat(area-cliente): abertura animada só na chegada do convite (?bemvindo=1)».

---

### Task 3: Início com «O que fazer agora», um papel só e ação no pé

**Files:**
- Create: `app/components/portal/PortalPendencia.vue` (um cartão de pendência: vistoria ou cobrança)
- Modify: `app/pages/area-cliente/index.vue`
- Modify: `e2e/support/portal.ts:33` (aceitar `/^(Olá|Início)/`; não rodar)

**Interfaces:**
- Consumes: `resumoDoInicio`, `tituloDaPendencia`, `acaoLegivel`, `contagemDoPrazo`, `frasePrazo` (Task 1); `PortalBarraAcao` (prop `rotulo: string`, slot com a ação); `usePortalVistorias()` (`itens`, `carregar`).
- Produces: `PortalPendencia` com props `{ pendencia: PendenciaInicio; agora: Date }`.

Template e textos (do canvas):

- Título da página: `Olá, <primeiro nome>`; sem nome, «Início». Sem subtítulo.
- Saem: os botões de perfil (`vg-perfis`, `papeisDaLista`, `alvoAoTrocarPapel`, `ICONE_PAPEL`) e o rótulo do papel no título dos atalhos (D10). `papeisDaLista` e `alvoAoTrocarPapel` só eram usados aqui: remova as duas de `shared/utils/portal-selecao.ts` e os `describe` delas em `test/shared/portal-selecao.test.ts`. O resto do arquivo fica (`usePortalLocacao` usa).
- Locação encerrada: faixa antes de tudo, `role="status"`: «Locação encerrada: boleto e comprovante ficam só para consulta.» e, só com vistoria publicada, uma segunda frase: «A vistoria de saída ainda pode ser aceita ou contestada até o fim do prazo.»
- Seção com `h2` = `resumo.titulo`.
  - Inquilino: um `PortalPendencia` por item de `resumo.pendencias`; sem pendências, o cartão «Tudo em dia» / «Nenhum aluguel em aberto.» com link «Ver Financeiro».
  - Proprietário e fiador: o cartão de hoje (`cartao` computado), com «Ver Financeiro» (F maiúsculo).
- `PortalPendencia`, vistoria: selo «↑ Aguardando sua resposta», título `tituloDaPendencia`, linha `contagemDoPrazo` + « · » + `frasePrazo`, e «Sem resposta no prazo, a vistoria vale como aceita.». Com `prazoAte` nulo, só o texto jurídico «Publicada. O prazo de 5 dias não está correndo. Você já pode conferir e responder.»
- `PortalPendencia`, cobrança: selo com símbolo e texto («! Em atraso desde 07/12», «○ Em aberto», «Em conferência»), título `Aluguel de dezembro de 2026`, valor `dinheiroBR(saldo)`, e «Vence em 07/12/2026» quando não está atrasada. Sem boleto: «A imobiliária ainda não anexou o boleto deste mês. Você recebe um e-mail quando anexar.» O cartão não leva botão amarelo. Atrasado fica contornado em `--danger-line`; o estado não é só cor (símbolo + texto).
- Ação do pé: `<PortalBarraAcao v-if="resumo.acao" :rotulo="resumo.acao.regiao">` com um `NuxtLink` à `resumo.acao.rota` (com a `query` da locação), texto `resumo.acao.rotulo`, fundo `--brand`. No desktop ela fica no fim da seção.
- Atalhos: `h2` «Atalhos»; lista de uma coluna, linhas com altura mínima de 56px, ícone, título, `linha` e seta; `alerta` mostra «!» antes da linha, não só cor.
- «Seu imóvel»: mostra `titulo`, e `endereco` só quando for diferente de `titulo`.
- «Atividades recentes»: `acaoLegivel(a.acao)`.
- Relógio: `agora = ref(new Date())`, atualizado a cada 60 s (`useIntervalFn`). Quando uma vistoria pendente passa de `prazoAte`, chamar `carregar()` de `usePortalVistorias` uma vez (o servidor devolve o estado efetivo).
- A entrada animada (`animar`, contagem do valor) fica como está; com a Task 2 ela só roda na chegada com `?bemvindo=1`.

- [ ] **Step 1: Criar `PortalPendencia.vue`** com as props de Interfaces e o template acima.
- [ ] **Step 2: Reescrever `index.vue`** pelas regras acima, sem `min-width` no CSS.
- [ ] **Step 3: Ajustar `e2e/support/portal.ts:33`** para `/^(Olá|Início)/` (o título muda sem nome).
- [ ] **Step 4: Validar**

Run: `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json`
Expected: PASS e exit 0 (inclui `portal-mobile.test.ts` e o guardrail de privacidade).

- [ ] **Step 5: Deixar no índice, sem commit**

`git add app/components/portal/PortalPendencia.vue app/pages/area-cliente/index.vue e2e/support/portal.ts shared/utils/portal-selecao.ts test/shared/portal-selecao.test.ts`. Mensagem prevista para quando o usuário pedir o commit: «feat(area-cliente): Início com «o que fazer agora», um papel só e a ação no pé».

---

### Task 4: Cartão «Primeira vez aqui?» (D6)

**Files:**
- Create: `app/components/portal/PortalBoasVindas.vue`
- Modify: `app/pages/area-cliente/index.vue`

**Interfaces:**
- Consumes: `linhasBoasVindas(papel, temVistorias)` (Task 1); `?bemvindo=1` (Task 2).
- Produces: `PortalBoasVindas` com props `{ linhas: LinhaBoasVindas[] }` e evento `entendi`.

- [ ] **Step 1: Criar `PortalBoasVindas.vue`**: `section` com `h2` «Primeira vez aqui?», lista das linhas (título em negrito e texto) e botão «Entendi» contornado (sem `--brand` de fundo), que emite `entendi`.
- [ ] **Step 2: Usar no `index.vue`** acima de «O que fazer agora», com `v-if="route.query.bemvindo === '1' && detalhe"` e `temVistorias = vistorias.length > 0`. Em `entendi`: `router.replace({ query: { ...route.query, bemvindo: undefined } })`, depois `nextTick` e foco no `h1` da página (`tabindex="-1"` nele, em `PortalPagina.vue`, se ainda não tiver). O comentário diz por que o foco vai ao `h1`: o botão some, e sem destino o foco cairia no `body`.
- [ ] **Step 3: Validar**

Run: `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json`
Expected: PASS e exit 0.

- [ ] **Step 4: Deixar no índice, sem commit**

`git add app/components/portal/PortalBoasVindas.vue app/pages/area-cliente/index.vue app/components/portal/PortalPagina.vue`. Mensagem prevista para quando o usuário pedir o commit: «feat(area-cliente): cartão «Primeira vez aqui?» na chegada do convite».

---

## Conferência no navegador (depois das tarefas, pelo controlador)

`pnpm dev:gestao --port 3007` (launch `portal-demo-casca`), seed fictício. A 375px e no desktop:
`/area-cliente` sem parâmetro (sem abertura), `/area-cliente?bemvindo=1` (abertura, cartão, «Entendi» e foco no `h1`), troca para proprietário e fiador pela folha de contrato, e a barra do pé sem cobrir o fim da página. Fonte 200% no cartão de pendência.
