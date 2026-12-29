-- ⚠️ JÁ ESTÁ EM PRODUÇÃO — registro, não fila.
--
-- Aplicada em 2026-12-11 a partir da branch claude/olmi-imoveis-seo-ui-4xohfo, que
-- não foi mesclada: a main não tinha o arquivo. Copiada de lá em 2026-12-29; a
-- estrutura que ela produz confere com a produção (docs/runbooks/homologacao-docker.md).
--
-- Identidade no banco: version=20261211180112, name=0073_site_premium
--
-- Site premium: página Minha Casa Minha Vida, avaliações, chamada do corretor,
-- guia de bairro.
--
-- Um recurso por seção em `tenant_features`, e não um pacote só: a decisão do
-- Matheus (11/12) é poder vender e ligar cada coisa avulsa. Além do recurso,
-- o cliente liga e desliga cada seção em `tenants.premium_site` — interruptor
-- de conteúdo, que não mexe no que é cobrado. Vale no site o que tiver os dois
-- (spec 2026-12-11-seo-local-olmi-fase2-design.md).
--
-- `premium_site` é público por natureza (o que está nele vai inteiro para o
-- HTML), por isso entra no grant por coluna do anon, como `seo_pages` (0066).
-- O código saneia na leitura: jsonb sem CHECK aceita qualquer coisa.
--
-- `properties.accepts_mcmv` também é público: é o que a página do programa
-- lista. Sem o grant, o select explícito das leituras públicas cai com
-- `permission denied` (é o que a 0013 fez para `suites`).
--
-- `tenant_reviews` guarda nome de pessoa e texto que ainda não foi moderado.
-- Só o servidor lê (service_role, `tenant_id` no where, status `approved` na
-- leitura pública): RLS ligada sem policy e revoke de anon E authenticated —
-- a policy sozinha não bastaria, o Supabase dá GRANT default aos dois.
--
-- ⚠️ ORDEM DE DEPLOY: aplicar ESTA migration ANTES do código que lê
-- `premium_site`/`accepts_mcmv`. Sem a coluna ou o grant, a resolução de tenant
-- e o catálogo caem com `permission denied` em TODO site.
--
-- Idempotente: `if not exists`, constraint recriada, grant repetido não erra.

alter table public.tenant_features drop constraint if exists tenant_features_feature_check;
alter table public.tenant_features
  add constraint tenant_features_feature_check
  check (feature in (
    'portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias',
    'mcmv', 'avaliacoes', 'corretor_home', 'guia_bairros'
  ));

alter table public.tenants
  add column if not exists premium_site jsonb not null default '{}'::jsonb;

grant select (premium_site) on public.tenants to anon;

alter table public.properties
  add column if not exists accepts_mcmv boolean not null default false;

grant select (accepts_mcmv) on public.properties to anon;

create table if not exists public.tenant_reviews (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  author_name text not null check (length(btrim(author_name)) between 1 and 80),
  rating smallint not null check (rating between 1 and 5),
  body text not null check (length(btrim(body)) between 1 and 2000),
  -- Data da avaliação no Google (ou de quando o cliente a deu), não de quando
  -- foi digitada aqui: é a data que a página mostra.
  reviewed_on date not null,
  source text not null default 'manual' check (source in ('google', 'manual')),
  -- Nasce pendente: nada aparece no site sem alguém do painel publicar.
  status text not null default 'pending' check (status in ('pending', 'approved', 'hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

create index if not exists tenant_reviews_tenant_status_idx
  on public.tenant_reviews (tenant_id, status, reviewed_on desc);

alter table public.tenant_reviews enable row level security;
revoke all on public.tenant_reviews from anon, authenticated;
