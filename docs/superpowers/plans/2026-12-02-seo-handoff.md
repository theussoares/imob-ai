# SEO do handoff da imobiliária piloto — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** os textos de SEO passam a ter um padrão melhor, gerado para todos os
tenants, e um texto próprio por tenant e página. Imóvel que saiu do ar responde
410 com uma página útil. Todo imóvel de uma lista vira link no HTML, e a página
da cidade redireciona para a home.

**Architecture:** três colunas novas e públicas em `tenants` (`seo_pages`,
`opening_hours`, `google_business_url`), lidas pelo mapper com saneadores em
`shared/`. Quem resolve "padrão ou próprio" são funções puras em
`shared/utils/seo-*.ts`, chamadas pelas páginas. O imóvel encerrado tem um
modelo próprio (`PropertyEncerrado`), uma leitura própria e um endpoint
próprio, e a página de detalhe só o consulta quando o imóvel ativo não existe.

**Tech Stack:** Nuxt 4 (SSR), Nitro, Supabase (Postgres), Vitest em Node puro.

**Spec:** `docs/superpowers/specs/2026-12-02-seo-handoff-design.md`

## Global Constraints

- **Comentários, commits e nomes de domínio em português.** Identificadores
  seguem o que já existe no arquivo.
- **Comentário explica o porquê**, com a alternativa descartada. Não narra o
  código. Vale para migration e teste também.
- **Toda query leva `.eq('tenant_id', tenantId)`**, e o `tenantId` vem de
  `useTenantContext(event)`.
- **Leitura pública lista colunas.** Nunca `select('*')`. O repository devolve
  modelo de `shared/models/*`, convertido pelo mapper.
- **Texto de `seo_pages` é renderizado como texto.** Nunca `v-html`.
- **Migration idempotente**, com comentário de porquê no topo. Coluna pública
  nova em `tenants` precisa de `grant select (...) on public.tenants to anon`.
  O teste `tenant-colunas-publicas` compara esse grant com
  `TENANT_PUBLIC_COLUMNS`.
- **Sem flag em `tenant_features`.** Decisão do usuário: a entrega vai a todos
  os tenants.
- **Status por caso:**
  - `active`: 200;
  - `sold` / `rented`: 410 com tipo, quartos, bairro e cidade, sem preço,
    fotos, descrição nem corretor;
  - `draft`: 410 genérico, sem tipo nem bairro;
  - inexistente: 404.
- **Validação completa:** `pnpm typecheck && pnpm test`.

## Review Focus

1. **Campo próprio vazio ou só com espaço** (`"title": "  "`): deve cair no
   padrão, nunca virar `<title></title>`. Teste na Task 1.
2. **`{total}` repetido, ou com contagem 0:** todas as ocorrências são
   trocadas, e 0 sai como "0". Teste na Task 1.
3. **Código com curinga ou espaço** (`%`, `_`, `V.D 005`) na leitura do
   encerrado: o curinga precisa ser escapado, como em
   `getPropertyByCodeWithCaptador`. Teste na Task 6.
4. **Rascunho no payload do encerrado:** nunca pode trazer `type`, `bedrooms`,
   `neighborhood` nem `city`. Teste na Task 6.
5. **Tenant sem cidade:** a home e as listagens não podem gerar "Imobiliária em
   null" nem "em /". Ficam como hoje. Teste na Task 3.

---

### Task 1: Saneadores e resolução de texto próprio

**Files:**
- Create: `shared/utils/seo-pages.ts`, `shared/utils/opening-hours.ts`
- Test: `test/shared/seo-pages.test.ts`, `test/shared/opening-hours.test.ts`

**Interfaces:**
- Produces:
  - `interface SeoPageText { title?: string; description?: string; h1?: string; intro?: string }`
  - `type SeoPages = Record<string, SeoPageText>`
  - `sanitizeSeoPages(raw: unknown): SeoPages`
  - `resolveSeoText<P extends { title: string; description: string; h1?: string }>(proprio: SeoPageText | undefined, padrao: P, total: number): P & { intro: string[]; titleProprio: boolean }`
  - `type DiaDaSemana = 'Mo'|'Tu'|'We'|'Th'|'Fr'|'Sa'|'Su'`
  - `interface OpeningHours { days: DiaDaSemana[]; opens: string; closes: string }`
  - `sanitizeOpeningHours(raw: unknown): OpeningHours[]`
  - `sanitizeGoogleBusinessUrl(raw: unknown): string | null`

- [ ] **Step 0: Criar a branch a partir da `main` e commitar spec e plano**

```bash
git switch -c feat/seo-handoff origin/main
git add docs/superpowers/specs/2026-12-02-seo-handoff-design.md docs/superpowers/plans/2026-12-02-seo-handoff.md
git commit -m "docs(seo): spec e plano do handoff de SEO da imobiliária piloto"
```

- [ ] **Step 1: Escrever os testes que falham**

`seo-pages.test.ts`:
- `sanitizeSeoPages(null)`, `sanitizeSeoPages([])` e `sanitizeSeoPages('x')`
  → `{}`.
- Chaves aceitas: `home`, `a-venda`, `bairro:jardim-dos-ipes`. Chave
  `'../x'`, `'Home'` ou `'bairro:'` é descartada.
- Campo não string, vazio ou só espaço é descartado; string válida sai com
  `trim`. Entrada cujo objeto fica vazio é descartada.
- Limites, cortando o que passar: `title` 120, `description` 300, `h1` 120,
  `intro` 3000 caracteres. Campo desconhecido (`html`) é descartado.
- `resolveSeoText(undefined, { title: 'T', description: 'D', h1: 'H' }, 5)`
  → `{ title: 'T', description: 'D', h1: 'H', intro: [], titleProprio: false }`.
- `resolveSeoText({ title: 'Próprio' }, padrao, 5)` → `title: 'Próprio'`,
  `titleProprio: true`, `description: 'D'`. O fallback é campo a campo.
- `{ description: '{total} imóveis, {total} opções' }` com `total = 0` →
  `'0 imóveis, 0 opções'`.
- `{ intro: 'A\n\nB\n\n\nC' }` → `intro: ['A', 'B', 'C']`. `{total}` também é
  trocado no intro.

`opening-hours.test.ts`:
- `[{ days: ['Mo','Fr'], opens: '08:00', closes: '18:00' }]` passa igual.
- Dia fora da lista é removido; item sem nenhum dia válido, ou com hora fora de
  `^([01]\d|2[0-3]):[0-5]\d$`, é descartado; não array → `[]`.
- `sanitizeGoogleBusinessUrl('https://g.page/exemplo')` → a própria URL;
  `'http://x'`, `'javascript:alert(1)'`, `''` e `42` → `null`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm vitest run test/shared/seo-pages.test.ts test/shared/opening-hours.test.ts`
Expected: FAIL, módulo inexistente.

- [ ] **Step 3: Implementar as funções acima nos dois arquivos**

Regex de chave: `^(home|[a-z0-9]+(-[a-z0-9]+)*|bairro:[a-z0-9]+(-[a-z0-9]+)*)$`.
URL: `new URL()` com `protocol === 'https:'`; qualquer exceção vira `null`.

- [ ] **Step 4: Rodar e ver passar**

Run: o mesmo comando. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/utils/seo-pages.ts shared/utils/opening-hours.ts test/shared/seo-pages.test.ts test/shared/opening-hours.test.ts
git commit -m "feat(seo): saneadores de texto próprio, horário e Perfil do Google"
```

### Task 2: Colunas em `tenants` e modelo

**Files:**
- Create: `supabase/migrations/0065_tenants_seo.sql`
- Modify:
  - `shared/types/database.types.ts`: `tenants` Row, Insert e Update;
  - `server/mappers/tenant.mapper.ts`: `TENANT_PUBLIC_COLUMNS` e `toTenantModel`;
  - `shared/models/tenant.ts`;
  - fixtures de `Tenant` nos testes que o typecheck apontar.
- Test: `test/server/tenant-seo-mapper.test.ts`

**Interfaces:**
- Consumes: Task 1, os três saneadores.
- Produces: `Tenant.seoPages: SeoPages`,
  `Tenant.openingHours: OpeningHours[]`,
  `Tenant.googleBusinessUrl: string | null`.

- [ ] **Step 1: Escrever o teste que falha**

`toTenantModel` sobre uma row com:
- `seo_pages: { home: { title: 'X', lixo: 1 }, '../a': {} }` → `seoPages`
  igual a `{ home: { title: 'X' } }`;
- `opening_hours: 'quebrado'` → `[]`;
- `google_business_url: 'http://x'` → `null`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm vitest run test/server/tenant-seo-mapper.test.ts`
Expected: FAIL.

- [ ] **Step 3: Escrever a migration 0065**

- `add column if not exists`:
  - `seo_pages jsonb not null default '{}'`;
  - `opening_hours jsonb not null default '[]'`;
  - `google_business_url text`.
- `grant select (seo_pages, opening_hours, google_business_url) on public.tenants to anon;`
- No topo, o porquê: texto de SEO por tenant, em vez de texto fixo no `.vue`,
  que publicaria a imobiliária piloto no site dos outros. É público porque vai inteiro para
  o HTML. Os dados da imobiliária piloto não entram aqui, porque a migration também roda em
  banco limpo.

- [ ] **Step 4: Ligar as colunas ao código**

- As três colunas em `TENANT_PUBLIC_COLUMNS` e em `database.types.ts`.
- Os campos no modelo `Tenant`, com doc curto.
- `toTenantModel` saneia na leitura, como já faz com `footer_links`.

- [ ] **Step 5: Rodar a validação completa**

Run: `pnpm typecheck && pnpm test`
Expected: PASS, incluindo `tenant-colunas-publicas.test.ts`. Corrija as
fixtures de `Tenant` que o typecheck acusar.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/0065_tenants_seo.sql test/server/tenant-seo-mapper.test.ts shared/types/database.types.ts server/mappers/tenant.mapper.ts shared/models/tenant.ts test
git commit -m "feat(seo): colunas públicas de texto próprio, horário e Perfil do Google em tenants"
```

> A migration é aplicada em produção pelo usuário, no SQL Editor, **antes** do
> deploy desta branch. Sem a coluna, a resolução de tenant cai com
> `permission denied` em todo site. Isso precisa estar na descrição do PR.

### Task 3: Textos padrão e próprios na home, nas listagens e nos bairros

**Files:**
- Create: `shared/utils/seo-padrao.ts`
- Modify:
  - `app/pages/index.vue`, no bloco `useSeoMeta` (linhas ~165-169);
  - `app/pages/imoveis/[categoria].vue`: `useSeoMeta`, `heading` e `.cat-intro`;
  - `app/pages/imoveis/bairro/[bairro].vue`: o mesmo.
- Test: `test/shared/seo-padrao.test.ts`

**Interfaces:**
- Consumes: Task 1, `resolveSeoText`; Task 2, `Tenant.seoPages`;
  `hubTitulo`, `hubDescricao` e `hubLugar` de `shared/utils/hub-local.ts`.
- Produces:
  - `homeSeoPadrao(t: { name: string; city: string | null; state: string | null }, total: number): { title: string; description: string } | null`.
    Devolve `null` sem cidade.
  - `listagemSeoTitulo(rotulo: string, city: string | null, state: string | null): string`

- [ ] **Step 1: Escrever os testes que falham**

- `homeSeoPadrao({ name: 'Imobiliária Exemplo', city: 'Três Lagoas', state: 'MS' }, 99)`
  → `title: 'Imobiliária em Três Lagoas - MS'` e
  `description === hubDescricao({ name: 'Imobiliária Exemplo', city: 'Três Lagoas', state: 'MS', imoveis: 99 })`.
- Com `city: null` ou `'  '` → `null`.
- `listagemSeoTitulo('Casas à venda', 'Três Lagoas', 'MS')` →
  `'Casas à venda em Três Lagoas/MS'`.
- Sem UF → `'Casas à venda em Três Lagoas'`. Sem cidade → `'Casas à venda'`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm vitest run test/shared/seo-padrao.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implementar `seo-padrao.ts` e ligar nas três páginas**

- **Home:**
  - `resolveSeoText(tenant.seoPages.home, homeSeoPadrao(...) ?? <comportamento atual>, list.length)`;
  - quando `titleProprio`, a página anula o `titleTemplate` (`useHead({ titleTemplate: '%s' })`, ou o equivalente que o unhead aceitar) para a marca não sair duas vezes;
  - H1 continua sendo o `heroTitle`.
- **Categoria:**
  - chave `categorySlug(category)`;
  - padrão: `{ title: listagemSeoTitulo(categoryLabel(category), city, state), description: <a atual>, h1: heading }`;
  - `total = inCategory.length`;
  - `intro` próprio substitui o parágrafo `.cat-intro` (um `<p>` por parágrafo);
  - sem intro próprio, o `.cat-intro` atual continua.
- **Bairro:** chave `bairro:{slug}`, mesma lógica, `total = inNeighborhood.length`.
- O `ogTitle` usa o `title` resolvido.

- [ ] **Step 4: Rodar a validação completa**

Run: `pnpm typecheck && pnpm test`. Expected: PASS.

- [ ] **Step 5: Verificar no navegador**

- `pnpm dev`, abrir `http://localhost:3000/?tenant=<slug>`.
- Com `seo_pages` vazio: `<title>` = `Imobiliária em Três Lagoas - MS · Imobiliária Exemplo…`.
- Em `/imoveis/a-venda`: `<title>` = `Imóveis à venda em Três Lagoas/MS · …`.
- Confirmar pelo `preview_eval` com `document.title`.

- [ ] **Step 6: Commit**

```bash
git add shared/utils/seo-padrao.ts test/shared/seo-padrao.test.ts app/pages/index.vue "app/pages/imoveis/[categoria].vue" "app/pages/imoveis/bairro/[bairro].vue"
git commit -m "feat(seo): título com cidade e texto próprio por tenant na home e nas listagens"
```

### Task 4: Links rastreáveis do restante da lista

**Files:**
- Modify: `shared/utils/catalog-lote.ts`, `app/pages/index.vue`,
  `app/pages/imoveis/[categoria].vue`, `app/pages/imoveis/bairro/[bairro].vue`
- Create: `app/components/CatalogoLinksRestantes.vue`
- Test: `test/shared/catalog-lote.test.ts`

**Interfaces:**
- Produces:
  - `LoteDoCatalogo<T>` ganha `ocultos: T[]`, os itens fora de `visiveis`, na
    mesma ordem;
  - `<CatalogoLinksRestantes :itens="PropertyCard[]" />`.

- [ ] **Step 1: Escrever o teste que falha**

Lista de 30 com `lotes = 1` → `ocultos.length === 18` e
`ocultos[0] === lista[12]`. Com `lotes = 3` → `ocultos` vazio.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm vitest run test/shared/catalog-lote.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implementar**

- `ocultos` em `loteDoCatalogo`.
- O componente renderiza `<details>`, com
  `<summary>Todos os imóveis desta lista ({{ itens.length }})</summary>` e uma
  `<ul>` de `<NuxtLink :to="propertyPath(p)">{{ p.title }}</NuxtLink>`, mais o
  bairro em texto.
- Usa `v-if="itens.length"`. Entra logo abaixo do bloco `.ver-mais` nas três
  páginas, com `:itens="lote.ocultos"`.
- Comentário com o porquê: só os 12 do lote viravam `<a>`, e o resto ficou como páginas
  "detectadas, mas não indexadas" no Search Console.

- [ ] **Step 4: Validar**

- `pnpm typecheck && pnpm test` → PASS.
- No navegador, a home da imobiliária piloto tem `document.querySelectorAll('details a').length`
  igual ao total menos 12.

- [ ] **Step 5: Commit**

```bash
git add shared/utils/catalog-lote.ts test/shared/catalog-lote.test.ts app/components/CatalogoLinksRestantes.vue app/pages/index.vue "app/pages/imoveis/[categoria].vue" "app/pages/imoveis/bairro/[bairro].vue"
git commit -m "feat(seo): todo imóvel da lista vira link no HTML, não só o primeiro lote"
```

### Task 5: Página da cidade sai, e o rodapé ganha `data-nosnippet`

**Files:**
- Delete: `app/pages/imobiliaria-[cidade].vue`
- Modify:
  - `server/utils/legacy-urls.ts`;
  - `server/middleware/00-legacy-urls.ts`, na condição de saída antecipada;
  - `server/routes/sitemap.xml.get.ts`;
  - `server/utils/markdown.ts` (~linha 132);
  - `app/pages/index.vue` (~linha 139);
  - `app/components/AppFooter.vue` (linha ~84 e `.foot-contacts`);
  - `shared/utils/hub-local.ts`: remover `HUB_PREFIXO`, `hubPath`,
    `hubCorresponde` e `hubCidadeSlug` se ficarem sem uso.
- Test: `test/server/legacy-urls.test.ts`,
  `test/server/hub-local-entradas.test.ts`, `test/shared/hub-local.test.ts`

**Interfaces:**
- Consumes: `legacyRedirectFor(path, query, lookup)`, a assinatura atual.

- [ ] **Step 1: Escrever e ajustar os testes**

- `legacyRedirectFor('/imobiliaria-tres-lagoas', {}, () => null)` → `'/'`.
- Com `?utm_source=x`, a query vai junto, como nos outros redirects do
  arquivo.
- `'/imobiliaria-qualquer'` → `'/'`.
- `'/imobiliaria-a/b'` → `null`.
- Em `hub-local-entradas.test.ts`: com cidade, sitemap e `llms.txt` **não**
  contêm `imobiliaria-`.
- Remover de `hub-local.test.ts` os casos das funções apagadas.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm vitest run test/server/legacy-urls.test.ts test/server/hub-local-entradas.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar**

- Redirect 301 de `/imobiliaria-*` (um segmento).
- Apagar a página.
- Tirar a cidade do sitemap, `llms.txt`, `catLinks` da home e rodapé.
- `data-nosnippet` no `<div class="foot-contacts">`, com comentário: o Google
  mostrava o e-mail do rodapé no resultado da marca.

- [ ] **Step 4: Validar**

- `pnpm typecheck && pnpm test` → PASS.
- `curl -sI "http://localhost:3000/imobiliaria-tres-lagoas?tenant=<slug>"` →
  `301` com `location: /`.

- [ ] **Step 5: Commit**

```bash
git add -A app/pages server shared test app/components/AppFooter.vue
git commit -m "feat(seo): página da cidade redireciona para a home; contato do rodapé fora do snippet"
```

### Task 6: Leitura e endpoint do imóvel encerrado

**Files:**
- Modify:
  - `shared/models/property.ts`;
  - `server/mappers/property.mapper.ts`;
  - `server/repositories/property.repository.ts`, ao lado de
    `getPropertyByCodeWithCaptador`.
- Create: `server/api/properties/[code]/encerrado.get.ts`
- Test: `test/server/public-payload-guardrail.test.ts`, com um novo
  `describe`.

**Interfaces:**
- Produces:
  - `type PropertyEncerradoStatus = 'sold' | 'rented' | 'draft'`
  - `interface PropertyEncerrado { code: string; status: PropertyEncerradoStatus; purpose: PropertyPurpose; type: PropertyType | null; bedrooms: number | null; neighborhood: string | null; city: string | null }`
  - `getPropertyEncerradoByCode(client, tenantId: string, code: string): Promise<{ imovel: PropertyEncerrado; referencia: Pick<PropertyCard, 'code' | 'purpose' | 'type' | 'neighborhood' | 'price'> } | null>`
  - `GET /api/properties/:code/encerrado` → `{ imovel: PropertyEncerrado; semelhantes: PropertyCard[] }` ou 404.

- [ ] **Step 1: Escrever os testes que falham**

Com `fakeSupabase` e `fullPropertyRow({ status: 'sold' })`:
- `Object.keys(r.imovel)` não contém nada de `INTERNAL_MODEL_KEYS`, nem
  `price`, `description`, `images` e `title`.
- `r.imovel.type === 'casa'`.
- Com `status: 'draft'`: `type`, `bedrooms`, `neighborhood` e `city` são `null`.
- A query registrada tem `tenant_id = 't1'` e
  `status in (sold, rented, draft)`, e escapa o código `'a%b_c'` como
  `'a\\%b\\_c'`.
- Sem linha → `null`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm vitest run test/server/public-payload-guardrail.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar**

- **Repository:** colunas `code, status, purpose, type, bedrooms, neighborhood, city, price`,
  `.eq('tenant_id')`, `.in('status', [...])`, `.ilike('code', safeCode)` e
  `.limit(1)`.
- **Mapper:** `toPropertyEncerrado(row)` zera os campos descritivos quando é
  rascunho.
- **Endpoint:**
  - `useTenantContext` e `serviceSupabase`;
  - `cached(tenantCacheKey(tenant.id, \`property-encerrado:${code.toLowerCase()}\`))`;
  - `semelhantes = status === 'draft' ? [] : enxugarCards(similarProperties(referencia, catalogo))`,
    com o catálogo do cache `properties:cards`, como em `semelhantes.get.ts`.
- **Comentário:** `price` só é lido para escolher os semelhantes. Ele não sai
  no payload, porque o valor de um negócio fechado não é dado de vitrine.

- [ ] **Step 4: Validar**

`pnpm typecheck && pnpm test` → PASS.

- [ ] **Step 5: Revisão de segurança**

Despachar o agente `tenant-security-reviewer` sobre o diff desta task. Corrigir
o que ele apontar antes do commit.

- [ ] **Step 6: Commit**

```bash
git add shared/models/property.ts server/mappers/property.mapper.ts server/repositories/property.repository.ts "server/api/properties/[code]/encerrado.get.ts" test/server/public-payload-guardrail.test.ts
git commit -m "feat(imovel): leitura pública e enxuta do imóvel vendido, alugado ou em rascunho"
```

### Task 7: Página 410 no detalhe do imóvel

**Files:**
- Create: `app/components/ImovelEncerrado.vue`
- Modify: `app/pages/[slug]/[codigo].vue`, no bloco que hoje faz
  `throw createError(404)` (~linhas 37-42) e no template.

**Interfaces:**
- Consumes: Task 6, o endpoint e `PropertyEncerrado`.

- [ ] **Step 1: Implementar**

- **Fluxo:** quando a busca do imóvel ativo falha, a página busca
  `/api/properties/{code}/encerrado` com `useRequestFetch`.
  - Achou: no servidor, `setResponseStatus(useRequestEvent()!, 410)`;
    `useHead` com `robots: noindex`; renderiza `<ImovelEncerrado>` no lugar do
    detalhe. **Sem** o 301 de slug.
  - Não achou: `throw createError(404)`, como hoje.
- **Títulos do componente:**
  - `sold`: `Este imóvel foi vendido`;
  - `rented`: `Este imóvel foi alugado`;
  - `draft`: `Este imóvel não está mais disponível`.
- **Linha descritiva** (só vendido e alugado): `PROPERTY_TYPE_LABELS[type]`,
  `N quarto(s)` se houver, `no {bairro}` e `, {cidade}`, sumindo os trechos
  vazios.
- **CTA:** link para `/imoveis/{categorySlug(pretensão)}`, com o rótulo
  `categoryLabel(pretensão)`.
- **Grade de `PropertyCard`** com os semelhantes, se houver.

- [ ] **Step 2: Validar**

- `pnpm typecheck && pnpm test` → PASS.
- Com `pnpm dev`, pegar um código vendido da imobiliária piloto:
  `curl -s "http://localhost:3000/api/properties/<CODIGO>/encerrado?tenant=<slug>"`.
- `curl -s -o /dev/null -w "%{http_code}" "http://localhost:3000/x/<CODIGO>?tenant=<slug>"` → `410`.
- O mesmo com `/imovel/<CODIGO>` → `410`. O middleware legado não acha o
  código na lista ativa, devolve `null`, e a rota `[slug]/[codigo]` assume
  com slug `imovel`. Se der 404, investigar antes de seguir.
- Código inexistente → `404`.
- Screenshot da página vendida no `preview_screenshot`.

- [ ] **Step 3: Commit**

```bash
git add app/components/ImovelEncerrado.vue "app/pages/[slug]/[codigo].vue"
git commit -m "feat(imovel): link de imóvel vendido ou alugado responde 410 com semelhantes, não 404"
```

### Task 8: Horário e Perfil do Google no JSON-LD, e runbook da imobiliária piloto

**Files:**
- Modify: `shared/utils/tenant-jsonld.ts`
- Create: `docs/runbooks/seo-olmi.md`, com o SQL
- Test: `test/shared/tenant-jsonld.test.ts` (já existe; acrescentar casos) e
  `test/shared/seo-olmi-runbook.test.ts`

**Interfaces:**
- Consumes: Task 2 (`openingHours`, `googleBusinessUrl` em `Tenant`) e Task 1
  (`sanitizeSeoPages`).

- [ ] **Step 1: Escrever os testes que falham**

- **JSON-LD com horário:** `openingHours: [{ days: ['Mo','Fr'], opens: '08:00', closes: '18:00' }]`
  → `openingHoursSpecification` igual a
  `[{ '@type': 'OpeningHoursSpecification', dayOfWeek: ['https://schema.org/Monday','https://schema.org/Friday'], opens: '08:00', closes: '18:00' }]`.
- **JSON-LD sem horário:** a chave fica `undefined`.
- **`sameAs`:** `instagram` e `googleBusinessUrl` → os dois, nessa ordem.
- **Runbook:** o teste lê `docs/runbooks/seo-olmi.md`, extrai o JSON entre os
  marcadores `-- seo_pages:inicio` e `-- seo_pages:fim` e passa por
  `sanitizeSeoPages`. O resultado precisa ser **igual** à entrada: nada
  descartado ou cortado em silêncio. As chaves são exatamente `home`,
  `a-venda`, `casas-a-venda`, `para-alugar`, `casas-para-alugar` e
  `terrenos-a-venda`.

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm vitest run test/shared/tenant-jsonld.test.ts test/shared/seo-olmi-runbook.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar**

- **JSON-LD:** acrescentar `openingHours` e `googleBusinessUrl` ao
  `CamposDaImobiliaria` e à saída.
- **Runbook:**
  - `update public.tenants set seo_pages = '<json>'::jsonb where slug = '<slug>';`
    com os textos literais do Apêndice da spec, com `{total}` na description
    de `a-venda`;
  - os `update`s de `opening_hours` e `google_business_url` comentados, com
    nota: aguardam o endereço e o horário confirmados (ponto aberto 1 do
    handoff);
  - a lista de ações fora do código: a imobiliária piloto troca o e-mail para um
    institucional e põe "imobiliária em Três Lagoas" no `heroSubtitle`; o
    Perfil da Empresa e o Search Console vêm depois do deploy.

- [ ] **Step 4: Validar**

`pnpm typecheck && pnpm test` → PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/utils/tenant-jsonld.ts test/shared/tenant-jsonld.test.ts test/shared/seo-olmi-runbook.test.ts docs/runbooks/seo-olmi.md
git commit -m "feat(seo): horário e Perfil do Google no JSON-LD; runbook com os textos da imobiliária piloto"
```

### Task 9: Conferência final

- [ ] **Step 1:** `pnpm typecheck && pnpm test` → PASS.
- [ ] **Step 2:** com permissão do usuário, porque é o banco de produção,
  consultar só leitura o `status` das cinco URLs do item 4 no tenant `cliente-a`. Registrar no PR quais viram
  410 e quais seguem 404 por terem sido excluídas.
- [ ] **Step 3:** `privacidade.vue` não muda. Nada novo coleta dado, grava
  cookie ou fala com terceiro. Confirmar que
  `test/server/privacidade-guardrail.test.ts` passa.
