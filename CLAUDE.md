# imob-ai

Plataforma imobiliária **multitenant**: catálogo público + painel `/admin`, uma
implantação servindo vários clientes, resolvidos pelo domínio.

Nuxt 4 (SSR) + Nitro (preset Vercel) · Supabase (Postgres + Auth + Storage) ·
Tailwind v4 · TypeScript · Vitest.

## Comandos

```bash
pnpm dev          # http://localhost:3000 (site) | /admin (painel)
pnpm typecheck    # vue-tsc — roda antes de dar qualquer coisa por pronta
pnpm test         # vitest, Node puro, sem subir o Nuxt (segundos)
pnpm hmg subir    # Supabase local em Docker, igual à produção e sem dado dela
pnpm hmg:dev      # app em http://localhost:3100 ligado nesse banco
pnpm test:e2e     # Playwright sobre a homologação — minutos, não segundos. Roda sob demanda.
pnpm test:css-inline  # build de produção + @font-face inline no HTML. Sob demanda,
                      # ao mexer em fonte, CSS de componente ou @nuxt/fonts.
```

Não existe script de lint. No dia a dia, `pnpm typecheck && pnpm test`. Antes do
PR, `pnpm verify`: roda isso, o E2E e o build, igual ao CI, e remonta a homologação.

Atalho de dev: `http://localhost:3000/?tenant=<slug>` troca o tenant e grava
cookie (`?tenant=` vazio limpa). Desativado em produção.

## Idioma

Comentários, mensagens de commit, specs e nomes de domínio em **português**.
Identificadores de código em inglês, seguindo o que já existe no arquivo.

## Arquitetura em camadas

```
app/                 SSR público + painel /admin (SPA, Supabase Auth sob demanda)
server/
  api/               endpoints — públicos (cache 60s) e admin (protegidos)
  repositories/      acesso a dados, SEMPRE escopado por tenant_id
  mappers/           row do banco (snake_case) <-> modelo de domínio (camelCase)
  middleware/        resolve o tenant pelo Host
  utils/             supabase, auth, cache, tenant, validate, log
shared/models/       modelos de domínio + listas fechadas (fonte única)
supabase/migrations/ schema, RLS, storage — numeradas, idempotentes
test/                unidade em Node puro
```

Tabelas financeiras (0041 + 0042, uma unidade só) existem VAZIAS e sem lógica:
cobrança, liquidação, repasse e destino de pagamento. Ver a spec antes de
escrever a primeira query — `competence` é mês de ocupação, não de vencimento, e
as linhas de valor são append-only.

**Repository nunca devolve row cru.** Ele devolve modelo de `shared/models/*`,
convertido pelo mapper. O schema do Postgres não vaza para a UI. Um endpoint que
faz `.select()` e devolve o resultado direto está errado, mesmo que funcione.

**O client do Supabase entra por parâmetro.** Repositories recebem o client como
primeiro argumento — é o que permite testar com `test/helpers/fake-supabase.ts`
sem subir nada. Não importe o client dentro do repository.

## Invariantes de segurança

Estas quatro regras já foram quebradas em produção. As migrations 0005, 0011 e
0015 existem porque cada uma delas falhou uma vez.

### 1. Toda query é escopada por tenant

Sem exceção. `tenant_id` sai de `useTenantContext(event)` ou de
`requireTenantMember(event)` — **nunca do body da requisição**. Aceitar
`tenantId` do request deixa qualquer usuário autenticado escrever na imobiliária
de outro cliente.

### 2. `serviceSupabase()` ignora RLS — filtre à mão

`server/utils/supabase.ts` exporta dois clients:

- `publicSupabase()` — anon key, RLS ativa, para leitura pública;
- `serviceSupabase()` — service_role, **BYPASSRLS**, para escrita pública
  validada (formulários) e para o painel.

A service_role só existe em `server/`, a chave só em runtimeConfig privado
(`config.supabaseServiceKey`), nunca em `config.public`. Em toda query por ela,
o `tenant_id` é obrigatório no `where`: aqui não há RLS para te salvar.

### 3. Leitura pública não devolve coluna interna

`properties` tem colunas internas — `location`, `broker_id`, `owner_name`,
`owner_phone`, `updated_by` — que nunca podem sair num payload público. A única
exceção deliberada é o **telefone** do corretor captador.

Historicamente quem barrava isso era o banco (o anon só tem `GRANT SELECT` nas
colunas públicas, migrations 0005/0011). Como as leituras públicas passaram a
usar a service_role, **essa proteção não grita mais** — foi assim que
`updated_by` vazou para o JSON público uma vez.

Hoje quem protege é o mapper mais `test/server/public-payload-guardrail.test.ts`.
Consequências práticas:

- leitura pública lista colunas explicitamente, nunca `select('*')`;
- o teste tem uma allowlist (`SELECT_ALL_PERMITIDO`) — função nova cai no teste
  por padrão, e entrar na lista é um ato consciente que aparece na revisão;
- se você adicionar coluna interna a uma tabela, adicione-a também às constantes
  do guardrail.

### 4. Escrita pública passa pelo endpoint, não pelo banco

A anon key vai no HTML de toda página. Tabela que aceita `insert` do papel
público permite pular a validação da API. Padrão: a RLS fecha a escrita para
anon, e o servidor grava por `serviceSupabase()` depois de validar
(ver `server/api/leads.post.ts` e migration 0015).

## Privacidade (LGPD)

`app/pages/privacidade.vue` é a política de privacidade que o visitante e o
cliente da Área do Cliente leem, e ela afirma fatos: o que o site coleta, por
quanto tempo guarda, com quem compartilha e que **não grava cookie**. Mudança
que torne uma dessas frases falsa muda a página **no mesmo PR**.

Pede revisão da política:

- campo novo em formulário público, ou coluna nova gravada sobre o visitante
  (`leads`, `whatsapp_clicks`);
- cookie, pixel, script de terceiro, ferramenta de analytics ou chat;
- serviço externo novo que receba dado de pessoa (e-mail, SMS, pagamento,
  CRM), ou mudança de região de onde o dado é processado;
- prazo de retenção novo ou alterado. O de leads é `LEAD_RETENCAO_MESES`, que
  a política já lê direto.

**Cookie não essencial exige banner que bloqueie o script até o aceite**, não
um aviso. É a decisão registrada em `docs/runbooks/lgpd-site-publico.md`
("Banner de cookies"), que traz também a base legal de cada tratamento e o
parecer. Atualize a tabela de lá junto.

`test/server/privacidade-guardrail.test.ts` cai quando o código passa a
coletar, gravar cookie ou falar com terceiro que a política não descreve. A
mensagem diz qual seção rever. Atualizar a lista do teste sem atualizar a
política é exatamente o erro que ele existe para tornar visível.

## Migrations

Arquivo numerado em `supabase/migrations/NNNN_nome.sql`, aplicado via Supabase
CLI ou SQL Editor.

- **Idempotente sempre** (`if not exists`, `drop policy if exists` antes de
  `create policy`): a mesma migration roda em produção, onde parte já existe, e
  num banco limpo.
- **Comentário no topo explicando o porquê**, não o quê. Se corrige uma lacuna,
  diga qual era o sintoma.
- Tabela nova nasce com `enable row level security` **e** as policies. Tabela de
  dado interno leva `revoke all ... from anon` — a policy sozinha não basta,
  porque o Supabase dá GRANT default ao anon.
- Privacidade por coluna exige `revoke select` **antes** do `grant select (...)`,
  nesta ordem.
- `alter type ... add value` vem um por comando (o Postgres não aceita vários).

Valor de enum que entra em URL vai **sem acento** (`barracao`); o rótulo com
acento fica em `shared/models/*`, que é a fonte única.

## Testes

Vitest em Node puro, sem `@nuxt/test-utils` — a escolha é deliberada e está
documentada em `vitest.config.ts`: subir o Nuxt por suíte leva dezenas de
segundos e faz ninguém rodar o teste. O preço é não ter auto-imports do Nuxt;
`test/setup.ts` registra à mão os poucos que o código de servidor usa.

Teste o que tem regra: lógica pura em `shared/`, repositories com
`fakeSupabase`, e invariantes de segurança. Não teste CRUD trivial.

Além disso existe `e2e/` (Playwright), fora do `pnpm test` de propósito: sobe o
Nuxt de verdade e leva minutos, não segundos — rodar em toda suíte faria
ninguém rodar o `pnpm test`. Roda só na homologação em Docker
(`docs/runbooks/homologacao-docker.md`) e recusa qualquer `SUPABASE_URL` que não
seja local.

**O `.env` comum e o preview da Vercel usam o banco dos clientes.** Teste que
grava, print de tela e migration nova vão na homologação, nunca neles.

## Estilo de comentário

Este repositório tem uma convenção forte e incomum: **comentário explica por
que, com a alternativa descartada e o custo dela.** Leia
`server/api/leads.post.ts` ou `vitest.config.ts` para calibrar.

Não escreva comentário que narra o código (`// valida o nome`). Escreva o que o
leitor não consegue deduzir: a restrição escondida, o incidente que motivou
aquela linha, por que o caminho óbvio foi rejeitado. Se remover o comentário não
confunde ninguém, ele não devia existir.

Vale para migrations e testes também — os testes deste repo documentam a ameaça
que cobrem.

## Do pedido à produção

1. Branch a partir da `develop`, uma mudança por PR, até cerca de 400 linhas sem
   contar testes e arquivos gerados.
2. Skill `verify`, depois o agent `verificador`. PR sem evidência não entra na fila.
3. PR para a `develop`, pelo modelo. O dono confere na demo.
4. Skill `release`: branch a partir da `main`, cherry-pick só do que vai subir,
   testes nela e PR para a `main`. **Chegar na `main` não publica.**
5. Tag `vX.Y.Z` na `main`: é ela que publica para os clientes. Urgência e volta
   atrás em `docs/runbooks/release.md`.

Merge na `main`, tag de versão, migration em produção, cobrança, login, dado e flag de cliente
pedem ok do dono, um por um. Dúvida de preço, prazo ou promessa a cliente volta
para ele antes de virar código. O repositório é público: nada disso, nem dado de
cliente, entra em commit, spec ou PR.

## Specs e planos

Mudança grande ganha um documento em `docs/superpowers/specs/AAAA-MM-DD-nome-design.md`
antes do código, com: motivo, escopo, **fora do escopo por decisão** e uma tabela
`Decisão | Alternativa descartada | Motivo`. Veja
`docs/superpowers/specs/2026-08-25-urls-seo-design.md`.

## Multitenancy

`server/middleware/tenant.ts` resolve o tenant por requisição: domínio próprio em
`tenant_domains` → subdomínio da plataforma (`<slug>.<NUXT_PLATFORM_DOMAIN>`) →
fallback `NUXT_DEFAULT_TENANT`. Resultado em `event.context.tenant`, cacheado
60s (`TTL_MS` em `server/utils/tenant.ts`).

Cores da marca vêm de `tenants.brand_primary`/`brand_accent` e são injetadas como
CSS vars no SSR — trocar de tenant muda o tema sem rebuild.

## Papéis

`tenant_members.role` é `owner | admin` — quem loga no painel. `brokers` é um
**cadastro**, não um usuário: não tem `user_id` e não faz login. Se for
implementar distribuição de lead, SLA ou carteira por corretor, esse vínculo
precisa existir primeiro.
