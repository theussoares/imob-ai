# Área do Cliente ligada ao gestão — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a Área do Cliente (`/area-cliente`) passa a ler só as locações do `/gestao`, com recorte por papel (inquilino, proprietário, fiador), boleto anexado à mão, comprovante enviado pelo cliente e conferido pela imobiliária, e pedido de segunda via.

**Architecture:** regra nova em funções puras de `layers/gestao/domain` (mesmo padrão `alterar`/`Resultado` de `acoes-locacao.ts`), gravada pelo despachante existente (`agir` em `server/utils/gestao-locacao-servico.ts`) com a concorrência otimista de `gestao_locacoes`. Uma tabela nova (`gestao_portal_vinculos`) liga `portal_users` a locação e papel; os endpoints de `server/api/portal/locacoes/**` partem sempre do vínculo e devolvem o modelo recortado por `server/mappers/portal-locacao.mapper.ts`. Login, convite e senha do portal ficam como estão.

**Tech Stack:** Nuxt 4 (SSR) + Nitro/Vercel, Supabase (Postgres, Storage `gestao-docs`), Zod, Tailwind v4, Vitest (Node puro), Playwright.

**Spec:** `docs/superpowers/specs/2026-11-25-area-do-cliente-gestao-design.md` (leia junto; a seção "Decisões" é a fonte do porquê).

## Global Constraints

- `tenant_id` só de `requireGestaoMember` (`ctx.membro.tenantId`) ou `requirePortalUser` (`tenant.id`). Locação do portal só a partir do vínculo, nunca do corpo ou da URL sem checagem.
- Toda query por `serviceSupabase()` (inclusive `ctx.db` do gestão) com `tenant_id` no `where`.
- Recorte por allowlist (montar o objeto de saída campo a campo), nunca `delete`. Leitura nova de `properties` lista colunas.
- Arquivos: só PDF, JPG, PNG, WEBP, até 15 MB, no bucket privado `gestao-docs`, categoria `financeiro` para boleto e comprovante. Download só por URL assinada de 60 s (`VALIDADE_DOWNLOAD_SEGUNDOS`).
- Flags: portal exige `portal` **e** `gestao` em `tenant_features`. Sem `gestao`, a lista de locações vem vazia (tela "nenhum contrato disponível"), nunca 403.
- Nenhum cookie novo. Tema claro/escuro/sistema no `localStorage`, chave `gestao_tema`.
- Mensagem de segunda via sem CPF, telefone ou e-mail.
- Retenção: `PORTAL_RETENCAO_ANOS = 5` após o fim do contrato; `PORTAL_ACESSO_DIAS_APOS_FIM = 90`. A política lê essas constantes.
- Comentários, commits e textos de tela em português; comentário explica o porquê (ver `server/api/leads.post.ts`). Identificadores do layer gestão em português, como já são.
- Migration nova é a `0065`, idempotente, com comentário de porquê no topo. **Não aplicar no banco sem conferir**: develop e produção dividem o banco.
- Antes de cada commit: `pnpm typecheck && pnpm test` verdes. Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Trabalho em branch nova a partir da `main` (`feat/area-do-cliente-gestao`); PR direto na `main` (squash).

## Review Focus

1. **Mesmo e-mail em dois papéis ou duas locações** (proprietário de dois imóveis, locador que também é fiador): um só `portal_user`, dois vínculos, o seletor aparece, e liberar o segundo **não** reenvia convite de senha. Teste na Task 11.
2. **Duplo clique ou insistência em "Pedir segunda via"**: um pedido só, a data do primeiro fica. Testes nas Tasks 4 e 19.
3. **Comprovante enviado enquanto alguém edita a locação no painel** (versão muda entre ler e gravar): o servidor relê e tenta de novo; nenhum dos dois se perde. Teste na Task 19.
4. **Locação encerrada com cobrança em aberto**: o portal mostra a dívida, mas sem "Enviar comprovante" nem "Pedir segunda via" (o domínio recusa, porque `alterar` trava encerrada). Testes nas Tasks 7 e 19.
5. **Pessoa sem e-mail, ou com e-mail de membro do painel**: "Liberar Área do Cliente" fica desabilitado com o motivo; o servidor responde 422 ou 409 com frase em português. Trocar o e-mail depois de liberar não move o acesso. Teste na Task 11.

## Decisões que este plano fecha

A spec deixou estes pontos "para o construtor". Ficam assim; conferir na revisão do plano.

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| "Dispensada" é um campo novo `dispensadas?: number[]` (`[2,3,4,5,6]`); `concluidas` fica toda `true` até a 7 | Novo valor em `concluidas` (`boolean \| 'dispensada'`) | `pendenciasEtapaLocacao`, `statusPorEtapa` e o stepper continuam lendo booleano; só o stepper ganha o rótulo |
| "Contrato já vigente" exige `criar` **e** `valores` | Liberar para quem tem `financeiroLivre` | Valor e taxa entram sem passar pela análise financeira, que é o que `valores` protege |
| Boleto: `Cobranca.boleto` único; substituir troca o campo e registra no `hist`; o arquivo antigo fica em Documentos | Lista `boletosAnteriores` | "Fica no histórico" já é o `hist` + o documento; lista extra não tem tela |
| Segunda via: `Cobranca.segundaVia` presente = pedido em aberto; anexar boleto apaga o campo e registra "atendeu o pedido" | Pedido com estado próprio | Só existe um pedido aberto por cobrança |
| Comprovante do cliente: lista `comprovantesCliente` (até 20 por cobrança), um `pendente` por vez | Um campo só | Recusado e aceito ficam visíveis ao cliente com o motivo |
| Envio de comprovante: em conflito de versão o servidor relê e tenta até 3 vezes antes do 409 | Devolver 409 na primeira | A ação do cliente só acrescenta; não depende do que ele leu |
| "Visível ao cliente" por padrão: documento de locação na categoria `vistoria`, ou `locacao` sem `requisito` (contrato e aditivos). `locacao:garantia` e o resto: desligado | Requisito novo "contrato assinado" | Não há requisito de contrato assinado hoje; criar um mexeria no checklist da etapa 7 |
| Quem já tem conta no portal recebe o e-mail "acesso liberado" (`emailAcessoLiberado`, já existe); quem não tem recebe o convite (`convidarClientePortal`) | Reenviar convite sempre | Reenviar convite manda link de senha a quem já tem senha |
| Atividades do portal: `hist` filtrado por prefixo de ação, por papel, **sem** o campo `quem` | Eventos estruturados novos | O `hist` já existe; o nome do funcionário não interessa ao cliente |
| Expurgo de 5 anos: apaga documentos `financeiro` da locação, tira `boleto` e `comprovantesCliente` das cobranças, limpa CPF, telefone e e-mail dos fiadores e marca `expurgadaEm` | Apagar a locação inteira | O registro do contrato e do dinheiro é da imobiliária; o que a spec promete apagar é o dado do portal e do fiador |
| Rotina de retenção pega carona no cron diário `leads-parados` | Cron novo | Mesmo motivo já escrito naquele arquivo (um segredo e uma linha de config a menos) |
| Telas do `/admin` sobre portal ficam como estão | Esconder ou avisar | Desligar o admin está fora do escopo. Anotar no PR que documentos publicados pelo admin deixam de aparecer no portal |

## Mapa de arquivos

**Domínio (`layers/gestao/domain`)**
- Modify `types.ts`: `PermChave` + `cobrancasAluguel`; `GarantiaLocacao`, `BoletoCobranca`, `ComprovanteCliente`, `PedidoSegundaVia`; `Cobranca` e `Locacao` com os campos novos.
- Modify `permissions.ts`, `acoes-locacao.ts` (exportar `alterar`, `naCobranca`, `hojeDe`; `salvarGarantia`; `encerrarLocacao`; `abrirLocacaoVigente`), `documentos.ts` (`visivelPorPadrao`).
- Create `acoes-cobranca-cliente.ts` (boleto, segunda via, comprovante), `fila-cobrancas.ts`, `portal-atividades.ts`, `retencao-portal.ts`.

**Banco:** Create `supabase/migrations/0065_gestao_portal.sql`.

**Servidor do gestão**
- Modify `server/mappers/gestao-locacao.ts`, `server/mappers/gestao-documento.ts`, `server/repositories/gestao-documento.repository.ts`, `server/repositories/gestao-locacao.repository.ts`, `server/utils/gestao-locacao-acoes.ts`, `server/utils/gestao-locacao-servico.ts`, `server/utils/gestao-leituras.ts`, `server/utils/email-templates.ts`.
- Create `server/repositories/gestao-portal-vinculo.repository.ts`, `server/mappers/gestao-portal-vinculo.ts`, `server/utils/gestao-portal-acesso.ts`, `server/utils/portal-avisos.ts`, `server/utils/portal-retencao.ts`.
- Create endpoints `server/api/gestao/locacoes/vigente.post.ts`, `server/api/gestao/locacoes/[id]/portal.get.ts`, `[id]/portal.post.ts`, `[id]/portal/[vinculoId].delete.ts`, `server/api/gestao/documentos/[id]/visibilidade.post.ts`.

**Servidor do portal**
- Create `shared/models/portal-gestao.ts` (tipos do payload), `server/mappers/portal-locacao.mapper.ts`, `server/utils/portal-gestao.ts`, `server/utils/portal-arquivos.ts`.
- Create endpoints em `server/api/portal/locacoes/`: `index.get.ts`, `[id].get.ts`, `[id]/boleto.post.ts`, `[id]/documentos/[docId].post.ts`, `[id]/comprovante.post.ts`, `[id]/comprovante/confirmar.post.ts`, `[id]/comprovante/baixar.post.ts`, `[id]/segunda-via.post.ts`.
- Delete `server/api/portal/contratos/**`, `server/api/portal/documentos/**`.

**Portal (telas)**
- Create `shared/tema-gestao.ts`, `shared/utils/segunda-via.ts`, `app/composables/usePortalLocacao.ts`.
- Rewrite `app/layouts/portal.vue`, `app/pages/area-cliente/index.vue`, `login.vue` (visual).
- Create `app/pages/area-cliente/{imovel,financeiro,documentos,solicitacoes,ajuda}.vue` e componentes `app/components/portal/Portal*.vue`.
- Delete `app/pages/area-cliente/contratos/[id].vue`, `app/components/portal/{ContratoCard,ContratoResumo,BoletoItem,DocumentoItem}.vue`.

**Telas do gestão (`layers/gestao/app`)**: `GestaoNovaLocacaoModal.vue`, `GestaoStepper.vue`, `GestaoLocacaoGarantia.vue`, `GestaoLocacaoPessoa.vue`, `GestaoLocacaoCobrancas.vue`, `GestaoRecebimentoModal.vue`, `GestaoDocumentoItem.vue`, `GestaoFinanceiroPendencias.vue`, `pages/gestao/locacao/[id].vue`, `pages/gestao/financeiro.vue`, `composables/useGestaoStore.ts`. Create `GestaoAcessoPortal.vue`, `GestaoBoletoModal.vue`, `GestaoRecusaComprovanteModal.vue`, `GestaoFilaCobrancas.vue`.

**Privacidade:** `app/pages/privacidade.vue`, `docs/runbooks/lgpd-site-publico.md`, `docs/runbooks/0037-lgpd-area-do-cliente.md`, `test/server/privacidade-guardrail.test.ts`.

---

## Fase 1 — Domínio puro

Tudo aqui roda em Vitest sem banco. Testes em `layers/gestao/test/domain/` (onde já estão os do domínio; confira o padrão de import e de fixture em `acoes-locacao.test.ts` e `servidor-falso.ts`).

### Task 1: Permissão "Cobranças do aluguel"

**Files:**
- Modify: `layers/gestao/domain/types.ts` (`PermChave`), `layers/gestao/domain/permissions.ts`
- Test: `layers/gestao/test/domain/permissions-cobrancas.test.ts`

**Interfaces:**
- Produces: `PermChave` ganha `'cobrancasAluguel'`; `Capacidades.cobrancasAluguel: boolean` (= `cobrancasAluguel === 'sim' || valores`); `menuVisivel(..., 'financeiro')` = `valores || cobrancasAluguel`.

- [ ] **Step 1: Write the failing test**

```ts
test('padrão: só Dono e Jurídico têm cobranças do aluguel', () => {
  const m = matrizPadrao()
  expect(m.cobrancasAluguel).toEqual({ corretor: 'nao', recepcao: 'nao', juridico: 'sim', dono: 'sim' })
})
test('matriz salva antes da permissão recebe o padrão', () => {
  const { cobrancasAluguel, ...antiga } = matrizPadrao()
  expect(matrizComPadrao(antiga).cobrancasAluguel.juridico).toBe('sim')
})
test('quem tem valores tem cobranças do aluguel; recepção com a chave vê o Financeiro', () => {
  const m = alterarPermissao(matrizPadrao(), 'cobrancasAluguel', 'recepcao', 'sim')
  if (!m.ok) throw new Error(m.erro)
  expect(capacidades(m.matriz, sessaoDoPerfil('recepcao')).cobrancasAluguel).toBe(true)
  expect(capacidades(m.matriz, sessaoDoPerfil('recepcao')).valores).toBe(false)
  expect(menuVisivel(m.matriz, 'recepcao', 'financeiro')).toBe(true)
  const semChave = { ...matrizPadrao(), cobrancasAluguel: { corretor: 'nao', recepcao: 'nao', juridico: 'nao', dono: 'nao' } } as MatrizPermissoes
  expect(capacidades(semChave, sessaoDoPerfil('juridico')).cobrancasAluguel).toBe(true)
})
test('aceita só sim ou não', () => {
  expect(alterarPermissao(matrizPadrao(), 'cobrancasAluguel', 'corretor', 'proprio').ok).toBe(false)
})
```

- [ ] **Step 2: Run** `pnpm vitest run layers/gestao/test/domain/permissions-cobrancas.test.ts` — FAIL (chave inexistente).
- [ ] **Step 3: Implement.** `DEFINICOES_PERMISSAO` ganha, logo depois de `valores`: `{ chave: 'cobrancasAluguel', rotulo: 'Cobranças do aluguel: anexar boleto e conferir comprovante (sem comissão nem repasse)', estados: ['sim', 'nao'] }`. `matrizPadrao`: `cobrancasAluguel: linha('nao', 'nao', 'sim', 'sim')`. `Capacidades` e `capacidades()` e `menuVisivel` como no Interfaces. Procure outros `Record<PermChave, …>` com `grep -rn "PermChave" layers server app` e complete-os (o `pnpm typecheck` aponta).
- [ ] **Step 4: Run** o teste e `pnpm typecheck` — PASS.
- [ ] **Step 5: Commit** `feat(gestao): permissão Cobranças do aluguel, só Dono e Jurídico por padrão`

### Task 2: Fiador como pessoa

**Files:**
- Modify: `layers/gestao/domain/types.ts`, `layers/gestao/domain/acoes-locacao.ts` (`salvarGarantia`)
- Test: `layers/gestao/test/domain/garantia-fiadores.test.ts`

**Interfaces:**
- Produces: `export interface GarantiaLocacao { tipo: TipoGarantia; detalhe: string; fiadores?: Pessoa[] }`; `Locacao.garantia?: GarantiaLocacao`; `salvarGarantia(estado, id, d: GarantiaLocacao, ator, quando?)`; `export const MAX_FIADORES = 3`.

- [ ] **Step 1: Write the failing test**

```ts
const fiador = { nome: 'Ana Lima', cpf: '123.456.789-09', email: 'ana@ex.com' }
test('garantia Fiador guarda as pessoas', () => {
  const r = salvarGarantia(estadoCom(locacaoBase()), 'L-2026-0001', { tipo: 'Fiador', detalhe: '', fiadores: [fiador] }, ator)
  expect(r.ok && r.estado.locacoes[0]!.garantia).toEqual({ tipo: 'Fiador', detalhe: '', fiadores: [fiador] })
})
test('Fiador exige ao menos um fiador com nome', () => {
  expect(salvarGarantia(estadoCom(locacaoBase()), 'L-2026-0001', { tipo: 'Fiador', detalhe: '', fiadores: [] }, ator))
    .toEqual({ ok: false, erro: 'Cadastre ao menos um fiador.' })
})
test('no máximo três fiadores; CPF com 11 ou 14 dígitos', () => {
  const quatro = Array.from({ length: 4 }, () => fiador)
  expect(salvarGarantia(estadoCom(locacaoBase()), 'L-2026-0001', { tipo: 'Fiador', detalhe: '', fiadores: quatro }, ator))
    .toEqual({ ok: false, erro: 'No máximo 3 fiadores.' })
  expect(salvarGarantia(estadoCom(locacaoBase()), 'L-2026-0001', { tipo: 'Fiador', detalhe: '', fiadores: [{ ...fiador, cpf: '123' }] }, ator))
    .toEqual({ ok: false, erro: 'CPF ou CNPJ do fiador 1 deve ter 11 ou 14 dígitos.' })
})
test('outro tipo de garantia descarta fiadores', () => {
  const r = salvarGarantia(estadoCom(locacaoBase()), 'L-2026-0001', { tipo: 'Caução', detalhe: '3 aluguéis', fiadores: [fiador] }, ator)
  expect(r.ok && r.estado.locacoes[0]!.garantia).toEqual({ tipo: 'Caução', detalhe: '3 aluguéis' })
})
```

(`locacaoBase`, `estadoCom`, `ator`: crie em `layers/gestao/test/domain/fixtures-locacao.ts` se ainda não houver equivalente; as Tasks 3 a 7 reusam.)

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** a validação em `salvarGarantia`; nomes e e-mails com `trim()`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(gestao): fiador cadastrado como pessoa na garantia`

### Task 3: Contrato já vigente e data de encerramento

**Files:**
- Modify: `layers/gestao/domain/types.ts`, `layers/gestao/domain/acoes-locacao.ts`
- Test: `layers/gestao/test/domain/locacao-vigente.test.ts`

**Interfaces:**
- Produces: `Locacao.dispensadas?: number[]`; `Locacao.encerradaEm?: string` (ISO); `export const ETAPAS_DISPENSADAS_VIGENTE = [2, 3, 4, 5, 6]`; `export interface NovaLocacaoVigente { locador: Pessoa; locatario: Pessoa; imovelId: string; imovel: string; corretorId: string; contrato: ContratoLocacao; garantia?: GarantiaLocacao }`; `abrirLocacaoVigente(estado: Estado, d: NovaLocacaoVigente, ator: Ator, quando?: string): Resultado`. Exportar `hojeDe(quando: string): string`, `alterar` e `naCobranca` (hoje privados) para a Task 4.

- [ ] **Step 1: Write the failing test**

```ts
test('nasce Ativa, na etapa 8, com 2 a 6 dispensadas', () => {
  const r = abrirLocacaoVigente(vazio(), vigente(), ator, '25/11/2026 10:00')
  if (!r.ok) throw new Error(r.erro)
  const l = r.estado.locacoes[0]!
  expect(l).toMatchObject({ status: 'Ativa', etapa: 8, dispensadas: [2, 3, 4, 5, 6] })
  expect(l.concluidas).toEqual([true, true, true, true, true, true, true, false])
  expect(l.analiseFin).toBeUndefined()
  expect(l.hist[0]!.acao).toBe('Cadastrou contrato já vigente; etapas 2 a 6 dispensadas: contrato anterior ao sistema')
})
test('valida contrato e garantia com as mesmas frases das ações', () => {
  expect(abrirLocacaoVigente(vazio(), { ...vigente(), contrato: { ...contrato(), valor: 0 } }, ator))
    .toEqual({ ok: false, erro: 'Informe o valor do aluguel.' })
  expect(abrirLocacaoVigente(vazio(), { ...vigente(), garantia: { tipo: 'Fiador', detalhe: '', fiadores: [] } }, ator))
    .toEqual({ ok: false, erro: 'Cadastre ao menos um fiador.' })
})
test('encerrar grava encerradaEm com a data do painel', () => {
  const r = encerrarLocacao(estadoCom(ativaComVistoriaSaida()), 'L-2026-0001', ator, '03/12/2026 09:00')
  expect(r.ok && r.estado.locacoes[0]!.encerradaEm).toBe('2026-12-03')
})
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** `abrirLocacaoVigente` monta a locação como `abrirLocacao` faz e reaproveita as validações de `salvarContrato`, `salvarAberturaLocacao` (CPF) e `salvarGarantia`: extraia cada uma para uma função `validar…(): string | null` no mesmo arquivo, para as duas portas darem a mesma frase. `encerrarLocacao` grava `encerradaEm: hojeDe(quando)`.
- [ ] **Step 4: Run** — PASS, e os testes antigos de `acoes-locacao` continuam verdes.
- [ ] **Step 5: Commit** `feat(gestao): locação de contrato já vigente, com etapas dispensadas`

### Task 4: Boleto e segunda via na cobrança

**Files:**
- Modify: `layers/gestao/domain/types.ts`
- Create: `layers/gestao/domain/acoes-cobranca-cliente.ts`
- Test: `layers/gestao/test/domain/boleto-segunda-via.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface BoletoCobranca { documentoId: string; nome: string; linhaDigitavel?: string; anexadoEm: string; anexadoPor: string }
  interface PedidoSegundaVia { pedidoEm: string; pedidoPor: string }
  // Cobranca += boleto?: BoletoCobranca; segundaVia?: PedidoSegundaVia
  anexarBoleto(estado, id, cobrancaId, d: { documentoId: string; nome: string; linhaDigitavel?: string }, ator, quando?): Resultado
  pedirSegundaVia(estado, id, cobrancaId, cliente: Ator, quando?): Resultado
  ```
  `anexadoEm`/`pedidoEm` guardam o rótulo `quando` (`dd/mm/aaaa hh:mm`), como o `hist`.

- [ ] **Step 1: Write the failing test**

```ts
test('anexa boleto com linha digitável só de números', () => {
  const r = anexarBoleto(comCobranca(), ID, 'cb-2026-12', { documentoId: DOC, nome: 'boleto.pdf', linhaDigitavel: '23790.12345 60000.000003 00000.000400 1 99990000150000' }, ator, Q)
  expect(r.ok && cob(r).boleto).toEqual({ documentoId: DOC, nome: 'boleto.pdf', linhaDigitavel: '23790123456000000000300000000400199990000150000', anexadoEm: Q, anexadoPor: 'Paulo' })
})
test('linha digitável com tamanho errado e cobrança paga são recusadas', () => {
  expect(anexarBoleto(comCobranca(), ID, 'cb-2026-12', { documentoId: DOC, nome: 'b.pdf', linhaDigitavel: '123' }, ator, Q))
    .toEqual({ ok: false, erro: 'A linha digitável deve ter 47 ou 48 números.' })
  expect(anexarBoleto(comCobrancaPaga(), ID, 'cb-2026-12', { documentoId: DOC, nome: 'b.pdf' }, ator, Q))
    .toEqual({ ok: false, erro: 'Esta cobrança já está paga.' })
})
test('substituir registra no histórico e atende a segunda via aberta', () => {
  const comPedido = pedirSegundaVia(comBoletoVencido(), ID, 'cb-2026-10', cliente, '05/11/2026 08:00')
  if (!comPedido.ok) throw new Error(comPedido.erro)
  const r = anexarBoleto(comPedido.estado, ID, 'cb-2026-10', { documentoId: DOC2, nome: 'novo.pdf' }, ator, Q)
  expect(r.ok && cob(r, 'cb-2026-10').segundaVia).toBeUndefined()
  expect(r.ok && r.estado.locacoes[0]!.hist[0]!.acao).toBe('Substituiu o boleto de 2026-10 (atendeu o pedido de segunda via)')
})
test('segunda via só em cobrança vencida, não paga, com boleto', () => {
  expect(pedirSegundaVia(comCobranca(), ID, 'cb-2026-12', cliente, Q)).toEqual({ ok: false, erro: 'Esta cobrança ainda não tem boleto.' })
  expect(pedirSegundaVia(comBoletoAVencer(), ID, 'cb-2026-12', cliente, Q)).toEqual({ ok: false, erro: 'O boleto ainda não venceu.' })
})
test('segundo pedido não cria outro nem muda a data (Review Focus 2)', () => {
  const r1 = pedirSegundaVia(comBoletoVencido(), ID, 'cb-2026-10', cliente, '05/11/2026 08:00')
  if (!r1.ok) throw new Error(r1.erro)
  const r2 = pedirSegundaVia(r1.estado, ID, 'cb-2026-10', cliente, '06/11/2026 09:00')
  expect(r2.ok && r2.estado).toBe(r1.estado)
})
test('locação encerrada recusa pedido (Review Focus 4)', () => {
  expect(pedirSegundaVia(encerradaComBoletoVencido(), ID, 'cb-2026-10', cliente, Q)).toEqual({ ok: false, erro: 'Esta locação está encerrada e só aceita consulta.' })
})
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** com `alterar` e `naCobranca`. O pedido repetido devolve `{ ok: true, estado }` com a **mesma referência** antes de chamar `alterar` (é o que o servidor usa para não gravar). Hist: `Anexou o boleto de AAAA-MM`, `Substituiu o boleto de AAAA-MM`, `Pediu a segunda via do boleto de AAAA-MM`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(gestao): boleto anexado à cobrança e pedido de segunda via`

### Task 5: Comprovante enviado pelo cliente

**Files:**
- Modify: `layers/gestao/domain/types.ts`, `layers/gestao/domain/acoes-cobranca-cliente.ts`, `layers/gestao/domain/cobranca.ts`
- Test: `layers/gestao/test/domain/comprovante-cliente.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type EstadoComprovanteCliente = 'pendente' | 'aceito' | 'recusado'
  interface ComprovanteCliente { id: string; documentoId: string; nome: string; valor: number; data: string; enviadoEm: string; enviadoPor: string; estado: EstadoComprovanteCliente; motivo?: string; decididoPor?: string; decididoEm?: string }
  // Cobranca += comprovantesCliente?: ComprovanteCliente[]
  export const MAX_COMPROVANTES_CLIENTE = 20
  enviarComprovanteCliente(estado, id, cobrancaId, d: { documentoId: string; nome: string; valor: unknown; data: string }, cliente: Ator, quando?): Resultado
  aceitarComprovanteCliente(estado, id, cobrancaId, d: { comprovanteId: string; valor: unknown; data: string; forma: string }, ator, quando?): Resultado
  recusarComprovanteCliente(estado, id, cobrancaId, d: { comprovanteId: string; motivo: string }, ator, quando?): Resultado
  // cobranca.ts
  export type SituacaoCliente = SituacaoCobranca | 'em-conferencia'
  export function situacaoParaCliente(c: Cobranca, hoje: string): SituacaoCliente
  ```

- [ ] **Step 1: Write the failing test**

```ts
test('envio cria comprovante pendente e a cobrança fica Em conferência para o cliente', () => {
  const r = enviarComprovanteCliente(comBoleto(), ID, 'cb-2026-11', { documentoId: DOC, nome: 'pix.png', valor: 1500, data: '2026-11-24' }, cliente, Q)
  if (!r.ok) throw new Error(r.erro)
  expect(cob(r, 'cb-2026-11').comprovantesCliente).toEqual([{ id: 'cc-1', documentoId: DOC, nome: 'pix.png', valor: 1500, data: '2026-11-24', enviadoEm: Q, enviadoPor: 'Bia Souza (Área do Cliente)', estado: 'pendente' }])
  expect(situacaoParaCliente(cob(r, 'cb-2026-11'), '2026-11-25')).toBe('em-conferencia')
  expect(situacaoCobranca(cob(r, 'cb-2026-11'), '2026-11-25')).not.toBe('paga')
})
test('um pendente por vez; data futura e valor zero recusados', () => {
  const r = enviarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { documentoId: DOC2, nome: 'b.pdf', valor: 10, data: '2026-11-24' }, cliente, Q)
  expect(r).toEqual({ ok: false, erro: 'Já há um comprovante em conferência para este mês.' })
  expect(enviarComprovanteCliente(comBoleto(), ID, 'cb-2026-11', { documentoId: DOC, nome: 'a.pdf', valor: 0, data: '2026-11-24' }, cliente, Q))
    .toEqual({ ok: false, erro: 'Informe um valor maior que zero.' })
})
test('aceitar registra o pagamento com o comprovante e marca aceito', () => {
  const r = aceitarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-1', valor: 1500, data: '2026-11-24', forma: 'PIX' }, ator, Q)
  if (!r.ok) throw new Error(r.erro)
  const c = cob(r, 'cb-2026-11')
  expect(c.pagamentos?.[0]).toMatchObject({ valor: 1500, forma: 'PIX', comprovante: 'pix.png' })
  expect(c.comprovantesCliente?.[0]).toMatchObject({ estado: 'aceito', decididoPor: 'Paulo', decididoEm: Q })
})
test('aceitar parcial deixa a cobrança parcial; recusar exige motivo', () => {
  const r = aceitarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-1', valor: 500, data: '2026-11-24', forma: 'PIX' }, ator, Q)
  expect(r.ok && situacaoCobranca(cob(r, 'cb-2026-11'), '2026-11-25')).toBe('parcial')
  expect(recusarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-1', motivo: ' ' }, ator, Q))
    .toEqual({ ok: false, erro: 'Informe o motivo da recusa.' })
})
test('recusado libera novo envio e guarda o motivo', () => {
  const r = recusarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-1', motivo: 'Valor não confere' }, ator, Q)
  if (!r.ok) throw new Error(r.erro)
  expect(cob(r, 'cb-2026-11').comprovantesCliente?.[0]).toMatchObject({ estado: 'recusado', motivo: 'Valor não confere' })
  expect(enviarComprovanteCliente(r.estado, ID, 'cb-2026-11', { documentoId: DOC2, nome: 'b.pdf', valor: 1500, data: '2026-11-24' }, cliente, Q).ok).toBe(true)
})
test('decidir comprovante que não está pendente é recusado', () => {
  const aceito = aceitarComprovanteCliente(comComprovantePendente(), ID, 'cb-2026-11', { comprovanteId: 'cc-1', valor: 1500, data: '2026-11-24', forma: 'PIX' }, ator, Q)
  if (!aceito.ok) throw new Error(aceito.erro)
  expect(recusarComprovanteCliente(aceito.estado, ID, 'cb-2026-11', { comprovanteId: 'cc-1', motivo: 'x' }, ator, Q))
    .toEqual({ ok: false, erro: 'Este comprovante já foi conferido.' })
})
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Envio valida com `validarPagamento({ valor, data, forma: 'Outro' }, hojeDe(quando))`. Aceitar chama `registrarPagamento` (comprovante = `nome` do comprovante) e, sobre o estado devolvido, `alterar` para marcar `aceito`: são duas linhas no `hist` ("Registrou o pagamento…", "Aceitou o comprovante do cliente de AAAA-MM"), de propósito — mantém um só caminho de baixa. Motivo: `trim()`, entre 3 e `MOTIVO_MAX` (de `analise-financeira.ts`). Limite: `Limite de comprovantes deste mês atingido. Fale com a imobiliária.`
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(gestao): comprovante do cliente com aceite e recusa`

### Task 6: Fila do Financeiro

**Files:**
- Create: `layers/gestao/domain/fila-cobrancas.ts`
- Test: `layers/gestao/test/domain/fila-cobrancas.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface ItemFila { locacaoId: string; imovel: string; locatario: string; cobrancaId: string; competencia: string; vencimento: string; desde?: string; comprovanteId?: string }
  export interface FilaCobrancas { semBoleto: ItemFila[]; segundaVia: ItemFila[]; comprovantes: ItemFila[] }
  export function filaCobrancas(locacoes: Locacao[]): FilaCobrancas
  ```

- [ ] **Step 1: Write the failing test** — três locações ativas e uma arquivada; assertivas: `semBoleto` só tem cobrança não paga sem `boleto`, ordenada por `vencimento`; `segundaVia` tem `desde = pedidoEm`; `comprovantes` tem um item por comprovante `pendente` com `comprovanteId`; locação arquivada ou encerrada não entra; cobrança paga não entra em nenhum grupo.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(gestao): fila de cobranças do Financeiro`

### Task 7: Recorte por papel e atividades do portal

**Files:**
- Create: `shared/models/portal-gestao.ts`, `layers/gestao/domain/portal-atividades.ts`, `server/mappers/portal-locacao.mapper.ts`
- Test: `test/server/portal-locacao-recorte.test.ts` (é o guardrail do recorte)

**Interfaces:**
- Produces (`shared/models/portal-gestao.ts`):
  ```ts
  export type PapelPortal = 'inquilino' | 'proprietario' | 'fiador'
  export const ROTULO_PAPEL: Record<PapelPortal, string> = { inquilino: 'Inquilino', proprietario: 'Proprietário', fiador: 'Fiador' }
  export interface ImovelPortal { titulo: string; endereco: string; tipo: string | null; bairro: string | null; cidade: string | null; foto: string | null }  // endereco = texto `l.imovel` digitado no painel; `properties.location` é coluna interna e não entra
  export interface ContratoPortal { inicio: string; fim: string; diaVencimento: number; valor: number }
  export interface DocumentoPortal { id: string; nome: string; categoria: string; tamanho: number }
  export interface AtividadePortal { acao: string; quando: string }
  interface BasePortal { id: string; papel: PapelPortal; imovel: ImovelPortal; encerrada: boolean; contrato: ContratoPortal | null; documentos: DocumentoPortal[]; atividades: AtividadePortal[] }
  export interface CobrancaInquilino { id: string; competencia: string; vencimento: string; valor: number; atualizado: number; saldo: number; situacao: SituacaoCliente; boleto: { nome: string; linhaDigitavel: string | null } | null; segundaViaPedidaEm: string | null; comprovantes: { id: string; nome: string; valor: number; data: string; estado: EstadoComprovanteCliente; motivo: string | null }[] }
  export interface LocacaoInquilino extends BasePortal { papel: 'inquilino'; cobrancas: CobrancaInquilino[] }
  export interface LocacaoProprietario extends BasePortal { papel: 'proprietario'; taxaPct: number; cobrancas: { id: string; competencia: string; vencimento: string; valor: number; situacao: 'paga' | 'aberta' | 'atrasada' }[]; repasses: { competencia: string; aluguel: number; taxa: number; repassado: number; data: string | null; feito: boolean }[] }
  export interface LocacaoFiador extends BasePortal { papel: 'fiador'; situacao: { emDia: boolean; mesesEmAtraso: number; valorEmAtraso: number } }
  export type LocacaoPortal = LocacaoInquilino | LocacaoProprietario | LocacaoFiador
  export interface ResumoLocacaoPortal { id: string; papel: PapelPortal; imovel: string; encerrada: boolean }
  ```
- `portal-atividades.ts`: `export function atividadesDoPapel(hist: EventoHistorico[], papel: PapelPortal, limite = 20): AtividadePortal[]` — allowlist por prefixo:
  - inquilino: `Gerou a cobrança`, `Anexou o boleto`, `Substituiu o boleto`, `Registrou o pagamento`, `Registrou pagamento parcial`, `Aceitou o comprovante`, `Recusou o comprovante`, `Renovou`, `Encerrou`
  - proprietario: `Gerou a cobrança`, `Registrou o pagamento`, `Registrou pagamento parcial`, `Registrou o repasse`, `Renovou`, `Encerrou`
  - fiador: `Renovou`, `Encerrou`
- Mapper: `export function paraPapel(l: Locacao, papel: PapelPortal, ctx: { hoje: string; encargos: EncargosConfig; imovel: ImovelPortal; documentos: DocumentoPortal[] }): LocacaoPortal`. Proprietário: `parcial` vira `atrasada` se vencida, senão `aberta`. Fiador: `valorEmAtraso` = soma de `devidoDaCobranca(c, hoje, encargos).saldo` das vencidas não pagas; `mesesEmAtraso` = quantas.

- [ ] **Step 1: Write the failing test** — uma locação completa (CPF, telefone e e-mail das duas partes e de um fiador, taxa 10%, cobrança vencida com boleto e comprovante pendente, uma paga com repasse feito):

```ts
const json = (p: PapelPortal) => JSON.stringify(paraPapel(loc, p, ctx))
test.each(['inquilino', 'proprietario', 'fiador'] as const)('%s não recebe dado pessoal de ninguém', (p) => {
  for (const v of [loc.locador.cpf, loc.locatario.cpf, loc.locador.email, loc.locatario.telefone, FIADOR.cpf, FIADOR.email]) expect(json(p)).not.toContain(v)
  expect(json(p)).not.toMatch(/"quem"|"cpf"|"telefone"|"email"/)
})
test('inquilino nunca recebe taxa nem repasse', () => expect(json('inquilino')).not.toMatch(/taxa|repass/i))
test('fiador nunca recebe boleto, taxa, repasse, multa nem juros', () => expect(json('fiador')).not.toMatch(/boleto|linhaDigitavel|taxa|repass|multa|juros|comprovante/i))
test('proprietário nunca recebe multa, juros nem comprovante do inquilino', () => expect(json('proprietario')).not.toMatch(/multa|juros|atualizado|comprovante|boleto/i))
test('inquilino vê valor atualizado e Em conferência', () => {
  const p = paraPapel(loc, 'inquilino', ctx) as LocacaoInquilino
  expect(p.cobrancas.find((c) => c.id === 'cb-2026-10')).toMatchObject({ situacao: 'em-conferencia', atualizado: expect.any(Number) })
})
test('fiador vê meses e valor em atraso', () => {
  const esperado = devidoDaCobranca(cobVencida, ctx.hoje, ctx.encargos).saldo
  expect((paraPapel(loc, 'fiador', ctx) as LocacaoFiador).situacao).toEqual({ emDia: false, mesesEmAtraso: 1, valorEmAtraso: esperado })
  expect(esperado).toBeGreaterThan(cobVencida.valor) // multa e juros entram no total, sem aparecer separados
})
test('atividades filtradas e sem autor', () => {
  expect(atividadesDoPapel([{ acao: 'Registrou o repasse de 2026-09 (PIX)', quem: 'Paulo', quando: Q }], 'inquilino')).toEqual([])
  expect(atividadesDoPapel([{ acao: 'Anexou o boleto de 2026-12', quem: 'Paulo', quando: Q }], 'inquilino')).toEqual([{ acao: 'Anexou o boleto de 2026-12', quando: Q }])
})
```

(`ctx.encargos = ENCARGOS_PADRAO`; `cobVencida` é a cobrança de 2026-10 da fixture.)

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** por allowlist; nenhum spread de `Locacao` ou `Cobranca`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(portal): recorte da locação por papel, com guardrail`

---

## Fase 2 — Banco e mapper

### Task 8: Migration 0065

**Files:**
- Create: `supabase/migrations/0065_gestao_portal.sql`
- Test: `test/server/gestao-portal-migration-guardrail.test.ts` (no estilo de `gestao-documentos-migration-guardrail.test.ts`, lendo o SQL)

**Interfaces:**
- Produces: tabela `public.gestao_portal_vinculos (id uuid pk default gen_random_uuid(), tenant_id uuid not null, locacao_id text not null, papel text not null check (papel in ('inquilino','proprietario','fiador')), pessoa_ref text not null check (pessoa_ref ~ '^(locatario|locador|fiador:[0-2])$'), portal_user_id uuid not null references public.portal_users(id) on delete cascade, criado_por text not null, created_at timestamptz not null default now(), foreign key (tenant_id, locacao_id) references public.gestao_locacoes(tenant_id, id) on delete cascade, unique (tenant_id, locacao_id, pessoa_ref))`; índice `(tenant_id, portal_user_id)`. `gestao_documentos.visivel_cliente boolean not null default false`. `gestao_locacoes.encerrada_em date` + índice parcial `where encerrada_em is not null`.

- [ ] **Step 1: Write the failing test** — o SQL contém: `enable row level security` na tabela nova; `revoke all on public.gestao_portal_vinculos from anon, authenticated`; nenhum `create policy`; `if not exists` em toda criação de tabela, coluna e índice; `unique (tenant_id, locacao_id, pessoa_ref)`; FK composta para `gestao_locacoes`.
- [ ] **Step 2: Run** — FAIL (arquivo não existe).
- [ ] **Step 3: Implement** com o agente `migration-author`, se disponível. Comentário no topo: por que tabela e não jsonb (o portal procura "minhas locações" pelo usuário), por que `pessoa_ref` é a chave única (trocar o e-mail não move o acesso; uma pessoa da locação tem um acesso), por que `encerrada_em` vira coluna (o cron de retenção filtra por ela).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(db): 0065 vínculos do portal com a locação do gestão`

### Task 9: Zod do mapper e recorte do painel

**Files:**
- Modify: `server/mappers/gestao-locacao.ts`, `server/repositories/gestao-locacao.repository.ts` (se monta colunas à mão), `server/utils/gestao-locacao-servico.ts` (`resposta`)
- Test: `test/server/gestao-locacao-mapper.test.ts` (estender)

**Interfaces:**
- Consumes: tipos das Tasks 2 a 5.
- Produces: `locacaoSchema` aceita `garantia.fiadores` (`z.array(pessoaSchema).max(3)`), `dispensadas` (`z.array(z.number().int().min(2).max(6)).max(5)`), `encerradaEm`, `expurgadaEm` (iso, Task 24), e na cobrança `boleto` (linha digitável `/^\d{47,48}$/`, `documentoId` uuid), `comprovantesCliente` (`max(20)`), `segundaVia`. `GestaoLocacaoRow.encerrada_em: string | null`, preenchida por `toLocacaoRow`. `paraPerfil(l, verValores, verContrato = false, verCobrancas = false)`; tipo novo `LocacaoCobrancas` = sem `contrato.valor`, `contrato.taxaPct` e `repasse`, com `valor`, `pagamentos`, `boleto`, `comprovantesCliente` e `segundaVia` nas cobranças. `resposta()` passa `c.cobrancasAluguel`.

- [ ] **Step 1: Write the failing test**

```ts
test('linha antiga sem os campos novos continua lendo', () => expect(() => toLocacaoModel(rowAntiga())).not.toThrow())
test('encerrada_em vem de encerradaEm', () => expect(toLocacaoRow({ ...loc, encerradaEm: '2026-12-03' }, T).encerrada_em).toBe('2026-12-03'))
test('linha digitável com letra não grava', () => expect(() => toLocacaoRow(comBoleto('2379x'), T)).toThrow())
test('só cobranças: vê valor, boleto e comprovante; não vê taxa nem repasse', () => {
  const p = JSON.stringify(paraPerfil(locCompleta, false, false, true))
  expect(p).toContain('"boleto"'); expect(p).toContain('"comprovantesCliente"')
  expect(p).not.toMatch(/taxaPct|"repasse"/)
})
test('sem valores e sem cobranças: nada de boleto, comprovante nem segunda via', () => {
  expect(JSON.stringify(paraPerfil(locCompleta, false))).not.toMatch(/boleto|comprovantesCliente|segundaVia/)
})
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** `semValores` continua sendo a base (allowlist); a variante de cobranças acrescenta campos a ela, não parte de `Locacao`.
- [ ] **Step 4: Run** — PASS, e `gestao-locacao-servico.test.ts` verde.
- [ ] **Step 5: Commit** `feat(gestao): mapper da locação com boleto, comprovante e recorte de cobranças`

---

## Fase 3 — Servidor do gestão

### Task 10: Ações novas no despachante e abertura de contrato vigente

**Files:**
- Modify: `server/utils/gestao-locacao-acoes.ts`, `server/utils/gestao-locacao-servico.ts`
- Create: `server/api/gestao/locacoes/vigente.post.ts`
- Test: `test/server/gestao-locacao-servico.test.ts`, `test/server/gestao-locacao-acoes.test.ts` (estender)

**Interfaces:**
- Consumes: Tasks 1 a 5, 9.
- Produces: em `ACOES_LOCACAO`: `anexarBoleto` (`schema { cobrancaId, documentoId: uuid, linhaDigitavel?: string.max(60) }`), `aceitarComprovanteCliente` (`{ cobrancaId, comprovanteId: max(20), valor: unknown, data: iso, forma: max(20) }`), `recusarComprovanteCliente` (`{ cobrancaId, comprovanteId, motivo: max(MOTIVO_MAX) }`), todas com `permissao: () => ['valores', 'cobrancasAluguel']`. `salvarGarantia` aceita `fiadores`. `DefAcao.documento?: true`: depois da permissão, o servidor carrega o documento por `documentoId` (tenant, `alvo_tipo = 'locacao'`, `alvo_id = id`, categoria `financeiro`, confirmado, fora da lixeira) e substitui `nome` pelo do banco; senão 422 `Envie o arquivo do boleto antes de anexar.`. Encargos lidos também para `aceitarComprovanteCliente`. `abrirVigente(ctx, corpo): Promise<RespostaLocacao>`, exige `criar` e `valores`; extraia de `abrir` a validação de corretor e imóvel para `resolverCorretorEImovel(ctx, d)`.

- [ ] **Step 1: Write the failing tests** (no padrão de `gestao-locacao-servico.test.ts`, com `memoriaSupabase`):
  - recepção (padrão) recebe 403 em `anexarBoleto`; jurídico grava; corretor recebe 403.
  - `anexarBoleto` com `documentoId` de outra locação, de outro tenant ou na lixeira → 422, e o `nome` gravado é o do banco mesmo se o corpo mandar `nome: 'x.exe'`.
  - `vigente.post` sem `valores` → 403; com tudo → 201, `status: 'Ativa'`, `dispensadas` presente; `imovelId` de outro tenant → 422.
  - `aceitarComprovanteCliente` com versão defasada → 409 com `MSG_VERSAO`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(gestao): ações de boleto e comprovante, e abertura de contrato vigente`

### Task 11: Liberar e revogar a Área do Cliente

**Files:**
- Create: `server/mappers/gestao-portal-vinculo.ts`, `server/repositories/gestao-portal-vinculo.repository.ts`, `server/utils/gestao-portal-acesso.ts`, `server/api/gestao/locacoes/[id]/portal.get.ts`, `[id]/portal.post.ts`, `[id]/portal/[vinculoId].delete.ts`
- Test: `test/server/gestao-portal-acesso.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // mapper
  export interface VinculoPortal { id: string; locacaoId: string; papel: PapelPortal; pessoaRef: PessoaRef; portalUserId: string; criadoPor: string; criadoEm: string }
  export type PessoaRef = 'locatario' | 'locador' | `fiador:${0 | 1 | 2}`
  export const papelDaPessoa = (r: PessoaRef): PapelPortal  // locatario→inquilino, locador→proprietario, fiador:n→fiador
  // repository (db sempre 1º argumento, tenantId sempre no where)
  criarVinculo(db, tenantId, v: Omit<VinculoPortal, 'id' | 'criadoEm'>): Promise<VinculoPortal | 'duplicado'>
  removerVinculo(db, tenantId, locacaoId: string, vinculoId: string): Promise<boolean>
  listarVinculosDaLocacao(db, tenantId, locacaoId): Promise<VinculoPortal[]>
  listarVinculosDoCliente(db, tenantId, portalUserId): Promise<VinculoPortal[]>
  // util
  export interface AcessoPessoa { pessoaRef: PessoaRef; papel: PapelPortal; nome: string; email: string | null; vinculoId: string | null; motivoBloqueio: string | null }
  listarAcessos(ctx: ContextoGestao, locacaoId: string): Promise<AcessoPessoa[]>
  liberarAcesso(ctx: ContextoGestao, locacaoId: string, pessoaRef: PessoaRef): Promise<AcessoPessoa[]>
  revogarAcesso(ctx: ContextoGestao, locacaoId: string, vinculoId: string): Promise<AcessoPessoa[]>
  ```
  Permissão `convidar` (`exigirPermissao`). Locação carregada com `buscarLocacao(..., escopo(ctx))`: corretor sem a locação → 404.

- [ ] **Step 1: Write the failing tests**
  - pessoa sem e-mail → `motivoBloqueio: 'Cadastre o e-mail para liberar o acesso.'`, e `liberarAcesso` → 422 com a mesma frase (Review Focus 5).
  - e-mail sem `portal_user` no tenant → chama `convidarClientePortal` (fake) com `{ name, email, doc: cpf, phone }` e grava o vínculo com `papel` derivado.
  - e-mail que já é `portal_user` com conta → **não** chama `convidarClientePortal`; envia `emailAcessoLiberado`; grava o vínculo (Review Focus 1).
  - mesma pessoa liberada como locador numa locação e fiador noutra → um `portal_user`, dois vínculos.
  - `convidarClientePortal` lança 409 (e-mail de membro do painel) → a frase dele sobe e nenhum vínculo é gravado.
  - trocar `locatario.email` depois de liberar → `listarAcessos` ainda mostra o vínculo para `locatario`, com o e-mail do `portal_user`, não o novo (Review Focus 5).
  - toda chamada a `gestao_portal_vinculos` tem `eq('tenant_id', …)` (`hadEq`).
  - revogar apaga só o vínculo; o `portal_user` continua.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Origem dos links por `portalOrigin(service, tenant)` e `urlDefinirSenha`/`urlLoginPortal`, como `server/api/admin/portal-users.post.ts`. Remetente por `remetenteDoTenant`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(gestao): liberar e revogar a Área do Cliente por pessoa da locação`

### Task 12: Documento visível ao cliente

**Files:**
- Modify: `layers/gestao/domain/documentos.ts`, `server/mappers/gestao-documento.ts`, `server/repositories/gestao-documento.repository.ts`, `server/utils/gestao-documentos.ts`
- Create: `server/api/gestao/documentos/[id]/visibilidade.post.ts`
- Test: `test/server/gestao-documentos.test.ts` (estender)

**Interfaces:**
- Produces: `visivelPorPadrao(d: { alvoTipo: 'venda' | 'locacao'; categoria: CategoriaDocumento; requisito: string | null }): boolean` (regra da tabela de decisões); `DocumentoGestao.visivelCliente: boolean`; `COLUNAS_DOCUMENTO` inclui `visivel_cliente`; `criarDocumentoPendente` grava o padrão; `definirVisivelCliente(db, tenantId, id, visivel: boolean): Promise<DocumentoGestao | null>`; `listarVisiveisAoCliente(db, tenantId, locacaoId): Promise<DocumentoGestao[]>` (só `alvo_tipo = 'locacao'`, confirmados, fora da lixeira, `visivel_cliente = true`, categoria diferente de `financeiro`); `alterarVisibilidade(ctx: CtxDocs, id: string, visivel: unknown): Promise<DocumentoGestao>`, permissão `enviarDocs`, 422 para venda.

- [ ] **Step 1: Write the failing tests**: padrão por categoria (`vistoria` true, `locacao` sem requisito true, `locacao:garantia` false, `pessoas` false, venda sempre false); corretor alheio → 404; venda → 422 `Só documentos de locação aparecem na Área do Cliente.`; `listarVisiveisAoCliente` nunca devolve `financeiro` mesmo com a chave ligada.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(gestao): chave visível ao cliente nos documentos da locação`

### Task 13: Financeiro com fila para quem só tem "Cobranças do aluguel"

**Files:**
- Modify: `server/utils/gestao-leituras.ts` (`financeiro`), `layers/gestao/domain/financeiro.ts` (`RespostaFinanceiro`)
- Test: `test/server/gestao-leituras.test.ts`, `test/server/financeiro-guardrail.test.ts` (estender)

**Interfaces:**
- Consumes: `filaCobrancas` (Task 6), sobre `listarTodasLocacoes` (já usada em `financeiro`).
- Produces: `RespostaFinanceiro` ganha `fila: FilaCobrancas`; `export type RespostaFinanceiroCobrancas = { fila: FilaCobrancas; truncado: boolean }`; `financeiro(ctx, competencia): Promise<RespostaFinanceiro | RespostaFinanceiroCobrancas>` — `valores`: tudo + fila; só `cobrancasAluguel`: só fila; nenhum: 403.

- [ ] **Step 1: Write the failing test**: recepção com `cobrancasAluguel = sim` recebe exatamente as chaves `['fila', 'truncado']` e o JSON não contém `comissao`, `repasse` nem `taxa`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(gestao): fila de cobranças no Financeiro, sem comissão para quem só cobra`

---

## Fase 4 — Telas do gestão

Sem teste de unidade de componente (o repo não monta Vue no Vitest). Cada task termina com `pnpm typecheck`, conferência no navegador (`pnpm dev`, `/gestao` da conta `demo`, perfis Dono e Recepção) e print.

### Task 14: Nova locação "Contrato já vigente" e stepper

**Files:** `GestaoNovaLocacaoModal.vue`, `GestaoStepper.vue`, `useGestaoStore.ts` (`abrirLocacaoVigente(dados): Promise<{ ok: true; id: string } | { ok: false; erro: string }>` chamando `POST /api/gestao/locacoes/vigente`), `pages/gestao/locacao/[id].vue`.

- [ ] **Step 1:** Opção "Contrato já vigente" no modal, visível só com `capacidades.criar && capacidades.valores`. Campos: partes (nome, CPF, telefone, e-mail), imóvel, corretor, valor, dia de vencimento, início, fim, reajuste, taxa, garantia (com fiadores via o componente da Task 15). Erro do servidor no topo do modal.
- [ ] **Step 2:** Stepper: etapa em `dispensadas` com rótulo "Dispensada" e dica "Contrato anterior ao sistema"; o painel da etapa continua aceitando documentos.
- [ ] **Step 3:** Conferir no navegador: cria, cai em "Acompanhamento", status "Ativa". Print.
- [ ] **Step 4: Commit** `feat(gestao): tela de contrato já vigente e etapas dispensadas no stepper`

### Task 15: Garantia com fiadores e acesso ao portal por pessoa

**Files:** `GestaoLocacaoGarantia.vue`, `GestaoLocacaoPessoa.vue`, Create `GestaoAcessoPortal.vue`, `useGestaoStore.ts` (`acessosPortal(locacaoId)`, `liberarAcessoPortal(locacaoId, pessoaRef)`, `revogarAcessoPortal(locacaoId, vinculoId)`), `pages/gestao/locacao/[id].vue`.

- [ ] **Step 1:** Garantia "Fiador": lista de até 3 fiadores (nome, CPF, telefone, e-mail, com `GestaoCampoTelefone`); outros tipos mostram só "detalhe".
- [ ] **Step 2:** `GestaoAcessoPortal` ao lado de locatário, locador e cada fiador: "Liberar Área do Cliente" / "Acesso liberado · Revogar", desabilitado com `motivoBloqueio`. Só com `capacidades.convidar` e flag `portal` ligada (ler de `/api/recursos/gestao` ou do que a sessão já traz; se não houver, endpoint `portal.get` devolve `{ portalLigado: false }` e o componente some). Revogar pede confirmação.
- [ ] **Step 3:** Conferir no navegador com e-mail de teste próprio. Print.
- [ ] **Step 4: Commit** `feat(gestao): fiadores na garantia e acesso à Área do Cliente por pessoa`

### Task 16: Cobrança com boleto, comprovante e documento visível

**Files:** `GestaoLocacaoCobrancas.vue`, `GestaoRecebimentoModal.vue` (aceita `inicial?: { valor: number; data: string; comprovante: string }`), Create `GestaoBoletoModal.vue`, `GestaoRecusaComprovanteModal.vue`; `GestaoDocumentoItem.vue`; `useGestaoStore.ts` (`anexarBoleto`, `aceitarComprovanteCliente`, `recusarComprovanteCliente`, `alterarVisibilidadeDocumento`).

- [ ] **Step 1:** Na cobrança: "Anexar boleto" / "Substituir boleto" (upload por `subirComprovante`-like com categoria `financeiro`, devolvendo `documentoId`; linha digitável opcional); selos "Boleto anexado", "Segunda via pedida em dd/mm", "Comprovante a conferir". Botões só com `capacidades.cobrancasAluguel`.
- [ ] **Step 2:** Comprovante pendente: "Ver", "Aceitar" (abre `GestaoRecebimentoModal` com valor e data do comprovante e forma `PIX`), "Recusar" (motivo obrigatório).
- [ ] **Step 3:** `GestaoDocumentoItem` de locação: chave "Visível ao cliente" (só com `enviarDocs`).
- [ ] **Step 4:** Conferir no navegador: anexar, substituir, aceitar parcial e total, recusar. Print.
- [ ] **Step 5: Commit** `feat(gestao): boleto, conferência de comprovante e visibilidade ao cliente na locação`

### Task 17: Fila no Financeiro

**Files:** Create `GestaoFilaCobrancas.vue`; Modify `pages/gestao/financeiro.vue`, `GestaoFinanceiroPendencias.vue` se a fila entrar ao lado.

- [ ] **Step 1:** Três grupos ("Sem boleto", "Segunda via pedida", "Comprovante a conferir") com contagem, linha clicável que abre a locação na cobrança (`/gestao/locacao/L-…#cb-AAAA-MM`). Quem só tem `cobrancasAluguel` vê só a fila.
- [ ] **Step 2:** Conferir com Dono e com Recepção com a chave ligada. Print.
- [ ] **Step 3: Commit** `feat(gestao): fila de cobranças na tela do Financeiro`

---

## Fase 5 — Servidor do portal

### Task 18: Contexto, lista e detalhe

**Files:**
- Create: `server/utils/portal-gestao.ts`, `server/api/portal/locacoes/index.get.ts`, `[id].get.ts`
- Modify: `server/repositories/property.repository.ts` (`imovelParaPortal`)
- Test: `test/server/portal-gestao.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface CtxPortal { db: Client; tenant: Tenant; portalUserId: string; nome: string; temGestao: boolean }
  contextoPortal(event: H3Event): Promise<CtxPortal>          // requirePortalUser + serviceSupabase + flag gestao
  exigirVinculo(ctx: CtxPortal, locacaoId: string, papel: unknown): Promise<{ vinculo: VinculoPortal; item: LocacaoVersionada }>  // LocacaoVersionada = o que buscarLocacao devolve; 404 igual para tudo
  minhasLocacoes(ctx: CtxPortal): Promise<ResumoLocacaoPortal[]>
  detalhe(ctx: CtxPortal, locacaoId: string, papel: unknown): Promise<LocacaoPortal>
  imovelParaPortal(db, tenantId, imovelId): Promise<ImovelPortal | null>  // select 'title, type, neighborhood, city, property_images(url_sm, url, is_cover, position)'
  ```
- [ ] **Step 1: Write the failing tests**: sem flag `gestao` → `minhasLocacoes` = `[]` sem tocar `gestao_locacoes`; vínculo de outro `portal_user` → 404; papel diferente do vínculo → 404; id malformado → 404; toda query com `tenant_id`; imóvel apagado do catálogo → `imovel.titulo` = texto `l.imovel`, `foto: null`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Encargos de `encargosDaConfig(lerSettings(...))`, `hoje` de `hojeISO(agoraBrasil())`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(portal): lista e detalhe das locações a partir do vínculo`

### Task 19: Boleto, documentos, comprovante e segunda via

**Files:**
- Create: `server/utils/portal-arquivos.ts`, `server/api/portal/locacoes/[id]/boleto.post.ts`, `[id]/documentos/[docId].post.ts`, `[id]/comprovante.post.ts`, `[id]/comprovante/confirmar.post.ts`, `[id]/comprovante/baixar.post.ts` (`{ cobrancaId, comprovanteId }`), `[id]/segunda-via.post.ts`
- Test: `test/server/portal-acoes.test.ts`

**Interfaces:**
- Consumes: `validarEnvio`, `caminhoDoDocumento`, `inspecionarBytes`, `caminhoPertenceAoTenant`, `BUCKET_GESTAO_DOCS`, `VALIDADE_DOWNLOAD_SEGUNDOS` (de `gestao-documento-regras.ts`); `criarDocumentoPendente`, `confirmarVersao`, `obterDocumento`; ações das Tasks 4 e 5; `gravarLocacao`.
- Produces:
  ```ts
  urlDoBoleto(ctx, locacaoId, cobrancaId): Promise<{ url: string }>                    // só inquilino
  urlDoDocumento(ctx, locacaoId, papel, docId): Promise<{ url: string }>             // visível, da locação, confirmado, fora da lixeira, não financeiro
  urlDoComprovante(ctx, locacaoId, cobrancaId, comprovanteId): Promise<{ url: string }>  // só inquilino; o documentoId sai do comprovante gravado, nunca do corpo
  iniciarComprovante(ctx, locacaoId, b: { cobrancaId; nome; tamanho; mime }): Promise<{ documentoId; uploadUrl; token }>
  confirmarComprovante(ctx, locacaoId, b: { cobrancaId; documentoId; valor; data }): Promise<LocacaoInquilino>
  pedirSegundaViaPortal(ctx, locacaoId, cobrancaId): Promise<{ pedidoEm: string }>
  ```
  Ator do cliente: `{ nome: \`${ctx.nome} (Área do Cliente)\` }`. `enviadoPor` do documento: o mesmo texto. Gravação por `gravarLocacao` (a mesma de `agir`) com até 3 tentativas quando ela acusa versão defasada, relendo com `buscarLocacao` a cada uma; depois 409 `Não foi possível registrar agora. Tente de novo.`

- [ ] **Step 1: Write the failing tests**
  - proprietário e fiador pedindo boleto ou comprovante → 404; inquilino de outra locação → 404 (é o "download cruzado" em unidade).
  - documento com `visivel_cliente = false`, de outra locação ou `financeiro` → 404.
  - `iniciarComprovante` em cobrança paga ou locação encerrada → 422 **antes** de emitir URL (nenhum `createSignedUploadUrl` chamado) (Review Focus 4).
  - `confirmarComprovante` com bytes de `.exe` → 422 e objeto removido; com PDF válido → comprovante `pendente` gravado.
  - conflito de versão na primeira gravação e sucesso na segunda → um só comprovante, e a edição do painel feita entre as duas preservada (Review Focus 3).
  - `pedirSegundaViaPortal` duas vezes → uma escrita só e o mesmo `pedidoEm` (Review Focus 2).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(portal): boleto, documentos, comprovante e segunda via pelo vínculo`

### Task 20: Avisos por e-mail

**Files:**
- Modify: `server/utils/email-templates.ts`, `server/utils/gestao-locacao-servico.ts` (depois de `agir` gravar)
- Create: `server/utils/portal-avisos.ts`
- Test: `test/server/portal-avisos.test.ts`, `test/server/mailer.test.ts` (templates)

**Interfaces:**
- Produces: `emailBoletoDisponivel(d: { nomeImobiliaria; nomeCliente; competencia; vencimento; link }): CorpoEmail`, `emailComprovanteAceito(d: { nomeImobiliaria; nomeCliente; competencia; link })`, `emailComprovanteRecusado(d: { nomeImobiliaria; nomeCliente; competencia; motivo; link })`; `avisarCliente(ctx: ContextoGestao, acao: string, antes: Locacao, depois: Locacao, dados: unknown): Promise<void>` — destinatários: `portal_users` ativos com vínculo `papel = 'inquilino'` naquela locação; link `<portalOrigin>/area-cliente/financeiro`. Falha de envio só vai ao log (`logError('portal.aviso', …)`), nunca derruba a ação.
- [ ] **Step 1: Write the failing tests**: `anexarBoleto` com dois inquilinos vinculados → dois envios; sem vínculo → nenhum; `recusarComprovanteCliente` → e-mail contém o motivo escapado por `esc`; `enviarEmail` lançando → `agir` ainda devolve a locação.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Assunto: "Boleto de MM/AAAA disponível", "Pagamento de MM/AAAA confirmado", "Comprovante de MM/AAAA não aceito".
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(portal): e-mails de boleto disponível e conferência do comprovante`

---

## Fase 6 — Portal (telas)

Conferir cada task no navegador em `http://localhost:3000/area-cliente?tenant=demo`, desktop e 375 px, tema claro e escuro, com os prints do mockup (`prints.zip`) como referência de estrutura.

### Task 21: Tema sem piscar, layout e seleção

**Files:**
- Create: `shared/tema-gestao.ts` (`CHAVE_TEMA_GESTAO = 'gestao_tema'`, `SCRIPT_TEMA_GESTAO: string`, o mesmo `try{…}` que hoje está dentro de `GESTAO_SPLASH_HTML`), `app/composables/usePortalLocacao.ts`, `shared/utils/segunda-via.ts`, `app/components/portal/{PortalMenu,PortalSeletores,PortalSino,PortalContato,PortalVazio}.vue`
- Modify: `server/utils/gestao-splash.ts` (usar `SCRIPT_TEMA_GESTAO`), `app/layouts/portal.vue`, `app/pages/area-cliente/login.vue`
- Test: `test/shared/segunda-via.test.ts`, `test/server/gestao-splash.test.ts` (se existir, garantir que o script continua no HTML)

**Interfaces:**
- Produces:
  ```ts
  usePortalLocacao(): { lista: Ref<ResumoLocacaoPortal[]>; selecionada: ComputedRef<ResumoLocacaoPortal | null>; detalhe: Ref<LocacaoPortal | null>; trocar(id: string, papel: PapelPortal): Promise<void>; recarregar(): Promise<void>; pendente: Ref<boolean> }
  // seleção na query (?l=L-2026-0001&p=inquilino); sem query, a primeira locação não encerrada
  export interface DadosSegundaVia { nome: string; imovel: string; codigo: string; competencia: string; vencimento: string; valorAtualizado: number }
  export function mensagemSegundaVia(d: DadosSegundaVia): string
  export function linkSegundaVia(whatsapp: string | null, d: DadosSegundaVia): string | null  // null sem número
  ```
  Texto exato: `Olá! Sou {nome}, inquilino(a) do imóvel {imovel} (locação {codigo}). Peço a segunda via do boleto de {MM/AAAA}, vencido em {dd/mm/aaaa}. Valor atualizado hoje: {R$ 0.000,00}. Obrigado(a)!`. Número: só dígitos; 10 ou 11 dígitos ganham `55` na frente.
- [ ] **Step 1: Write the failing test** de `segunda-via`: `mensagemSegundaVia` devolve o texto exato acima (valor em `R$ 1.531,50`, mês `10/2026`, data `10/10/2026`); `linkSegundaVia('(11) 99999-8888', d)` é `https://wa.me/5511999998888?text=` + `encodeURIComponent(texto)`; `'5511999998888'` não ganha outro `55`; `null` ou `''` → `null`. A ausência de CPF é garantida pela assinatura (`DadosSegundaVia` não tem campo de documento).
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement.** **Step 4: Run** — PASS.
- [ ] **Step 5:** Layout: classe `gestao-tema` na raiz, CSS `~~/layers/gestao/app/assets/gestao-tema.css`, `useHead({ script: [{ innerHTML: SCRIPT_TEMA_GESTAO, tagPosition: 'head' }] })`, alternador de tema por `useGestaoTema`. Menu lateral (Visão geral, Meu imóvel, Financeiro, Documentos, Solicitações; cartão "Precisa de ajuda?"; Ajuda), gaveta no celular, logo `tenant.logoUrl` (sem logo: nome da imobiliária), seletor "Visualizando como" só com mais de um papel, seletor de imóvel só com mais de uma locação, sino com `atividades` (lidas guardadas no `localStorage`, chave `portal_atividades_vistas`), menu do avatar com "Sair". Cabeçalho no celular sem encavalar (breadcrumb some abaixo de 640 px).
- [ ] **Step 6:** Conferir: recarregar com tema escuro não pisca branco (gravação de tela ou print logo após o reload). Print desktop e celular.
- [ ] **Step 7: Commit** `feat(portal): layout novo com tema do gestão e logo da imobiliária`

### Task 22: Páginas

**Files:** Rewrite `app/pages/area-cliente/index.vue`; Create `imovel.vue`, `financeiro.vue`, `documentos.vue`, `solicitacoes.vue`, `ajuda.vue`, `app/components/portal/{PortalCobrancaInquilino,PortalComprovanteModal,PortalExtratoRepasses,PortalSituacaoFiador}.vue`. Todas com `definePageMeta({ layout: 'portal', middleware: 'portal' })`.

- [ ] **Step 1:** Visão geral por papel (cartões do mockup: próximo aluguel / próximo repasse / situação), imóvel ao lado, atividades recentes. `PortalVazio` com "Nenhum contrato disponível" quando a lista vem vazia.
- [ ] **Step 2:** Financeiro do inquilino: em aberto primeiro; boleto (baixar por `boleto.post`), linha digitável com botão copiar, "Enviar comprovante" (modal: arquivo, valor e data pré-preenchidos com `saldo` e hoje; sobe pelo PUT na `uploadUrl`, depois `confirmar`), estado do comprovante com motivo da recusa e link para rever o arquivo enviado (`comprovante/baixar.post`), "Pedir segunda via" como `<a :href="linkSegundaVia(...)" target="_blank" rel="noopener">` que dispara `segunda-via.post` no `@click` sem `await` antes de abrir; falha do registro mostra aviso com "Tentar de novo"; sem WhatsApp mostra o e-mail. Nada disso em locação encerrada. Proprietário: extrato de repasses por mês e situação dos meses. Fiador: situação.
- [ ] **Step 3:** Meu imóvel, Documentos (baixar por `documentos/[docId].post`), Solicitações e Ajuda com `PortalContato` (WhatsApp e e-mail da imobiliária, de `useTenant()`).
- [ ] **Step 4:** Conferir os três papéis com uma conta que tenha dois papéis. Prints.
- [ ] **Step 5: Commit** `feat(portal): visão geral, financeiro, imóvel, documentos e contato por papel`

---

## Fase 7 — Fechamento

### Task 23: Remover o caminho antigo e trocar o guardrail do portal

**Files:**
- Delete: `server/api/portal/contratos/**`, `server/api/portal/documentos/**`, `app/pages/area-cliente/contratos/[id].vue`, `app/components/portal/{ContratoCard,ContratoResumo,BoletoItem,DocumentoItem}.vue`
- Modify: `test/server/portal-payload-guardrail.test.ts`, `test/server/portal-isolation.test.ts`, `test/server/area-cliente-por-tenant.test.ts` e o que `grep -rln "portal/contratos\|portal/documentos\|ContratoCard\|BoletoItem" app server test e2e` achar

- [ ] **Step 1:** Reescrever o guardrail: todo handler em `server/api/portal/locacoes/**` chama `contextoPortal(` e, quando recebe `[id]`, passa por `exigirVinculo(` antes de qualquer `createSignedUrl`/`createSignedUploadUrl`/`gravarLocacao`; nenhum handler lê `tenantId`, `portalUserId` ou `papel` do corpo para escopo. O comentário do arquivo registra a troca de decisão: a 0028 assinava com o token do cliente porque `portal-docs` tinha policy por pasta; `gestao-docs` não tem policy nenhuma (0061), então a barreira passa a ser o vínculo checado no servidor, e é isso que o teste prende.
- [ ] **Step 2:** Apagar os arquivos; adaptar os testes que só existiam para o caminho antigo (apagar o teste junto quando o alvo some; manter os que testam login, convite e senha).
- [ ] **Step 3: Run** `pnpm typecheck && pnpm test` — PASS.
- [ ] **Step 4: Commit** `refactor(portal): remove a leitura de contracts e troca o guardrail pelo vínculo`

### Task 24: Retenção

**Files:**
- Modify: `shared/models/portal.ts`, `server/api/cron/leads-parados.get.ts`, `layers/gestao/domain/types.ts` (`Locacao.expurgadaEm?: string`)
- Create: `layers/gestao/domain/retencao-portal.ts`, `server/utils/portal-retencao.ts`
- Test: `layers/gestao/test/domain/retencao-portal.test.ts`, `test/server/portal-retencao.test.ts`

**Interfaces:**
- Produces: `PORTAL_RETENCAO_ANOS = 5`, `PORTAL_ACESSO_DIAS_APOS_FIM = 90`, `corteAcessoPortal(agora: Date): string`, `corteRetencaoPortal(agora: Date): string` (ISO date, fuso de Brasília como `hojeISO(agoraBrasil())`); `expurgarDadosDoCliente(l: Locacao, hoje: string): Locacao` (pura: sem `boleto`, `comprovantesCliente` e `segundaVia`; fiadores só com `nome`; `expurgadaEm = hoje`; `hist` ganha "Dados da Área do Cliente apagados pelo prazo de guarda"); `aplicarRetencaoPortal(db, agora: Date): Promise<{ vinculosRevogados: number; locacoesExpurgadas: number }>`.
- [ ] **Step 1: Write the failing tests**: encerrada há 91 dias → vínculos apagados; há 89 → ficam; encerrada há 5 anos e 1 dia → documentos `financeiro` da locação removidos do bucket e da tabela, locação gravada com `expurgadaEm`; já expurgada → não mexe; conflito de versão → pula e não derruba o resto; sem `encerrada_em` → nunca expurga.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** (lotes de 200 por execução, filtrando por coluna `encerrada_em`). **Step 4: Run** — PASS.
- [ ] **Step 5:** No cron, bloco `try/catch` próprio como os vizinhos, `logError('portal.retencao_falhou', …)`.
- [ ] **Step 6: Commit** `feat(portal): prazo de guarda e fim do acesso após o encerramento`

### Task 25: Privacidade

**Files:** `app/pages/privacidade.vue`, `docs/runbooks/lgpd-site-publico.md`, `docs/runbooks/0037-lgpd-area-do-cliente.md`, `test/server/privacidade-guardrail.test.ts`

- [ ] **Step 1:** Rodar `pnpm vitest run test/server/privacidade-guardrail.test.ts` e anotar o que caiu (upload do cliente, dado de fiador, retenção nova).
- [ ] **Step 2:** Política: o cliente envia comprovante de pagamento pela Área do Cliente; fiador tem dados cadastrados e pode ter acesso; guarda de `PORTAL_RETENCAO_ANOS` anos após o fim do contrato e acesso encerrado `PORTAL_ACESSO_DIAS_APOS_FIM` dias após o fim (importar as constantes, como `LEAD_RETENCAO_MESES`); a segunda via só monta um link do WhatsApp no aparelho do cliente, nada sai do servidor; tema no navegador, sem cookie. Conferir se a seção de WhatsApp cobre o portal e ajustar.
- [ ] **Step 3:** Runbooks: base legal "execução de contrato" para comprovante, boleto e dados do fiador; tabela de tratamentos atualizada; nota "conferir os 5 anos com o jurídico da imobiliária piloto antes de publicar".
- [ ] **Step 4:** Atualizar as listas do guardrail **junto** com o texto da política. **Run** `pnpm test` — PASS.
- [ ] **Step 5: Commit** `docs(privacidade): comprovante, fiador e prazo de guarda da Área do Cliente`

### Task 26: e2e sobre o gestão

**Files:** `e2e/support/portal.ts` (rewrite), `e2e/download-cruzado.spec.ts`, `e2e/acesso-negado.spec.ts`, `e2e/audiencia.spec.ts`, `e2e/publicacao.spec.ts`, `e2e/provisionamento.spec.ts`; `e2e/support/tenant.ts` (limpeza das tabelas novas no `e2e-*`)

- [ ] **Step 1:** `support/portal.ts` semeia: locação `L-AAAA-NNNN` em `gestao_locacoes` (dados montados com `abrirLocacaoVigente` do domínio e `toLocacaoRow`), `portal_user` e vínculos, flags `portal` e `gestao`.
- [ ] **Step 2:** Specs:
  - `download-cruzado`: inquilino A pede o boleto e um documento da locação B → 404.
  - `acesso-negado`: sem vínculo → 404; tenant sem `gestao` → tela "Nenhum contrato disponível".
  - `audiencia`: fiador não vê boleto nem taxa; proprietário vê repasses e não vê multa.
  - `publicacao`: documento com "visível ao cliente" aparece; desligado some.
  - `provisionamento`: no `/gestao`, "Liberar Área do Cliente" cria o `portal_user` e o vínculo.
  - `definir-senha` fica.
- [ ] **Step 3: Run** `pnpm test:e2e` — PASS (minutos; cria e apaga tenant `e2e-*` no banco de produção).
- [ ] **Step 4: Commit** `test(e2e): Área do Cliente sobre as locações do gestão`

### Task 27: Verificação final

- [ ] **Step 1:** `pnpm typecheck && pnpm test` — verde. Colar a saída final no PR.
- [ ] **Step 2:** Rodar o agente `tenant-security-reviewer` sobre o diff (`server/**`, `supabase/migrations/0065*`) e corrigir o que ele apontar.
- [ ] **Step 3:** `pnpm test:css-inline` (mudou CSS de layout e importou o tema do gestão no portal).
- [ ] **Step 4:** Passo a passo no navegador, conta `demo`: contrato vigente → liberar acesso ao locatário → anexar boleto → no portal, enviar comprovante → no gestão, recusar → enviar outro → aceitar → pedir segunda via de uma vencida → anexar novo boleto. Prints de cada tela.
- [ ] **Step 5:** PR para a `main` com: migration a aplicar (e o aviso de banco compartilhado), flags a ligar por tenant, nota sobre documentos do admin que deixam de aparecer, e a lista "Decisões que este plano fecha".
