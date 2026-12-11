-- Desfaz a 0073. Apaga avaliações cadastradas e a configuração premium.
-- Antes, tire o código que lê `premium_site`/`accepts_mcmv` do ar: sem a coluna,
-- a resolução de tenant cai com `permission denied`.

drop table if exists public.tenant_reviews;
alter table public.properties drop column if exists accepts_mcmv;
alter table public.tenants drop column if exists premium_site;

delete from public.tenant_features where feature in ('mcmv', 'avaliacoes', 'corretor_home', 'guia_bairros');
alter table public.tenant_features drop constraint if exists tenant_features_feature_check;
alter table public.tenant_features
  add constraint tenant_features_feature_check
  check (feature in ('portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias'));
