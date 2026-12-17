-- Desfaz a 0072: tira as duas chaves de seção do site.
-- Apaga primeiro as linhas, senão a constraint antiga recusa a recriação.
delete from public.tenant_features where feature in ('destaques_editoriais', 'tour_fotos');

alter table public.tenant_features drop constraint if exists tenant_features_feature_check;
alter table public.tenant_features
  add constraint tenant_features_feature_check
  check (feature in ('portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias'));
