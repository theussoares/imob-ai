# Consulta cadastral real (Rede Busca) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trocar o motor simulado de `/gestao/consulta` pelas consultas Rede Acerta (28) e Rede Define (29) da Rede Busca, com credencial por imobiliária, reaproveitamento da consulta em 6 meses e registro de cobrança por chamada.

**Architecture:** Rota Nitro do gestão → `gestao-leituras.consultar` (checa repetição por HMAC, reserva linha `em-andamento`, chama o cliente POST com timeout de 30 s, grava resultado e XML cifrado) → `gestao_consultas` (uma linha por chamada). Credencial em `gestao_rede_busca_conta`, cifrada pelo `cofre.ts` com chave própria. Expurgo de 6 meses no cron existente.

**Tech Stack:** Nuxt 4 / Nitro, Supabase (service role), Zod, Vitest em Node puro, `fast-xml-parser` (dependência nova, JS puro).

**Spec:** `docs/superpowers/specs/2026-12-17-consulta-rede-busca-design.md`

## Global Constraints

- Só POST para a Rede Busca; nunca logar corpo, URL com query, XML, documento inteiro nem senha.
- Timeout `30_000` ms; **nunca** nova tentativa automática.
- Faturável: código `0` → `'sim'`; qualquer outro código → `'nao'`; timeout/rede → `'indefinido'`.
- Códigos "documento não disponível": `811`, `855`, `899`.
- Retenção: `CONSULTA_RETENCAO_MESES = 6`.
- Chave-mestra nova: runtimeConfig `consultaEncryptionKey`, env `NUXT_CONSULTA_ENCRYPTION_KEY`, 32+ caracteres.
- Documento só mascarado em coluna legível; o check de máscara da 0063 continua.
- `tenant_id` de `ctx.membro.tenantId`, nunca do body; toda query com `.eq('tenant_id', …)`.
- Fonte (SPC/Serasa) não aparece na tela.
- Comentários em português explicando o porquê (CLAUDE.md, "Estilo de comentário").
- Migration nova: `supabase/migrations/0076_gestao_consulta_rede_busca.sql` (0073/0074 reservadas em outra branch).

## Review Focus

1. **Duplo clique / duas abas** — dois POSTs simultâneos do mesmo tenant+documento+produto: só um chama a Rede Busca; o outro recebe 409. (Task 5, teste `concorrente`.)
2. **Função morta no meio** — linha `em-andamento` com mais de 60 s não trava novas consultas para sempre e aparece como `nao-concluida`/`indefinido`. (Tasks 5 e 6.)
3. **Chave-mestra ausente em produção** — salvar credencial ou consultar responde 503 legível *antes* de qualquer chamada paga. (Task 5, teste `sem chave`.)
4. **Credencial removida com consulta antiga reaproveitável** — reaproveitar continua funcionando (não chama a Rede Busca); nova consulta pede configuração. (Task 5.)
5. **CNPJ** — HMAC e máscara funcionam com 14 dígitos, e documento formatado ou só dígitos gera o mesmo HMAC. (Task 1.)

## Bloqueio externo

Task 3 depende do PDF do WS v1.00 (URL, campos do POST, esquema do XML de 28 e 29, lista de códigos, código de credencial inválida). Sem ele, a Task 3 entrega o cliente e o parser contra XML de exemplo **marcado provisório** (`test/fixtures/rede-busca/*.xml` com comentário `<!-- PROVISÓRIO: substituir pelo exemplo da documentação -->`) e as constantes `REDE_BUSCA_URL` e `CODIGO_CREDENCIAL_INVALIDA` com `// PENDENTE: documentação WS v1.00`. Nenhuma outra task depende do formato do XML.

---

### Task 1: Cofre com duas chaves + HMAC de documento

**Files:**
- Modify: `server/utils/cofre.ts`, `nuxt.config.ts` (runtimeConfig), `server/plugins/segredos-no-arranque.ts`, `server/api/admin/cobranca/conta.put.ts` e demais usos de `cifrar`/`decifrar` (grep)
- Modify: `test/server/segredos-em-runtime.test.ts` (lista de acessos permitidos), `test/server/cobranca.test.ts` (stub)
- Test: `test/server/cofre.test.ts` (novo)

**Interfaces:**
- Produces:
  - `type Cofre = 'pagamentos' | 'consulta'`
  - `cifrar(texto: string, cofre?: Cofre): string` (default `'pagamentos'`, preserva os usos atuais)
  - `decifrar(guardado: string, cofre?: Cofre): string`
  - `hmacDeDocumento(documento: string): string` — hex; normaliza para só dígitos; chave derivada por HKDF-SHA256 da chave de consulta com `info = 'consulta-documento-hmac'`
  - 503 da chave de consulta ausente: `statusMessage: 'A consulta cadastral ainda não está habilitada nesta plataforma. Fale com o suporte.'`

- [ ] **Step 1: Testes que falham** em `test/server/cofre.test.ts` (stub `useRuntimeConfig` como `cobranca.test.ts:137`):
  - `cifrado com 'consulta' não abre com 'pagamentos'` → `expect(() => decifrar(cifrar('x','consulta'),'pagamentos')).toThrow()`
  - `ida e volta com 'consulta'` → `decifrar(cifrar('s3nh_a','consulta'),'consulta') === 's3nh_a'`
  - `hmac igual com e sem máscara` → `hmacDeDocumento('529.982.247-25') === hmacDeDocumento('52998224725')`; idem `'11.222.333/0001-81'` e `'11222333000181'`
  - `hmac não é o sha256 cru nem contém os dígitos` → `!== createHash('sha256').update('52998224725').digest('hex')` e `not.toContain('52998224725')`
  - `sem consultaEncryptionKey → 503 com a mensagem de consulta` (e a chave de pagamentos sozinha não serve)
- [ ] **Step 2:** `pnpm vitest run test/server/cofre.test.ts` → FAIL (`hmacDeDocumento` não existe).
- [ ] **Step 3:** Implementar. `chaveMestra(cofre)` lê `paymentsEncryptionKey` ou `consultaEncryptionKey` via `segredoDeRuntime`; mensagens de 503/log por cofre. Acrescentar `consultaEncryptionKey: ''` ao runtimeConfig com comentário no padrão do `paymentsEncryptionKey` (trocar a chave torna ilegíveis senhas e XMLs, e muda os HMACs: reaproveitamento some); `CONSULTA_ENCRYPTION_KEY` no plugin de arranque; ajustar a allowlist de `segredos-em-runtime.test.ts`.
- [ ] **Step 4:** `pnpm vitest run test/server/cofre.test.ts test/server/cobranca.test.ts test/server/segredos-em-runtime.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat(gestao): cofre com chave própria da consulta e HMAC de documento`.

### Task 2: Migration 0076, domínio e mapper

**Files:**
- Create: `supabase/migrations/0076_gestao_consulta_rede_busca.sql`, `supabase/migrations/rollback/0076_rollback.sql`, `shared/models/consulta.ts`
- Modify: `layers/gestao/domain/consulta.ts`, `server/mappers/gestao-consulta.ts`, `server/repositories/gestao-consulta.repository.ts` (`inserirConsulta` grava `provedor: 'simulado'`, `status: 'concluida'`, `faturavel: null`)
- Test: `test/server/gestao-consulta-mapper.test.ts`, `layers/gestao/test/domain/consulta.test.ts`, `test/server/consulta-retencao.test.ts` (novo)

**Interfaces:**
- Produces (domínio, `layers/gestao/domain/consulta.ts`):
  - `PRODUTOS = [28, 29] as const`, `type Produto = 28 | 29`, `ROTULO_PRODUTO: Record<Produto, string> = { 28: 'Rede Acerta', 29: 'Rede Define' }`
  - `type StatusConsulta = 'em-andamento' | 'concluida' | 'sem-dados' | 'credencial-invalida' | 'erro' | 'nao-concluida'`
  - `type Faturavel = 'sim' | 'nao' | 'indefinido'`
  - `ConsultaFeita` passa a ter: `provedor: 'simulado' | 'rede-busca'`, `produto: Produto | null`, `status: StatusConsulta`, `faturavel: Faturavel | null`, `mensagem: string | null`, `expurgada: boolean`, `situacao: SituacaoConsulta | null`, `score: number | null`, `simulada: boolean` (derivado de `provedor`)
  - `Restricao.fonte?: 'SPC' | 'Serasa'` (opcional)
  - `EntradaConsulta` ganha `produto?: Produto` e `confirmarNova?: boolean`
  - `ROTULO_STATUS_CONSULTA: Record<StatusConsulta, string>` com: `concluida` → 'Concluída', `sem-dados` → 'Documento não disponível na base', `credencial-invalida` → 'Login da Rede Busca inválido', `erro` → 'Erro da Rede Busca', `nao-concluida` → 'Consulta não concluída', `em-andamento` → 'Em andamento'
  - `statusEfetivo(c: { status: StatusConsulta; quandoIso: string }, agora: Date): StatusConsulta` — `em-andamento` há mais de 60 s vira `nao-concluida`
- Produces (`shared/models/consulta.ts`): `CONSULTA_RETENCAO_MESES = 6`, `corteDeRetencaoDeConsultas(agora: Date): string` (ISO, mesma aritmética de `corteDeRetencaoDeLeads`)
- Produces (mapper): `COLUNAS_CONSULTA` acrescenta `provedor, produto, status, codigo_retorno, mensagem_retorno, faturavel, expurgada_em` e **não** inclui `xml_cifrado` nem `documento_hmac`.

- [ ] **Step 1: Testes que falham:**
  - mapper: row com `provedor: 'rede-busca', produto: 28, status: 'sem-dados', situacao: null, score: null, faturavel: 'nao', expurgada_em: null` vira modelo com `simulada: false`; row com `expurgada_em` vira `expurgada: true`; `COLUNAS_CONSULTA` não casa `/xml_cifrado|documento_hmac/`; row antiga só com as colunas da 0063 + defaults continua válida.
  - migration (lendo o SQL sem comentários, como o teste da 0063): tem `documento_hmac text`, `xml_cifrado text`, `create table if not exists public.gestao_rede_busca_conta`, `revoke all on public.gestao_rede_busca_conta from anon, authenticated`, `enable row level security`; **não** tem coluna `documento|cpf|cnpj text`; check `status in (...)` com os 6 valores; check que amarra `status = 'concluida'` a `situacao`/`score` não nulos.
  - domínio: `statusEfetivo({status:'em-andamento', quandoIso: t0}, t0+61s) === 'nao-concluida'` e `+59s` → `'em-andamento'`.
  - retenção: `CONSULTA_RETENCAO_MESES === 6`; `corteDeRetencaoDeConsultas(new Date('2026-12-17T12:00:00Z')) === '2026-06-17T12:00:00.000Z'`.
- [ ] **Step 2:** `pnpm vitest run test/server/gestao-consulta-mapper.test.ts test/server/consulta-retencao.test.ts layers/gestao/test/domain/consulta.test.ts` → FAIL.
- [ ] **Step 3:** Migration conforme a seção "Dados" da spec (idempotente; comentário de topo dizendo que revê a decisão da 0063 e por quê: o HMAC acha repetição sem guardar o número, o XML fica cifrado e o conteúdo some em 6 meses). Índice parcial `(tenant_id, produto, documento_hmac) where documento_hmac is not null`. Rollback no padrão de `rollback/0063_rollback.sql`. Domínio, constante e mapper conforme Interfaces; `realizarConsulta`/`simularConsulta` passam a preencher `provedor: 'simulado', produto: null, status: 'concluida', faturavel: null, mensagem: null, expurgada: false`.
- [ ] **Step 4:** Mesmos testes → PASS; `pnpm typecheck` → sem erro novo (a tela ainda compila com `simulada: boolean`).
- [ ] **Step 5:** Commit `feat(gestao): migration 0076 e modelo da consulta real`.

### Task 3: Cliente e parser da Rede Busca

**Files:**
- Create: `server/services/consulta/rede-busca.ts`, `test/fixtures/rede-busca/{acerta-ok,define-ok,sem-dados-811,credencial-invalida,erro-generico}.xml`
- Modify: `package.json` (`fast-xml-parser`)
- Test: `test/server/rede-busca.test.ts`

**Interfaces:**
- Consumes: `Produto`, `SituacaoConsulta`, `Restricao` (Task 2)
- Produces:
  - `REDE_BUSCA_URL: string`, `TIMEOUT_MS = 30_000`, `CODIGOS_SEM_DADOS = [811, 855, 899] as const`, `CODIGO_CREDENCIAL_INVALIDA: number`
  - `interface CredencialRedeBusca { login: string; senha: string }`
  - `type RespostaRedeBusca =`
    `| { tipo: 'concluida'; codigo: 0; xml: string; resultado: { situacao: SituacaoConsulta; score: number | null; restricoes: Restricao[] } }`
    `| { tipo: 'sem-dados' | 'credencial-invalida' | 'erro'; codigo: number; mensagem: string; xml: string }`
    `| { tipo: 'nao-concluida'; motivo: 'timeout' | 'rede' }`
  - `interpretarXml(xml: string): Exclude<RespostaRedeBusca, { tipo: 'nao-concluida' }>`
  - `consultarRedeBusca(p: { credencial: CredencialRedeBusca; documento: string; produto: Produto }, deps?: { fetch?: typeof fetch; timeoutMs?: number }): Promise<RespostaRedeBusca>` — nunca lança por resposta da Rede Busca; só `nao-concluida` em abort/erro de rede.

- [ ] **Step 1: Testes que falham:**
  - `interpretarXml` de cada fixture → `tipo` esperado; 811/855/899 → `'sem-dados'`; código desconhecido (ex. 123) → `'erro'` com a mensagem do XML.
  - `consultarRedeBusca` com `fetch` falso que nunca resolve e `timeoutMs: 20` → `{ tipo: 'nao-concluida', motivo: 'timeout' }` e `fetch` chamado **1** vez.
  - `fetch` que rejeita → `motivo: 'rede'`, 1 chamada.
  - a requisição: `method === 'POST'`; a URL não contém `login`, `senha` nem o documento; a senha `'ab_c'` aparece no corpo intacta.
  - com `logError`/`console` espionados, nenhum argumento contém a senha, o documento ou o XML (cenários erro e timeout).
- [ ] **Step 2:** `pnpm vitest run test/server/rede-busca.test.ts` → FAIL.
- [ ] **Step 3:** `pnpm add fast-xml-parser`. Implementar conforme a documentação (ou provisório, ver "Bloqueio externo"). `AbortController` com `timeoutMs`. Em falha, log só `{ produto, codigo?, motivo? }`.
- [ ] **Step 4:** mesmo comando → PASS. `pnpm vitest run test/server/privacidade-guardrail.test.ts` **deve FALHAR** (host novo) — fica vermelho até a Task 7; anote no commit.
- [ ] **Step 5:** Commit `feat(gestao): cliente POST e parser da Rede Busca` (mensagem cita o guardrail pendente da Task 7).

### Task 4: Repositórios (credencial e ciclo da consulta)

**Files:**
- Create: `server/repositories/gestao-rede-busca-conta.repository.ts`
- Modify: `server/repositories/gestao-consulta.repository.ts`
- Test: `test/server/gestao-consulta-repository.test.ts` (novo, com `fakeSupabase`)

**Interfaces:**
- Produces (conta):
  - `interface ContaRedeBusca { login: string; senhaCifrada: string; atualizadoPorNome: string | null; atualizadoEm: string }`
  - `lerConta(db, tenantId): Promise<ContaRedeBusca | null>`
  - `salvarConta(db, tenantId, c: { login: string; senhaCifrada: string; userId: string }): Promise<void>` (upsert por `tenant_id`)
  - `removerConta(db, tenantId): Promise<void>`
- Produces (consulta):
  - `buscarReaproveitavel(db, tenantId, p: { produto: Produto; documentoHmac: string }): Promise<ConsultaFeita | null>` — mais recente com `status = 'concluida'`, `expurgada_em is null`, `quando >= corte de 6 meses`
  - `existeEmAndamento(db, tenantId, p: { produto: Produto; documentoHmac: string; desdeIso: string }): Promise<boolean>`
  - `reservarConsulta(db, tenantId, r: { id: string; documentoMascarado: string; tipo: 'cpf'|'cnpj'; finalidade: Finalidade; contratoId: string | null; produto: Produto; documentoHmac: string; ator: { userId: string; nome: string } }): Promise<'ok' | 'duplicada'>` — `status: 'em-andamento'`, `provedor: 'rede-busca'`
  - `finalizarConsulta(db, tenantId, id: string, f: { status: Exclude<StatusConsulta,'em-andamento'>; faturavel: Faturavel; codigo: number | null; mensagem: string | null; situacao: SituacaoConsulta | null; score: number | null; restricoes: Restricao[]; xmlCifrado: string | null }): Promise<ConsultaFeita>`
  - `expurgarConsultas(db, corteIso: string, agoraIso: string): Promise<number>` — zera `xml_cifrado, documento_hmac, score, restricoes` (`'[]'`), `situacao`, grava `expurgada_em`; filtro `quando < corte and expurgada_em is null`
  - `encerrarOrfas(db, limiteIso: string): Promise<number>` — `em-andamento` com `quando < limite` → `nao-concluida`, `faturavel = 'indefinido'`

  (`db` é `SupabaseClient`; o tenant vem por parâmetro. `expurgarConsultas` e `encerrarOrfas` são de cron, entre tenants, e por isso **não** levam tenant — comentário dizendo isso.)

- [ ] **Step 1: Testes que falham:** para cada função de tenant, a cadeia gravada no `fakeSupabase` tem `eq('tenant_id', T)`; `buscarReaproveitavel` filtra `status = 'concluida'`, `is('expurgada_em', null)` e `gte('quando', corte)`; `reservarConsulta` devolve `'duplicada'` em `23505`; `lerConta` seleciona colunas explícitas e **não** inclui `senha_cifrada` quando chamada como `lerContaPublica` (ver abaixo); `expurgarConsultas` faz update com os campos zerados.
  - Acrescentar `lerContaPublica(db, tenantId): Promise<{ login: string; atualizadoPorNome: string | null; atualizadoEm: string } | null>` — a que a API usa; sem `senha_cifrada` no select.
- [ ] **Step 2:** `pnpm vitest run test/server/gestao-consulta-repository.test.ts` → FAIL.
- [ ] **Step 3:** Implementar no padrão do repositório existente (`falha()`, `logError` sem dado pessoal).
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(gestao): repositórios da credencial e do ciclo da consulta real`.

### Task 5: Fluxo no servidor e rotas

**Files:**
- Modify: `server/utils/gestao-leituras.ts` (`consultar`, nova `reutilizarConsulta`, `contaConsulta`, `salvarContaConsulta`, `removerContaConsulta`)
- Create: `server/api/gestao/consulta-conta.get.ts`, `consulta-conta.put.ts`, `consulta-conta.delete.ts`, `server/api/gestao/consultas/[id]/reutilizar.post.ts`
- Test: `test/server/gestao-consulta-fluxo.test.ts` (novo; `fakeSupabase` + `consultarRedeBusca` injetado via `vi.mock`)

**Interfaces:**
- Consumes: Tasks 1–4
- Produces (HTTP):
  - `POST /api/gestao/consultas` body `{ documento, finalidade, contratoId?, produto, confirmarNova? }` → `201 { consulta }`; `409` com `data: { erro, consultaExistente: ConsultaFeita }` quando há reaproveitável e `confirmarNova !== true`; `409 { erro: 'Já existe uma consulta deste documento em andamento.' }` quando `existeEmAndamento` (últimos 60 s); `422 { erro: 'Configure o login da Rede Busca em Configurações.' }` sem conta
  - `POST /api/gestao/consultas/:id/reutilizar` body `{ finalidade, contratoId? }` → `200 { consulta }`; não chama a Rede Busca, não cria linha, registra evento `Consulta cadastral C-NNNN reutilizada (finalidade) — máscara`
  - `GET /api/gestao/consulta-conta` → `{ conta: { login, atualizadoPorNome, atualizadoEm } | null }`
  - `PUT /api/gestao/consulta-conta` body `{ login, senha? }` (senha vazia/ausente = manter; obrigatória se não há conta) → `{ conta }`
  - `DELETE /api/gestao/consulta-conta` → `204`
  - Permissões: consultar/reutilizar → `exigirPermissao(ctx,'consulta')`; conta → `'admin'`.

Ordem em `consultar` (real): validar → `hmacDeDocumento` (falha 503 aqui, antes de tudo) → `lerConta` (422 se nula) → `buscarReaproveitavel` (409 se achou e sem `confirmarNova`) → `existeEmAndamento` (409) → `reservarConsulta` → `decifrar(senha,'consulta')` → `consultarRedeBusca` → `finalizarConsulta` (XML via `cifrar(xml,'consulta')`) → evento de auditoria. O servidor **não simula mais**: sem conta → 422 em qualquer ambiente. O simulado continua só no `MockGestaoRepository` (script `dev:gestao` e seed local), que é o caminho de demonstração (Task 7).

- [ ] **Step 1: Testes que falham** (nomes):
  - `sem chave de consulta → 503 e consultarRedeBusca não é chamada`
  - `sem conta → 422 e não chama`
  - `reaproveitável em 6 meses sem confirmarNova → 409 com consultaExistente e não chama`
  - `confirmarNova: true → chama uma vez e grava faturavel 'sim' para código 0`
  - `concorrente: existeEmAndamento → 409 e não chama`
  - `timeout → linha nao-concluida/indefinido, uma chamada só, resposta 201 com status nao-concluida`
  - `811 → sem-dados/nao`
  - `credencial inválida → credencial-invalida/nao, mensagem manda revisar Configurações`
  - `reutilizar: não chama, não insere em gestao_consultas, registra evento com a finalidade nova`
  - `reutilizar consulta de outro tenant → 404` (fake devolve vazio para o tenant do ctx)
  - `reutilizar com conta removida → funciona`
  - `GET conta nunca devolve senha nem senhaCifrada` (`JSON.stringify` não contém o cifrado)
  - `PUT conta sem senha e sem conta anterior → 422`; `PUT por membro sem 'admin' → 403`
  - `tenantId do body é ignorado` (body com `tenantId: 'outro'` → queries com o tenant do ctx)
- [ ] **Step 2:** `pnpm vitest run test/server/gestao-consulta-fluxo.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. Mapear `RespostaRedeBusca.tipo` → `(status, faturavel)` pela tabela "Retornos" da spec.
- [ ] **Step 4:** → PASS; `pnpm typecheck`.
- [ ] **Step 5:** Commit `feat(gestao): consulta real com reaproveitamento e credencial por imobiliária`.

### Task 6: Expurgo de 6 meses e órfãs no cron

**Files:**
- Modify: `server/api/cron/leads-parados.get.ts`
- Test: `test/server/consulta-expurgo-cron.test.ts` (novo) ou o teste existente da rota de cron, se houver (grep `leads-parados` em `test/`)

**Interfaces:**
- Consumes: `expurgarConsultas`, `encerrarOrfas` (Task 4), `corteDeRetencaoDeConsultas` (Task 2)

- [ ] **Step 1: Teste que falha:** a rota chama `expurgarConsultas(db, corteDeRetencaoDeConsultas(agora), agoraIso)` e `encerrarOrfas(db, agora − 60 s)`; falha de uma delas gera `logError('gestao.consulta_retencao_falhou', …)` e **não** derruba a resposta do lembrete.
- [ ] **Step 2:** rodar → FAIL.
- [ ] **Step 3:** Novo bloco try/catch no padrão dos vizinhos, com comentário (prazo que a política promete; falha grita no log). Campo novo no JSON de retorno: `consultasExpurgadas: number | null`.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(gestao): expurgo de 6 meses da consulta cadastral no cron`.

### Task 7: Telas, política e runbook

**Files:**
- Modify: `layers/gestao/app/services/GestaoRepository.ts`, `HttpGestaoRepository.ts`, `MockGestaoRepository.ts`, `clienteGestao.ts` (`traduzirErro` lê `consultaExistente`), `layers/gestao/app/composables/useGestaoStore.ts`
- Modify: `layers/gestao/app/pages/gestao/consulta.vue`, `layers/gestao/app/pages/gestao/config.vue`
- Modify: `app/pages/privacidade.vue`, `docs/runbooks/lgpd-site-publico.md`, `test/server/privacidade-guardrail.test.ts`
- Test: `layers/gestao/test/services/` (teste do repositório HTTP para o 409), guardrail

**Interfaces:**
- Consumes: rotas da Task 5
- Produces (repo do front):
  - `consultar(entrada: EntradaConsulta): Promise<{ ok: true; consulta: ConsultaFeita } | { ok: false; erro: string; consultaExistente?: ConsultaFeita }>`
  - `reutilizarConsulta(id: string, p: { finalidade: Finalidade; contratoId: string | null }): Promise<Resultado<{ consulta: ConsultaFeita }>>`
  - `lerContaConsulta()`, `salvarContaConsulta({ login, senha? })`, `removerContaConsulta()`

- [ ] **Step 1: Testes que falham:**
  - HTTP repo: resposta 409 com `data.consultaExistente` → `{ ok: false, consultaExistente }` (não vira `MSG_CONFLITO`).
  - guardrail: host da Rede Busca na lista esperada **e** `privacidade.vue` contém `Rede Busca` e `CONSULTA_RETENCAO_MESES` (mesmo padrão do teste que exige `LEAD_RETENCAO_MESES`).
- [ ] **Step 2:** `pnpm vitest run layers/gestao/test/services test/server/privacidade-guardrail.test.ts` → FAIL.
- [ ] **Step 3:** Implementar:
  - `consulta.vue` conforme os esboços da spec ("Como fica para quem usa"): rádio de produto; botão travado durante a chamada; com `consultaExistente`, o bloco "Este documento já foi consultado em dd/mm por X (produto). Uma nova consulta é cobrada pela Rede Busca." com **[Usar a consulta de dd/mm]** (→ `reutilizarConsulta`) e **[Fazer nova avaliação (paga)]** (→ `consultar({...entrada, confirmarNova: true})`); mensagens por status de `ROTULO_STATUS_CONSULTA`, e a de `nao-concluida` exatamente "Consulta não concluída. Ela pode ter sido cobrada; não repita sem conferir."; sem conta, aviso + botão desabilitado; aviso "simulada" só quando `consulta.simulada`; fonte de restrição não exibida; histórico com produto, status e "resultado apagado após 6 meses (LGPD)" para `expurgada`.
  - `config.vue`: bloco "Consulta cadastral (Rede Busca)" para quem tem `admin`, campos login/senha (senha em branco = manter), "Configurada em dd/mm por X", Salvar/Remover.
  - `MockGestaoRepository`: mantém o simulado; `consultaExistente` quando o mesmo documento+produto já está no estado local e sem `confirmarNova`.
  - `privacidade.vue`: Rede Busca em "Com quem compartilhamos" (consulta de crédito feita pela imobiliária, Brasil) e prazo de `CONSULTA_RETENCAO_MESES` em "Por quanto tempo guardamos".
  - Runbook: seção "Painel de gestão: consulta cadastral" com a tabela Dado | Onde fica | Por quanto tempo | Quem acessa, operador Rede Busca, base legal provável (art. 7º, X e V) e a pendência da origem dos dados.
- [ ] **Step 4:** `pnpm typecheck && pnpm test` → tudo PASS (inclusive o guardrail que ficou vermelho na Task 3).
- [ ] **Step 5:** Commit `feat(gestao): telas da consulta real e política de privacidade`.

### Task 8: Verificação final

- [ ] `pnpm typecheck && pnpm test` → PASS.
- [ ] Rodar o agente `tenant-security-reviewer` no diff (repositórios, rotas, migration).
- [ ] Conferir na mão, no diff inteiro: nenhum `logError`/`console` recebe `senha`, `documento` (inteiro), `xml` ou o corpo do POST.
- [ ] Lista para o usuário do que fica para produção: aplicar 0076; `NUXT_CONSULTA_ENCRYPTION_KEY`; conferir duração máxima da função na Vercel ≥ 30 s; testes reais combinados (credencial inválida, uma 28, uma 29); conferir o log da Vercel de uma chamada real.
