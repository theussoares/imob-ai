# Vistorias Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Módulo de vistorias: o vistoriador monta o laudo no celular (PWA do `/gestao`, com fila offline), a imobiliária revisa e publica, o inquilino aceita ou contesta na Área do Cliente em 5 dias, com adendo, nova vistoria vinculada, saída comparada com a entrada e registro de problema.

**Architecture:** Domínio puro em `layers/gestao/domain/vistoria-*.ts` (modelo, estados, laudo vigente, fila), testado em Node. Quatro tabelas `gestao_vistoria*` só pela service role, laudo em jsonb com `versao`, mídias uma linha por arquivo com id gerado no aparelho, eventos append-only. Endpoints em `server/api/gestao/vistorias/**` e `server/api/portal/locacoes/[id]/vistorias/**`, sempre com `tenant_id` do contexto e recorte no mapper.

**Tech Stack:** Nuxt 4, Nitro (Vercel), Supabase (Postgres, Storage), Zod, Vitest, `@vite-pwa/nuxt` (já instalado), IndexedDB.

**Spec:** `docs/superpowers/specs/2026-12-02-vistorias-design.md`

**Base:** branch `feat/vistorias` criada a partir de `feat/area-do-cliente-gestao` (vínculos 0065, portal novo, retenção). Se essa branch já estiver na `main`, partir da `main`. PR direto para a `main` (squash).

## Global Constraints

- Flag nova `vistorias` em `tenant_features`; sem ela todo endpoint do módulo responde 404 e o menu some.
- Toda query por `serviceSupabase()` com `tenant_id` do contexto (`requireGestaoMember` / `contextoPortal`), nunca do corpo.
- Tabelas novas: RLS ligada, **sem policy**, `revoke all ... from anon, authenticated`.
- Bucket privado `gestao-vistorias`; mimes `image/jpeg`, `image/webp`, `video/mp4`, `video/quicktime`; caminho do objeto definido pelo servidor; download por URL assinada de 60 s.
- Foto reduzida no aparelho: lado maior 1920 px, JPEG. Vídeo: até 60 s por arquivo.
- Prazo de ciência: `PRAZO_CIENCIA_DIAS = 5`, corridos, contados do **envio bem-sucedido** do e-mail de publicação (`prazoAte = enviadoEm + 5 × 24 h`, exibido no fuso `FUSO_GESTAO`).
- Publicar exige o inquilino com conta ativada: vínculo `inquilino` na locação **e** `portal_users.active` **e** `first_login_at` não nulo.
- Laudo publicado é imutável; correção só por adendo (patch estruturado guardado à parte) ou nova vistoria vinculada.
- Guarda: `PORTAL_RETENCAO_ANOS` após o fim do contrato.
- Comentários, commits e nomes de domínio em português; identificadores em inglês só onde o arquivo já usa. Comentário explica o porquê (ver CLAUDE.md).
- Valores de enum sem acento (`aprovada_por_decurso`); rótulos com acento em `layers/gestao/domain/vistoria-modelo.ts`.
- Antes de cada commit que toque `server/` ou `supabase/migrations`: rodar o agente `tenant-security-reviewer`. Validação: `pnpm typecheck && pnpm test`.
- Migrations NÃO são aplicadas por quem executa o plano (develop e produção dividem o banco): ficam no PR para o dono aplicar.

## Review Focus

1. **App reaberto sem rede no meio da vistoria** → abre, mostra a vistoria e a fila intactas. Teste: Task 12 (spike, critério de aceite) e Task 14 (`retomaFilaDoIndexedDB`).
2. **Mesma mídia enviada duas vezes** (rede caiu depois do servidor gravar) → uma linha só, resposta 200 nas duas. Teste: Task 8 `confirmarMidia é idempotente pelo id`.
3. **Aceite ou contestação no limite do prazo** (um minuto antes e um depois de `prazoAte`) → antes aceita, depois 409 "prazo encerrado" e estado `aprovada_por_decurso`. Teste: Task 2 `aceitar no limite do prazo`.
4. **Vistoriador reatribuído com fila pendente** → upload e laudo do aparelho antigo recusados com 403 identificável; a fila guarda a cópia local e não apaga. Teste: Task 8 `mídia de ex-vistoriador é recusada` e Task 14 `recusa por perda de direito mantém a cópia`.
5. **Mesma pessoa inquilino e fiador da locação** → no papel fiador não vê vistoria; no papel inquilino vê. Teste: Task 16 `papel fiador não recebe vistoria mesmo com vínculo de inquilino`.

---

## Fase 1 — Domínio e banco

### Task 1: Modelo do laudo e lista padrão

**Files:**
- Modify: `layers/gestao/domain/types.ts` (tipos novos; o `Vistoria` antigo fica, é o legado)
- Create: `layers/gestao/domain/vistoria-modelo.ts`
- Test: `layers/gestao/test/domain/vistoria-modelo.test.ts`

**Interfaces:**
- Produces (em `types.ts`):
  ```ts
  type TipoVistoria = 'entrada' | 'saida'
  type EstadoVistoria = 'rascunho' | 'em_revisao' | 'devolvida' | 'publicada' | 'aceita' | 'contestada' | 'aprovada_por_decurso' | 'substituida'
  type CampoItem = 'material' | 'pintura' | 'cor' | 'estado' | 'leitura' | 'quantidade'
  interface ItemVistoria { id: string; nome: string; campos: CampoItem[]; refEntradaId?: string /* só na saída: item da entrada de onde veio */; material?: string; pintura?: string; cor?: string; estado?: string; leitura?: number; quantidade?: number; observacao: string }
  interface AmbienteVistoria { id: string; nome: string; itens: ItemVistoria[] }
  interface LaudoVistoria { ambientes: AmbienteVistoria[] }   // ordem = posição no array
  ```
- Produces (em `vistoria-modelo.ts`): `AMBIENTES_PADRAO: { nome: string; itens: { nome: string; campos: CampoItem[] }[] }[]`, `OPCOES_MATERIAL`, `OPCOES_PINTURA`, `OPCOES_ESTADO` (`{ valor: string; rotulo: string }[]`), `novoAmbiente(nome: string, gerarId: () => string): AmbienteVistoria`, `laudoPadrao(gerarId: () => string): LaudoVistoria`, `numeracao(laudo: LaudoVistoria): Map<string, string>` (id → `"1"` / `"1.1"`).

- [ ] **Step 1: Testes que falham**

```ts
it('lista padrão segue a da imobiliária piloto, na ordem', () => {
  expect(AMBIENTES_PADRAO.map((a) => a.nome)).toEqual(['Sala', 'Cozinha', 'Banheiro', 'Corredor', 'Dormitório 1', 'Dormitório 2', 'Área de serviço / Quintal', 'Frente do imóvel', 'Medidores'])
})
it('medidores usam leitura, não material', () => {
  const m = AMBIENTES_PADRAO.find((a) => a.nome === 'Medidores')!
  expect(m.itens.map((i) => i.nome)).toEqual(['Água', 'Energia', 'Gás'])
  expect(m.itens.every((i) => i.campos.includes('leitura') && !i.campos.includes('material'))).toBe(true)
})
it('chaves entregues é quantidade na frente do imóvel', ...)
it('numeração deriva da ordem e acompanha a remoção de um ambiente', () => {
  // laudo com Sala, Cozinha; remove Sala → Cozinha vira "1", primeiro item "1.1"
})
it('valores de opção não têm acento', () => {
  for (const o of [...OPCOES_MATERIAL, ...OPCOES_PINTURA, ...OPCOES_ESTADO]) expect(o.valor).toMatch(/^[a-z_]+$/)
})
```

- [ ] **Step 2:** `pnpm vitest run layers/gestao/test/domain/vistoria-modelo.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar com os itens e opções da tabela "Lista padrão" da spec (campos por item: luminária e interruptores só `estado` + `cor`; medidores `leitura`; "Chaves entregues" `quantidade`).
- [ ] **Step 4:** Mesmo comando → PASS.
- [ ] **Step 5:** `git commit -m "feat(vistorias): modelo do laudo e lista padrão de ambientes"`

### Task 2: Estados, escritor e prazo

**Files:**
- Create: `layers/gestao/domain/vistoria-estados.ts`
- Test: `layers/gestao/test/domain/vistoria-estados.test.ts`

**Interfaces:**
- Consumes: tipos da Task 1.
- Produces:
  ```ts
  const PRAZO_CIENCIA_DIAS = 5
  interface CicloVistoria { estado: EstadoVistoria; vistoriadorId: string | null; publicadaEm: string | null; emailEnviadoEm: string | null; prazoAte: string | null }
  type AcaoVistoria = 'enviarRevisao' | 'devolver' | 'publicar' | 'registrarEmail' | 'aceitar' | 'contestar' | 'decurso' | 'substituir'
  type AtorVistoria = { tipo: 'membro'; id: string; podeGerir: boolean; podePublicarDireto: boolean } | { tipo: 'inquilino'; portalUserId: string }
  function transicionar(c: CicloVistoria, acao: AcaoVistoria, ator: AtorVistoria, agora: Date): { ok: true; ciclo: CicloVistoria } | { ok: false; erro: string; status: 403 | 409 }
  function estadoEfetivo(c: CicloVistoria, agora: Date): EstadoVistoria   // publicada + prazo vencido → aprovada_por_decurso
  function prazoDe(emailEnviadoEm: string): string                         // + 5 × 24 h, ISO
  function podeGravarLaudo(c: CicloVistoria, ator: AtorVistoria): boolean   // escritor único por estado
  ```

- [ ] **Step 1: Testes que falham** — um `it` por linha:
  - rascunho → `enviarRevisao` só pelo vistoriador atribuído; outro membro: 403.
  - rascunho → `publicar` direto exige `podePublicarDireto`; sem ela: 403.
  - em_revisao → `devolver` e `publicar` só com `podeGerir`.
  - `publicar` grava `publicadaEm` e deixa `prazoAte = null`; `registrarEmail` grava `emailEnviadoEm` e `prazoAte = prazoDe(...)`.
  - `prazoDe('2026-12-02T15:00:00.000Z') === '2026-12-07T15:00:00.000Z'`.
  - **aceitar no limite do prazo**: `prazoAte - 1 min` → ok `aceita`; `prazoAte + 1 min` → 409 `'O prazo para responder terminou.'`.
  - publicada sem `prazoAte` (e-mail não saiu) nunca vira decurso: `estadoEfetivo` continua `publicada`.
  - `estadoEfetivo` de publicada com prazo vencido = `aprovada_por_decurso`; de aceita, sempre aceita.
  - `podeGravarLaudo`: rascunho/devolvida só o vistoriador atribuído; em_revisao só `podeGerir`; publicada e depois: ninguém.
- [ ] **Step 2:** `pnpm vitest run layers/gestao/test/domain/vistoria-estados.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. Tabela de transições como dado (`Record<EstadoVistoria, Partial<Record<AcaoVistoria, ...>>>`), não `if` encadeado.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** `git commit -m "feat(vistorias): estados, escritor único e prazo de ciência"`

### Task 3: Laudo vigente, saída e comparação

**Files:**
- Create: `layers/gestao/domain/vistoria-laudo.ts`
- Test: `layers/gestao/test/domain/vistoria-laudo.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface CorrecaoItem { itemId: string; campos: Partial<Pick<ItemVistoria, 'material' | 'pintura' | 'cor' | 'estado' | 'leitura' | 'quantidade' | 'observacao'>>; justificativa: string }
  interface AdendoVistoria { id: string; numero: number; publicadoEm: string; correcoes: CorrecaoItem[] }
  interface ItemVigente extends ItemVistoria { origem: Partial<Record<keyof CorrecaoItem['campos'], { adendo: number; em: string }>> }
  function laudoVigente(original: LaudoVistoria, adendos: AdendoVistoria[]): { ambientes: (Omit<AmbienteVistoria, 'itens'> & { itens: ItemVigente[] })[] }
  function laudoSaidaDe(vigenteEntrada: LaudoVistoria, gerarId: () => string): LaudoVistoria   // ids novos; cada item leva refEntradaId
  type DiferencaItem = { tipo: 'igual' | 'mudou' | 'novo' | 'removido'; entrada?: ItemVigente; saida?: ItemVistoria; campos: string[] }
  function compararLaudos(vigenteEntrada: ReturnType<typeof laudoVigente>, saida: LaudoVistoria): { ambiente: string; itens: DiferencaItem[] }[]
  ```

- [ ] **Step 1: Testes que falham**
  - adendo 1 muda `estado` de `bom` para `regular` em "2.3"; vigente mostra `regular` com `origem.estado = { adendo: 1 }`; o `original` passado continua `bom` (sem mutação: `structuredClone` antes e `toEqual` depois).
  - adendos aplicados em ordem de `numero`: o 2 vence o 1 no mesmo campo.
  - correção para `itemId` inexistente é ignorada e não lança.
  - `laudoSaidaDe` copia ambientes e itens com ids novos e `refEntradaId` apontando o item de origem, `estado` e `observacao` vazios, `material`/`pintura`/`cor` mantidos.
  - `compararLaudos` marca `mudou` com `campos: ['estado']`, `novo` para item criado na saída e `removido` para item apagado.
- [ ] **Step 2:** → FAIL. **Step 3:** implementar. **Step 4:** → PASS.
- [ ] **Step 5:** `git commit -m "feat(vistorias): laudo vigente com adendos e comparação de saída"`

### Task 4: Perfil vistoriador e permissões

**Files:**
- Modify: `layers/gestao/domain/types.ts` (`Perfil` + `'vistoriador'`; `PermChave` + `'vistorias' | 'publicarVistoria'`)
- Modify: `layers/gestao/domain/permissions.ts` (`PERFIS`, `ORDEM_PERFIS`, `DEFINICOES_PERMISSAO`, `linha` com 5 perfis, `matrizPadrao`, `Capacidades`, `capacidades`, `ChaveMenu` + `'vistorias'`, `MENU`, `menuVisivel`)
- Modify: `layers/gestao/domain/auth.ts` (`PERFIS_VALIDOS`)
- Modify: `layers/gestao/app/components/GestaoMatrizPermissoes.vue` (coluna nova)
- Test: `layers/gestao/test/domain/permissions-vistorias.test.ts`

**Interfaces:**
- Produces: `Capacidades.vistorias: boolean`, `Capacidades.publicarVistoria: boolean`; `MENU` item `{ chave: 'vistorias', rotulo: 'Vistorias', rota: '/gestao/vistorias', pronto: true }`; `rotaInicial(perfil: Perfil): string` (vistoriador → `/gestao/vistorias`, demais → `/gestao`).

- [ ] **Step 1: Testes que falham**
  - `matrizPadrao().vistorias` = corretor `nao`, recepcao `sim`, juridico `sim`, dono `sim`, vistoriador `nao`; `publicarVistoria` = todos `nao` exceto recepcao/juridico/dono `sim`.
  - vistoriador: toda chave antiga `nao` (inclui `verTodos`, que passa a aceitar `nao` só para ele).
  - `locacoesVisiveis` e `processosVisiveis` com `verTodos = 'nao'` devolvem `[]` **inclusive para locação sem corretor**: hoje a regra é `l.corretorId === sessao.corretorId`, e o vistoriador tem `corretorId = null`, então veria toda locação sem corretor.
  - `menuVisivel(m, 'vistoriador', k)` é `true` só para `'vistorias'`; `'vistorias'` para recepção depende de `vistorias === 'sim'`.
  - `matrizComPadrao` de uma matriz salva com 4 perfis preenche a coluna `vistoriador` com o padrão (matriz guardada antes do perfil existir).
  - `rotaInicial('vistoriador') === '/gestao/vistorias'`.
- [ ] **Step 2:** → FAIL. **Step 3:** implementar; `menuVisivel` ganha `if (perfil === 'vistoriador') return chave === 'vistorias'` com comentário do porquê (o `default: true` abriria Dashboard e Imóveis). Middleware `layers/gestao/app/middleware/gestao.ts` manda o vistoriador para `rotaInicial` ao tentar qualquer outra rota.
- [ ] **Step 4:** `pnpm test` inteiro → PASS (testes antigos de matriz com 4 colunas precisam de ajuste, não de remoção).
- [ ] **Step 5:** `git commit -m "feat(gestao): perfil vistoriador e permissões de vistoria"`

### Task 5: Migration 0067

**Files:**
- Create: `supabase/migrations/0067_gestao_vistorias.sql` (usar o agente `migration-author`)
- Create: `test/server/gestao-vistorias-migration.test.ts`

Conteúdo, nesta ordem: check de `gestao_members.perfil` com `'vistoriador'` (drop/add idempotente); constraint de `tenant_features.feature` com `'vistorias'` mantendo **todos** os valores atuais (lição da 0056); `gestao_vistorias` (`tenant_id`, `id uuid`, `locacao_id text`, `tipo`, `estado` com check dos 8 valores, `vistoriador_member_id uuid` FK composta para `gestao_members (tenant_id, id)`, `origem_id`, `entrada_id`, `publicada_em`, `email_enviado_em`, `prazo_ate`, `laudo jsonb`, `adendos jsonb default '[]'`, `versao int`, `created_by`, timestamps; índices `(tenant_id, locacao_id)`, `(tenant_id, vistoriador_member_id)`, `(tenant_id, estado)`); `gestao_vistoria_midias` (`id uuid` **sem default**, vindo do aparelho; `alvo_tipo` in `item|adendo|contestacao|ocorrencia`; `alvo_id`; `tipo` in `foto|video`; `storage_path`; `mime`; `tamanho`; `sha256 text`; `capturada_em`; `recebida_em`; `enviado_por_member`/`enviado_por_portal_user`; `confirmada boolean`); `gestao_vistoria_eventos` (append-only); `gestao_vistoria_ocorrencias`; bucket `gestao-vistorias` (privado, mimes da Global Constraints, `file_size_limit` = o menor entre 100 MB e o limite global do projeto: **conferir no painel do Supabase antes** e escrever o valor medido no comentário). RLS sem policy + `revoke all` em todas.

- [ ] **Step 1: Teste que falha** (lê o SQL como texto, padrão de `gestao-locacoes-migration.test.ts`):
  - toda `create table ... gestao_vistoria*` tem `enable row level security` e `revoke all ... from anon, authenticated`;
  - nenhuma `create policy`;
  - a constraint de `tenant_features` contém `'portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias'`;
  - o bucket é `public = false` e a lista de mimes é exatamente a da spec;
  - `gestao_vistoria_midias.id` não tem `default`.
- [ ] **Step 2:** → FAIL. **Step 3:** escrever a migration, com comentário de porquê no topo. **Step 4:** → PASS, e `test/server/gestao-migration-guardrail.test.ts` também.
- [ ] **Step 5:** `git commit -m "feat(db): 0067 vistorias, perfil vistoriador e bucket privado"`

### Task 6: Entitlement, mapper e repository

**Files:**
- Modify: `server/utils/entitlement.ts` (`RecursoOpcional` + `'vistorias'`, `vistoriasAtiva(tenantId)`)
- Create: `server/mappers/gestao-vistoria.ts`
- Create: `server/repositories/gestao-vistoria.repository.ts`
- Test: `test/server/gestao-vistoria-repository.test.ts`, `test/server/gestao-vistoria-mapper.test.ts`

**Interfaces:**
- Produces (mapper): `laudoSchema` (Zod do `LaudoVistoria`), `adendoSchema`, `toVistoria(row): VistoriaVersionada` com `VistoriaVersionada = { vistoria: VistoriaModulo; versao: number }`, com `VistoriaModulo = CicloVistoria & { id: string; locacaoId: string; tipo: TipoVistoria; origemId: string | null; entradaId: string | null; laudo: LaudoVistoria; adendos: AdendoVistoria[]; criadaEm: string }` (declarado em `types.ts`), `toMidia(row): MidiaVistoria`, `toEvento(row): EventoVistoria`.
- Produces (repository, client sempre 1º argumento): `inserirVistoria(db, tenantId, v)`, `buscarVistoria(db, tenantId, id)`, `listarVistorias(db, tenantId, filtro: { estado?; locacaoId?; vistoriadorId? })`, `gravarVistoria(db, tenantId, v, versaoEsperada): Promise<'ok' | 'conflito'>`, `registrarEvento(db, tenantId, e)`, `listarEventos(db, tenantId, vistoriaId)`, `upsertMidiaPendente(db, tenantId, m)`, `confirmarMidia(db, tenantId, id, sha256, tamanho)`, `listarMidias(db, tenantId, vistoriaId)`, `inserirOcorrencia`, `listarOcorrencias`, `marcarOcorrenciaVista`.

- [ ] **Step 1: Testes que falham** com `fakeSupabase`: toda função chama `.eq('tenant_id', tenantId)` (`hadEq`); `gravarVistoria` filtra por `versao` e devolve `'conflito'` com 0 linhas; nenhum `select('*')`; mapper rejeita laudo com item sem `id` e aceita `adendos` vazio.
- [ ] **Step 2:** → FAIL. **Step 3:** implementar. **Step 4:** → PASS.
- [ ] **Step 5:** rodar `tenant-security-reviewer`; `git commit -m "feat(vistorias): mapper, repository e flag vistorias"`

## Fase 2 — Gestão

### Task 7: Serviço e endpoints da vistoria (gestão)

**Files:**
- Create: `server/utils/gestao-vistorias.ts`
- Create: `server/api/gestao/vistorias.get.ts`, `vistorias.post.ts`, `vistorias/[id].get.ts`, `vistorias/[id]/laudo.put.ts`, `vistorias/[id]/acoes.post.ts`
- Modify: `layers/gestao/domain/acoes-locacao.ts` (`marcarVistoriaPublicada`, `encerrarLocacao`), `layers/gestao/domain/locacao-requisitos.ts` (etapa 6), `layers/gestao/domain/types.ts` (`Locacao.vistoriaEntradaPublicada?`, `vistoriaSaidaPublicada?: { vistoriaId: string; publicadaEm: string }`), `server/mappers/gestao-locacao.ts` (Zod dos dois campos)
- Test: `test/server/gestao-vistorias.test.ts`, `layers/gestao/test/domain/acoes-locacao.test.ts`, `layers/gestao/test/domain/locacao-requisitos.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 3, 4, 6.
- Produces: `CtxVistorias = ContextoGestao` + `vistoriasAtiva` checado em `contextoVistorias(event)`; `criarVistoria(ctx, { locacaoId, tipo, vistoriadorId })`, `listarParaSessao(ctx, filtro)` (vistoriador: só `vistoriador_member_id = ctx.membro.id`, sem dados das partes), `obterParaSessao(ctx, id)`, `gravarLaudo(ctx, id, laudo, versao)`, `executarAcao(ctx, id, acao, dados)`. Ações: `enviarRevisao`, `devolver { motivo }`, `publicar`, `reatribuir { vistoriadorId }`, `reenviarEmail`. Body de saída para o vistoriador: `{ id, tipo, estado, locacaoId, imovel: { endereco } , laudo, versao, entradaVigente? }`.

- [ ] **Step 1: Testes que falham**
  - sem flag `vistorias`: 404 em todos.
  - vistoriador lista só as suas; resposta não tem as chaves `locatario`, `locador`, `contrato`, `cobrancas`, `garantia` (asserção por chave, recursiva).
  - `gravarLaudo` com escritor errado → 403; versão velha → 409; publicada → 409 `'Vistoria publicada não pode ser editada.'`.
  - `publicar` sem vínculo `inquilino`, ou com `portal_user.first_login_at = null`, ou `active = false` → 409 `'O inquilino precisa ativar a Área do Cliente antes da publicação.'`.
  - `publicar` de entrada chama `marcarVistoriaPublicada` na locação (retry uma vez em conflito de `versao` da locação).
  - saída só com contrato (`concluidas[6]`), como `salvarVistoria` hoje.
  - domínio: etapa 6 sem pendência com `vistoriaEntradaPublicada` **ou** legado com foto; `encerrarLocacao` aceita `vistoriaSaidaPublicada` **ou** legado `vistoriaSaida`.
- [ ] **Step 2:** → FAIL. **Step 3:** implementar; cada ação grava evento e entrada na auditoria (`gestao_eventos`, alvo `locacao`). **Step 4:** → PASS.
- [ ] **Step 5:** `tenant-security-reviewer`; `git commit -m "feat(vistorias): criar, revisar e publicar no gestão"`

### Task 8: Mídias (upload, confirmação, download)

**Files:**
- Create: `server/utils/gestao-vistoria-midias.ts`
- Create: `server/api/gestao/vistorias/[id]/midias.post.ts` (inicia), `midias/[midiaId]/confirmar.post.ts`, `midias/[midiaId].get.ts` (URL assinada)
- Test: `test/server/gestao-vistoria-midias.test.ts`

**Interfaces:**
- Produces: `iniciarMidia(ctx, vistoriaId, { id, alvoTipo, alvoId, tipo, mime, tamanho, capturadaEm }) → { uploadUrl, token, jaConfirmada: boolean }`; `confirmarMidia(ctx, vistoriaId, midiaId) → MidiaVistoria`; `urlDaMidia(ctx, vistoriaId, midiaId) → { url }`. Caminho: `${tenantId}/${vistoriaId}/${midiaId}.${ext}`.

- [ ] **Step 1: Testes que falham**
  - **confirmarMidia é idempotente pelo id**: segunda chamada devolve a mesma mídia, uma linha só; `iniciarMidia` de id já confirmado devolve `jaConfirmada: true` sem URL nova.
  - **mídia de ex-vistoriador é recusada**: vistoria reatribuída → 403 com `data.motivo = 'sem_direito'`.
  - vistoria publicada → 409 `data.motivo = 'publicada'`.
  - confirmação confere os primeiros bytes (JPEG `FF D8 FF`, MP4/MOV `ftyp` no byte 4) e grava `sha256` calculado no servidor; mime declarado diferente do real → 422 e objeto removido.
  - `capturadaEm` no futuro (> agora + 5 min) → grava `recebidaEm` e marca `capturadaEm` como recebida (relógio do aparelho errado).
- [ ] **Step 2:** → FAIL. **Step 3:** implementar (padrão de `server/utils/gestao-documentos.ts`: `createSignedUploadUrl`, linha pendente antes do objeto). **Step 4:** → PASS.
- [ ] **Step 5:** `tenant-security-reviewer`; `git commit -m "feat(vistorias): upload de fotos e vídeos com id do aparelho"`

### Task 9: E-mail de publicação e prazo

**Files:**
- Modify: `server/utils/email-templates.ts` (`emailVistoriaPublicada({ imobiliaria, imovel, prazoAte, link })`)
- Create: `server/utils/vistoria-avisos.ts`
- Test: `test/server/vistoria-avisos.test.ts`

**Interfaces:**
- Produces: `avisarImobiliaria(tenant: Tenant, aviso: { tipo: 'contestacao' | 'ocorrencia'; locacaoId: string; imovel: string }, deps = DEPS_REAIS): Promise<void>` (para `tenant.email`, sem dado pessoal do inquilino além do nome; usado nas Tasks 16 e 22) e `avisarPublicacao(ctx, vistoria, deps = DEPS_REAIS): Promise<{ enviado: boolean }>` — envia ao inquilino vinculado; sucesso chama `transicionar(..., 'registrarEmail')` e grava `prazo_ate`; falha grava evento `email_falhou` e deixa `prazo_ate` nulo. `deps` no formato de `DepsAviso` (`server/utils/portal-avisos.ts`).

- [ ] **Step 1: Testes que falham**: envio ok grava `prazo_ate = prazoDe(enviadoEm)`; `enviar` lança → `prazo_ate` continua nulo e evento `email_falhou`; e-mail não leva CPF nem telefone (asserção sobre o HTML); `reenviarEmail` (Task 7) só funciona com `prazo_ate` nulo.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** `git commit -m "feat(vistorias): e-mail de publicação abre o prazo de ciência"`

### Task 10: Telas do gestão

**Files:**
- Create: `layers/gestao/app/pages/gestao/vistorias/index.vue` (fila por estado), `layers/gestao/app/pages/gestao/vistorias/[id].vue` (revisão, ações, eventos, se o inquilino abriu, prazo)
- Create: `layers/gestao/app/components/GestaoLaudoEditor.vue` (ambientes, itens, campos, numeração; usado na revisão e no campo), `GestaoVistoriaNovaModal.vue`
- Modify: `layers/gestao/app/components/GestaoLocacaoVistoria.vue` (etapa 6 mostra a vistoria do módulo e o legado só leitura), `layers/gestao/app/services/GestaoRepository.ts` + `HttpGestaoRepository.ts` + `MockGestaoRepository.ts` (métodos de vistoria)
- Test: `layers/gestao/test/services/contrato-gestao.test.ts` (contrato do repositório inclui os métodos novos)

- [ ] **Step 1:** Teste de contrato falha (métodos `listarVistorias`, `obterVistoria`, `criarVistoria`, `gravarLaudo`, `acaoVistoria` ausentes no Http e no Mock).
- [ ] **Step 2:** → FAIL. **Step 3:** implementar telas no padrão visual do gestão (tokens de `gestao-tema.css`, tema claro e escuro). **Step 4:** → PASS; `pnpm typecheck`.
- [ ] **Step 5:** verificar no navegador (`pnpm dev`, `?tenant=` de demo com a flag): criar, editar, enviar, devolver, publicar bloqueado sem conta ativada. `git commit -m "feat(vistorias): telas de vistoria no gestão"`

### Task 11: Laudo para impressão (PDF)

**Files:**
- Create: `app/components/VistoriaLaudoImpressao.vue` (compartilhado entre gestão e portal), `layers/gestao/app/pages/gestao/vistorias/[id]/laudo.vue`
- Test: `test/app/vistoria-laudo-impressao.test.ts` (função pura `linhaDoItem(item: ItemVigente): string` exportada de `layers/gestao/domain/vistoria-modelo.ts`)

- [ ] **Step 1: Teste que falha**: `linhaDoItem` produz `"Porta : material - metal; pintura - conservada; cor - branco; estado - bom. Observações: fechadura com 2 chaves"` (formato do print) e marca campo de adendo com `"(adendo 1)"`.
- [ ] **Step 2–4:** FAIL → implementar (grade de fotos com rótulo `"1.1 - PORTA"` e `capturadaEm` em `rotuloQuando`; rodapé com estado, `publicadaEm`, aceite ou decurso, lista de SHA-256) → PASS.
- [ ] **Step 5:** `git commit -m "feat(vistorias): laudo em página de impressão"`

## Fase 3 — App de campo

### Task 12: Spike do offline (descartável)

Objetivo: provar que o `/gestao` instalado **abre sem rede** e mostra uma rota do vistoriador, com service worker de escopo `/gestao/` no domínio público e manifest próprio, sem registrar SW fora de `/gestao/`.

- [ ] **Step 1:** Em branch descartável, registrar o SW com `scope: '/gestao/'` (hoje `app/plugins/pwa.client.ts` só registra no host de painel), servir `start_url`/`scope` `/gestao/` e testar duas formas de shell offline: (a) prerender de `/gestao/vistorias` no precache; (b) `navigateFallback` para um HTML estático do shell com o `<link rel="manifest">` fixo.
- [ ] **Step 2:** Critério de aceite medido num celular real (Android Chrome e iOS Safari): instalar, abrir uma vistoria com rede, matar o app, modo avião, reabrir → a rota abre. E `curl` no site público mostra que nenhuma página fora de `/gestao/` registra SW.
- [ ] **Step 3:** Escrever o resultado e a forma escolhida na seção "PWA e offline" da spec. Se nenhuma funcionar no domínio público, parar e levar ao usuário a alternativa da spec (`painel.<domínio>/gestao`). Commit só da spec: `git commit -m "docs(vistorias): resultado do spike de abertura offline"`

### Task 13: PWA do gestão

**Files:**
- Modify: `app/plugins/pwa.client.ts`, `server/plugins/pwa-head.ts`, `server/routes/manifest.webmanifest.get.ts` (ou rota nova `/gestao/manifest.webmanifest`), `nuxt.config.ts` (`pwa.workbox`), conforme a forma escolhida na Task 12
- Test: `test/server/pwa-gestao.test.ts`

- [ ] **Step 1: Testes que falham**: manifest do gestão tem `scope: '/gestao/'` e `start_url: '/gestao/'`; o `<link rel="manifest">` do gestão só sai em caminho `/gestao`; `navigateFallbackDenylist` continua com `/^\/api\//`; site público continua sem manifest.
- [ ] **Step 2–4:** FAIL → implementar → PASS; `pnpm test:css-inline` (mexe no build).
- [ ] **Step 5:** `git commit -m "feat(gestao): PWA instalável com escopo /gestao/"`

### Task 14: Fila no aparelho

**Files:**
- Create: `layers/gestao/domain/fila-vistoria.ts` (regras puras), `layers/gestao/app/services/filaVistoriaIdb.ts` (IndexedDB nativo, sem dependência nova), `layers/gestao/app/composables/useFilaVistoria.ts`
- Test: `layers/gestao/test/domain/fila-vistoria.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type ItemFila = { tipo: 'midia'; midiaId: string; vistoriaId: string; tentativas: number; proximaEm: number } | { tipo: 'laudo'; vistoriaId: string; versaoBase: number; tentativas: number; proximaEm: number }
  type Resposta = { ok: true } | { ok: false; status: number; motivo?: 'sem_direito' | 'publicada' | 'conflito' }
  function proximo(fila: ItemFila[], agora: number): ItemFila | null           // mídias antes do laudo
  function aplicarResposta(fila: ItemFila[], item: ItemFila, r: Resposta, agora: number): { fila: ItemFila[]; aviso?: 'conflito' | 'sem_direito' | 'publicada' }
  function podeFinalizar(fila: ItemFila[], vistoriaId: string): boolean
  ```
  Backoff: `min(2^tentativas × 5 s, 5 min)`.

- [ ] **Step 1: Testes que falham**
  - mídias saem antes do laudo da mesma vistoria.
  - erro de rede (status 0) e 5xx reagendam com backoff; 200 remove.
  - **recusa por perda de direito mantém a cópia**: 403 `sem_direito` tira o item da fila ativa mas devolve `aviso: 'sem_direito'` e o item vai para `retidos` (nunca apagado).
  - 409 `conflito` no laudo → `aviso: 'conflito'`, item retido até o vistoriador escolher.
  - `podeFinalizar` falso com qualquer mídia ou laudo da vistoria na fila ou retido.
  - **retomaFilaDoIndexedDB**: `filaVistoriaIdb` com `fake-indexeddb` (devDependency) grava, "fecha" e relê a mesma fila e os blobs.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** `git commit -m "feat(vistorias): fila no aparelho com reenvio e retenção de conflito"`

### Task 15: Tela de campo

**Files:**
- Create: `layers/gestao/app/pages/gestao/vistorias/[id]/campo.vue`, `layers/gestao/app/components/GestaoCapturaMidia.vue`
- Modify: `layers/gestao/app/composables/useRedimensionarFoto.ts` (parâmetro de lado máximo; vistoria usa 1920), `layers/gestao/domain/vistoria-modelo.ts` (`duracaoVideoOk(segundos: number): boolean`, limite 60)
- Test: `layers/gestao/test/domain/vistoria-modelo.test.ts` (`duracaoVideoOk(60) === true`, `duracaoVideoOk(61) === false`)

- [ ] **Step 1–4:** teste de duração FAIL → implementar a tela: `GestaoLaudoEditor` + captura por `<input type="file" accept="image/*" capture="environment">` e `accept="video/*"` (a `Permissions-Policy` bloqueia `getUserMedia`); hora da captura de `File.lastModified` antes de reduzir; duração do vídeo por `<video>.duration`; contador "N aguardando envio"; aviso "não desinstale o app nem limpe os dados até tudo subir"; tela de conflito "manter a minha / usar a do servidor"; "Enviar para revisão"/"Publicar" desabilitados enquanto `!podeFinalizar` → PASS.
- [ ] **Step 5:** verificar em celular real com modo avião (mesmo roteiro da Task 12) e commit `git commit -m "feat(vistorias): tela de campo do vistoriador"`

## Fase 4 — Área do Cliente

### Task 16: Leitura e respostas no portal

**Files:**
- Create: `server/utils/portal-vistorias.ts`, `server/mappers/portal-vistoria.mapper.ts`
- Create: `server/api/portal/locacoes/[id]/vistorias.get.ts`, `vistorias/[vistoriaId].get.ts`, `vistorias/[vistoriaId]/aceitar.post.ts`, `vistorias/[vistoriaId]/contestar.post.ts`, `vistorias/[vistoriaId]/midias.post.ts`, `vistorias/[vistoriaId]/midias/[midiaId]/confirmar.post.ts`, `vistorias/[vistoriaId]/midias/[midiaId].get.ts`
- Test: `test/server/portal-vistorias.test.ts`, `test/server/portal-vistoria-guardrail.test.ts`

**Interfaces:**
- Consumes: `contextoPortal`, `exigirVinculo(ctx, locacaoId, papel)` de `server/utils/portal-gestao.ts`; Tasks 2, 3, 6, 8.
- Produces: `listarVistoriasPortal(ctx, locacaoId, papel)`, `detalheVistoriaPortal(ctx, locacaoId, papel, vistoriaId)` (primeira leitura do inquilino grava evento `aberta_pelo_inquilino`, uma vez), `aceitarVistoria`, `contestarVistoria(ctx, locacaoId, vistoriaId, { itens: { itemId, texto, midiaIds }[] })`.

- [ ] **Step 1: Testes que falham**
  - só vistorias publicadas ou posteriores aparecem; rascunho e em_revisao nunca.
  - **papel fiador não recebe vistoria mesmo com vínculo de inquilino**: mesmo `portalUserId` com os dois vínculos; `papel=fiador` → lista vazia; `papel=inquilino` → lista com a vistoria.
  - guardrail por chave: proprietário nunca recebe `contestacoes`, `ocorrencias`, `vistoriadorId`, `eventos` de contestação; inquilino nunca recebe `vistoriadorId` nem e-mail/CPF de ninguém.
  - aceitar/contestar só pelo papel inquilino; proprietário → 404 (mesma frase de `MSG_LOCACAO_NAO_ENCONTRADA`).
  - contestar exige ao menos um item com texto; mídia da contestação só aceita `alvoTipo = 'contestacao'` e upload pelo próprio inquilino.
  - contestar depois do prazo → 409; após contestar, estado `contestada`, evento com os itens e `avisarImobiliaria` chamado com `tipo: 'contestacao'`.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** `tenant-security-reviewer`; commit `git commit -m "feat(portal): vistorias, aceite e contestação por item"`

### Task 17: Decurso de prazo no cron

**Files:**
- Modify: `server/api/cron/leads-parados.get.ts` (bloco novo, mesmo padrão try/catch e log)
- Create: `server/utils/vistoria-decurso.ts`
- Test: `test/server/vistoria-decurso.test.ts`

**Interfaces:**
- Produces: `aplicarDecurso(db, agora: Date): Promise<{ aprovadas: number }>` — busca `estado = 'publicada' and prazo_ate < agora` em lotes, grava `aprovada_por_decurso` com `versao` e evento.

- [ ] **Step 1: Testes que falham**: vistoria vencida vira `aprovada_por_decurso` com evento; rodar duas vezes não duplica evento; `prazo_ate` nulo nunca entra; conflito de `versao` (o inquilino aceitou no mesmo instante) mantém o aceite.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** `git commit -m "feat(vistorias): decurso de prazo no cron diário"`

### Task 18: Telas do portal

**Files:**
- Create: `app/pages/area-cliente/vistorias/index.vue`, `app/pages/area-cliente/vistorias/[vistoriaId].vue`, `app/pages/area-cliente/vistorias/[vistoriaId]/laudo.vue` (usa `VistoriaLaudoImpressao`)
- Modify: menu do portal e o "Acesso rápido > Vistoria" da Visão geral (hoje leva a Documentos categoria vistoria) para `/area-cliente/vistorias`
- Test: `test/app/portal-vistorias.test.ts` (funções puras de rótulo: `rotuloSituacao(estadoEfetivo, prazoAte, agora)` → `"Aguardando sua resposta até 07/12 às 12:00"`, `"Aceita em 04/12"`, `"Aprovada por decurso de prazo em 07/12"`)

- [ ] **Step 1–4:** teste de rótulo FAIL → implementar telas (laudo vigente com correções marcadas e "ver original"; "Contestar este item" acumula; "Enviar contestação"; "Aceitar vistoria" com confirmação; "Baixar PDF") → PASS.
- [ ] **Step 5:** verificar no navegador como inquilino e como proprietário; commit `git commit -m "feat(portal): telas de vistoria na Área do Cliente"`

### Task 19: Política de privacidade

**Files:**
- Modify: `app/pages/privacidade.vue`, `docs/runbooks/lgpd-site-publico.md`, `docs/runbooks/0037-lgpd-area-do-cliente.md`, `test/server/privacidade-guardrail.test.ts`

- [ ] **Step 1:** Rodar `pnpm test` com as Tasks 16–18: o guardrail deve **falhar** apontando a coleta nova (fotos e textos do inquilino). Se não falhar, ajustar o guardrail para enxergar `server/api/portal/locacoes/[id]/vistorias/**` antes de mexer na política.
- [ ] **Step 2:** Atualizar a política com os pontos da seção "Privacidade (LGPD)" da spec: fotos e textos enviados pelo inquilino; registro de abertura e aceite; quem vê; guarda `PORTAL_RETENCAO_ANOS`; vistoriador pode ser terceiro contratado.
- [ ] **Step 3:** Atualizar os runbooks (base legal: execução de contrato) e só então a lista do guardrail. `pnpm test` → PASS.
- [ ] **Step 4:** `git commit -m "docs(privacidade): vistorias e fotos enviadas pelo inquilino"`

## Fase 5 — Adendo, nova vistoria vinculada e saída

### Task 20: Adendo

**Files:**
- Modify: `server/utils/gestao-vistorias.ts` (ação `publicarAdendo { correcoes }`), `layers/gestao/app/pages/gestao/vistorias/[id].vue` (contestação lado a lado e editor de correções)
- Test: `test/server/gestao-vistorias.test.ts`

- [ ] **Step 1: Testes que falham**: adendo só em vistoria `contestada`; recebe `numero` sequencial; não altera a coluna `laudo` (comparar antes e depois); reabre o ciclo (`publicadaEm` do adendo, e-mail, novo `prazoAte`); `correcoes` com `itemId` fora do laudo → 422.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** `git commit -m "feat(vistorias): adendo que corrige o laudo sem tocar o original"`

### Task 21: Nova vistoria vinculada e saída comparada

**Files:**
- Modify: `server/utils/gestao-vistorias.ts` (`criarVistoria` aceita `origemId`; saída usa `laudoSaidaDe(laudoVigente(entrada))` ; a referência vai em `refEntradaId` de cada item, dentro do próprio laudo), `layers/gestao/app/pages/gestao/vistorias/[id].vue` e `app/pages/area-cliente/vistorias/[vistoriaId].vue` (comparação lado a lado)
- Create: `layers/gestao/app/components/GestaoComparacaoVistoria.vue`
- Test: `test/server/gestao-vistorias.test.ts`

- [ ] **Step 1: Testes que falham**
  - nova vinculada só a partir de `contestada`; ao publicar, a original vira `substituida`.
  - saída de locação com entrada no módulo nasce do laudo **vigente** (correção do adendo aparece) e não pode ser criada com entrada ainda em rascunho.
  - saída de locação **sem entrada no módulo** nasce de `laudoPadrao` e aceita anexar laudo antigo em `gestao_documentos` (categoria `vistoria`).
  - encerrar locação: saída publicada basta (Task 7 já cobre o domínio; aqui o fluxo de ponta a ponta no serviço).
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** `git commit -m "feat(vistorias): nova vistoria vinculada e saída comparada com a entrada"`

## Fase 6 — Problema relatado e guarda

### Task 22: Problema relatado

**Files:**
- Create: `server/api/portal/locacoes/[id]/ocorrencias.get.ts`, `ocorrencias.post.ts`, `server/api/gestao/vistorias/ocorrencias.get.ts`, `server/api/gestao/vistorias/ocorrencias/[id]/visto.post.ts`
- Modify: `server/utils/portal-vistorias.ts`, `server/utils/gestao-vistorias.ts`, `server/utils/vistoria-avisos.ts` (e-mail à imobiliária, para `tenant.email`), telas do portal (botão "Registrar problema") e do gestão (fila "Problemas não vistos", selo na locação, lista na comparação de saída)
- Test: `test/server/portal-ocorrencias.test.ts`

- [ ] **Step 1: Testes que falham**: só o inquilino registra; texto obrigatório; até 10 fotos (`OCORRENCIA_FOTOS_MAX = 10`); proprietário não lista; `marcarVisto` exige `vistorias`; a ocorrência aparece em `compararLaudos` da saída como referência (lista à parte).
- [ ] **Step 2–4:** FAIL → implementar → PASS. Se o guardrail de privacidade cair, voltar à Task 19 e atualizar a política no mesmo PR.
- [ ] **Step 5:** `git commit -m "feat(vistorias): registro de problema pelo inquilino"`

### Task 23: Guarda e expurgo

**Files:**
- Modify: `server/utils/portal-retencao.ts` (expurgo inclui mídias do bucket `gestao-vistorias`, eventos, vistorias e ocorrências da locação expurgada)
- Test: `layers/gestao/test/domain/retencao-portal.test.ts` ou `test/server/portal-retencao.test.ts` (o que já cobre o expurgo)

- [ ] **Step 1: Teste que falha**: locação encerrada há mais de `PORTAL_RETENCAO_ANOS` → objetos de `gestao-vistorias/${tenantId}/${vistoriaId}/` removidos e linhas apagadas; locação dentro do prazo → nada tocado; falha numa locação não para as outras.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** `tenant-security-reviewer`; `git commit -m "feat(vistorias): vistorias entram no expurgo da Área do Cliente"`

### Task 24: Verificação final

- [ ] **Step 1:** `pnpm typecheck && pnpm test` → tudo verde.
- [ ] **Step 2:** `pnpm test:css-inline` (mexeu em PWA e build).
- [ ] **Step 3:** Roteiro manual em celular real, tenant de demo com a flag: criar entrada → campo em modo avião → reabrir sem rede → subir → revisar → publicar (com e sem conta ativada) → inquilino abre, contesta 1 item → adendo → inquilino aceita → PDF → saída comparada → encerrar. Registrar o resultado no PR.
- [ ] **Step 4:** Revisar o diff inteiro com `tenant-security-reviewer` e abrir o PR para a `main`, listando as migrations a aplicar e a pendência da imobiliária piloto (cláusula no contrato de locação, seção "Base legal" da spec).
