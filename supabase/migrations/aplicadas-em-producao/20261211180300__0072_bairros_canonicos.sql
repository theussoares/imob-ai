-- ⚠️ JÁ ESTÁ EM PRODUÇÃO — registro, não fila.
--
-- Aplicada em 2026-12-11 a partir da branch claude/olmi-imoveis-seo-ui-4xohfo, que
-- não foi mesclada: a main não tinha o arquivo. Copiada de lá em 2026-12-29; a
-- estrutura que ela produz confere com a produção (docs/runbooks/homologacao-docker.md).
--
-- Identidade no banco: version=20261211180300, name=0072_bairros_canonicos
--
-- Bairro canônico por imobiliária, com as grafias antigas como alias.
--
-- Sintoma (auditoria de SEO de 11/12, conferido no banco): a Olmi tinha "Bela
-- Vista da Lagoa" gravado de oito jeitos, mais "BELA VISTA DA LAGA";
-- "CASA BAIRRO SANTA HELENA" e "CASA SANTA RITA" no campo bairro; rua no lugar
-- do bairro. `canonicalNeighborhood` (22/09) une só o que se LÊ igual, então
-- erro de digitação e título de anúncio continuavam virando bairro, e cada um
-- fragmentava página de bairro, filtro, sitemap e llms.txt.
--
-- Por que tabela, e não só uma faxina no texto: depois da faxina, o próximo
-- cadastro com "Bela Vista da Laga" recria o problema. O alias registra que
-- aquela grafia É o bairro X; a escrita resolve por ele, e a URL antiga do
-- bairro responde 301 para a canônica.
--
-- O texto em `properties.neighborhood` continua sendo o que o site lê. Esta
-- migration NÃO o reescreve: ela também roda num banco limpo, e o mapa de
-- grafias de cada cliente é decisão humana (runbook `bairros-olmi.md`).
-- Imobiliária sem linha aqui segue exatamente como antes.
--
-- Acesso só pelo servidor (service_role, `tenant_id` no where): sem policy e
-- com revoke de anon E authenticated. A policy sozinha não bastaria, porque o
-- Supabase dá GRANT default aos dois papéis.

create table if not exists public.neighborhoods (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  -- `slugify(name)`, calculado no servidor (mesma função da URL). A unicidade
  -- é por slug, e não por nome, pela mesma razão do agrupamento das páginas:
  -- "Mais Parque" e "Mais parque" são o mesmo bairro.
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  created_at timestamptz not null default now(),
  unique (tenant_id, slug)
);

create table if not exists public.neighborhood_aliases (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  alias_slug text not null check (alias_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- Por id, e não pelo nome: trocar a grafia do canônico não pode deixar
  -- alias apontando para um texto que não existe mais.
  neighborhood_id uuid not null references public.neighborhoods(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (tenant_id, alias_slug)
);

create index if not exists neighborhood_aliases_neighborhood_idx
  on public.neighborhood_aliases (neighborhood_id);

alter table public.neighborhoods enable row level security;
alter table public.neighborhood_aliases enable row level security;

revoke all on public.neighborhoods from anon, authenticated;
revoke all on public.neighborhood_aliases from anon, authenticated;
