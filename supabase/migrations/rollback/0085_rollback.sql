-- Desfaz a 0085. Apaga os endereços das logos de fundo escuro: exporte
-- `tenants.id, logo_dark_url` antes. Os arquivos ficam no Storage.
-- A constraint de flags fica com `site_gestao` na lista: um valor aceito a mais
-- não liga nada, e reescrevê-la arriscaria a flag de outra migration.
delete from public.tenant_features where feature = 'site_gestao';

alter table public.tenants drop column if exists logo_dark_url;
