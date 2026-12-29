-- Escreve o SQL do que o app criou fora do schema `public`: buckets, policies do
-- Storage e as tabelas publicadas no Realtime. O pg_dump do `public` não leva
-- nada disso, e incluir os schemas `storage`/`realtime` inteiros brigaria com os
-- que a imagem do Supabase já traz.
--
-- O cron de imagens órfãs fica de fora de propósito: ele chama a função da
-- PRODUÇÃO por URL fixa, e a homologação não pode disparar nada lá.
-- Vazio para o Postgres escrever `public.funcao(...)` por extenso nas policies: o
-- retrato é carregado com o caminho vazio e não acharia o nome curto.
set search_path = '';
select format('insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values (%L, %L, %L, %s, %L) on conflict (id) do nothing;',
              id, name, public, coalesce(file_size_limit::text, 'null'), allowed_mime_types)
  from storage.buckets order by id;
select format('drop policy if exists %I on storage.objects; create policy %I on storage.objects as %s for %s to %s%s%s;',
              policyname, policyname, permissive, cmd, array_to_string(roles, ', '),
              coalesce(' using (' || qual || ')', ''), coalesce(' with check (' || with_check || ')', ''))
  from pg_policies where schemaname = 'storage' and tablename = 'objects' order by policyname;
select format('alter publication supabase_realtime add table public.%I;', tablename)
  from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by tablename;
