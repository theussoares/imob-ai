# Classificados de imóveis (MVP Três Lagoas) — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** site de classificados em `imoveis.usemoradi.com.br`, onde proprietário
pessoa física anuncia de graça, com moderação manual, ciclo de 30/60 dias e
rastreamento próprio sem cookie.

**Architecture:** um tenant `imoveis` com layout Portal; o anúncio aprovado é
linha comum de `properties` e tudo que é só de classificado vive em tabelas
`classificados_*` fechadas para `anon` e `authenticated`, lidas só pelo servidor.
Recurso `classificados` em `tenant_features` liga tudo. Painel do anunciante em
`/anunciar` (mesmo host público), moderação e métricas no `/gestao`.

**Tech Stack:** Nuxt 4 + Nitro, Supabase (Postgres, Auth, Storage), Tailwind v4,
Vitest em Node puro (`fakeSupabase`, `memoriaSupabase`), Resend via `enviarEmail`.

**Spec:** `docs/superpowers/specs/2026-12-16-classificados-design.md`. Leia a
spec inteira antes da primeira tarefa; este plano não repete os porquês.

## Global Constraints

- Migrations **0076** e **0077** (0073/0074 estão reservadas em outra branch). Idempotentes, comentário de porquê no topo, rollback em `supabase/migrations/rollback/NNNN_rollback.sql`.
- Toda tabela nova: `enable row level security`, **sem policies**, `revoke all ... from anon, authenticated` (padrão da 0059).
- `tenant_id` sempre de `useTenantContext(event)` / contexto de auth, **nunca** do body. Rotas do anunciante filtram também por `anunciante_id` da sessão.
- Repository recebe o client como 1º argumento e devolve modelo de `shared/models/classificados.ts`, nunca row.
- Prazos: **30 dias** no ar a partir da última aprovação/renovação; **mais 30** fora do ar até apagar (dia 60). Recusado sem reenvio: apagado 30 dias após a recusa.
- **3 anúncios** por anunciante contando `em_analise` + `no_ar`. **15 fotos** por anúncio.
- "Dia" = 00:00–23:59 em **America/Sao_Paulo**, para sal, contadores e dedup.
- Nunca publicado → **404**; saiu do ar (fora do ar, alugado, vendido) → **410**.
- WhatsApp do anunciante **nunca** no HTML/JSON/sitemap: só no redirect de `GET /api/classificados/contato/[codigo]`.
- Nada de cookie, `sessionStorage`/`localStorage` para rastreamento, CAPTCHA ou script de terceiro. Sessão de login do anunciante no `localStorage` (como a Área do Cliente) é a única exceção.
- Vercel Analytics e Speed Insights não são injetados quando `tenant.classificados` é `true`.
- Eventos brutos retidos **180 dias**; contadores diários e `classificados_encerrados` sem prazo (sem dado pessoal).
- Texto do selo vem de uma constante única `SELO_ANUNCIO` = `'Direto com o proprietário'` (a sessão de identidade pode trocar para "direto com o dono"; só a constante muda).
- Metas do painel: **30** anúncios ativos, **10** anunciantes que se cadastraram sozinhos, **100** cliques no WhatsApp, contados desde `classificados_config.lancado_em`.
- Fotos públicas seguem o caminho existente `<slug>/<ts>-<rand>.<ext>` em `property-images`; pendentes em bucket privado `classificados-pendentes`, `<slug>/<property_id>/<ts>-<rand>.<ext>`.
- `logError`/`logWarn` nunca recebem e-mail, telefone, IP ou nome; registram `propertyId`, `anuncianteId` e o slug do tenant.
- Comentários, mensagens de commit e nomes de domínio em português; identificadores em inglês só onde o arquivo vizinho já usa.
- Antes de cada commit que toque `server/`, `supabase/` ou mappers: rodar o agente `tenant-security-reviewer`. Validação de cada tarefa: `pnpm typecheck && pnpm test`.

## Review Focus

1. **Fuso do dia:** evento às 23:30 de Brasília (02:30 UTC do dia seguinte) conta no dia de Brasília, e o sal desse evento é o do dia de Brasília. Teste em Tarefa 1 (`diaBrasilia`).
2. **Limite burlado pela fila:** anunciante com 2 no ar e 1 em análise não cria o 4º. Teste em Tarefa 5.
3. **Expirar com edição pendente:** o cron que tira do ar ou apaga um anúncio também apaga as fotos pendentes no bucket privado e zera a pendência. Teste em Tarefa 11.
4. **Telefone em formato humano:** `(67) 99999-9999`, `67999999999` e `+55 67 99999-9999` viram `5567999999999`; `9999` é recusado. Teste em Tarefa 1.
5. **Enumeração de conta no cadastro:** e-mail já registrado (por exemplo, cliente da Área do Cliente) recebe a **mesma** resposta 202 que um e-mail novo. Teste em Tarefa 6.

---

## Mapa de arquivos

```
shared/models/classificados.ts              tipos, listas fechadas, constantes, funções puras
shared/utils/classificados-ciclo.ts         o que o cron faz hoje com cada anúncio (puro)
shared/utils/classificados-rastreio.ts      robô, origem, filtros de busca (puro)
supabase/migrations/0076_classificados.sql  recurso, anunciantes, anúncios, denúncias, config, bucket
supabase/migrations/0077_classificados_rastreio.sql  eventos, aparições, sal, encerrados, rpc
server/mappers/classificados.mapper.ts
server/repositories/classificados.repository.ts         anunciantes, anúncios, denúncias
server/repositories/classificados-rastreio.repository.ts eventos, aparições, sal, métricas
server/utils/classificados-auth.ts          requireAnunciante, requireUsuarioClassificados
server/utils/classificados-fotos.ts         pendentes no bucket privado, promoção ao público
server/utils/classificados-ciclo.ts         execução do ciclo (usa o puro + repos + mailer)
server/utils/classificados-visitante.ts     código do visitante do dia
server/utils/email-templates.ts             (modificar) e-mails novos
server/utils/entitlement.ts                 (modificar) classificadosAtivo, exigirClassificados
server/utils/tenant.ts                      (modificar) tenant.classificados no payload
server/api/classificados/**                 anunciante + público
server/api/gestao/classificados/**          moderação e métricas
server/api/gestao/recursos/classificados.get.ts
server/api/cron/leads-parados.get.ts        (modificar) bloco do ciclo
server/api/properties/[code]/encerrado.get.ts (modificar) 404 para nunca publicado
app/composables/useAnuncianteAuth.ts
app/composables/useClassificadosRastreio.ts
app/middleware/anunciante.ts
app/pages/anunciar/**                       painel do anunciante
app/pages/termos.vue
app/components/classificados/**             selo, denúncia, gráfico, formulário, fotos
app/components/layout-portal/*              (modificar) botão, selo, FAB, aparições
app/plugins/observabilidade.client.ts       (modificar) não injetar Vercel
app/pages/privacidade.vue                   (modificar) seções v-if
layers/gestao/app/pages/gestao/classificados/** fila, denúncias, painel
layers/gestao/domain/permissions.ts         (modificar) menu
test/shared/classificados*.test.ts, test/server/classificados*.test.ts
docs/runbooks/classificados-lancamento.md
```

---

### Task 1: Modelo de domínio e funções puras

**Files:**
- Create: `shared/models/classificados.ts`, `shared/utils/classificados-ciclo.ts`, `shared/utils/classificados-rastreio.ts`
- Test: `test/shared/classificados.test.ts`, `test/shared/classificados-ciclo.test.ts`, `test/shared/classificados-rastreio.test.ts`

**Interfaces:**
- Produces (`shared/models/classificados.ts`):
  - `type SituacaoAnuncio = 'em_analise' | 'recusado' | 'no_ar' | 'fora_do_ar' | 'encerrado'`
  - `type Encerramento = 'alugado' | 'vendido' | 'expirou'`
  - `const MOTIVOS_DENUNCIA = ['golpe', 'nao_e_proprietario', 'imovel_indisponivel', 'dados_errados', 'conteudo_improprio', 'outro'] as const` + `MOTIVO_DENUNCIA_LABELS`
  - `const EVENTOS = ['visita', 'busca', 'busca_sem_resultado', 'aparicao', 'abertura', 'clique_whatsapp', 'denuncia', 'cadastro_inicio', 'cadastro_fotos', 'cadastro_concluido'] as const`, `type TipoEvento`
  - `const LIMITE_ANUNCIOS = 3`, `FOTOS_ANUNCIO_MAX = 15`, `DIAS_NO_AR = 30`, `DIAS_FORA_DO_AR = 30`, `RETENCAO_EVENTOS_DIAS = 180`, `METAS = { anunciosAtivos: 30, anunciantesSozinhos: 10, cliquesWhatsapp: 100 }`, `SELO_ANUNCIO = 'Direto com o proprietário'`
  - `interface CamposAnuncio { purpose: PropertyPurpose; type: PropertyType; price: number; neighborhood: string; bedrooms: number; bathrooms: number; parking: number; area: number; description: string; whatsapp: string }`
  - `type FotoPlanejada = { origem: 'atual'; id: string } | { origem: 'pendente'; path: string; pathSm: string }`
  - `interface PendenciaAnuncio { campos: Partial<CamposAnuncio>; fotos: FotoPlanejada[] | null; enviadaEm: string }`
  - `interface Anuncio { propertyId: string; code: string; anuncianteId: string; situacao: SituacaoAnuncio; campos: CamposAnuncio; fotos: PropertyImage[]; pendencia: PendenciaAnuncio | null; motivoRecusa: string | null; numeroConferido: string | null; numeroConferidoEm: string | null; publicadoEm: string | null; expiraEm: string | null; saiuDoArEm: string | null; recusadoEm: string | null; encerramento: Encerramento | null; peloSite: boolean | null }`
  - `interface Anunciante { id: string; nome: string; email: string; whatsapp: string; termosAceitosEm: string | null; criadoPor: string | null; consentimentoVerbalEm: string | null }`
  - `normalizarWhatsapp(raw: string): string | null`
  - `tituloDoAnuncio(c: Pick<CamposAnuncio, 'type' | 'purpose' | 'bedrooms' | 'neighborhood'>): string`
  - `contaParaLimite(s: SituacaoAnuncio): boolean` (true para `em_analise`, `no_ar`)
  - `podeAprovar(a: Pick<Anuncio, 'numeroConferido' | 'campos' | 'pendencia'>): boolean` (o número conferido é igual ao WhatsApp efetivo, `pendencia.campos.whatsapp ?? campos.whatsapp`)
  - `camposImediatos(p: Partial<CamposAnuncio>): Partial<CamposAnuncio>` (só `price`) e `camposModerados(p)` (o resto)
  - `faixaPreco(purpose: PropertyPurpose, price: number): string`
  - `diaBrasilia(d: Date): string` (`'AAAA-MM-DD'`)
- Produces (`shared/utils/classificados-ciclo.ts`):
  - `type AcaoCiclo = { tipo: 'tirar_do_ar'; propertyId: string } | { tipo: 'apagar'; propertyId: string; registrar: boolean }`
  - `acoesDoCiclo(anuncios: Pick<Anuncio, 'propertyId' | 'situacao' | 'expiraEm' | 'saiuDoArEm' | 'recusadoEm'>[], agora: Date): AcaoCiclo[]`
- Produces (`shared/utils/classificados-rastreio.ts`):
  - `ehRobo(userAgent: string | undefined): boolean`
  - `origemValida(raw: unknown): string | null` (slug `^[a-z0-9-]{1,40}$`)
  - `dominioDeReferencia(referrer: string | undefined, hostAtual: string): string | null` (null para o próprio host)
  - `filtrosDeBusca(raw: unknown): FiltrosBusca | null`, com `FiltrosBusca = { purpose?: PropertyPurpose; type?: PropertyType; neighborhood?: string; precoMax?: number; quartosMin?: number }` e chaves desconhecidas descartadas

- [ ] **Step 1: Escrever os testes que falham**
  - `normalizarWhatsapp`: `'(67) 99999-9999'`, `'67999999999'` e `'+55 67 99999-9999'` → `'5567999999999'`; `'(67) 3333-4444'` → `'556733334444'`; `'9999'` → `null`; `'55 67 99999-9999 99'` → `null`.
  - `diaBrasilia(new Date('2026-12-18T02:30:00Z'))` → `'2026-12-17'`; `diaBrasilia(new Date('2026-12-18T03:00:00Z'))` → `'2026-12-18'`.
  - `contaParaLimite`: true só para `em_analise` e `no_ar`.
  - `podeAprovar`: false sem `numeroConferido`; false quando `pendencia.campos.whatsapp` difere do conferido; true quando igual.
  - `tituloDoAnuncio({type:'casa', purpose:'aluguel', bedrooms:3, neighborhood:'Jardim Alvorada'})` → `'Casa com 3 quartos para alugar no Jardim Alvorada'`; tipo sem quartos (`temQuartos` false) omite quartos.
  - `acoesDoCiclo` com `agora = 2026-12-17T12:00Z`: `no_ar` com `expiraEm` ontem → `tirar_do_ar`; `fora_do_ar` com `saiuDoArEm` 30 dias atrás → `apagar, registrar:true`; `encerrado` 30 dias atrás → `apagar, registrar:true`; `recusado` 30 dias atrás → `apagar, registrar:false`; `em_analise` antigo → nenhuma ação; `no_ar` expirando amanhã → nenhuma ação.
  - `ehRobo('Googlebot/2.1')` → true, `ehRobo(undefined)` → true, Chrome Android → false.
  - `origemValida('grupo-centro')` → `'grupo-centro'`; `'Grupo Centro'` → `null`; `'a'.repeat(41)` → `null`.
  - `filtrosDeBusca({purpose:'aluguel', x:1, precoMax:'abc'})` → `{purpose:'aluguel'}`.

- [ ] **Step 2: Rodar e ver falhar** — `pnpm vitest run test/shared/classificados` → FAIL (módulos não existem).

- [ ] **Step 3: Implementar os três arquivos** com as assinaturas acima. `diaBrasilia` usa `Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' })`. Comentários explicam o porquê (ex.: por que o limite conta `em_analise`).

- [ ] **Step 4: Rodar e ver passar** — `pnpm vitest run test/shared/classificados` → PASS; `pnpm typecheck` → sem erro.

- [ ] **Step 5: Commit** — `feat(classificados): modelo de domínio, ciclo e regras de rastreio`

---

### Task 2: Migration 0076 — recurso, anunciantes, anúncios, denúncias

Use o agente `migration-author`.

**Files:**
- Create: `supabase/migrations/0076_classificados.sql`, `supabase/migrations/rollback/0076_rollback.sql`

**Interfaces:**
- Produces (tabelas, todas com `tenant_id uuid not null references tenants on delete cascade`):
  - `tenant_features_feature_check` refeita com a lista da 0072 + `'classificados'`.
  - `classificados_config (tenant_id pk, lancado_em date)`.
  - `classificados_anunciantes (id uuid pk, tenant_id, user_id uuid not null references auth.users on delete cascade, nome text, email text, whatsapp text, termos_aceitos_em timestamptz, criado_por uuid null, consentimento_verbal_em timestamptz, created_at)`, `unique (tenant_id, user_id)`.
  - `classificados_anuncios (property_id uuid pk references properties on delete cascade, tenant_id, anunciante_id uuid references classificados_anunciantes on delete cascade, situacao text check (situacao in (...SituacaoAnuncio)), whatsapp text not null, pendencia jsonb, fotos_pendentes jsonb not null default '[]', motivo_recusa text, numero_conferido text, numero_conferido_em timestamptz, publicado_em, expira_em, saiu_do_ar_em, recusado_em timestamptz, encerramento text check (...), pelo_site boolean, created_at, updated_at)`, com índice `(tenant_id, situacao)` e `(anunciante_id)`.
  - `classificados_denuncias (id uuid pk, tenant_id, property_id uuid references properties on delete cascade, motivo text check (... MOTIVOS_DENUNCIA), texto text check (char_length(texto) <= 1000), resolvida_em timestamptz, created_at)`.
  - Bucket `classificados-pendentes`, `public = false`, limite 5 MB, `image/jpeg`, `image/webp`, sem policies de storage (padrão 0067).
  - Todas: RLS ligada, sem policy, `revoke all ... from anon, authenticated`.

- [ ] **Step 1: Escrever a migration e o rollback**, com o comentário de topo citando a spec e o motivo do `revoke` de `authenticated` (o anunciante loga no mesmo pool do Auth).
- [ ] **Step 2: Aplicar duas vezes num banco local/branch** (`supabase db reset` ou SQL Editor) → a segunda execução não falha.
- [ ] **Step 3: Conferir grants** — `select grantee, privilege_type from information_schema.role_table_grants where table_name like 'classificados_%' and grantee in ('anon','authenticated')` → zero linhas.
- [ ] **Step 4: Commit** — `feat(classificados): migration 0076 com anúncios, anunciantes e denúncias`

---

### Task 3: Migration 0077 — rastreamento

Use o agente `migration-author`.

**Files:**
- Create: `supabase/migrations/0077_classificados_rastreio.sql`, `supabase/migrations/rollback/0077_rollback.sql`

**Interfaces:**
- Produces:
  - `classificados_sal (dia date pk, sal text not null)`. Sem `tenant_id`: o sal é da plataforma.
  - `classificados_eventos (id bigint generated always as identity pk, tenant_id, tipo text check (... EVENTOS), dia date not null, property_id uuid references properties on delete set null, visitante text, origem text, referencia text, filtros jsonb, resultados int, caminho text, created_at timestamptz default now())`, com índices `(tenant_id, dia)`, `(tenant_id, visitante, dia)` e um **unique parcial** `(tenant_id, tipo, property_id, visitante, dia) where tipo in ('abertura','clique_whatsapp')`, que faz a deduplicação.
  - `classificados_aparicoes (tenant_id, property_id uuid references properties on delete cascade, dia date, total int not null default 0, primary key (property_id, dia))`.
  - `classificados_encerrados (id uuid pk, tenant_id, tipo text, finalidade text, bairro text, faixa_preco text, dias_no_ar int, encerramento text, pelo_site boolean, aparicoes int, aberturas int, cliques int, encerrado_em timestamptz)`.
  - `function classificados_somar_aparicoes(p_tenant uuid, p_dia date, p_ids uuid[]) returns void`, `security definer`, `set search_path = public`, que insere ou soma 1 com `on conflict do update`, só para `property_id` do próprio `p_tenant`. `revoke execute ... from public, anon, authenticated`.
  - RLS e `revoke` iguais aos da Tarefa 2.

- [ ] **Step 1: Escrever a migration e o rollback.** O comentário explica por que o sal fica fora do tenant e por que a deduplicação é por índice único (atômica, sem leitura antes da escrita).
- [ ] **Step 2: Aplicar duas vezes** → sem erro.
- [ ] **Step 3: Testar a rpc no SQL Editor** — duas chamadas com o mesmo id → `total = 2`; um id de outro tenant → nenhuma linha.
- [ ] **Step 4: Commit** — `feat(classificados): migration 0077 de rastreamento sem cookie`

---

### Task 4: Recurso `classificados` no servidor, no payload e na observabilidade

**Files:**
- Modify: `server/utils/entitlement.ts` (union `RecursoOpcional`, l.11), `server/utils/tenant.ts:168-185` (`comLinksEfetivos`), `shared/models/tenant.ts`, `app/plugins/observabilidade.client.ts:25-28`
- Create: `server/api/gestao/recursos/classificados.get.ts`
- Test: `test/server/classificados-recurso.test.ts`

**Interfaces:**
- Produces:
  - `classificadosAtivo(tenantId: string): Promise<boolean>` e `exigirClassificados(tenantId: string): Promise<void>` (404), seguindo `gestaoAtiva` e `exigirCobranca`.
  - `Tenant.classificados: boolean` no payload público.
  - `GET /api/gestao/recursos/classificados` → `{ ativo: boolean }` (atrás de `requireGestaoMember`).

- [ ] **Step 1: Testes que falham**
  - `exigirClassificados` rejeita com `statusCode: 404` quando o recurso está desligado e resolve quando está ligado (fake de `tenant_features`).
  - `comLinksEfetivos` devolve `classificados: true` só com o recurso ligado.
- [ ] **Step 2: Rodar** → FAIL.
- [ ] **Step 3: Implementar.** No plugin, sair antes de `injectAnalytics`/`injectSpeedInsights` quando `useTenant().value?.classificados` for `true`. O ouvinte de clique em `wa.me` também não roda nesse tenant, porque o clique vai pela Tarefa 9.
- [ ] **Step 4: Rodar** → PASS; `pnpm typecheck`.
- [ ] **Step 5: Commit** — `feat(classificados): recurso classificados e Vercel desligado no tenant`

---

### Task 5: Repository, mapper e auth do anunciante

**Files:**
- Create: `server/mappers/classificados.mapper.ts`, `server/repositories/classificados.repository.ts`, `server/utils/classificados-auth.ts`
- Test: `test/server/classificados-repository.test.ts`, `test/server/classificados-isolamento.test.ts`

**Interfaces:**
- Consumes: os tipos da Tarefa 1; `createProperty`, `updatePropertySemImagens`, `updatePropertyStatus`, `deleteProperty` de `property.repository.ts`.
- Produces (repository, todas com `(client, tenantId, ...)`):
  - `buscarAnunciantePorUsuario(client, tenantId, userId): Promise<Anunciante | null>`
  - `criarAnunciante(client, tenantId, input: { userId; nome; email; whatsapp; termosAceitosEm: string | null; criadoPor: string | null; consentimentoVerbalEm: string | null }): Promise<Anunciante>`
  - `listarAnunciosDoAnunciante(client, tenantId, anuncianteId): Promise<Anuncio[]>`
  - `buscarAnuncioDoAnunciante(client, tenantId, anuncianteId, propertyId): Promise<Anuncio | null>`: filtra por **tenant, anunciante e id**
  - `buscarAnuncio(client, tenantId, propertyId): Promise<Anuncio | null>`: só para a moderação
  - `contarAnunciosNoLimite(client, tenantId, anuncianteId): Promise<number>` (situações em que `contaParaLimite` é true)
  - `criarAnuncio(client, tenantId, anuncianteId, campos: CamposAnuncio): Promise<Anuncio>`: cria a `property` (`status: 'draft'`, `code` de `gerarCodigoAnuncio()`, `title` de `tituloDoAnuncio`, `city`/`state` do tenant) e a linha lateral em `em_analise`
  - `salvarPendencia(client, tenantId, anuncianteId, propertyId, p: PendenciaAnuncio): Promise<Anuncio>`
  - `atualizarSituacao(client, tenantId, propertyId, patch: Partial<Pick<Anuncio, 'situacao' | 'motivoRecusa' | 'numeroConferido' | 'numeroConferidoEm' | 'publicadoEm' | 'expiraEm' | 'saiuDoArEm' | 'recusadoEm' | 'encerramento' | 'peloSite' | 'pendencia'>>): Promise<void>`
  - `listarFila(client, tenantId): Promise<Anuncio[]>`: `em_analise` e os `no_ar` com pendência
  - `listarParaCiclo(client, tenantId): Promise<Anuncio[]>`
  - `apagarAnuncio(client, tenantId, propertyId): Promise<void>`: apaga a property, e a lateral sai em cascata
  - `gerarCodigoAnuncio(): string`: `'C'` + 6 caracteres de `ABCDEFGHJKMNPQRSTUVWXYZ23456789`
- Produces (auth):
  - `requireUsuarioClassificados(event): Promise<{ user: User; tenant: Tenant }>`: Bearer, `getUser`, `exigirClassificados`
  - `requireAnunciante(event): Promise<{ user: User; tenant: Tenant; anunciante: Anunciante }>`: 403 sem linha em `classificados_anunciantes`

- [ ] **Step 1: Testes que falham**
  - Isolamento (`memoriaSupabase`, anunciantes A e B no mesmo tenant): `buscarAnuncioDoAnunciante(db, t, A, anuncioDeB)` → `null`; `salvarPendencia(db, t, A, anuncioDeB, ...)` rejeita com 404 e não altera a linha de B.
  - Isolamento entre tenants: `buscarAnuncio(db, t2, anuncioDoT1)` → `null`.
  - `contarAnunciosNoLimite` com 2 `no_ar`, 1 `em_analise` e 1 `recusado` → `3` (**Review Focus 2**).
  - `criarAnuncio` grava a property com `status: 'draft'` e a lateral com `situacao: 'em_analise'`.
  - O mapper não devolve chave em snake_case (`Object.keys(...)` sem `_`).
- [ ] **Step 2: Rodar** → FAIL.
- [ ] **Step 3: Implementar.** Toda leitura lista colunas explícitas, sem `select('*')`.
- [ ] **Step 4: Rodar** → PASS.
- [ ] **Step 5: Revisão** — agente `tenant-security-reviewer` sobre os três arquivos.
- [ ] **Step 6: Commit** — `feat(classificados): repository e auth do anunciante`

---

### Task 6: Cadastro e conta do anunciante (API)

**Files:**
- Create: `server/api/classificados/cadastro.post.ts`, `server/api/classificados/conta.get.ts`, `server/api/classificados/conta/assumir.post.ts`, `server/api/classificados/conta.delete.ts`
- Modify: `server/utils/email-templates.ts` (`emailConfirmarCadastroAnunciante`, `emailAssumirConta`), `server/utils/rate-limit.ts` (ampliar o union `table` para `'classificados_anunciantes' | 'classificados_denuncias'`)
- Test: `test/server/classificados-cadastro.test.ts`

**Interfaces:**
- Consumes: `criarAnunciante`, `requireUsuarioClassificados`, `requireAnunciante`, `linkDeAcesso`, `enviarEmail`, `requestIpHash`.
- Produces:
  - `POST /api/classificados/cadastro` `{ nome, email, whatsapp, senha, aceiteTermos: true }` → **202** `{ ok: true }` **sempre** que o corpo é válido. Cria o usuário com `auth.admin.generateLink({ type: 'signup', email, password })`, cria o anunciante com `termosAceitosEm = now`, manda o link `linkDeAcesso` para `/anunciar/confirmar`. E-mail já registrado: não cria nada, manda um e-mail "você já tem conta, entre por aqui" e responde o mesmo 202. Rate limit de 3 por IP a cada 10 min.
  - `GET /api/classificados/conta` → `{ anunciante: Anunciante, emailConfirmado: boolean }`.
  - `POST /api/classificados/conta/assumir` `{ aceiteTermos: true }` → grava `termos_aceitos_em` (conta criada em nome do proprietário).
  - `DELETE /api/classificados/conta` → apaga os anúncios (fotos públicas e pendentes, via Tarefa 7), a linha do anunciante e o usuário do Auth **só se** ele não for membro de painel nem usuário de portal; senão, apaga só o papel de anunciante.
- [ ] **Step 1: Testes que falham** (`fakeSupabaseWithAuth`)
  - E-mail novo → 202, `authCalls` contém `generateLink` com `type: 'signup'`, e uma linha inserida em `classificados_anunciantes`.
  - E-mail existente → **o mesmo** 202 e corpo, nenhuma linha inserida (**Review Focus 5**).
  - `whatsapp: '9999'` → 400; `aceiteTermos` ausente → 400.
  - `DELETE` de quem também é `portal_users` → não chama `auth.admin.deleteUser`.
- [ ] **Step 2: Rodar** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar** → PASS.
- [ ] **Step 5: Commit** — `feat(classificados): cadastro, assumir conta e exclusão`

---

### Task 7: Fotos pendentes no bucket privado

**Files:**
- Create: `server/utils/classificados-fotos.ts`, `server/api/classificados/anuncios/[id]/fotos.post.ts`
- Test: `test/server/classificados-fotos.test.ts`

**Interfaces:**
- Consumes: `prepararFotos`, `tipoPelosBytes` de `server/utils/gestao-fotos.ts`; `insertPropertyImages`.
- Produces:
  - `const BUCKET_PENDENTES = 'classificados-pendentes'`
  - `guardarPendentes(db, slug, propertyId, fotos: FotoPreparada[]): Promise<{ path: string; pathSm: string }[]>`
  - `urlsAssinadas(db, paths: string[], segundos = 300): Promise<Record<string, string>>`
  - `promoverFotos(db, tenantId, slug, propertyId, plano: FotoPlanejada[]): Promise<void>`: baixa as pendentes do bucket privado, sobe no `property-images` (caminho `<slug>/...`), reescreve `property_images` na ordem do plano (o primeiro é a capa), apaga do storage público as imagens `atual` que saíram do plano e apaga do bucket privado as pendentes promovidas
  - `apagarPendentes(db, paths: string[]): Promise<void>`
  - `POST /api/classificados/anuncios/[id]/fotos` `{ fotos: [{ url, urlSm }] }` (data URLs, até 4 por requisição) → `{ fotos: { path, pathSm, url }[] }`. Recusa se o total do anúncio passaria de `FOTOS_ANUNCIO_MAX`.
- [ ] **Step 1: Testes que falham** (`memoriaSupabase` com storage)
  - Upload → objeto em `classificados-pendentes/<slug>/<id>/...`, nada em `property-images`.
  - 16ª foto → 400.
  - `promoverFotos` com plano `[pendente P1, atual I2]` e atuais `[I1, I2]` → `property_images` fica `[P1 (capa), I2]`, I1 sai do storage público, P1 sai do privado.
  - Anunciante A enviando foto para o anúncio de B → 404.
- [ ] **Step 2: Rodar** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar** → PASS.
- [ ] **Step 5: Commit** — `feat(classificados): fotos em análise em bucket privado`

---

### Task 8: Anúncios do anunciante (API)

**Files:**
- Create: `server/api/classificados/anuncios.get.ts`, `server/api/classificados/anuncios.post.ts`, `server/api/classificados/anuncios/[id].get.ts`, `server/api/classificados/anuncios/[id].put.ts`, `server/api/classificados/anuncios/[id]/acao.post.ts`
- Modify: `server/utils/lead-alert.ts` ou novo `server/utils/classificados-aviso.ts` (`avisarModeracao(tenant, tipo: 'anuncio' | 'edicao' | 'denuncia', propertyId)`), `server/utils/email-templates.ts` (`emailNovoNaFila`)
- Test: `test/server/classificados-anuncios.test.ts`

**Interfaces:**
- Consumes: Tarefas 5 e 7.
- Produces:
  - `GET /anuncios` → `Anuncio[]` do anunciante, com `fotosPendentes` em URL assinada.
  - `POST /anuncios` `{ campos: CamposAnuncio, fotos: FotoPlanejada[] }` → 201 `Anuncio`. Exige `emailConfirmado` (403 com mensagem clara, salvo conta criada por quem modera) e `contarAnunciosNoLimite < LIMITE_ANUNCIOS` (409). Chama `avisarModeracao`.
  - `PUT /anuncios/[id]` `{ campos: Partial<CamposAnuncio>, fotos?: FotoPlanejada[] }`: `camposImediatos` aplica direto na property; `camposModerados` e `fotos` viram `pendencia` (e o anúncio continua `no_ar` se já estava). Com anúncio `em_analise` ou `recusado`, aplica tudo direto e volta para `em_analise`. Chama `avisarModeracao` quando há pendência.
  - `POST /anuncios/[id]/acao` `{ acao: 'tirar_do_ar' | 'renovar' | 'alugado' | 'vendido', peloSite?: boolean }`:
    - `tirar_do_ar` → `fora_do_ar`, property `draft`, `saiuDoArEm = now`;
    - `renovar` (só de `no_ar` ou `fora_do_ar`) → `no_ar`, property `active`, `expiraEm = now + 30d`, `saiuDoArEm = null`;
    - `alugado`/`vendido` → `encerrado`, property `rented`/`sold`, `encerramento`, `peloSite`, `saiuDoArEm = now`.
- [ ] **Step 1: Testes que falham**
  - 4º anúncio com 3 no limite → 409.
  - E-mail não confirmado → 403.
  - `PUT` de `price` num `no_ar` → property atualizada, `pendencia` continua `null`.
  - `PUT` de `description` num `no_ar` → property inalterada, `pendencia.campos.description` gravada, situação continua `no_ar`.
  - `renovar` de `fora_do_ar` → `expiraEm` = agora + 30 dias, property `active`.
  - `alugado` com `peloSite: true` → property `rented`, `encerramento: 'alugado'`.
- [ ] **Step 2: Rodar** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar** → PASS; `tenant-security-reviewer`.
- [ ] **Step 5: Commit** — `feat(classificados): API de anúncios do anunciante`

---

### Task 9: Site público — contato, selo, denúncia, 404 e FAB

**Files:**
- Create: `server/api/classificados/contato/[codigo].get.ts`, `server/api/classificados/denuncias.post.ts`, `app/components/classificados/SeloAnuncio.vue`, `app/components/classificados/DenunciarAnuncio.vue`
- Modify: `app/components/layout-portal/Imovel.vue:124-133,153`, `app/components/PropertyStickyCta.vue:68`, `app/components/layout-portal/Cartao.vue`, `app/components/layout-portal/Home.vue:191,205`, `app/components/layout-portal/Footer.vue:67`, `shared/utils/header-menu.ts:21`, `server/api/properties/[code]/encerrado.get.ts`, `server/repositories/property.repository.ts:353` (`getPropertyEncerradoByCode`), `public/robots.txt` ou a rota que o gera (`Disallow: /api/`)
- Test: `test/server/classificados-publico.test.ts`, `test/server/public-payload-guardrail.test.ts`

**Interfaces:**
- Consumes: `registrarEvento` e `visitanteDoDia` (Tarefa 10, que vem antes desta).
- Produces:
  - `GET /api/classificados/contato/[codigo]?o=imovel|barra_fixa` → **302** para `https://wa.me/<whatsapp>?text=<frase com título e link do anúncio>`. Grava `clique_whatsapp`. 404 se o anúncio não está `no_ar`. Limite de 20 por visitante em 10 min (acima disso, 429). Cabeçalhos `Cache-Control: no-store` e `X-Robots-Tag: noindex`.
  - `POST /api/classificados/denuncias` `{ codigo, motivo, texto? }` → 202. Grava a denúncia sem nenhum dado de quem denunciou e chama `avisarModeracao(..., 'denuncia')`. Limite de 3 por IP a cada 10 min.
  - Encerrado: com o recurso ligado, um anúncio cuja lateral tem `publicado_em is null` → 404.
  - No tenant com `classificados`: o botão do imóvel e da barra fixa vira `<a :href="/api/classificados/contato/<code>?o=..." target="_blank" rel="nofollow noopener">`; `SeloAnuncio` aparece no card e no imóvel; FAB, banda e rodapé levam a `/anunciar`; `DenunciarAnuncio` fica no fim da ficha.
- [ ] **Step 1: Testes que falham**
  - Guardrail: o payload de `GET /api/properties/<code>` e o de cards no tenant de classificados não têm `whatsapp`, `anuncianteId`, `email`, `situacao`, `pendencia` (estender `INTERNAL_PROPERTY_COLUMNS`/`INTERNAL_MODEL_KEYS`, `fullPropertyRow()`, `repos` com `'classificados'`).
  - Contato de anúncio `no_ar` → 302 com `Location` começando em `https://wa.me/5567`; de `em_analise` → 404; 21º clique na janela → 429.
  - Encerrado: lateral com `publicado_em: null` → 404; lateral `encerrado` com `publicado_em` → 200 (a página manda 410).
  - Denúncia com `motivo: 'xyz'` → 400; o insert em `classificados_denuncias` não tem coluna de IP nem de visitante.
- [ ] **Step 2: Rodar** → FAIL.
- [ ] **Step 3: Implementar.** O `wa.me` só é montado no servidor. O componente público recebe `code`, nunca o número.
- [ ] **Step 4: Rodar** → PASS; abrir `http://localhost:3000/?tenant=imoveis` e conferir, no código-fonte da ficha, que não há `wa.me` nem os dígitos do anunciante.
- [ ] **Step 5: Commit** — `feat(classificados): contato sem expor telefone, selo, denúncia e 404`

---

### Task 10: Rastreamento — visitante do dia, eventos e aparições

**Files:**
- Create: `server/utils/classificados-visitante.ts`, `server/repositories/classificados-rastreio.repository.ts`, `server/api/classificados/eventos.post.ts`, `app/composables/useClassificadosRastreio.ts`
- Modify: `app/components/layout-portal/Busca.vue` (aparições e busca), `app/components/layout-portal/Imovel.vue` (abertura), `app/app.vue` ou plugin novo `app/plugins/classificados-rastreio.client.ts` (visita por rota)
- Test: `test/server/classificados-rastreio.test.ts`

**Interfaces:**
- Consumes: `diaBrasilia`, `ehRobo`, `origemValida`, `dominioDeReferencia`, `filtrosDeBusca` (Tarefa 1); `clientIpFrom`, `rateLimitIpKey`.
- Produces:
  - `salDoDia(db, dia: string): Promise<string>`: lê; se não existe, insere `randomBytes(32).toString('hex')` com `on conflict do nothing` e lê de novo
  - `visitanteDoDia(event, db, agora = new Date()): Promise<{ visitante: string; dia: string } | null>`: `sha256(sal + ':' + rateLimitIpKey(ip) + ':' + userAgent)`; `null` para robô
  - `registrarEvento(db, tenantId, e: { tipo: TipoEvento; dia: string; visitante: string | null; propertyId?: string; origem?: string | null; referencia?: string | null; filtros?: FiltrosBusca | null; resultados?: number; caminho?: string }): Promise<void>`: sem `origem`, herda a da última `visita` do mesmo visitante no mesmo dia; `abertura`/`clique_whatsapp` repetidos caem no índice único e são ignorados
  - `somarAparicoes(db, tenantId, dia, propertyIds: string[]): Promise<void>` (rpc da 0077, no máximo 60 ids)
  - `POST /api/classificados/eventos` → 204 sempre, num destes formatos:
    - `{ tipo: 'visita', caminho, origem?, referencia? }`
    - `{ tipo: 'busca', filtros, resultados }` (grava `busca_sem_resultado` quando `resultados === 0`)
    - `{ tipo: 'aparicao', codigos: string[] }`
    - `{ tipo: 'abertura', codigo }`
    - `{ tipo: 'cadastro_inicio' | 'cadastro_fotos' | 'cadastro_concluido' }`

    Robô → 204 sem gravar. Recurso desligado → 204 sem gravar. Caminhos `/anunciar*` e `/gestao*` não geram `visita`.
  - `useClassificadosRastreio()` → `{ visita(), busca(filtros, n), aparicoes(codigos), abertura(codigo), cadastro(etapa) }`, via `navigator.sendBeacon`. Nada no aparelho. `busca` e `aparicoes` com debounce de 1,5 s.
- [ ] **Step 1: Testes que falham**
  - Mesmo IP e user-agent no mesmo dia de Brasília → mesmo `visitante`; às 02:59 UTC e 03:01 UTC → visitantes diferentes (**Review Focus 1**).
  - `visitanteDoDia` não grava IP em nenhuma tabela (nenhum insert contém o IP de teste).
  - Duas `abertura` do mesmo visitante e anúncio no mesmo dia → uma linha.
  - `clique_whatsapp` sem origem, depois de uma `visita` com `origem: 'grupo-centro'` → linha com `origem: 'grupo-centro'`.
  - User-agent `Googlebot` → nenhum insert.
  - `aparicao` com 70 códigos → rpc chamada com 60 ids.
  - Guardrail de privacidade: entrada nova para `classificados_eventos` na lista de colunas (Tarefa 13 atualiza a política; aqui o teste já falha se faltar).
- [ ] **Step 2: Rodar** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar** → PASS; no navegador, com `?tenant=imoveis&origem=teste`, a aba Rede mostra os beacons para `/api/classificados/eventos` e nenhum cookie em Application.
- [ ] **Step 5: Commit** — `feat(classificados): rastreamento próprio com visitante do dia`

---

### Task 11: Ciclo de vida no cron

**Files:**
- Create: `server/utils/classificados-ciclo.ts`
- Modify: `server/api/cron/leads-parados.get.ts` (bloco novo, no try/catch próprio), `server/utils/email-templates.ts` (`emailAnuncioSaiuDoAr`, `emailAnuncioApagado`)
- Test: `test/server/classificados-ciclo.test.ts`

**Interfaces:**
- Consumes: `acoesDoCiclo`, `listarParaCiclo`, `atualizarSituacao`, `apagarAnuncio`, `apagarPendentes`, `faixaPreco`.
- Produces:
  - `rodarCicloClassificados(db, agora: Date): Promise<{ tiradosDoAr: number; apagados: number; salApagado: number; eventosApagados: number }>`. Para cada tenant com o recurso ligado:
    - `tirar_do_ar` → `fora_do_ar`, property `draft`, `saiuDoArEm = agora`, e-mail com dois botões que levam a `/anunciar/<id>`: "ainda disponível, renovar" e "já alugou ou vendeu";
    - `apagar` → se `registrar`, grava em `classificados_encerrados` (tipo, finalidade, bairro, `faixaPreco`, dias no ar, encerramento ou `'expirou'`, pelo site, somas de aparições, aberturas e cliques), apaga as fotos públicas e as pendentes, apaga o anúncio e manda o e-mail de "anúncio apagado".

    Depois: apaga `classificados_sal` com `dia < diaBrasilia(agora)` e apaga `classificados_eventos` com `dia` mais antigo que `RETENCAO_EVENTOS_DIAS`.
- [ ] **Step 1: Testes que falham** (`memoriaSupabase`)
  - `no_ar` vencido → vira `fora_do_ar`, property `draft`, 1 e-mail.
  - `fora_do_ar` há 30 dias **com pendência e 2 fotos pendentes** → anúncio apagado, objetos do bucket privado apagados, linha em `classificados_encerrados` sem `nome`, `email` nem `whatsapp` (**Review Focus 3**).
  - Sal de ontem apagado; sal de hoje mantido.
  - Uma falha no e-mail não impede o resto do ciclo (`logError` chamado, contadores corretos).
- [ ] **Step 2: Rodar** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar** → PASS.
- [ ] **Step 5: Commit** — `feat(classificados): ciclo de 30/60 dias no cron diário`

---

### Task 12: Moderação e métricas (API do /gestao)

**Files:**
- Create em `server/api/gestao/classificados/`: `fila.get.ts`, `[id]/conferir-numero.post.ts`, `[id]/aprovar.post.ts`, `[id]/recusar.post.ts`, `denuncias.get.ts`, `denuncias/[id]/resolver.post.ts`, `anunciantes.post.ts`, `anunciantes/[id]/anuncios.post.ts`, `painel.get.ts`; e `server/api/classificados/anuncios/[id]/desempenho.get.ts`
- Modify: `server/repositories/classificados-rastreio.repository.ts` (métricas), `server/utils/email-templates.ts` (`emailAnuncioAprovado`, `emailAnuncioRecusado`)
- Test: `test/server/classificados-moderacao.test.ts`, `test/server/classificados-metricas.test.ts`

**Interfaces:**
- Consumes: `requireGestaoMember` + `exigirClassificados`; Tarefas 5, 7, 10.
- Produces:
  - `GET fila` → `Anuncio[]` com o anunciante (nome, e-mail, WhatsApp) e as URLs assinadas das pendentes.
  - `POST [id]/conferir-numero` → grava `numeroConferido` = WhatsApp efetivo e `numeroConferidoEm`.
  - `POST [id]/aprovar` → 409 se `!podeAprovar`. Aplica a `pendencia` (campos na property, `promoverFotos`, `whatsapp` na lateral), zera a pendência e põe `no_ar`, property `active`, `publicadoEm ??= now`, `expiraEm = now + 30d`. E-mail ao anunciante.
  - `POST [id]/recusar` `{ motivo }` (obrigatório, até 500 caracteres). Com pendência num `no_ar`: descarta a pendência e apaga as fotos pendentes, o anúncio continua no ar. Sem pendência: `recusado`, `recusadoEm`. E-mail com o motivo.
  - `GET denuncias`, `POST denuncias/[id]/resolver`.
  - `POST anunciantes` `{ nome, email, whatsapp, consentimentoVerbal: true }` → usuário criado por `generateLink({ type: 'invite' })`, anunciante com `criadoPor = membro.user_id`, `consentimentoVerbalEm = now`, e-mail `emailAssumirConta` com link para `/anunciar/assumir`. `POST anunciantes/[id]/anuncios` cria o anúncio como na Tarefa 8, sem exigir e-mail confirmado nem aceite.
  - `GET painel?dias=7|30` → `{ metas: { lancadoEm: string | null; anunciosAtivos: number; anunciantesSozinhos: number; cliquesWhatsapp: number; alvo: typeof METAS }, porDia: { dia; visitantes; buscas; cliques }[], origens: { origem; visitantes; cliques }[], semResultado: { filtros: FiltrosBusca; vezes: number }[] (top 20), funilCadastro: { inicio; fotos; concluido }, situacoes: Record<SituacaoAnuncio, number> }`. "Sozinhos" = anunciantes com `criado_por is null` e ao menos um anúncio já publicado desde `lancadoEm`.
  - `GET /api/classificados/anuncios/[id]/desempenho?dias=7|30` (`requireAnunciante`, filtro pelo dono) → `{ aparicoes; aberturas; cliques; taxaAbertura; taxaClique; origens: { origem; pct }[]; porDia: { dia; aparicoes; aberturas; cliques }[] }`.
- [ ] **Step 1: Testes que falham**
  - Aprovar sem número conferido → 409; com o número conferido → `no_ar`, `expiraEm` = +30 dias.
  - Conferir o número, o anunciante troca o WhatsApp na pendência, aprovar → 409.
  - Aprovar uma pendência de fotos → `promoverFotos` chamado com o plano da pendência; `pendencia` volta a `null`.
  - Recusar sem motivo → 400; recusar uma pendência de anúncio `no_ar` → continua `no_ar` e as pendentes são apagadas.
  - `desempenho` do anúncio de outro anunciante → 404.
  - `painel` com `lancadoEm` nulo → metas zeradas e `lancadoEm: null`; com eventos semeados → `cliquesWhatsapp` conta só a partir de `lancadoEm`.
  - Membro de **outro** tenant chamando `fila` → 404 ou 403 (nunca a fila).
- [ ] **Step 2: Rodar** → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar** → PASS; `tenant-security-reviewer`.
- [ ] **Step 5: Commit** — `feat(classificados): moderação, cadastro em nome e métricas`

---

### Task 13: Painel do anunciante (front)

**Files:**
- Create: `app/composables/useAnuncianteAuth.ts`, `app/middleware/anunciante.ts`; em `app/pages/anunciar/`: `index.vue` (meus anúncios), `entrar.vue`, `cadastro.vue`, `confirmar.vue`, `assumir.vue`, `recuperar-senha.vue`, `novo.vue`, `[id].vue` (editar, ações e desempenho); em `app/components/classificados/`: `FormularioAnuncio.vue`, `FotosAnuncio.vue`, `GraficoDias.vue`, `DesempenhoAnuncio.vue`
- Test: `test/shared/classificados.test.ts` (só se surgir lógica pura nova; telas sem teste de unidade)

**Interfaces:**
- Consumes: as APIs das Tarefas 6, 7, 8 e 12; `resizeForUpload` de `app/utils/image.ts`; `useClassificadosRastreio().cadastro`.
- Produces:
  - `useAnuncianteAuth()` → `{ user, init, signIn, signOut, accessToken }`, cópia de `usePortalAuth` com `storageKey: 'imob-anunciante-auth'` e import dinâmico do supabase-js. O papel é checado por `GET /api/classificados/conta`, porque as tabelas não são legíveis pelo cliente.
  - Middleware `anunciante`: só no cliente; sem sessão → `/anunciar/entrar?volta=`; 403 da conta → `signOut` e `?erro=`.
  - `confirmar.vue` e `assumir.vue` seguem `area-cliente/definir-senha.vue:81-124`: `verifyOtp` só no clique em "Continuar". O `assumir.vue` também pede senha nova e o aceite, e chama `POST conta/assumir`.
  - `GraficoDias.vue` props `{ serie: { dia: string; valores: Record<string, number> }[]; series: { chave: string; rotulo: string }[] }`: SVG à mão, sem dependência nova.
  - Todas as páginas com `noindex` e fora do sitemap.
- [ ] **Step 1: Implementar** as páginas, celular primeiro, no visual do Portal. O formulário mostra a contagem "x de 15 fotos" e o limite "x de 3 anúncios".
- [ ] **Step 2: Verificar no preview** (`?tenant=imoveis`, recurso ligado no banco de dev):
  - cadastro → e-mail logado no console do servidor;
  - confirmar → criar anúncio com 3 fotos → aparece "em análise";
  - editar o preço de um `no_ar` → muda na hora;
  - editar a descrição → aparece "alteração em análise";
  - o 4º anúncio mostra a mensagem do limite.
- [ ] **Step 3: `pnpm typecheck && pnpm test`** → PASS.
- [ ] **Step 4: Commit** — `feat(classificados): painel do anunciante em /anunciar`

---

### Task 14: Telas do /gestao — fila, denúncias e painel

**Files:**
- Create em `layers/gestao/app/pages/gestao/classificados/`: `index.vue` (painel), `fila.vue`, `denuncias.vue`, `cadastrar.vue` (cadastro em nome do proprietário)
- Modify: `layers/gestao/domain/permissions.ts:176-216` (entradas de `MENU` e `menuVisivel`, mesma regra de perfil de `vistorias`), `layers/gestao/app/layouts/gestao.vue:17-27,46-49` (`classificadosLigados`, grupo "Classificados"), `layers/gestao/app/composables/useGestaoStore.ts` (`classificadosLigados()`, como `vistoriasLigadas`)
- Test: `layers/gestao/test/` — `menuVisivel` mostra as entradas de classificados só com o recurso ligado

**Interfaces:**
- Consumes: as APIs da Tarefa 12 via `useGestaoApi()`; `GestaoIndicador`; `GraficoDias` (Tarefa 13).
- Produces:
  - Painel: três `GestaoIndicador` de meta ("12 de 30 anúncios ativos" etc., com `alerta` quando `lancadoEm` é nulo), gráfico por dia, tabela de origens, tabela de buscas sem resultado, funil de cadastro e contagem por situação.
  - Fila: cartão por anúncio com as fotos (pendentes por URL assinada), os campos e, se for edição, o diff "antes → depois". Link `wa.me` para o moderador conferir o número. O botão "Número conferido" libera o "Aprovar". "Recusar" abre um campo de motivo obrigatório.
  - Denúncias: lista com o link do anúncio e "Resolver".
  - Cadastrar: nome, e-mail, WhatsApp e a caixa "o proprietário consentiu na conversa", depois o mesmo `FormularioAnuncio` da Tarefa 13.
- [ ] **Step 1: Teste do menu que falha** → rodar → FAIL.
- [ ] **Step 2: Implementar** menu e telas.
- [ ] **Step 3: Rodar** → PASS; verificar no preview: um anúncio criado na Tarefa 13 aparece na fila; aprovar sem conferir está bloqueado; depois de conferir e aprovar, o anúncio aparece em `/?tenant=imoveis`.
- [ ] **Step 4: Commit** — `feat(classificados): fila de moderação e painel no /gestao`

---

### Task 15: Política, termos, guardrails e runbook

**Files:**
- Modify: `app/pages/privacidade.vue` (seções `v-if="tenant?.classificados"` em "Neste site", "Cookies e estatísticas", "Com base em quê", "Com quem compartilhamos", "Por quanto tempo"; e, nesse tenant, esconder a menção a estatísticas da Vercel), `test/server/privacidade-guardrail.test.ts` (colunas de `classificados_eventos` e `classificados_denuncias`, trechos obrigatórios), `docs/runbooks/lgpd-site-publico.md` (tabela de bases legais)
- Create: `app/pages/termos.vue` (404 sem o recurso), `docs/runbooks/classificados-lancamento.md`

**Interfaces:**
- Produces:
  - A política diz, nesse tenant:
    - dados do anunciante e para quê;
    - o WhatsApp público por escolha dele, entregue só no clique;
    - rastreamento sem cookie, com código diário cujo sal é apagado no dia seguinte e sem IP guardado;
    - eventos por 180 dias;
    - anúncio fora do ar em 30 dias e apagado em 60;
    - denúncia sem dado de quem denuncia;
    - Resend para e-mails.
  - Os termos dizem:
    - a plataforma só exibe;
    - o anunciante declara ser o proprietário ou ter autorização;
    - moderação manual e conferência do número;
    - limite de 3 anúncios;
    - denúncia;
    - prazos de 30/60 dias.

    Com o aviso no topo do arquivo: **pede revisão jurídica antes de ligar o recurso em produção**.
  - Runbook:
    1. aplicar a 0076 e a 0077;
    2. criar o tenant `imoveis` (slug, nome "Moradi Imóveis", cidade Três Lagoas/MS, `site_layout = 'portal'`, cores provisórias café `#2B2420` / ipê `#F4B400` até a identidade fechar);
    3. ligar `gestao` e `classificados` em `tenant_features`;
    4. adicionar o membro moderador com segundo fator;
    5. `insert into classificados_config (tenant_id, lancado_em)` **no dia do lançamento**;
    6. conferir o domínio `imoveis.usemoradi.com.br`;
    7. checklist dos e-mails;
    8. lista de links `?origem=` por canal.
- [ ] **Step 1: Atualizar o guardrail primeiro** → rodar → FAIL apontando a política.
- [ ] **Step 2: Escrever a política, os termos e o runbook.**
- [ ] **Step 3: Rodar** `pnpm typecheck && pnpm test` → PASS.
- [ ] **Step 4: Verificação final no preview:** `/privacidade` e `/termos` em `?tenant=imoveis` mostram as seções novas; em `?tenant=demo` não mostram, e `/termos` dá 404. Nenhum script `va.vercel-scripts.com` no HTML de `?tenant=imoveis`.
- [ ] **Step 5: Commit** — `docs(classificados): política, termos e runbook de lançamento`

---

## Ordem e paralelismo

As tarefas 1 a 4 são a base e vêm em sequência. Depois:
- 5 → 6 → 7 → 8 (anunciante);
- 10 depois da 5, e 9 depois da 10 (o contato grava `clique_whatsapp` por `registrarEvento`); 10 pode correr em paralelo com 6–8;
- 11 depende da 7 e da 10;
- 12 depende da 7, 8 e 10;
- 13 depende da 8 e da 12 (desempenho);
- 14 depende da 12 e da 13 (`GraficoDias`, `FormularioAnuncio`);
- 15 por último.

O recurso fica desligado em produção até o runbook, porque develop e produção dividem o banco.
