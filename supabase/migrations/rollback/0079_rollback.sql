-- Desfaz 0079: remove a logo para fundo escuro. Perde as URLs já gravadas (os
-- arquivos no bucket `tenant-logos` ficam; só a referência some).
-- ⚠️ Reverter o CÓDIGO antes (TENANT_PUBLIC_COLUMNS pede `logo_dark_url`): com a coluna removida e o código
-- atual no ar, a resolução de tenant falha em todas as páginas de todos os clientes.
alter table public.tenants drop column if exists logo_dark_url;
