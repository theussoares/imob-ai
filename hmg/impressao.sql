-- Impressão digital da estrutura do banco: um hash por objeto, sem nenhum dado.
--
-- Existe para responder "o Docker é igual à produção?" sem copiar o esquema nem
-- ter a senha do banco: é SÓ LEITURA do catálogo, então roda igual no SQL Editor,
-- pelo MCP e no psql local. O hash é por tabela e por aspecto para a diferença
-- já dizer onde olhar; um hash único só diria "diferente".
--
-- Ordem de coluna fica de fora: `add column` em outra sequência dá outra ordem
-- física sem mudar comportamento, e acusaria toda tabela sempre. O `\r` também:
-- há função criada do Windows, e o Git normaliza a quebra de linha do retrato.
with t as (
  select c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity, c.relacl, c.relowner
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p')
), itens(chave, def) as (
  select 'tabela.' || relname || '.colunas', (
    select string_agg(concat_ws(' ', a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attgenerated, a.attidentity,
             pg_get_expr(d.adbin, d.adrelid)), E'\n' order by a.attname collate "C")
      from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped) from t
  union all
  select 'tabela.' || relname || '.constraints', (
    select string_agg(conname || ' ' || pg_get_constraintdef(oid), E'\n' order by conname collate "C")
      from pg_constraint where conrelid = t.oid and contype <> 'n') from t
  union all
  select 'tabela.' || relname || '.indices', (
    select string_agg(pg_get_indexdef(indexrelid), E'\n' order by indexrelid::regclass::text collate "C")
      from pg_index where indrelid = t.oid) from t
  union all
  select 'tabela.' || relname || '.triggers', (
    select string_agg(pg_get_triggerdef(oid) || tgenabled::text, E'\n' order by tgname collate "C")
      from pg_trigger where tgrelid = t.oid and not tgisinternal) from t
  union all
  select 'tabela.' || relname || '.rls', relrowsecurity::text || relforcerowsecurity::text || coalesce((
    select string_agg(concat_ws(' ', polname, polcmd, polpermissive, (select string_agg(r::regrole::text, ',' order by r::regrole::text collate "C") from unnest(polroles) r where r <> 0),
             pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)), E'\n' order by polname collate "C")
      from pg_policy where polrelid = t.oid), '') from t
  union all
  select 'tabela.' || relname || '.grants', coalesce((
    select string_agg(g::text || ' ' || privilege_type, ',' order by g::text collate "C", privilege_type collate "C")
      from (select grantee::regrole g, privilege_type from aclexplode(coalesce(t.relacl, acldefault('r', t.relowner)))) x
     where g::text in ('anon','authenticated','service_role')), '') || coalesce((
    select string_agg(a.attname || ' ' || x.grantee::regrole::text || ' ' || x.privilege_type, ',' order by a.attname collate "C", x.grantee::regrole::text collate "C", x.privilege_type collate "C")
      from pg_attribute a, aclexplode(a.attacl) x where a.attrelid = t.oid and not a.attisdropped), '') from t
  union all
  select 'funcao.' || p.oid::regprocedure::text, replace(pg_get_functiondef(p.oid), E'\r', '') || coalesce((
    select string_agg(coalesce(nullif(x.grantee, 0)::regrole::text, 'public'), ',' order by coalesce(nullif(x.grantee, 0)::regrole::text, 'public') collate "C")
      from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x), '')
    from pg_proc p where p.pronamespace = 'public'::regnamespace
  union all
  select 'enum.' || ty.typname, string_agg(e.enumlabel, ',' order by e.enumlabel collate "C")
    from pg_type ty join pg_enum e on e.enumtypid = ty.oid where ty.typnamespace = 'public'::regnamespace group by 1
  union all
  select 'storage.policy.' || polname, concat_ws(' ', polcmd, polpermissive, (select string_agg(r::regrole::text, ',' order by r::regrole::text collate "C") from unnest(polroles) r where r <> 0),
         pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid))
    from pg_policy where polrelid = 'storage.objects'::regclass
  union all
  select 'storage.bucket.' || id, concat_ws(' ', public, file_size_limit, (select string_agg(m, ',' order by m collate "C") from unnest(allowed_mime_types) m))
    from storage.buckets
  union all
  select 'realtime.' || tablename, 'publicada' from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
)
select json_object_agg(chave, left(md5(def), 8) order by chave collate "C") from itens where coalesce(def, '') <> '';
