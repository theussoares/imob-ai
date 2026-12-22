-- Trava de limites por plano: imóveis ativos, usuários e contratos ativos.
-- Spec: docs/superpowers/specs/2026-12-22-limites-por-plano-design.md.
--
-- Sintoma que isto resolve: a landing publica limites por plano e nada no
-- sistema os aplicava. Quem paga o plano de entrada podia publicar 500 imóveis.
--
-- Por que no banco e não no endpoint: contar e depois gravar em duas chamadas
-- não serializa nada. Duas publicações simultâneas leem o mesmo total e passam
-- as duas (mesmo raciocínio da 0045). E `authenticated` tem policy de escrita em
-- `properties` e `contracts`: um membro gravando direto pelo /rest/v1 pularia
-- uma trava que só existisse no servidor.
--
-- Aplicar isto NÃO muda nada para ninguém: nenhum plano é registrado e nenhuma
-- flag é ligada aqui. A trava exige as duas coisas, a linha em `tenant_planos` e
-- a flag `limites`. São duas para dar para registrar o plano do cliente que já
-- paga, conferir o uso dele com `uso_do_plano` e avisá-lo ANTES de travar.
--
-- Quem já passou do limite: nada é despublicado. Os triggers só recusam o que
-- passa a somar na conta (insert, volta para ativo); editar o que já está
-- ativo e despublicar continuam livres.
--
-- NÃO aplicada por quem implementou: develop e produção dividem o banco.
-- Idempotente. Rollback: rollback/0084_rollback.sql.

-- ---------------------------------------------------------------------------
-- 1. Flag `limites`
--
-- A lista é lida do banco, e não reescrita por extenso como na 0045 a 0072: há
-- branch não mergeada com flag própria (`classificados`, 0081) e o banco é um
-- só. Uma lista fixa aqui apagaria a flag dela, ou falharia se já houver linha.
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
    raise exception '0084: tenant_features_feature_check não existe; confira o banco antes de aplicar.';
  end if;

  if position('''limites''' in v_def) = 0 then
    select string_agg(quote_literal(m[1]), ', ') into v_lista
      from regexp_matches(v_def, '''([a-z_]+)''', 'g') as m;
    if v_lista is null then
      raise exception '0084: não entendi a lista de tenant_features_feature_check: %', v_def;
    end if;
    alter table public.tenant_features drop constraint tenant_features_feature_check;
    execute format(
      'alter table public.tenant_features add constraint tenant_features_feature_check check (feature in (%s, %L))',
      v_lista, 'limites'
    );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. O plano de cada imobiliária
--
-- Tabela própria e não coluna em `tenants`: aquela é lida pelo site público e
-- editável pelo painel. Aqui só a service role chega; se o membro pudesse dar
-- update, ele mudaria o próprio plano. Sem preço, por decisão da spec de planos.
-- ---------------------------------------------------------------------------
create table if not exists public.tenant_planos (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  plano text not null check (plano in ('corretor', 'essencial', 'imobiliaria', 'sob_medida')),
  pacotes_imoveis int not null default 0 check (pacotes_imoveis >= 0),
  usuarios_extras int not null default 0 check (usuarios_extras >= 0),
  -- Combinado: preenchido, vale no lugar do limite do plano E dos adicionais.
  imoveis_max int check (imoveis_max >= 0),
  usuarios_max int check (usuarios_max >= 0),
  contratos_max int check (contratos_max >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- O Corretor sobe de plano, não compra adicional.
  constraint tenant_planos_corretor_sem_adicional
    check (plano <> 'corretor' or (pacotes_imoveis = 0 and usuarios_extras = 0))
);

drop trigger if exists trg_tenant_planos_updated on public.tenant_planos;
create trigger trg_tenant_planos_updated before update on public.tenant_planos
  for each row execute function public.set_updated_at();

alter table public.tenant_planos enable row level security;
revoke all on public.tenant_planos from anon, authenticated;

comment on table public.tenant_planos is
  'Plano contratado por imobiliária. Só service role. Sem linha = sem limite. Ver 0084.';

-- ---------------------------------------------------------------------------
-- 3. Os números
--
-- Cópia de `LIMITES` e `ADICIONAIS` em shared/models/planos.ts, conferida por
-- test/server/limites-plano-migration.test.ts. `sob_medida` não tem linha: o
-- limite dele é só o combinado, e sem número combinado não há limite.
-- ---------------------------------------------------------------------------
create or replace function public.limites_do_plano(p_plano text)
returns table (imoveis int, usuarios int, contratos int, imoveis_por_pacote int)
language sql
immutable
set search_path = public, pg_temp
as $$
  select l.imoveis, l.usuarios, l.contratos, 50
    from (values
      ('corretor', 30, 1, 0),
      ('essencial', 150, 3, 50),
      ('imobiliaria', 500, 8, 200)
    ) as l(plano, imoveis, usuarios, contratos)
   where l.plano = p_plano;
$$;

-- ---------------------------------------------------------------------------
-- 4. Quem conta como usuário
--
-- Uma chave por PESSOA. O /admin e o /gestao têm tabelas de membro separadas, e
-- somar as duas cobraria dois usuários de quem usa os dois. Convite pendente do
-- gestão ainda não tem user_id: casa pelo e-mail com a conta, se ela existir.
--
-- VOLATILE (o default) de propósito nas funções de contagem: STABLE usaria a
-- fotografia do comando de fora, e a contagem depois do lock tem de enxergar o
-- que a transação que esperávamos acabou de gravar.
-- ---------------------------------------------------------------------------
create or replace function public.chave_de_pessoa(p_user_id uuid, p_email text)
returns text
language sql
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    p_user_id::text,
    (select u.id::text from auth.users u where lower(u.email) = lower(p_email) order by u.created_at limit 1),
    'email:' || lower(p_email)
  );
$$;

create or replace function public.pessoas_do_tenant(p_tenant_id uuid)
returns setof text
language sql
security definer
set search_path = public, pg_temp
as $$
  select m.user_id::text from public.tenant_members m where m.tenant_id = p_tenant_id
  union
  select public.chave_de_pessoa(g.user_id, g.email) from public.gestao_members g where g.tenant_id = p_tenant_id;
$$;

-- ---------------------------------------------------------------------------
-- 5. Uso e limite, uma linha por recurso. Sem plano registrado, nenhuma linha.
--
-- NÃO olha a flag: é o que permite conferir o uso do cliente antes de ligá-la.
-- ---------------------------------------------------------------------------
create or replace function public.uso_do_plano(p_tenant_id uuid)
returns table (recurso text, plano text, limite int, uso int)
language sql
security definer
set search_path = public, pg_temp
as $$
  with p as (
    select t.plano,
           coalesce(t.imoveis_max, l.imoveis + t.pacotes_imoveis * l.imoveis_por_pacote) as imoveis,
           coalesce(t.usuarios_max, l.usuarios + t.usuarios_extras) as usuarios,
           coalesce(t.contratos_max, l.contratos) as contratos
      from public.tenant_planos t
      left join lateral public.limites_do_plano(t.plano) l on true
     where t.tenant_id = p_tenant_id
  )
  select 'imoveis', p.plano, p.imoveis,
         (select count(*)::int from public.properties i where i.tenant_id = p_tenant_id and i.status = 'active')
    from p
  union all
  select 'usuarios', p.plano, p.usuarios,
         (select count(*)::int from public.pessoas_do_tenant(p_tenant_id))
    from p
  union all
  -- Do gestão só conta a locação `Ativa`. Contar a proposta em andamento prenderia
  -- a vaga da que foi abandonada: o domínio só encerra a ativa e só arquiva a
  -- encerrada, então a imobiliária não teria como liberá-la.
  --
  -- O contrato do /admin cujo imóvel já tem locação ativa no gestão é o mesmo
  -- aluguel nas duas bases: conta uma vez.
  select 'contratos', p.plano, p.contratos,
         (select count(*)::int from public.gestao_locacoes g
           where g.tenant_id = p_tenant_id and not g.arquivado and g.status = 'Ativa')
         +
         (select count(*)::int from public.contracts c
           where c.tenant_id = p_tenant_id and c.status = 'ativo'
             and not exists (
               select 1 from public.gestao_locacoes g
                where g.tenant_id = c.tenant_id and g.imovel_id = c.property_id
                  and not g.arquivado and g.status = 'Ativa'))
    from p;
$$;

-- ---------------------------------------------------------------------------
-- 6. A trava
--
-- `entrar_na_trava` vem antes de qualquer consulta, em todos os triggers. Sem a
-- flag ela sai na primeira busca por chave primária e nem pega o lock: é o que
-- limita um defeito daqui a quem está com a trava ligada.
--
-- O lock é por imobiliária e dura até o fim da transação: a segunda publicação
-- espera a primeira gravar e conta com ela. Chave de dois inteiros para não
-- disputar com o lock da cota de IA (0045), que usa a de um.
--
-- Por que olhar quem chama: trigger BEFORE roda ANTES do `with check` da RLS, com
-- o tenant_id que a pessoa escreveu no insert. Sem isto, qualquer usuário logado
-- tentaria gravar na imobiliária alheia e leria plano e uso dela no erro. Quem
-- não é membro sai sem erro aqui, e a RLS recusa logo depois. A service_role não
-- tem auth.uid() e segue travada.
--
-- SQLSTATE próprio (LP001) e o uso em `detail`: o servidor reconhece pelo código
-- e escreve a frase, em vez de interpretar texto de erro.
-- ---------------------------------------------------------------------------
create or replace function public.entrar_na_trava(p_tenant_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Mesma régua de `recursoAtivo` (shared/utils/portal-access.ts).
  if not exists (
    select 1 from public.tenant_features f
     where f.tenant_id = p_tenant_id and f.feature = 'limites'
       and (f.enabled or coalesce(f.grace_until, '-infinity'::date) >= current_date)
  ) then
    return false;
  end if;

  if auth.uid() is not null and not public.is_tenant_member(p_tenant_id) then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtext('limite_plano'), hashtext(p_tenant_id::text));
  return true;
end;
$$;

-- Só depois de `entrar_na_trava`: a contagem precisa do lock.
create or replace function public.recusar_se_cheio(p_tenant_id uuid, p_recurso text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v record;
begin
  select u.plano, u.limite, u.uso into v
    from public.uso_do_plano(p_tenant_id) u
   where u.recurso = p_recurso;

  if found and v.limite is not null and v.uso >= v.limite then
    raise exception 'limite do plano atingido (%)', p_recurso
      using errcode = 'LP001',
            detail = json_build_object(
              'recurso', p_recurso, 'plano', v.plano, 'limite', v.limite, 'uso', v.uso)::text;
  end if;
end;
$$;

-- O contrato do /admin soma, a não ser que o imóvel dele tenha locação ativa no gestão.
create or replace function public.contrato_soma(p_tenant_id uuid, p_status text, p_imovel_id uuid)
returns boolean
language sql
security definer
set search_path = public, pg_temp
as $$
  select p_status = 'ativo' and not exists (
    select 1 from public.gestao_locacoes g
     where g.tenant_id = p_tenant_id and g.imovel_id = p_imovel_id
       and not g.arquivado and g.status = 'Ativa');
$$;

-- A locação soma, a não ser que seja a primeira de um imóvel com contrato ativo no
-- /admin: aí o contrato deixa de contar no mesmo instante, e troca um por um.
create or replace function public.locacao_soma(
  p_tenant_id uuid, p_id text, p_status text, p_arquivado boolean, p_imovel_id uuid)
returns boolean
language sql
security definer
set search_path = public, pg_temp
as $$
  select not p_arquivado and p_status = 'Ativa' and not (
    exists (
      select 1 from public.contracts c
       where c.tenant_id = p_tenant_id and c.property_id = p_imovel_id and c.status = 'ativo')
    and not exists (
      select 1 from public.gestao_locacoes g
       where g.tenant_id = p_tenant_id and g.imovel_id = p_imovel_id and g.id::text <> p_id
         and not g.arquivado and g.status = 'Ativa'));
$$;

-- O tenant vem sempre de NEW, a linha que está sendo gravada.

-- Trocar o `tenant_id` conta como entrada nova na imobiliária de destino: a RLS
-- aceita a troca de quem é membro das duas, e olhar só o status deixaria passar
-- itens já ativos da conta sem limite para a que tem.

create or replace function public.trava_limite_imovel()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'active'
     and (tg_op = 'INSERT' or old.status <> 'active' or old.tenant_id <> new.tenant_id) then
    if public.entrar_na_trava(new.tenant_id) then
      perform public.recusar_se_cheio(new.tenant_id, 'imoveis');
    end if;
  end if;
  return new;
end;
$$;

-- Quem já conta por um painel entra no outro sem gastar outro usuário.
create or replace function public.trava_limite_membro_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.entrar_na_trava(new.tenant_id) then
    if new.user_id::text not in (select public.pessoas_do_tenant(new.tenant_id)) then
      perform public.recusar_se_cheio(new.tenant_id, 'usuarios');
    end if;
  end if;
  return new;
end;
$$;

-- Só no insert: aceitar o convite liga o user_id à linha que já conta.
create or replace function public.trava_limite_membro_gestao()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.entrar_na_trava(new.tenant_id) then
    if public.chave_de_pessoa(new.user_id, new.email) not in (select public.pessoas_do_tenant(new.tenant_id)) then
      perform public.recusar_se_cheio(new.tenant_id, 'usuarios');
    end if;
  end if;
  return new;
end;
$$;

-- Contrato e locação olham também a troca de imóvel: ela tira o item da isenção, e
-- sem isto bastaria criar isento e trocar o imóvel depois. Recusa só quem NÃO
-- somava e passa a somar; trocar o imóvel de um que já conta continua livre.
--
-- Imóvel que deixou de existir é a FK (`on delete set null`), não uma edição:
-- recusar ali impediria a imobiliária de excluir o próprio imóvel.
create or replace function public.trava_limite_contrato()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status <> 'ativo' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.tenant_id = new.tenant_id then
    if old.status = 'ativo' and old.property_id is not distinct from new.property_id then
      return new;
    end if;
    if new.property_id is null and old.property_id is not null and old.status = 'ativo'
       and not exists (select 1 from public.properties p where p.id = old.property_id) then
      return new;
    end if;
  end if;

  if public.entrar_na_trava(new.tenant_id) then
    if tg_op = 'UPDATE' and old.tenant_id = new.tenant_id then
      if public.contrato_soma(old.tenant_id, old.status::text, old.property_id) then
        return new;
      end if;
    end if;
    if public.contrato_soma(new.tenant_id, new.status::text, new.property_id) then
      perform public.recusar_se_cheio(new.tenant_id, 'contratos');
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.trava_limite_locacao()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.arquivado or new.status <> 'Ativa' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if not old.arquivado and old.status = 'Ativa' then
      if old.imovel_id is not distinct from new.imovel_id then
        return new;
      end if;
      if new.imovel_id is null
         and not exists (select 1 from public.properties p where p.id = old.imovel_id) then
        return new;
      end if;
    end if;
  end if;

  if public.entrar_na_trava(new.tenant_id) then
    if tg_op = 'UPDATE' then
      if public.locacao_soma(old.tenant_id, old.id::text, old.status, old.arquivado, old.imovel_id) then
        return new;
      end if;
    end if;
    if public.locacao_soma(new.tenant_id, new.id::text, new.status, new.arquivado, new.imovel_id) then
      perform public.recusar_se_cheio(new.tenant_id, 'contratos');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_limite_imovel on public.properties;
create trigger trg_limite_imovel before insert or update of status, tenant_id on public.properties
  for each row execute function public.trava_limite_imovel();

drop trigger if exists trg_limite_membro_admin on public.tenant_members;
create trigger trg_limite_membro_admin before insert on public.tenant_members
  for each row execute function public.trava_limite_membro_admin();

drop trigger if exists trg_limite_membro_gestao on public.gestao_members;
create trigger trg_limite_membro_gestao before insert on public.gestao_members
  for each row execute function public.trava_limite_membro_gestao();

drop trigger if exists trg_limite_contrato on public.contracts;
create trigger trg_limite_contrato before insert or update of status, property_id, tenant_id on public.contracts
  for each row execute function public.trava_limite_contrato();

drop trigger if exists trg_limite_locacao on public.gestao_locacoes;
create trigger trg_limite_locacao before insert or update of status, arquivado, imovel_id on public.gestao_locacoes
  for each row execute function public.trava_limite_locacao();

-- ---------------------------------------------------------------------------
-- 7. Quem chama
--
-- `security definer` com EXECUTE aberto seria consulta livre: qualquer usuário
-- logado leria o plano e a lista de pessoas de qualquer imobiliária pelo
-- /rest/v1/rpc. O Postgres dá EXECUTE a PUBLIC por padrão, daí o revoke dos três.
-- ---------------------------------------------------------------------------
revoke all on function public.limites_do_plano(text) from public, anon, authenticated;
revoke all on function public.chave_de_pessoa(uuid, text) from public, anon, authenticated;
revoke all on function public.pessoas_do_tenant(uuid) from public, anon, authenticated;
revoke all on function public.uso_do_plano(uuid) from public, anon, authenticated;
revoke all on function public.entrar_na_trava(uuid) from public, anon, authenticated;
revoke all on function public.recusar_se_cheio(uuid, text) from public, anon, authenticated;
revoke all on function public.contrato_soma(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.locacao_soma(uuid, text, text, boolean, uuid) from public, anon, authenticated;
revoke all on function public.trava_limite_imovel() from public, anon, authenticated;
revoke all on function public.trava_limite_membro_admin() from public, anon, authenticated;
revoke all on function public.trava_limite_membro_gestao() from public, anon, authenticated;
revoke all on function public.trava_limite_contrato() from public, anon, authenticated;
revoke all on function public.trava_limite_locacao() from public, anon, authenticated;
grant execute on function public.uso_do_plano(uuid) to service_role;
