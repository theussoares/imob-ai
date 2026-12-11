# Área do Cliente: «disponível até» e aviso de fim de acesso — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** mostrar na locação encerrada até quando o cliente ainda entra e avisá-lo por e-mail uma vez, 15 dias antes de o acesso acabar.

**Architecture:** a data sai de uma função pura ao lado do corte de 90 dias (`retencao-portal.ts`), vai ao modelo pelo mapper e aparece no aviso de encerrada e na troca de contrato. O e-mail é um passo novo do cron diário que já existe: percorre os vínculos sem aviso, pega as locações na janela, reserva, envia e desfaz na falha. O registro é uma coluna no vínculo (migration 0071).

**Tech Stack:** Nuxt 4, Vue 3.5, Supabase, Vitest em Node puro com `test/helpers/fake-supabase.ts`.

**Spec:** `docs/superpowers/specs/2026-12-11-area-cliente-disponivel-ate-design.md` (aprovada pelo usuário em 11/12).

## Global Constraints

- Sem commit e sem PR até o pedido do usuário. Cada tarefa aprovada termina com `git add` dos seus arquivos, não com `git commit`.
- A migration 0071 **não** é aplicada em banco nenhum (dev e produção são o mesmo). Nenhum teste nem conferência manda e-mail de verdade: o envio entra por dependência e é falso nos testes.
- `pnpm test:e2e` só com o ok do usuário. Não roda em nenhuma tarefa deste plano.
- Toda query leva `tenant_id`, que sai da linha lida, nunca de entrada externa (CLAUDE.md, invariante 1). `vinculosEmLote` e a varredura nova são as únicas leituras de todos os tenants, só para o cron.
- Comentários, textos e nomes de domínio em português; comentário explica o porquê e a alternativa descartada (CLAUDE.md, «Estilo de comentário»).
- Repository devolve modelo, nunca row cru; o client entra por parâmetro.
- Prazo: `PORTAL_ACESSO_DIAS_APOS_FIM = 90` (já existe). Aviso: `PORTAL_AVISO_FIM_ACESSO_DIAS = 15` (novo, `shared/models/portal.ts`).
- `disponivelAte` = `encerradaEm + 90`, ISO `aaaa-mm-dd`, último dia em que ainda entra. `null` em locação em curso e em encerrada sem `encerradaEm`.
- Textos fixos da tela: «Disponível até 08/03/2027.» no fim da primeira linha do aviso; «· Encerrada · até 08/03» na troca.
- Assunto do e-mail: «Seu acesso à locação termina em 08/03/2027». Sem valor, CPF nem dado de outra parte.
- Validação: `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json` (o `pnpm typecheck` cai neste ambiente).

## Review Focus

1. Cliente com cadastro inativo ou sem e-mail: não reserva nem envia, e o vínculo fica sem marca (Tarefa 6).
2. Locação com `encerrada_em` preenchido mas status que não é final: não envia (Tarefa 6).
3. Provedor que responde `enviado: false` sem lançar: a reserva é desfeita, como num erro (Tarefa 6).
4. Uma imobiliária que falha (tenant sumiu, consulta caiu) não impede o envio das outras (Tarefa 6).
5. Encerrada sem `encerradaEm`: nem «Disponível até» no aviso nem «até» na troca (Tarefa 3).

---

### Task 1: Data de fim de acesso e janela do aviso (domínio)

**Files:**
- Modify: `shared/models/portal.ts` (constante nova perto da linha 26)
- Modify: `layers/gestao/domain/retencao-portal.ts`
- Test: `test/server/portal-retencao.test.ts` (já cobre `acessoPortalEncerrado`)

**Interfaces:**
- Produces:
  - `PORTAL_AVISO_FIM_ACESSO_DIAS = 15` em `shared/models/portal.ts`, com comentário dizendo que a política lê o valor.
  - `disponivelAtePortal(encerradaEm: string): string` — `somarDias(encerradaEm, PORTAL_ACESSO_DIAS_APOS_FIM)`.
  - `janelaAvisoFimAcesso(agora: Date): { de: string; ate: string }` — faixa de `encerradaEm`, inclusiva nas duas pontas, das locações que hoje estão a 15 dias ou menos do fim e ainda com acesso: `de = corteAcessoPortal(agora)`, `ate = somarDias(hojeNoPainel(agora), -(PORTAL_ACESSO_DIAS_APOS_FIM - PORTAL_AVISO_FIM_ACESSO_DIAS))`.

- [ ] **Passo 1: testes que falham**

```ts
describe('disponivelAtePortal', () => {
  test('é o último dia com acesso: no dia ainda entra, no seguinte não', () => {
    expect(disponivelAtePortal('2026-12-08')).toBe('2027-03-08')
    // 12h UTC = 8h em Campo Grande: o dia no painel é o mesmo do UTC
    expect(acessoPortalEncerrado('2026-12-08', new Date('2027-03-08T12:00:00Z'))).toBe(false)
    expect(acessoPortalEncerrado('2026-12-08', new Date('2027-03-09T12:00:00Z'))).toBe(true)
  })
})

describe('janelaAvisoFimAcesso', () => {
  const dentro = (encerradaEm: string, agora: string) => {
    const j = janelaAvisoFimAcesso(new Date(agora))
    return encerradaEm >= j.de && encerradaEm <= j.ate
  }
  test('16 dias antes do fim: fora', () => expect(dentro('2026-12-08', '2027-02-20T12:00:00Z')).toBe(false))
  test('15 dias antes do fim: dentro', () => expect(dentro('2026-12-08', '2027-02-21T12:00:00Z')).toBe(true))
  test('último dia: dentro', () => expect(dentro('2026-12-08', '2027-03-08T12:00:00Z')).toBe(true))
  test('dia seguinte ao fim: fora', () => expect(dentro('2026-12-08', '2027-03-09T12:00:00Z')).toBe(false))
  test('22h em Campo Grande ainda é o dia anterior', () =>
    // 02h UTC de 21/02 = 22h de 20/02 no painel: 16 dias antes, fora
    expect(dentro('2026-12-08', '2027-02-21T02:00:00Z')).toBe(false))
  test('faixa exata', () => expect(janelaAvisoFimAcesso(new Date('2027-02-21T12:00:00Z'))).toEqual({ de: '2026-11-23', ate: '2026-12-08' }))
})
```

- [ ] **Passo 2:** `pnpm vitest run <arquivo>` → FAIL (funções não existem).
- [ ] **Passo 3:** implementar as duas funções e a constante. A janela é calculada a partir do corte que já existe, para as duas regras não divergirem: o comentário diz isso.
- [ ] **Passo 4:** `pnpm vitest run <arquivo>` → PASS.
- [ ] **Passo 5:** `git add` dos três arquivos.

### Task 2: `disponivelAte` no modelo e no mapper

**Files:**
- Modify: `shared/models/portal-gestao.ts` (`BasePortal` ~linha 45, `ResumoLocacaoPortal` ~linha 87)
- Modify: `server/mappers/portal-locacao.mapper.ts` (`base` ~linha 43, `resumoParaPortal` ~linha 119)
- Modify: qualquer objeto literal desses tipos que o vue-tsc apontar (mocks e fixtures)
- Test: `test/server/portal-locacao-recorte.test.ts`

**Interfaces:**
- Consumes: `disponivelAtePortal(encerradaEm: string): string` (Tarefa 1); `locacaoFinal` de `layers/gestao/domain/locacao-status.ts`.
- Produces: `disponivelAte: string | null` em `BasePortal` (portanto em todos os `LocacaoPortal`) e em `ResumoLocacaoPortal`.

- [ ] **Passo 1: testes que falham**, no `describe` do recorte e do resumo:
  - encerrada com `encerradaEm: '2026-12-08'` → `disponivelAte === '2027-03-08'` no recorte de cada papel e em `resumoParaPortal`;
  - encerrada sem `encerradaEm` → `null`;
  - em curso (com ou sem `encerradaEm`) → `null`.
- [ ] **Passo 2:** `pnpm vitest run test/server/portal-locacao-recorte.test.ts` → FAIL.
- [ ] **Passo 3:** campo no modelo, com comentário do que ele significa (último dia com acesso, inclusivo) e por que vem do servidor. No mapper: `locacaoFinal(l.status) && l.encerradaEm ? disponivelAtePortal(l.encerradaEm) : null`, num helper usado pelos dois pontos.
- [ ] **Passo 4:** o teste passa; `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json` sai 0.
- [ ] **Passo 5:** `git add` dos arquivos tocados.

### Task 3: A data na tela

**Files:**
- Modify: `shared/utils/portal-estados.ts` (`linhasDaEncerrada` ~linha 56)
- Modify: `shared/utils/portal-navegacao.ts` (`OpcaoContrato`, `opcoesDeContrato` ~linhas 97–120)
- Modify: `app/layouts/portal.vue:262` (passa `detalhe.disponivelAte`)
- Modify: `app/components/portal/PortalTrocaContrato.vue:103`
- Test: `test/shared/portal-estados.test.ts`, `test/shared/portal-navegacao.test.ts`

**Interfaces:**
- Consumes: `disponivelAte: string | null` em `LocacaoPortal` e `ResumoLocacaoPortal` (Tarefa 2).
- Produces:
  - `linhasDaEncerrada(papel: PapelPortal, vistorias: readonly ResumoVistoriaPortal[], disponivelAte: string | null): string[]`
  - `OpcaoContrato.ateCurto: string | null` (`'08/03'`, ou `null` sem data e em locação em curso).

- [ ] **Passo 1: testes que falham**

```ts
// portal-estados.test.ts — os testes atuais passam a mandar `null` no 3º argumento
test('inquilino com data', () =>
  expect(linhasDaEncerrada('inquilino', [], '2027-03-08')).toEqual([
    'Locação encerrada: boleto e comprovante ficam só para consulta. Disponível até 08/03/2027.',
  ]))
test.each(['proprietario', 'fiador'] as const)('%s com data', (papel) =>
  expect(linhasDaEncerrada(papel, [], '2027-03-08')).toEqual([
    'Locação encerrada: os dados ficam só para consulta. Disponível até 08/03/2027.',
  ]))
test('sem data, o texto de hoje', () =>
  expect(linhasDaEncerrada('inquilino', [], null)).toEqual(['Locação encerrada: boleto e comprovante ficam só para consulta.']))
test('a linha da vistoria de saída não muda', () =>
  expect(linhasDaEncerrada('inquilino', [vistoria('publicada')], '2027-03-08')[1]).toBe(TEXTO_VISTORIA.encerradaPodeResponder))

// portal-navegacao.test.ts
test('encerrada com data leva o dia e o mês', () =>
  expect(opcoesDeContrato([resumo({ encerrada: true, disponivelAte: '2027-03-08' })])[0]!.ateCurto).toBe('08/03'))
test('encerrada sem data e locação em curso: sem «até»', () => {
  expect(opcoesDeContrato([resumo({ encerrada: true, disponivelAte: null })])[0]!.ateCurto).toBeNull()
  expect(opcoesDeContrato([resumo({ encerrada: false, disponivelAte: null })])[0]!.ateCurto).toBeNull()
})
```

- [ ] **Passo 2:** os dois arquivos → FAIL.
- [ ] **Passo 3:** implementar. O formato `dd/mm/aaaa` sai de um helper em `shared/utils` (o `dataBR` de `app/utils/portal-format.ts` não pode ser importado de `shared/`): mesma saída, comentário diz por que existe um segundo. O template da troca fica `{{ o.papelRotulo }}<template v-if="o.encerrada"> · Encerrada<template v-if="o.ateCurto"> · até {{ o.ateCurto }}</template></template>`.
- [ ] **Passo 4:** testes passam; vue-tsc sai 0.
- [ ] **Passo 5 (controlador, não o implementador):** conferir no navegador a 188 px e a 375 px que «Proprietário · Encerrada · até 08/03» quebra sem cortar e sem rolagem lateral (`scrollWidth` igual à largura). Só leitura: sem criar dado no banco. Se a demo não tiver locação encerrada com data, registrar no ledger que a conferência visual ficou para o roteiro do celular.
- [ ] **Passo 6:** `git add` dos arquivos tocados.

### Task 4: Template do e-mail

**Files:**
- Modify: `server/utils/email-templates.ts` (perto de `emailVistoriaPublicada`)
- Test: `test/server/email-fim-de-acesso.test.ts` (novo)

**Interfaces:**
- Produces: `emailFimDeAcesso(d: { nomeImobiliaria: string; nomeCliente: string; imovel: string; disponivelAte: string; link: string }): CorpoEmail`, com `disponivelAte` já em `dd/mm/aaaa`.

- [ ] **Passo 1: testes que falham**

```ts
const corpo = emailFimDeAcesso({
  nomeImobiliaria: 'Imobiliária Exemplo', nomeCliente: 'Ana Teste da Silva',
  imovel: 'Apto 12 · Rua das Flores, 100', disponivelAte: '08/03/2027',
  link: 'https://exemplo.com.br/area-cliente?l=L-2026-0001&p=proprietario',
})
test('assunto com a data real', () => expect(corpo.assunto).toBe('Seu acesso à locação termina em 08/03/2027'))
test('html e texto trazem primeiro nome, imóvel, data e link', () => {
  for (const s of [corpo.html, corpo.texto]) {
    expect(s).toContain('Ana'); expect(s).not.toContain('da Silva')
    expect(s).toContain('Rua das Flores, 100'); expect(s).toContain('08/03/2027')
    expect(s).toContain('area-cliente?l=L-2026-0001')
  }
})
test('sem valor nem CPF', () => {
  for (const s of [corpo.html, corpo.texto]) { expect(s).not.toMatch(/R\$/); expect(s).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/) }
})
test('escapa o que vem do cadastro', () =>
  expect(emailFimDeAcesso({ ...dados, imovel: '<b>x</b>' }).html).not.toContain('<b>x</b>'))
```

- [ ] **Passo 2:** → FAIL.
- [ ] **Passo 3:** implementar no molde de `emailVistoriaPublicada` (`moldura`, `esc`, primeiro nome). Corpo: «A **{imobiliária}** encerrou a locação de **{imóvel}**. Você pode consultar os dados e baixar os documentos na Área do Cliente até **{data}**. Depois disso o acesso termina: baixe o que quiser guardar até lá.» Botão «Abrir a Área do Cliente».
- [ ] **Passo 4:** → PASS.
- [ ] **Passo 5:** `git add` dos dois arquivos.

### Task 5: Migration 0071 e repositories

**Files:**
- Create: `supabase/migrations/0071_portal_aviso_fim_acesso.sql`
- Create: `supabase/migrations/rollback/0071_rollback.sql`
- Modify: `shared/types/database.types.ts` (`gestao_portal_vinculos`, ~linha 663: `aviso_fim_acesso_em: string | null` em Row, opcional em Insert e Update)
- Modify: `server/repositories/gestao-portal-vinculo.repository.ts`
- Modify: `server/repositories/gestao-locacao.repository.ts` (perto de `encerradasAntesDe`, linha 241)
- Test: `test/server/portal-aviso-fim-acesso-repo.test.ts` (novo)

**Interfaces:**
- Produces:
  - `vinculosSemAvisoFimAcesso(db, depoisDe: string | null, limite: number): Promise<{ id: string; tenantId: string; locacaoId: string; papel: PapelPortal; portalUserId: string }[]>` — todos os tenants, `is('aviso_fim_acesso_em', null)`, ordem de `id`, paginação por chave como `vinculosEmLote`.
  - `reservarAvisoFimAcesso(db, tenantId: string, ids: string[]): Promise<string[]>` — `update({ aviso_fim_acesso_em: <agora ISO> }).eq('tenant_id').in('id').is('aviso_fim_acesso_em', null).select('id')`; devolve os ids que de fato marcou.
  - `desfazerAvisoFimAcesso(db, tenantId: string, ids: string[]): Promise<void>` — volta para `null`, com `tenant_id`.
  - `encerradasNaJanela(db, tenantId: string, ids: string[], de: string, ate: string): Promise<{ id: string; encerradaEm: string }[]>` — `gte('encerrada_em', de).lte('encerrada_em', ate)`, com `tenant_id`.
  - Todas com lista vazia devolvem vazio sem ir ao banco.

- [ ] **Passo 1:** escrever a migration (subagente `migration-author` pode ajudar): `alter table public.gestao_portal_vinculos add column if not exists aviso_fim_acesso_em timestamptz;` com o comentário do topo dizendo por que (o cron não repete o aviso; o registro morre com o vínculo no corte, sem prazo de guarda novo; RLS e `revoke` da 0065 já cobrem a coluna). Rollback: `drop column if exists`.
- [ ] **Passo 2: testes que falham** (só o que tem regra):
  - `reservarAvisoFimAcesso` filtra por `tenant_id` **e** por `aviso_fim_acesso_em is null` (a guarda contra duas execuções), e devolve só os ids que o banco devolveu;
  - `desfazerAvisoFimAcesso` e `encerradasNaJanela` filtram por `tenant_id`;
  - listas vazias não chamam `from`.
- [ ] **Passo 3:** → FAIL. **Passo 4:** implementar. **Passo 5:** → PASS; vue-tsc sai 0.
- [ ] **Passo 6:** `git add`. A migration **não** é aplicada.

### Task 6: O passo do cron

**Files:**
- Create: `server/utils/portal-aviso-fim-acesso.ts`
- Modify: `server/api/cron/leads-parados.get.ts` (bloco novo depois de `retencaoPortal`, ~linha 81)
- Test: `test/server/portal-aviso-fim-acesso.test.ts` (novo)

**Interfaces:**
- Consumes: Tarefas 1, 4 e 5; `LOTE_RETENCAO` de `server/utils/portal-retencao.ts`; `buscarLocacoesPorIds` e `listarClientesPorIds`; `getTenantById`; `urlContratoPortal`; `locacaoFinal`.
- Produces:
  - `TETO_AVISOS_FIM_ACESSO = 100`
  - `interface DepsFimAcesso { portalAtivo(tenantId): Promise<boolean>; tenant(db, id): Promise<Tenant | null>; origem(db, tenant): Promise<string>; remetente(tenant): Promise<Remetente>; enviar(para: string, corpo: CorpoEmail, remetente: Remetente): Promise<{ enviado: boolean }> }` e `DEPS_FIM_ACESSO_REAIS` (`areaClienteAtiva`, `getTenantById`, `portalOrigin`, `remetenteDoTenant`, `enviarEmail` com `rotuloDeLog: 'aviso_fim_acesso'`).
  - `avisarFimDeAcesso(db, agora: Date, deps?: DepsFimAcesso): Promise<number>` — quantos e-mails saíram. Nunca lança.

Algoritmo (a ordem é a decisão; o resto o implementador escreve):
1. Varre `vinculosSemAvisoFimAcesso` em lotes de `LOTE_RETENCAO`. Por tenant, `portalAtivo` uma vez só por execução; com o portal ligado, `encerradasNaJanela` com `janelaAvisoFimAcesso(agora)`. Guarda os candidatos agrupados por `(tenantId, locacaoId, portalUserId)`, com `encerradaEm`.
2. Ordena os grupos por `encerradaEm` crescente e corta em `TETO_AVISOS_FIM_ACESSO`.
3. Por tenant, num `try` próprio: carrega tenant, origem, remetente, as locações (`buscarLocacoesPorIds`) e os clientes (`listarClientesPorIds`).
4. Por grupo: pula se a locação não é final, se o cliente não está ativo ou não tem e-mail (sem reservar). Reserva os ids do grupo; vazio, pula. Envia com o papel de link na ordem inquilino, proprietário, fiador. Se lançou ou veio `enviado: false`, desfaz e loga `portal.aviso_fim_acesso` com `tenantId`, `locacaoId` e `reason`, nunca endereço nem e-mail.

- [ ] **Passo 1: testes que falham** (`fakeSupabase` + deps falsas; nenhum e-mail real):
  - pessoa com dois papéis na mesma locação: um `enviar`, os dois ids na mesma reserva;
  - `enviar` lança → `desfazerAvisoFimAcesso` com os ids, e o log não contém o endereço nem o e-mail do cliente;
  - `enviar` devolve `{ enviado: false }` → também desfaz;
  - a reserva devolve vazio → não envia;
  - portal desligado → não consulta locações nem envia;
  - cliente inativo ou sem e-mail → não reserva nem envia;
  - locação com status não final → não envia;
  - um tenant cujo `tenant()` lança não impede o envio do outro;
  - com 3 grupos e o teto em 2 (o teto entra como parâmetro opcional para o teste), saem os 2 de `encerradaEm` mais antigo;
  - o link aponta o papel inquilino quando a pessoa é inquilina e fiadora;
  - toda chamada a `gestao_portal_vinculos` e `gestao_locacoes` feita fora da varredura leva `tenant_id`;
  - o envio não leva as etiquetas da entrega de vistoria. Conferir em `server/api/webhooks/email.post.ts` que um evento sem elas responde 200 e não grava nada, como acontece com os avisos de boleto. O webhook não muda (spec, «Devolução não acompanhada»).
- [ ] **Passo 2:** → FAIL. **Passo 3:** implementar.
- [ ] **Passo 4:** no cron, um `try` próprio depois da retenção, `avisosFimDeAcesso: number | null` no retorno e `logError('portal.aviso_fim_acesso_falhou')` no `catch`. O comentário diz por que fica depois da revogação (não avisa quem acabou de perder o acesso) e por que não derruba o resto (sem a 0071 aplicada, o select da coluna falha).
- [ ] **Passo 5:** `pnpm test` inteiro passa; vue-tsc sai 0.
- [ ] **Passo 6:** `git add`.

### Task 7: Política de privacidade e runbooks

**Files:**
- Modify: `app/pages/privacidade.vue` (import da constante, linha 4; «Avisos por e-mail» ~linha 299; item Resend ~linhas 349–361)
- Modify: `docs/runbooks/lgpd-site-publico.md` (linha 40)
- Modify: `docs/runbooks/0037-lgpd-area-do-cliente.md` (onde lista os prazos do acesso)
- Modify: `test/server/privacidade-guardrail.test.ts` (comentário de `api.resend.com`, linha 117)

- [ ] **Passo 1:** em «Avisos por e-mail», a frase da spec, palavra por palavra: «Quando a locação é encerrada, quem tem acesso a ela (quem aluga, o proprietário e o fiador) recebe um aviso {{ PORTAL_AVISO_FIM_ACESSO_DIAS }} dias antes de o acesso acabar, com o endereço do imóvel e a data.» Se a seção diz que só quem aluga recebe avisos, ajustar para não contradizer.
- [ ] **Passo 2:** item Resend: o aviso de fim de acesso entra na lista, levando primeiro nome, endereço do imóvel e data.
- [ ] **Passo 3:** runbooks: a linha «Avisos da Área do Cliente» ganha o aviso e os três papéis como destinatários, base legal a mesma dos outros avisos; o 0037 cita o aviso junto do prazo de 90 dias.
- [ ] **Passo 4:** `pnpm vitest run test/server/privacidade-guardrail.test.ts` passa; `pnpm test` inteiro passa.
- [ ] **Passo 5:** `git add`.
