-- Logo para fundo escuro, por imobiliária, e a flag da edição do site pelo gestão.
--
-- Sintoma: os cabeçalhos "Cor da marca" e "Escuro" (0049) e os rodapés são
-- escuros, mas a imobiliária só tem UMA logo, quase sempre de traço escuro e
-- fundo transparente. Ali ela some. `logo_url` segue sendo a de fundo claro.
--
-- Aplicar isto NÃO muda nada para ninguém: coluna nula = site igual a hoje, e
-- nenhuma flag é ligada aqui.
--
-- Idempotente. Rollback: rollback/0085_rollback.sql.

-- ---------------------------------------------------------------------------
-- 1. A logo de fundo escuro
--
-- SEM grant ao `anon`, de propósito, embora a URL seja pública. Com grant ela
-- teria de entrar em `TENANT_PUBLIC_COLUMNS`, e subir o código antes desta
-- migration derrubaria a resolução de tenant de todos os sites. O servidor a lê
-- em consulta própria, com a service role, e trata coluna ausente como nula.
--
-- Também não há revoke: desde a 0047 o anon só tem SELECT por coluna, então
-- coluna nova já nasce fechada para ele, e a escrita saiu na 0044. Repetir o
-- `revoke select` da tabela apagaria os grants por coluna e derrubaria os sites.
-- ---------------------------------------------------------------------------
alter table public.tenants
  add column if not exists logo_dark_url text;

comment on column public.tenants.logo_dark_url is
  'Logo para fundo escuro. Nula = usa logo_url. Sem grant ao anon de propósito. Ver 0085.';

-- ---------------------------------------------------------------------------
-- 2. Flag `site_gestao`: vai guardar a edição do site pelo painel de gestão,
-- que vem em entrega posterior.
--
-- Lista lida do banco, e não escrita por extenso, pelo motivo da 0084: uma lista
-- fixa apagaria a flag de branch ainda não mergeada, ou falharia se já houver linha.
-- ---------------------------------------------------------------------------
do $$
declare
  v_def text;
  v_lista text;
begin
  select pg_get_constraintdef(oid) into v_def
    from pg_constraint
   where conrelid = 'public.tenant_features'::regclass
     and conname = 'tenant_features_feature_check';

  if v_def is null then
    raise exception '0085: tenant_features_feature_check não existe; confira o banco antes de aplicar.';
  end if;

  if position('''site_gestao''' in v_def) = 0 then
    select string_agg(quote_literal(m[1]), ', ') into v_lista
      from regexp_matches(v_def, '''([a-z_]+)''', 'g') as m;
    if v_lista is null then
      raise exception '0085: não entendi a lista de tenant_features_feature_check: %', v_def;
    end if;
    alter table public.tenant_features drop constraint tenant_features_feature_check;
    execute format(
      'alter table public.tenant_features add constraint tenant_features_feature_check check (feature in (%s, %L))',
      v_lista, 'site_gestao'
    );
  end if;
end $$;
