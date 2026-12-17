-- Desfaz a 0076: classificados.
-- Apaga as linhas da flag primeiro, senão a constraint antiga recusa a recriação.
-- ⚠️ Destrutivo: perde anunciantes, anúncios e denúncias. Os objetos do bucket
-- `classificados-pendentes` precisam ser removidos antes (o Supabase não deixa
-- apagar bucket com arquivo); as linhas de `properties` dos anúncios ficam.
delete from public.tenant_features where feature = 'classificados';

drop table if exists public.classificados_denuncias;
drop table if exists public.classificados_anuncios;
drop table if exists public.classificados_anunciantes;
drop table if exists public.classificados_config;

delete from storage.buckets where id = 'classificados-pendentes';

alter table public.tenant_features drop constraint if exists tenant_features_feature_check;
alter table public.tenant_features
  add constraint tenant_features_feature_check
  check (feature in (
    'portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias',
    'destaques_editoriais', 'tour_fotos'
  ));
