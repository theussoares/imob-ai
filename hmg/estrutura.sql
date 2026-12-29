-- GERADO por `pnpm hmg retrato`. Não edite: a montagem confere contra producao.json.
SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

CREATE SCHEMA public;

ALTER SCHEMA public OWNER TO pg_database_owner;

COMMENT ON SCHEMA public IS 'standard public schema';

CREATE TYPE public.contract_party_role AS ENUM (
    'inquilino',
    'proprietario',
    'fiador'
);

ALTER TYPE public.contract_party_role OWNER TO postgres;

CREATE TYPE public.contract_status AS ENUM (
    'ativo',
    'encerrado'
);

ALTER TYPE public.contract_status OWNER TO postgres;

CREATE TYPE public.member_role AS ENUM (
    'owner',
    'admin'
);

ALTER TYPE public.member_role OWNER TO postgres;

CREATE TYPE public.portal_doc_category AS ENUM (
    'contrato',
    'vistoria',
    'boleto',
    'recibo',
    'extrato',
    'outro',
    'contrato_administracao'
);

ALTER TYPE public.portal_doc_category OWNER TO postgres;

CREATE TYPE public.property_purpose AS ENUM (
    'venda',
    'aluguel'
);

ALTER TYPE public.property_purpose OWNER TO postgres;

CREATE TYPE public.property_status AS ENUM (
    'active',
    'sold',
    'rented',
    'draft'
);

ALTER TYPE public.property_status OWNER TO postgres;

CREATE TYPE public.property_type AS ENUM (
    'casa',
    'apartamento',
    'sobrado',
    'terreno',
    'kitnet',
    'chacara',
    'rancho',
    'barracao',
    'sala',
    'salao',
    'predio',
    'condominio',
    'loft'
);

ALTER TYPE public.property_type OWNER TO postgres;

CREATE FUNCTION public.chave_de_pessoa(p_user_id uuid, p_email text) RETURNS text
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select coalesce(
    p_user_id::text,
    (select u.id::text from auth.users u where lower(u.email) = lower(p_email) order by u.created_at limit 1),
    'email:' || lower(p_email)
  );
$$;

ALTER FUNCTION public.chave_de_pessoa(p_user_id uuid, p_email text) OWNER TO postgres;

CREATE FUNCTION public.contrato_soma(p_tenant_id uuid, p_status text, p_imovel_id uuid) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select p_status = 'ativo' and not exists (
    select 1 from public.gestao_locacoes g
     where g.tenant_id = p_tenant_id and g.imovel_id = p_imovel_id
       and not g.arquivado and g.status = 'Ativa');
$$;

ALTER FUNCTION public.contrato_soma(p_tenant_id uuid, p_status text, p_imovel_id uuid) OWNER TO postgres;

CREATE FUNCTION public.entrar_na_trava(p_tenant_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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

ALTER FUNCTION public.entrar_na_trava(p_tenant_id uuid) OWNER TO postgres;

CREATE FUNCTION public.gestao_eventos_append_only() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.tenants t where t.id = old.tenant_id) then
    return old;
  end if;
  raise exception 'gestao_eventos é append-only (%).', tg_op using errcode = 'P0001';
end;
$$;

ALTER FUNCTION public.gestao_eventos_append_only() OWNER TO postgres;

CREATE FUNCTION public.gestao_vistoria_eventos_append_only() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.tenants t where t.id = old.tenant_id) then
    return old;
  end if;
  if tg_op = 'DELETE' and exists (
    select 1
      from public.gestao_locacoes l
     where l.tenant_id = old.tenant_id
       and l.id = old.locacao_id
       and l.encerrada_em is not null
       and l.encerrada_em < ((now() at time zone 'America/Campo_Grande')::date - interval '5 years')::date
       and l.guarda_suspensa_em is null
  ) then
    return old;
  end if;
  raise exception 'gestao_vistoria_eventos é append-only (%).', tg_op using errcode = 'P0001';
end;
$$;

ALTER FUNCTION public.gestao_vistoria_eventos_append_only() OWNER TO postgres;

CREATE FUNCTION public.gestao_vistoria_midias_trava_item() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  atual text;
begin
  if new.alvo_tipo <> 'item' then
    return new;
  end if;
  select v.estado into atual
    from public.gestao_vistorias v
   where v.tenant_id = new.tenant_id and v.id = new.vistoria_id
     for share;
  if atual is null or atual not in ('rascunho', 'devolvida') then
    raise exception 'mídia de item em vistoria travada (%).', coalesce(atual, 'inexistente') using errcode = 'P0001';
  end if;
  return new;
end;
$$;

ALTER FUNCTION public.gestao_vistoria_midias_trava_item() OWNER TO postgres;

CREATE FUNCTION public.gestao_vistoria_transicao(p_tenant_id uuid, p_id uuid, p_versao integer, p_estado_exigido text, p_campos jsonb, p_evento jsonb) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  v public.gestao_vistorias%rowtype;
  dados jsonb;
begin
  update public.gestao_vistorias g
     set estado = case when p_campos ? 'estado' then p_campos ->> 'estado' else g.estado end,
         vistoriador_member_id = case when p_campos ? 'vistoriador_member_id' then (p_campos ->> 'vistoriador_member_id')::uuid else g.vistoriador_member_id end,
         publicada_em = case when p_campos ? 'publicada_em' then (p_campos ->> 'publicada_em')::timestamptz else g.publicada_em end,
         email_enviado_em = case when p_campos ? 'email_enviado_em' then (p_campos ->> 'email_enviado_em')::timestamptz else g.email_enviado_em end,
         prazo_ate = case when p_campos ? 'prazo_ate' then (p_campos ->> 'prazo_ate')::timestamptz else g.prazo_ate end,
         adendos = case when p_campos ? 'adendos' then p_campos -> 'adendos' else g.adendos end,
         versao = g.versao + 1
   where g.tenant_id = p_tenant_id
     and g.id = p_id
     and g.versao = p_versao
     and (p_estado_exigido is null or g.estado = p_estado_exigido)
  returning g.* into v;

  if not found then
    return false;
  end if;

  dados := coalesce(p_evento -> 'dados', '{}'::jsonb)
    || jsonb_build_object('laudoSha256', encode(sha256(convert_to(v.laudo::text, 'UTF8')), 'hex'));
  if jsonb_array_length(v.adendos) > 0 then
    dados := dados || jsonb_build_object('adendosSha256', encode(sha256(convert_to(v.adendos::text, 'UTF8')), 'hex'));
  end if;

  insert into public.gestao_vistoria_eventos (tenant_id, vistoria_id, locacao_id, tipo, ator_member_id, ator_portal_user_id, ator_nome, dados)
  values (
    v.tenant_id,
    v.id,
    v.locacao_id,
    p_evento ->> 'tipo',
    (p_evento ->> 'ator_member_id')::uuid,
    (p_evento ->> 'ator_portal_user_id')::uuid,
    coalesce(p_evento ->> 'ator_nome', ''),
    dados
  );

  return true;
end;
$$;

ALTER FUNCTION public.gestao_vistoria_transicao(p_tenant_id uuid, p_id uuid, p_versao integer, p_estado_exigido text, p_campos jsonb, p_evento jsonb) OWNER TO postgres;

CREATE FUNCTION public.gestao_vistorias_trava_laudo() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare
  i integer;
begin
  if new.laudo is distinct from old.laudo and old.estado not in ('rascunho', 'devolvida') then
    raise exception 'laudo de vistoria travado (%).', old.estado using errcode = 'P0001';
  end if;
  if jsonb_array_length(new.adendos) < jsonb_array_length(old.adendos) then
    raise exception 'adendo de vistoria não sai.' using errcode = 'P0001';
  end if;
  for i in 0 .. jsonb_array_length(old.adendos) - 1 loop
    if new.adendos -> i is distinct from old.adendos -> i then
      raise exception 'adendo de vistoria publicado não muda.' using errcode = 'P0001';
    end if;
  end loop;
  if old.publicada_em is not null and new.publicada_em is distinct from old.publicada_em then
    raise exception 'data de publicação da vistoria não muda.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

ALTER FUNCTION public.gestao_vistorias_trava_laudo() OWNER TO postgres;

CREATE FUNCTION public.is_member_of_slug(folder text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
    from public.tenants t
    join public.tenant_members m on m.tenant_id = t.id
    where m.user_id = auth.uid()
      and t.slug = folder
  );
$$;

ALTER FUNCTION public.is_member_of_slug(folder text) OWNER TO postgres;

CREATE FUNCTION public.is_portal_user(t_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select
    exists (
      select 1 from public.portal_users pu
      where pu.tenant_id = t_id
        and pu.user_id = (select auth.uid())
        and pu.active
    )
    and exists (
      select 1 from public.tenant_features f
      where f.tenant_id = t_id
        and f.feature = 'portal'
        -- coalesce em vez de comparar NULL: lógica de três valores em predicado
        -- de segurança é pegadinha esperando acontecer.
        and (f.enabled or coalesce(f.grace_until, '-infinity'::date) >= current_date)
    );
$$;

ALTER FUNCTION public.is_portal_user(t_id uuid) OWNER TO postgres;

CREATE FUNCTION public.is_tenant_member(t_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.tenant_members m
    where m.tenant_id = t_id and m.user_id = auth.uid()
  );
$$;

ALTER FUNCTION public.is_tenant_member(t_id uuid) OWNER TO postgres;

CREATE FUNCTION public.lead_events_toca_lead() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  update public.leads set updated_at = now()
  where id = new.lead_id and tenant_id = new.tenant_id;
  return null;
end;
$$;

ALTER FUNCTION public.lead_events_toca_lead() OWNER TO postgres;

CREATE FUNCTION public.lead_tasks_sincroniza_lead() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  alvo uuid;
begin
  foreach alvo in array array_remove(array[
    case when tg_op <> 'INSERT' then old.lead_id end,
    case when tg_op <> 'DELETE' then new.lead_id end
  ], null)
  loop
    update public.leads l
    set next_contact_at = (
      select min(t.due_at) from public.lead_tasks t
      where t.lead_id = l.id and t.tenant_id = l.tenant_id
        and t.done_at is null and t.canceled_at is null
    )
    where l.id = alvo;
  end loop;
  return null;
end;
$$;

ALTER FUNCTION public.lead_tasks_sincroniza_lead() OWNER TO postgres;

CREATE FUNCTION public.limites_do_plano(p_plano text) RETURNS TABLE(imoveis integer, usuarios integer, contratos integer, imoveis_por_pacote integer)
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select l.imoveis, l.usuarios, l.contratos, 50
    from (values
      ('corretor', 30, 1, 0),
      ('essencial', 150, 3, 50),
      ('imobiliaria', 500, 8, 200)
    ) as l(plano, imoveis, usuarios, contratos)
   where l.plano = p_plano;
$$;

ALTER FUNCTION public.limites_do_plano(p_plano text) OWNER TO postgres;

CREATE FUNCTION public.locacao_soma(p_tenant_id uuid, p_id text, p_status text, p_arquivado boolean, p_imovel_id uuid) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select not p_arquivado and p_status = 'Ativa' and not (
    exists (
      select 1 from public.contracts c
       where c.tenant_id = p_tenant_id and c.property_id = p_imovel_id and c.status = 'ativo')
    and not exists (
      select 1 from public.gestao_locacoes g
       where g.tenant_id = p_tenant_id and g.imovel_id = p_imovel_id and g.id::text <> p_id
         and not g.arquivado and g.status = 'Ativa'));
$$;

ALTER FUNCTION public.locacao_soma(p_tenant_id uuid, p_id text, p_status text, p_arquivado boolean, p_imovel_id uuid) OWNER TO postgres;

CREATE FUNCTION public.orphan_property_images(grace_hours integer DEFAULT 24) RETURNS TABLE(name text)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'storage'
    AS $$
  with referenced as (
    select split_part(split_part(url, '/object/public/property-images/', 2), '?', 1) as name
      from public.property_images
     where url like '%/object/public/property-images/%'
    union
    select split_part(split_part(url_sm, '/object/public/property-images/', 2), '?', 1)
      from public.property_images
     where url_sm like '%/object/public/property-images/%'
  )
  select o.name
    from storage.objects o
   where o.bucket_id = 'property-images'
     and o.created_at < now() - make_interval(hours => grace_hours)
     and not exists (select 1 from referenced r where r.name = o.name);
$$;

ALTER FUNCTION public.orphan_property_images(grace_hours integer) OWNER TO postgres;

COMMENT ON FUNCTION public.orphan_property_images(grace_hours integer) IS 'Arquivos de property-images sem linha em property_images, mais velhos que grace_hours. Usada pela edge function cleanup-orphan-images.';

CREATE FUNCTION public.orphan_sweep_token_valid(candidate text) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'vault'
    AS $$
  select coalesce(candidate, '') <> ''
     and exists (
       select 1 from vault.decrypted_secrets
        where name = 'orphan_sweep_token'
          and decrypted_secret = candidate
     );
$$;

ALTER FUNCTION public.orphan_sweep_token_valid(candidate text) OWNER TO postgres;

CREATE FUNCTION public.pessoas_do_tenant(p_tenant_id uuid) RETURNS SETOF text
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select m.user_id::text from public.tenant_members m where m.tenant_id = p_tenant_id
  union
  select public.chave_de_pessoa(g.user_id, g.email) from public.gestao_members g where g.tenant_id = p_tenant_id;
$$;

ALTER FUNCTION public.pessoas_do_tenant(p_tenant_id uuid) OWNER TO postgres;

CREATE FUNCTION public.portal_can_read_doc_path(p_path text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
    from public.portal_documents d
    join public.portal_my_parties() p
      on p.contract_id = d.contract_id and p.tenant_id = d.tenant_id
    join public.tenants t on t.id = d.tenant_id
    where d.storage_path = p_path
      and d.published_at is not null
      and p.party_role = any (d.audience)
      -- A pasta do objeto é do tenant DONO do documento.
      and (storage.foldername(p_path))[1] = t.slug
  );
$$;

ALTER FUNCTION public.portal_can_read_doc_path(p_path text) OWNER TO postgres;

COMMENT ON FUNCTION public.portal_can_read_doc_path(p_path text) IS 'O cliente autenticado pode ler este objeto do bucket portal-docs? Exige documento publicado e papel dentro de audience.';

CREATE FUNCTION public.portal_documents_valida_caminho() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  slug_tenant text;
  tenant_do_contrato uuid;
begin
  select t.slug into slug_tenant from public.tenants t where t.id = new.tenant_id;
  if slug_tenant is null then
    raise exception 'Imobiliária inexistente para este documento.' using errcode = '23514';
  end if;

  if split_part(new.storage_path, '/', 1) <> slug_tenant then
    raise exception 'storage_path fora da pasta da imobiliária (esperado %/...)', slug_tenant
      using errcode = '23514';
  end if;

  if position('..' in new.storage_path) > 0 then
    raise exception 'storage_path não pode conter ".."' using errcode = '23514';
  end if;

  select c.tenant_id into tenant_do_contrato from public.contracts c where c.id = new.contract_id;
  if tenant_do_contrato is null or tenant_do_contrato <> new.tenant_id then
    raise exception 'Contrato não pertence a esta imobiliária.' using errcode = '23514';
  end if;

  return new;
end;
$$;

ALTER FUNCTION public.portal_documents_valida_caminho() OWNER TO postgres;

CREATE FUNCTION public.portal_my_parties() RETURNS TABLE(contract_id uuid, tenant_id uuid, party_role public.contract_party_role)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select cp.contract_id, pu.tenant_id, cp.role
  from public.contract_parties cp
  join public.portal_users pu on pu.id = cp.portal_user_id
  where pu.user_id = (select auth.uid())
    and pu.active
    and public.is_portal_user(pu.tenant_id);
$$;

ALTER FUNCTION public.portal_my_parties() OWNER TO postgres;

COMMENT ON FUNCTION public.portal_my_parties() IS 'Contratos do cliente autenticado, com papel. Security definer para romper a recursão entre as policies de contracts e contract_parties. Preso a auth.uid().';

CREATE FUNCTION public.proximo_corretor_da_roleta(p_tenant_id uuid) RETURNS uuid
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  update public.brokers b
  set last_lead_at = now()
  where b.id = (
    select c.id from public.brokers c
    join public.tenants t on t.id = c.tenant_id
    where c.tenant_id = p_tenant_id
      and t.lead_distribution = 'roleta'
      and c.active and c.receives_leads
    order by c.last_lead_at nulls first, c.created_at
    limit 1
    for update of c skip locked
  )
  returning b.id;
$$;

ALTER FUNCTION public.proximo_corretor_da_roleta(p_tenant_id uuid) OWNER TO postgres;

CREATE FUNCTION public.recusar_se_cheio(p_tenant_id uuid, p_recurso text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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

ALTER FUNCTION public.recusar_se_cheio(p_tenant_id uuid, p_recurso text) OWNER TO postgres;

CREATE FUNCTION public.reservar_geracao_ia(p_tenant_id uuid, p_created_by uuid, p_property_id uuid, p_kind text, p_model text, p_cota_mes integer, p_cota_minuto integer) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_id uuid;
  v_inicio_mes timestamptz;
begin
  -- Sem esta guarda, `p_created_by is null` some com o freio por minuto em
  -- silêncio: `created_by = null` nunca é verdadeiro, o `count(*)` abaixo dá 0
  -- pra qualquer volume de chamadas, e a segunda checagem nunca dispara. A
  -- coluna é nullable (createdBy pode faltar num script interno) e o parâmetro
  -- aceita nulo — o erro explícito aqui é melhor que um limite que não limita.
  if p_created_by is null then
    raise exception 'reservar_geracao_ia: p_created_by não pode ser nulo';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_tenant_id::text));

  -- Fuso da plataforma, não UTC: em UTC a cota vira às 21h do último dia do
  -- mês no horário de Campo Grande, e ninguém consegue explicar isso ao cliente.
  v_inicio_mes := date_trunc('month', now() at time zone 'America/Sao_Paulo')
                    at time zone 'America/Sao_Paulo';

  -- `and kind = p_kind` nas duas contagens, não só no insert: `kind` existe
  -- (ver shared/models/ai-generation.ts) para o segundo uso de IA não pedir
  -- tabela nova. Sem o filtro aqui, o dia em que 'titulo' nascer, gerar título
  -- consome a MESMA cota de descrição — e o sintoma no cliente é "não consigo
  -- gerar descrição", sem nada no banco que explique.
  if (select count(*) from public.ai_generations
       where tenant_id = p_tenant_id and kind = p_kind
         and created_at >= v_inicio_mes) >= p_cota_mes then
    return null;
  end if;

  if (select count(*) from public.ai_generations
       where tenant_id = p_tenant_id
         and created_by = p_created_by
         and kind = p_kind
         and created_at >= now() - interval '1 minute') >= p_cota_minuto then
    return null;
  end if;

  insert into public.ai_generations (tenant_id, property_id, created_by, kind, model)
  values (p_tenant_id, p_property_id, p_created_by, p_kind, p_model)
  returning id into v_id;

  return v_id;
end $$;

ALTER FUNCTION public.reservar_geracao_ia(p_tenant_id uuid, p_created_by uuid, p_property_id uuid, p_kind text, p_model text, p_cota_mes integer, p_cota_minuto integer) OWNER TO postgres;

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;

ALTER FUNCTION public.set_updated_at() OWNER TO postgres;

CREATE FUNCTION public.trava_limite_contrato() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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

ALTER FUNCTION public.trava_limite_contrato() OWNER TO postgres;

CREATE FUNCTION public.trava_limite_imovel() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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

ALTER FUNCTION public.trava_limite_imovel() OWNER TO postgres;

CREATE FUNCTION public.trava_limite_locacao() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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

ALTER FUNCTION public.trava_limite_locacao() OWNER TO postgres;

CREATE FUNCTION public.trava_limite_membro_admin() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
  if public.entrar_na_trava(new.tenant_id) then
    if new.user_id::text not in (select public.pessoas_do_tenant(new.tenant_id)) then
      perform public.recusar_se_cheio(new.tenant_id, 'usuarios');
    end if;
  end if;
  return new;
end;
$$;

ALTER FUNCTION public.trava_limite_membro_admin() OWNER TO postgres;

CREATE FUNCTION public.trava_limite_membro_gestao() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
  if public.entrar_na_trava(new.tenant_id) then
    if public.chave_de_pessoa(new.user_id, new.email) not in (select public.pessoas_do_tenant(new.tenant_id)) then
      perform public.recusar_se_cheio(new.tenant_id, 'usuarios');
    end if;
  end if;
  return new;
end;
$$;

ALTER FUNCTION public.trava_limite_membro_gestao() OWNER TO postgres;

CREATE FUNCTION public.uso_do_plano(p_tenant_id uuid) RETURNS TABLE(recurso text, plano text, limite integer, uso integer)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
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

ALTER FUNCTION public.uso_do_plano(p_tenant_id uuid) OWNER TO postgres;

SET default_tablespace = '';

SET default_table_access_method = heap;

CREATE TABLE public.ai_generations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    property_id uuid,
    created_by uuid,
    kind text NOT NULL,
    model text NOT NULL,
    status text DEFAULT 'reservada'::text NOT NULL,
    input_tokens integer DEFAULT 0 NOT NULL,
    output_tokens integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ai_generations_kind_check CHECK ((kind = 'descricao'::text)),
    CONSTRAINT ai_generations_status_check CHECK ((status = ANY (ARRAY['reservada'::text, 'concluida'::text, 'falhou'::text])))
);

ALTER TABLE public.ai_generations OWNER TO postgres;

CREATE TABLE public.brokers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    name text NOT NULL,
    phone text,
    email text,
    creci text,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    photo_url text,
    bio text,
    public_visible boolean DEFAULT false NOT NULL,
    receives_leads boolean DEFAULT false NOT NULL,
    last_lead_at timestamp with time zone
);

ALTER TABLE public.brokers OWNER TO postgres;

COMMENT ON COLUMN public.brokers.photo_url IS 'Órfã: criada fora de migration, sem uso no código. Ver 0029.';

COMMENT ON COLUMN public.brokers.bio IS 'Órfã: criada fora de migration, sem uso no código. Ver 0029.';

COMMENT ON COLUMN public.brokers.public_visible IS 'Órfã: criada fora de migration, sem uso no código. A policy que a lia foi removida em 0029.';

CREATE TABLE public.charge_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    charge_id uuid NOT NULL,
    kind text NOT NULL,
    description text,
    amount numeric(12,2) NOT NULL,
    reverses_item_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    CONSTRAINT charge_items_estorno_nao_e_o_proprio CHECK ((reverses_item_id IS DISTINCT FROM id)),
    CONSTRAINT charge_items_kind_check CHECK ((kind = ANY (ARRAY['aluguel'::text, 'condominio'::text, 'iptu'::text, 'seguro'::text, 'multa'::text, 'juros'::text, 'desconto'::text, 'outros'::text])))
);

ALTER TABLE public.charge_items OWNER TO postgres;

CREATE TABLE public.charge_settlements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    charge_id uuid NOT NULL,
    amount numeric(12,2) NOT NULL,
    settled_on date NOT NULL,
    method text NOT NULL,
    external_ref text,
    idempotency_key text,
    reverses_settlement_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    CONSTRAINT charge_settlements_estorno_nao_e_o_proprio CHECK ((reverses_settlement_id IS DISTINCT FROM id)),
    CONSTRAINT charge_settlements_method_check CHECK ((method = ANY (ARRAY['boleto'::text, 'pix'::text, 'transferencia'::text, 'dinheiro'::text, 'outro'::text])))
);

ALTER TABLE public.charge_settlements OWNER TO postgres;

COMMENT ON COLUMN public.charge_settlements.settled_on IS 'Data do pagamento do LOCATÁRIO — data fiscal para IR. Ver 0041.';

CREATE TABLE public.contract_charges (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    contract_id uuid NOT NULL,
    kind text DEFAULT 'mensal'::text NOT NULL,
    competence date NOT NULL,
    due_on date NOT NULL,
    issued_amount numeric(12,2),
    canceled_at timestamp with time zone,
    canceled_by uuid,
    cancel_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    provider text,
    provider_environment text,
    external_id text,
    payment_url text,
    bank_slip_url text,
    digitable_line text,
    pix_copy_paste text,
    issued_at timestamp with time zone,
    fine_percent numeric(5,2),
    interest_monthly_percent numeric(5,2),
    CONSTRAINT contract_charges_ambiente_valido CHECK (((provider_environment IS NULL) OR (provider_environment = ANY (ARRAY['sandbox'::text, 'producao'::text])))),
    CONSTRAINT contract_charges_competence_dia_1 CHECK ((EXTRACT(day FROM competence) = (1)::numeric)),
    CONSTRAINT contract_charges_kind_check CHECK ((kind = ANY (ARRAY['mensal'::text, 'avulsa'::text]))),
    CONSTRAINT contract_charges_multa_juros CHECK ((((fine_percent IS NULL) OR ((fine_percent >= (0)::numeric) AND (fine_percent <= (10)::numeric))) AND ((interest_monthly_percent IS NULL) OR ((interest_monthly_percent >= (0)::numeric) AND (interest_monthly_percent <= (1)::numeric))))),
    CONSTRAINT contract_charges_provider_valido CHECK (((provider IS NULL) OR (provider = ANY (ARRAY['asaas'::text, 'simulado'::text]))))
);

ALTER TABLE public.contract_charges OWNER TO postgres;

COMMENT ON COLUMN public.contract_charges.competence IS 'Primeiro dia do mês de OCUPAÇÃO, não do vencimento. Ver 0041.';

COMMENT ON COLUMN public.contract_charges.issued_amount IS 'O que foi EMITIDO, congelado. O total corrente é a soma dos itens. Ver 0041.';

CREATE TABLE public.contract_internal (
    contract_id uuid NOT NULL,
    notes text,
    admin_fee_percent numeric(5,2),
    external_id text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    guarantee_amount numeric(12,2),
    guarantee_details text,
    fire_insurance_payer text,
    fine_percent numeric(5,2),
    interest_monthly_percent numeric(5,2),
    rent_fee_percent numeric(5,2),
    payout_business_days smallint,
    CONSTRAINT contract_internal_admin_fee_check CHECK (((admin_fee_percent IS NULL) OR ((admin_fee_percent >= (0)::numeric) AND (admin_fee_percent <= (100)::numeric)))),
    CONSTRAINT contract_internal_fine_check CHECK (((fine_percent IS NULL) OR ((fine_percent >= (0)::numeric) AND (fine_percent <= (10)::numeric)))),
    CONSTRAINT contract_internal_fire_insurance_check CHECK (((fire_insurance_payer IS NULL) OR (fire_insurance_payer = ANY (ARRAY['locador'::text, 'locatario'::text, 'nao_contratado'::text])))),
    CONSTRAINT contract_internal_guarantee_amount_check CHECK (((guarantee_amount IS NULL) OR (guarantee_amount >= (0)::numeric))),
    CONSTRAINT contract_internal_interest_check CHECK (((interest_monthly_percent IS NULL) OR ((interest_monthly_percent >= (0)::numeric) AND (interest_monthly_percent <= (1)::numeric)))),
    CONSTRAINT contract_internal_payout_days_check CHECK (((payout_business_days IS NULL) OR ((payout_business_days >= 0) AND (payout_business_days <= 30)))),
    CONSTRAINT contract_internal_rent_fee_check CHECK (((rent_fee_percent IS NULL) OR ((rent_fee_percent >= (0)::numeric) AND (rent_fee_percent <= (100)::numeric))))
);

ALTER TABLE public.contract_internal OWNER TO postgres;

CREATE TABLE public.contract_parties (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    contract_id uuid NOT NULL,
    portal_user_id uuid NOT NULL,
    role public.contract_party_role NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.contract_parties OWNER TO postgres;

CREATE TABLE public.contracts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    code text NOT NULL,
    property_id uuid,
    address_label text,
    status public.contract_status DEFAULT 'ativo'::public.contract_status NOT NULL,
    started_on date,
    ends_on date,
    rent_amount numeric(12,2),
    due_day smallint,
    adjustment_index text,
    source text DEFAULT 'manual'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    term_months smallint,
    guarantee_type text,
    CONSTRAINT contracts_due_day_check CHECK (((due_day IS NULL) OR ((due_day >= 1) AND (due_day <= 31)))),
    CONSTRAINT contracts_guarantee_type_check CHECK (((guarantee_type IS NULL) OR (guarantee_type = ANY (ARRAY['nenhuma'::text, 'fiador'::text, 'caucao'::text, 'seguro_fianca'::text, 'titulo_capitalizacao'::text, 'garantia_empresa'::text])))),
    CONSTRAINT contracts_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'erp'::text]))),
    CONSTRAINT contracts_term_months_check CHECK (((term_months IS NULL) OR ((term_months >= 1) AND (term_months <= 600))))
);

ALTER TABLE public.contracts OWNER TO postgres;

COMMENT ON COLUMN public.contracts.guarantee_type IS 'UMA garantia por contrato (Lei 8.245, art. 37, par. único). Ver 0050.';

CREATE TABLE public.gestao_consultas (
    tenant_id uuid NOT NULL,
    id text NOT NULL,
    documento_mascarado text NOT NULL,
    tipo text NOT NULL,
    finalidade text NOT NULL,
    contrato_id text,
    ator_user_id uuid NOT NULL,
    ator_nome text NOT NULL,
    situacao text,
    score integer,
    restricoes jsonb DEFAULT '[]'::jsonb NOT NULL,
    simulada boolean DEFAULT true NOT NULL,
    quando timestamp with time zone DEFAULT now() NOT NULL,
    provedor text DEFAULT 'simulado'::text NOT NULL,
    produto smallint,
    status text DEFAULT 'concluida'::text NOT NULL,
    codigo_retorno integer,
    mensagem_retorno text,
    faturavel text,
    documento_hmac text,
    xml_cifrado text,
    expurgada_em timestamp with time zone,
    CONSTRAINT gestao_consultas_documento_mascarado_check CHECK (((documento_mascarado ~ '^[0-9]{3}\.\*\*\*\.\*\*\*-[0-9]{2}$'::text) OR (documento_mascarado ~ '^[0-9]{2}\.\*\*\*\.\*\*\*/[0-9]{4}-[0-9]{2}$'::text))),
    CONSTRAINT gestao_consultas_faturavel_check CHECK ((faturavel = ANY (ARRAY['sim'::text, 'nao'::text, 'indefinido'::text]))),
    CONSTRAINT gestao_consultas_finalidade_check CHECK ((finalidade = ANY (ARRAY['Locação'::text, 'Venda'::text, 'Outra análise de crédito'::text]))),
    CONSTRAINT gestao_consultas_id_check CHECK ((id ~ '^C-[0-9]{4,}$'::text)),
    CONSTRAINT gestao_consultas_produto_check CHECK ((produto = ANY (ARRAY[28, 29]))),
    CONSTRAINT gestao_consultas_provedor_check CHECK ((provedor = ANY (ARRAY['simulado'::text, 'rede-busca'::text]))),
    CONSTRAINT gestao_consultas_resultado_check CHECK (((status <> 'concluida'::text) OR (expurgada_em IS NOT NULL) OR (provedor = 'simulado'::text) OR ((status = 'concluida'::text) AND (situacao IS NOT NULL)))),
    CONSTRAINT gestao_consultas_score_check CHECK (((score >= 0) AND (score <= 1000))),
    CONSTRAINT gestao_consultas_situacao_check CHECK ((situacao = ANY (ARRAY['sem-restricoes'::text, 'com-restricoes'::text]))),
    CONSTRAINT gestao_consultas_status_check CHECK ((status = ANY (ARRAY['em-andamento'::text, 'concluida'::text, 'sem-dados'::text, 'credencial-invalida'::text, 'erro'::text, 'nao-concluida'::text]))),
    CONSTRAINT gestao_consultas_tipo_check CHECK ((tipo = ANY (ARRAY['cpf'::text, 'cnpj'::text])))
);

ALTER TABLE public.gestao_consultas OWNER TO postgres;

COMMENT ON TABLE public.gestao_consultas IS 'Histórico da consulta cadastral do gestão. Documento só mascarado; resultado simulado enquanto não houver provedor. Só service role. Ver 0063.';

COMMENT ON COLUMN public.gestao_consultas.documento_hmac IS 'HMAC do documento (chave só no servidor) para achar repetição. Apagado após CONSULTA_RETENCAO_MESES. Ver 0076.';

CREATE TABLE public.gestao_documentos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    alvo_tipo text NOT NULL,
    alvo_id text NOT NULL,
    requisito text,
    nome text NOT NULL,
    categoria text NOT NULL,
    estado text DEFAULT 'pendente'::text NOT NULL,
    tamanho bigint DEFAULT 0 NOT NULL,
    versao integer DEFAULT 0 NOT NULL,
    mime text,
    storage_path text,
    enviado_por text NOT NULL,
    apagado_por text,
    apagado_em timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    visivel_cliente boolean DEFAULT false NOT NULL,
    CONSTRAINT gestao_documentos_alvo_tipo_check CHECK ((alvo_tipo = ANY (ARRAY['venda'::text, 'locacao'::text]))),
    CONSTRAINT gestao_documentos_categoria_check CHECK ((categoria = ANY (ARRAY['pessoas'::text, 'imoveis'::text, 'venda'::text, 'locacao'::text, 'vistoria'::text, 'financeiro'::text]))),
    CONSTRAINT gestao_documentos_estado_check CHECK ((estado = ANY (ARRAY['pendente'::text, 'enviado'::text, 'conferido'::text]))),
    CONSTRAINT gestao_documentos_versao_check CHECK ((versao >= 0))
);

ALTER TABLE public.gestao_documentos OWNER TO postgres;

CREATE TABLE public.gestao_eventos (
    id bigint NOT NULL,
    tenant_id uuid NOT NULL,
    ator_user_id uuid NOT NULL,
    ator_nome text NOT NULL,
    acao text NOT NULL,
    alvo_tipo text NOT NULL,
    alvo_id text NOT NULL,
    quando timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gestao_eventos_alvo_tipo_check CHECK ((alvo_tipo = ANY (ARRAY['venda'::text, 'locacao'::text, 'documento'::text, 'imovel'::text, 'membro'::text, 'config'::text, 'consulta'::text])))
);

ALTER TABLE public.gestao_eventos OWNER TO postgres;

ALTER TABLE public.gestao_eventos ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.gestao_eventos_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.gestao_locacoes (
    tenant_id uuid NOT NULL,
    id text NOT NULL,
    corretor_id uuid,
    imovel_id uuid,
    status text NOT NULL,
    arquivado boolean DEFAULT false NOT NULL,
    etapa integer DEFAULT 1 NOT NULL,
    versao integer DEFAULT 1 NOT NULL,
    dados jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    encerrada_em date,
    guarda_suspensa_em date,
    CONSTRAINT gestao_locacoes_etapa_check CHECK (((etapa >= 1) AND (etapa <= 8))),
    CONSTRAINT gestao_locacoes_id_check CHECK ((id ~ '^L-[0-9]{4}-[0-9]{4,}$'::text)),
    CONSTRAINT gestao_locacoes_versao_check CHECK ((versao >= 1))
);

ALTER TABLE public.gestao_locacoes OWNER TO postgres;

COMMENT ON TABLE public.gestao_locacoes IS 'Locações do painel de gestão. Só service role; valores em dados são recortados no mapper. Ver 0062.';

CREATE TABLE public.gestao_login_falhas (
    id bigint NOT NULL,
    tenant_id uuid NOT NULL,
    chave text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.gestao_login_falhas OWNER TO postgres;

ALTER TABLE public.gestao_login_falhas ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.gestao_login_falhas_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.gestao_members (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid,
    email text NOT NULL,
    nome text DEFAULT ''::text NOT NULL,
    perfil text NOT NULL,
    broker_id uuid,
    invite_token_hash text,
    invite_expires_at timestamp with time zone,
    convidado_por text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gestao_members_corretor_check CHECK (((perfil <> 'corretor'::text) OR (broker_id IS NOT NULL))),
    CONSTRAINT gestao_members_perfil_check CHECK ((perfil = ANY (ARRAY['corretor'::text, 'recepcao'::text, 'juridico'::text, 'dono'::text, 'vistoriador'::text])))
);

ALTER TABLE public.gestao_members OWNER TO postgres;

CREATE TABLE public.gestao_otp (
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    code_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    last_sent_at timestamp with time zone DEFAULT now() NOT NULL,
    consumed_at timestamp with time zone
);

ALTER TABLE public.gestao_otp OWNER TO postgres;

CREATE TABLE public.gestao_portal_vinculos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    locacao_id text NOT NULL,
    papel text NOT NULL,
    pessoa_ref text NOT NULL,
    portal_user_id uuid NOT NULL,
    criado_por text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    aviso_fim_acesso_em timestamp with time zone,
    CONSTRAINT gestao_portal_vinculos_check CHECK ((((papel = 'inquilino'::text) AND (pessoa_ref = 'locatario'::text)) OR ((papel = 'proprietario'::text) AND (pessoa_ref = 'locador'::text)) OR ((papel = 'fiador'::text) AND (pessoa_ref ~~ 'fiador:%'::text)))),
    CONSTRAINT gestao_portal_vinculos_papel_check CHECK ((papel = ANY (ARRAY['inquilino'::text, 'proprietario'::text, 'fiador'::text]))),
    CONSTRAINT gestao_portal_vinculos_pessoa_ref_check CHECK ((pessoa_ref ~ '^(locatario|locador|fiador:[0-2])$'::text))
);

ALTER TABLE public.gestao_portal_vinculos OWNER TO postgres;

CREATE TABLE public.gestao_rede_busca_conta (
    tenant_id uuid NOT NULL,
    login text NOT NULL,
    senha_cifrada text NOT NULL,
    atualizado_por uuid NOT NULL,
    atualizado_por_nome text,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gestao_rede_busca_conta_login_check CHECK (((length(login) >= 1) AND (length(login) <= 200)))
);

ALTER TABLE public.gestao_rede_busca_conta OWNER TO postgres;

COMMENT ON TABLE public.gestao_rede_busca_conta IS 'Login da Rede Busca por imobiliária; senha cifrada (cofre consulta). Só service role. Ver 0076.';

CREATE TABLE public.gestao_sessions (
    session_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    verified_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.gestao_sessions OWNER TO postgres;

CREATE TABLE public.gestao_settings (
    tenant_id uuid NOT NULL,
    matriz jsonb,
    config jsonb,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.gestao_settings OWNER TO postgres;

CREATE TABLE public.gestao_vendas (
    id text NOT NULL,
    tenant_id uuid NOT NULL,
    corretor_id uuid NOT NULL,
    status text NOT NULL,
    arquivado boolean DEFAULT false NOT NULL,
    etapa integer NOT NULL,
    versao integer DEFAULT 1 NOT NULL,
    dados jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gestao_vendas_etapa_check CHECK (((etapa >= 1) AND (etapa <= 8))),
    CONSTRAINT gestao_vendas_id_check CHECK ((id ~ '^V-[0-9]{4}-[0-9]{4,}$'::text)),
    CONSTRAINT gestao_vendas_status_check CHECK ((status = ANY (ARRAY['Em negociação'::text, 'Proposta realizada'::text, 'Proposta aprovada'::text, 'Aguardando documentação'::text, 'Documentação completa'::text, 'Em análise de financiamento'::text, 'Financiamento aprovado'::text, 'Contrato em elaboração'::text, 'Aguardando assinatura'::text, 'Contrato assinado'::text, 'Aguardando registro'::text, 'Venda concluída'::text, 'Venda cancelada'::text]))),
    CONSTRAINT gestao_vendas_versao_check CHECK ((versao >= 1))
);

ALTER TABLE public.gestao_vendas OWNER TO postgres;

CREATE TABLE public.gestao_vistoria_eventos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    vistoria_id uuid,
    locacao_id text NOT NULL,
    tipo text NOT NULL,
    ator_member_id uuid,
    ator_portal_user_id uuid,
    ator_nome text DEFAULT ''::text NOT NULL,
    dados jsonb DEFAULT '{}'::jsonb NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gestao_vistoria_eventos_check CHECK (((ator_member_id IS NULL) OR (ator_portal_user_id IS NULL)))
);

ALTER TABLE public.gestao_vistoria_eventos OWNER TO postgres;

CREATE TABLE public.gestao_vistoria_midias (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    locacao_id text NOT NULL,
    vistoria_id uuid,
    alvo_tipo text NOT NULL,
    alvo_id text NOT NULL,
    tipo text NOT NULL,
    storage_path text NOT NULL,
    mime text NOT NULL,
    tamanho bigint NOT NULL,
    sha256 text,
    capturada_em timestamp with time zone,
    recebida_em timestamp with time zone,
    enviado_por_member uuid,
    enviado_por_portal_user uuid,
    confirmada boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gestao_vistoria_midias_alvo_tipo_check CHECK ((alvo_tipo = ANY (ARRAY['item'::text, 'adendo'::text, 'contestacao'::text, 'ocorrencia'::text]))),
    CONSTRAINT gestao_vistoria_midias_check CHECK ((split_part(storage_path, '/'::text, 1) = (tenant_id)::text)),
    CONSTRAINT gestao_vistoria_midias_check1 CHECK (((alvo_tipo = 'ocorrencia'::text) OR (vistoria_id IS NOT NULL))),
    CONSTRAINT gestao_vistoria_midias_check2 CHECK ((num_nonnulls(enviado_por_member, enviado_por_portal_user) = 1)),
    CONSTRAINT gestao_vistoria_midias_check3 CHECK ((((tipo = 'foto'::text) AND (mime ~~ 'image/%'::text)) OR ((tipo = 'video'::text) AND (mime ~~ 'video/%'::text)))),
    CONSTRAINT gestao_vistoria_midias_check4 CHECK (((NOT confirmada) OR (sha256 IS NOT NULL))),
    CONSTRAINT gestao_vistoria_midias_sha256_check CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text)),
    CONSTRAINT gestao_vistoria_midias_tamanho_check CHECK ((tamanho >= 0)),
    CONSTRAINT gestao_vistoria_midias_tipo_check CHECK ((tipo = ANY (ARRAY['foto'::text, 'video'::text])))
);

ALTER TABLE public.gestao_vistoria_midias OWNER TO postgres;

CREATE TABLE public.gestao_vistoria_ocorrencias (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    locacao_id text NOT NULL,
    texto text NOT NULL,
    portal_user_id uuid NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    visto_por_member uuid,
    visto_em timestamp with time zone,
    CONSTRAINT gestao_vistoria_ocorrencias_check CHECK (((visto_em IS NULL) = (visto_por_member IS NULL))),
    CONSTRAINT gestao_vistoria_ocorrencias_texto_check CHECK (((length(texto) >= 1) AND (length(texto) <= 4000)))
);

ALTER TABLE public.gestao_vistoria_ocorrencias OWNER TO postgres;

CREATE TABLE public.gestao_vistorias (
    tenant_id uuid NOT NULL,
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    locacao_id text NOT NULL,
    tipo text NOT NULL,
    estado text DEFAULT 'rascunho'::text NOT NULL,
    vistoriador_member_id uuid,
    origem_id uuid,
    entrada_id uuid,
    publicada_em timestamp with time zone,
    email_enviado_em timestamp with time zone,
    prazo_ate timestamp with time zone,
    laudo jsonb DEFAULT '{"ambientes": []}'::jsonb NOT NULL,
    adendos jsonb DEFAULT '[]'::jsonb NOT NULL,
    versao integer DEFAULT 1 NOT NULL,
    created_by text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gestao_vistorias_adendos_check CHECK ((jsonb_typeof(adendos) = 'array'::text)),
    CONSTRAINT gestao_vistorias_check CHECK (((tipo = 'saida'::text) OR (entrada_id IS NULL))),
    CONSTRAINT gestao_vistorias_estado_check CHECK ((estado = ANY (ARRAY['rascunho'::text, 'em_revisao'::text, 'devolvida'::text, 'publicada'::text, 'aceita'::text, 'contestada'::text, 'aprovada_por_decurso'::text, 'substituida'::text]))),
    CONSTRAINT gestao_vistorias_laudo_check CHECK ((jsonb_typeof(laudo) = 'object'::text)),
    CONSTRAINT gestao_vistorias_tipo_check CHECK ((tipo = ANY (ARRAY['entrada'::text, 'saida'::text]))),
    CONSTRAINT gestao_vistorias_versao_check CHECK ((versao >= 1))
);

ALTER TABLE public.gestao_vistorias OWNER TO postgres;

CREATE TABLE public.lead_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    lead_id uuid NOT NULL,
    kind text NOT NULL,
    body text,
    meta jsonb DEFAULT '{}'::jsonb NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    CONSTRAINT lead_events_body_check CHECK (((body IS NULL) OR (length(body) <= 4000))),
    CONSTRAINT lead_events_kind_check CHECK ((kind = ANY (ARRAY['nota'::text, 'ligacao'::text, 'whatsapp'::text, 'email'::text, 'visita'::text, 'etapa'::text, 'atribuicao'::text, 'tarefa'::text])))
);

ALTER TABLE public.lead_events OWNER TO postgres;

COMMENT ON TABLE public.lead_events IS 'Linha do tempo do lead. APPEND-ONLY: correção é outra anotação. Ver 0049.';

CREATE TABLE public.lead_tasks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    lead_id uuid,
    property_id uuid,
    broker_id uuid,
    kind text NOT NULL,
    title text NOT NULL,
    due_at timestamp with time zone NOT NULL,
    done_at timestamp with time zone,
    done_by uuid,
    canceled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT lead_tasks_kind_check CHECK ((kind = ANY (ARRAY['visita'::text, 'retorno'::text, 'outro'::text]))),
    CONSTRAINT lead_tasks_title_check CHECK (((length(title) >= 1) AND (length(title) <= 200))),
    CONSTRAINT lead_tasks_um_desfecho CHECK (((done_at IS NULL) OR (canceled_at IS NULL)))
);

ALTER TABLE public.lead_tasks OWNER TO postgres;

CREATE TABLE public.leads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    property_id uuid,
    name text,
    phone text,
    message text,
    source text DEFAULT 'outro'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    stage text DEFAULT 'novo'::text NOT NULL,
    notes text,
    next_contact_at timestamp with time zone,
    broker_id uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    lead_type text DEFAULT 'indefinido'::text NOT NULL,
    updated_by uuid,
    ip_hash text,
    lost_reason text,
    CONSTRAINT leads_lead_type_check CHECK ((lead_type = ANY (ARRAY['busca_compra'::text, 'busca_aluguel'::text, 'oferta_venda'::text, 'oferta_aluguel'::text, 'indefinido'::text]))),
    CONSTRAINT leads_lost_reason_check CHECK (((lost_reason IS NULL) OR (lost_reason = ANY (ARRAY['preco'::text, 'fechou_com_outro'::text, 'sem_resposta'::text, 'credito_negado'::text, 'desistiu'::text, 'imovel_indisponivel'::text, 'outro'::text])))),
    CONSTRAINT leads_source_check CHECK ((source = ANY (ARRAY['property_page'::text, 'catalog_empty'::text, 'catalog_footer'::text, 'quero_vender'::text, 'manual'::text, 'outro'::text, 'atendimento'::text]))),
    CONSTRAINT leads_stage_check CHECK ((stage = ANY (ARRAY['novo'::text, 'contato'::text, 'visita'::text, 'proposta'::text, 'fechado'::text, 'perdido'::text])))
);

ALTER TABLE public.leads OWNER TO postgres;

COMMENT ON COLUMN public.leads.next_contact_at IS 'DERIVADO de lead_tasks (tarefa aberta mais próxima), por trigger. Não gravar à mão. Ver 0049.';

CREATE TABLE public.neighborhood_aliases (
    tenant_id uuid NOT NULL,
    alias_slug text NOT NULL,
    neighborhood_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT neighborhood_aliases_alias_slug_check CHECK ((alias_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text))
);

ALTER TABLE public.neighborhood_aliases OWNER TO postgres;

CREATE TABLE public.neighborhoods (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT neighborhoods_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 120))),
    CONSTRAINT neighborhoods_slug_check CHECK ((slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'::text))
);

ALTER TABLE public.neighborhoods OWNER TO postgres;

CREATE TABLE public.owner_payouts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    contract_id uuid NOT NULL,
    competence date NOT NULL,
    destination_id uuid,
    scheduled_for date,
    paid_at timestamp with time zone,
    external_ref text,
    idempotency_key text,
    canceled_at timestamp with time zone,
    canceled_by uuid,
    cancel_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    CONSTRAINT owner_payouts_competence_dia_1 CHECK ((EXTRACT(day FROM competence) = (1)::numeric))
);

ALTER TABLE public.owner_payouts OWNER TO postgres;

CREATE TABLE public.payment_customers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    portal_user_id uuid NOT NULL,
    provider text NOT NULL,
    environment text NOT NULL,
    external_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payment_customers_environment_check CHECK ((environment = ANY (ARRAY['sandbox'::text, 'producao'::text]))),
    CONSTRAINT payment_customers_provider_check CHECK ((provider = ANY (ARRAY['asaas'::text, 'simulado'::text])))
);

ALTER TABLE public.payment_customers OWNER TO postgres;

CREATE TABLE public.payment_webhook_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    provider text NOT NULL,
    event_id text NOT NULL,
    event_type text NOT NULL,
    external_id text,
    outcome text,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payment_webhook_events_provider_check CHECK ((provider = ANY (ARRAY['asaas'::text, 'simulado'::text])))
);

ALTER TABLE public.payment_webhook_events OWNER TO postgres;

CREATE TABLE public.payout_destinations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    portal_user_id uuid NOT NULL,
    kind text NOT NULL,
    pix_key_type text,
    pix_key text,
    bank_code text,
    bank_ispb text,
    branch text,
    account text,
    account_digit text,
    account_type text,
    holder_name text NOT NULL,
    holder_doc text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    CONSTRAINT payout_destinations_account_type_check CHECK ((account_type = ANY (ARRAY['corrente'::text, 'poupanca'::text, 'pagamento'::text]))),
    CONSTRAINT payout_destinations_coerente CHECK ((((kind = 'pix'::text) AND (pix_key_type IS NOT NULL) AND (pix_key IS NOT NULL) AND (bank_code IS NULL) AND (bank_ispb IS NULL) AND (branch IS NULL) AND (account IS NULL) AND (account_digit IS NULL) AND (account_type IS NULL)) OR ((kind = 'conta_bancaria'::text) AND (branch IS NOT NULL) AND (account IS NOT NULL) AND ((bank_code IS NOT NULL) OR (bank_ispb IS NOT NULL)) AND (pix_key_type IS NULL) AND (pix_key IS NULL)))),
    CONSTRAINT payout_destinations_kind_check CHECK ((kind = ANY (ARRAY['pix'::text, 'conta_bancaria'::text]))),
    CONSTRAINT payout_destinations_pix_key_type_check CHECK ((pix_key_type = ANY (ARRAY['cpf'::text, 'cnpj'::text, 'email'::text, 'telefone'::text, 'aleatoria'::text])))
);

ALTER TABLE public.payout_destinations OWNER TO postgres;

COMMENT ON TABLE public.payout_destinations IS 'Conta ou chave Pix do proprietário. DADO BANCÁRIO — nunca sai em payload público. Ver 0041.';

CREATE TABLE public.payout_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    payout_id uuid NOT NULL,
    kind text NOT NULL,
    description text,
    amount numeric(12,2) NOT NULL,
    source_charge_id uuid,
    reverses_item_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    CONSTRAINT payout_items_estorno_nao_e_o_proprio CHECK ((reverses_item_id IS DISTINCT FROM id)),
    CONSTRAINT payout_items_kind_check CHECK ((kind = ANY (ARRAY['bruto'::text, 'taxa_adm'::text, 'retencao'::text, 'abatimento'::text, 'reembolso'::text, 'ajuste'::text])))
);

ALTER TABLE public.payout_items OWNER TO postgres;

CREATE TABLE public.portal_document_access (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    document_id uuid NOT NULL,
    portal_user_id uuid,
    ip text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.portal_document_access OWNER TO postgres;

COMMENT ON TABLE public.portal_document_access IS 'Trilha de download (LGPD). Escrita SÓ pela service role; authenticated tem apenas SELECT, por policy e por privilégio. Ver 0036.';

CREATE TABLE public.portal_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    contract_id uuid NOT NULL,
    category public.portal_doc_category NOT NULL,
    title text NOT NULL,
    competence date,
    due_on date,
    amount numeric(12,2),
    storage_path text NOT NULL,
    mime text,
    size_bytes bigint,
    audience public.contract_party_role[] DEFAULT '{inquilino,proprietario}'::public.contract_party_role[] NOT NULL,
    published_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.portal_documents OWNER TO postgres;

CREATE TABLE public.portal_feeds (
    tenant_id uuid NOT NULL,
    token text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT portal_feeds_token_check CHECK ((length(token) >= 32))
);

ALTER TABLE public.portal_feeds OWNER TO postgres;

COMMENT ON TABLE public.portal_feeds IS 'Token secreto da URL do feed dos portais, um por imobiliária. Só service role. Ver 0058.';

CREATE TABLE public.portal_users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid,
    name text NOT NULL,
    email text,
    doc text,
    phone text,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    last_recovery_at timestamp with time zone,
    access_confirmed_at timestamp with time zone,
    first_login_at timestamp with time zone,
    CONSTRAINT portal_users_acesso_exige_email CHECK (((user_id IS NULL) OR (email IS NOT NULL)))
);

ALTER TABLE public.portal_users OWNER TO postgres;

COMMENT ON COLUMN public.portal_users.user_id IS 'Conta no Auth. NULO = cliente sem acesso ao portal (cadastro da imobiliária). Ver 0050.';

COMMENT ON COLUMN public.portal_users.last_recovery_at IS 'Último pedido de redefinição de senha atendido. Base do intervalo mínimo — ver /api/portal/recuperar-senha.';

COMMENT ON COLUMN public.portal_users.access_confirmed_at IS 'Quando esta imobiliaria passou a poder emitir token para esta conta: conta criada por este convite, ou primeiro login do cliente no portal dela. Nulo = conta preexistente de terceiro, nunca gera token. Ver server/repositories/portal-invite.repository.ts.';

COMMENT ON COLUMN public.portal_users.first_login_at IS 'Primeira entrada na Área do Cliente desta imobiliária. Nulo = nunca entrou (ou entrou antes da 0053).';

CREATE TABLE public.properties (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    code text NOT NULL,
    title text NOT NULL,
    type public.property_type NOT NULL,
    purpose public.property_purpose NOT NULL,
    price numeric(12,2) DEFAULT 0 NOT NULL,
    neighborhood text,
    city text,
    state text,
    bedrooms integer DEFAULT 0 NOT NULL,
    bathrooms integer DEFAULT 0 NOT NULL,
    parking integer DEFAULT 0 NOT NULL,
    area numeric(10,2) DEFAULT 0 NOT NULL,
    high_standard boolean DEFAULT false NOT NULL,
    description text,
    features text[] DEFAULT '{}'::text[] NOT NULL,
    status public.property_status DEFAULT 'active'::public.property_status NOT NULL,
    featured boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    location text,
    broker_id uuid,
    owner_name text,
    owner_phone text,
    suites integer DEFAULT 0 NOT NULL,
    updated_by uuid,
    address_zip text,
    address_street text,
    address_number text,
    accepts_mcmv boolean DEFAULT false NOT NULL,
    CONSTRAINT properties_address_zip_formato CHECK (((address_zip IS NULL) OR (address_zip ~ '^[0-9]{8}$'::text)))
);

ALTER TABLE public.properties OWNER TO postgres;

COMMENT ON COLUMN public.properties.address_zip IS 'CEP (8 dígitos). INTERNO: vai só para o feed dos portais, que mostram o bairro. Ver 0058.';

COMMENT ON COLUMN public.properties.address_street IS 'Logradouro. INTERNO, como location. Ver 0058.';

COMMENT ON COLUMN public.properties.address_number IS 'Número. INTERNO, como location. Ver 0058.';

CREATE TABLE public.property_images (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid NOT NULL,
    url text NOT NULL,
    alt text,
    "position" integer DEFAULT 0 NOT NULL,
    is_cover boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    url_sm text
);

ALTER TABLE public.property_images OWNER TO postgres;

CREATE TABLE public.tenant_domains (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    domain text NOT NULL,
    is_primary boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.tenant_domains OWNER TO postgres;

CREATE TABLE public.tenant_features (
    tenant_id uuid NOT NULL,
    feature text NOT NULL,
    enabled boolean DEFAULT false NOT NULL,
    grace_until date,
    enabled_at timestamp with time zone,
    notes text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tenant_features_feature_check CHECK ((feature = ANY (ARRAY['portal'::text, 'about'::text, 'ai'::text, 'crm'::text, 'cobranca'::text, 'gestao'::text, 'vistorias'::text, 'mcmv'::text, 'avaliacoes'::text, 'corretor_home'::text, 'guia_bairros'::text, 'header_flutuante'::text, 'hero_tela_cheia'::text, 'faixa_numeros'::text, 'destaques_editoriais'::text, 'busca_bairro'::text, 'tour_fotos'::text, 'atendimento_form'::text, 'rodape_completo'::text, 'limites'::text])))
);

ALTER TABLE public.tenant_features OWNER TO postgres;

COMMENT ON TABLE public.tenant_features IS 'Recurso pago por tenant. Escrita SÓ pela service role — a imobiliária não liga o próprio plano. Ver 0036.';

CREATE TABLE public.tenant_mail_sender (
    tenant_id uuid NOT NULL,
    from_address text NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.tenant_mail_sender OWNER TO postgres;

COMMENT ON TABLE public.tenant_mail_sender IS 'Endereço do From por imobiliária. Escrita SÓ pela service role — a imobiliária não escolhe de qual domínio o e-mail dela sai. Ver server/utils/mail-sender.ts.';

COMMENT ON COLUMN public.tenant_mail_sender.from_address IS 'Endereço completo, ex.: nao-responda@olmiimoveis.com.br. O domínio precisa estar verificado na conta do provedor, senão o envio falha com 502 e mail.falhou no log.';

CREATE TABLE public.tenant_members (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role public.member_role DEFAULT 'admin'::public.member_role NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_recovery_at timestamp with time zone
);

ALTER TABLE public.tenant_members OWNER TO postgres;

COMMENT ON COLUMN public.tenant_members.last_recovery_at IS 'Último e-mail de "esqueci minha senha" do painel enviado para este vínculo. Trava de reenvio (0056).';

CREATE TABLE public.tenant_payment_accounts (
    tenant_id uuid NOT NULL,
    provider text NOT NULL,
    environment text NOT NULL,
    api_key_ciphertext text,
    api_key_last4 text,
    account_name text,
    webhook_id uuid DEFAULT gen_random_uuid() NOT NULL,
    webhook_secret_hash text,
    external_webhook_id text,
    connected_at timestamp with time zone DEFAULT now() NOT NULL,
    connected_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tenant_payment_accounts_chave_coerente CHECK (((provider = 'simulado'::text) OR ((api_key_ciphertext IS NOT NULL) AND (webhook_secret_hash IS NOT NULL)))),
    CONSTRAINT tenant_payment_accounts_environment_check CHECK ((environment = ANY (ARRAY['sandbox'::text, 'producao'::text]))),
    CONSTRAINT tenant_payment_accounts_provider_check CHECK ((provider = ANY (ARRAY['asaas'::text, 'simulado'::text])))
);

ALTER TABLE public.tenant_payment_accounts OWNER TO postgres;

COMMENT ON TABLE public.tenant_payment_accounts IS 'Conta de cobrança da imobiliária (Asaas). Chave CIFRADA pela aplicação; só service_role. Ver 0051.';

CREATE TABLE public.tenant_planos (
    tenant_id uuid NOT NULL,
    plano text NOT NULL,
    pacotes_imoveis integer DEFAULT 0 NOT NULL,
    usuarios_extras integer DEFAULT 0 NOT NULL,
    imoveis_max integer,
    usuarios_max integer,
    contratos_max integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tenant_planos_contratos_max_check CHECK ((contratos_max >= 0)),
    CONSTRAINT tenant_planos_corretor_sem_adicional CHECK (((plano <> 'corretor'::text) OR ((pacotes_imoveis = 0) AND (usuarios_extras = 0)))),
    CONSTRAINT tenant_planos_imoveis_max_check CHECK ((imoveis_max >= 0)),
    CONSTRAINT tenant_planos_pacotes_imoveis_check CHECK ((pacotes_imoveis >= 0)),
    CONSTRAINT tenant_planos_plano_check CHECK ((plano = ANY (ARRAY['corretor'::text, 'essencial'::text, 'imobiliaria'::text, 'sob_medida'::text]))),
    CONSTRAINT tenant_planos_usuarios_extras_check CHECK ((usuarios_extras >= 0)),
    CONSTRAINT tenant_planos_usuarios_max_check CHECK ((usuarios_max >= 0))
);

ALTER TABLE public.tenant_planos OWNER TO postgres;

COMMENT ON TABLE public.tenant_planos IS 'Plano contratado por imobiliária. Só service role. Sem linha = sem limite. Ver 0084.';

CREATE TABLE public.tenant_reviews (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    author_name text NOT NULL,
    rating smallint NOT NULL,
    body text NOT NULL,
    reviewed_on date NOT NULL,
    source text DEFAULT 'manual'::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid,
    CONSTRAINT tenant_reviews_author_name_check CHECK (((length(btrim(author_name)) >= 1) AND (length(btrim(author_name)) <= 80))),
    CONSTRAINT tenant_reviews_body_check CHECK (((length(btrim(body)) >= 1) AND (length(btrim(body)) <= 2000))),
    CONSTRAINT tenant_reviews_rating_check CHECK (((rating >= 1) AND (rating <= 5))),
    CONSTRAINT tenant_reviews_source_check CHECK ((source = ANY (ARRAY['google'::text, 'manual'::text]))),
    CONSTRAINT tenant_reviews_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'hidden'::text])))
);

ALTER TABLE public.tenant_reviews OWNER TO postgres;

CREATE TABLE public.tenants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug text NOT NULL,
    name text NOT NULL,
    tagline text,
    hero_title text,
    hero_subtitle text,
    whatsapp text,
    phone text,
    email text,
    creci text,
    city text,
    state text,
    brand_primary text DEFAULT '#0f3d38'::text NOT NULL,
    brand_accent text DEFAULT '#c2410c'::text NOT NULL,
    logo_url text,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    instagram text,
    website text,
    alternate_names text[] DEFAULT '{}'::text[] NOT NULL,
    hero_image text,
    hero_image_position text DEFAULT 'right'::text NOT NULL,
    hero_cta_label text,
    hero_cta_href text,
    updated_by uuid,
    footer_text text,
    footer_links jsonb DEFAULT '[]'::jsonb NOT NULL,
    footer_pages jsonb DEFAULT '{}'::jsonb NOT NULL,
    favicon_url text,
    address_street text,
    address_number text,
    address_complement text,
    address_neighborhood text,
    address_zip text,
    latitude double precision,
    longitude double precision,
    about_content jsonb DEFAULT '{"blocks": []}'::jsonb NOT NULL,
    whatsapp_button_color text,
    portal_enabled boolean DEFAULT false NOT NULL,
    about_enabled boolean DEFAULT false NOT NULL,
    ai_tone text DEFAULT 'sobrio'::text NOT NULL,
    lead_distribution text DEFAULT 'manual'::text NOT NULL,
    site_theme text DEFAULT 'classico'::text NOT NULL,
    header_style text DEFAULT 'claro'::text NOT NULL,
    seo_pages jsonb DEFAULT '{}'::jsonb NOT NULL,
    opening_hours jsonb DEFAULT '[]'::jsonb NOT NULL,
    google_business_url text,
    site_layout text DEFAULT 'vitrine'::text NOT NULL,
    premium_site jsonb DEFAULT '{}'::jsonb NOT NULL,
    site_sections jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT tenants_ai_tone_check CHECK ((ai_tone = ANY (ARRAY['sobrio'::text, 'caloroso'::text, 'alto_padrao'::text]))),
    CONSTRAINT tenants_header_style_check CHECK ((header_style = ANY (ARRAY['claro'::text, 'marca'::text, 'escuro'::text]))),
    CONSTRAINT tenants_hero_image_position_check CHECK ((hero_image_position = ANY (ARRAY['left'::text, 'right'::text, 'background'::text]))),
    CONSTRAINT tenants_lead_distribution_check CHECK ((lead_distribution = ANY (ARRAY['manual'::text, 'roleta'::text]))),
    CONSTRAINT tenants_site_layout_check CHECK ((site_layout = ANY (ARRAY['vitrine'::text, 'editorial'::text, 'portal'::text]))),
    CONSTRAINT tenants_site_theme_check CHECK ((site_theme = ANY (ARRAY['classico'::text, 'moderno'::text, 'alto_padrao'::text, 'acolhedor'::text])))
);

ALTER TABLE public.tenants OWNER TO postgres;

COMMENT ON COLUMN public.tenants.portal_enabled IS 'Anuncia a Área do Cliente no site público (header e rodapé). NÃO é controle de acesso — ver 0035.';

COMMENT ON COLUMN public.tenants.about_enabled IS 'Publica /quem-somos no site. Vale junto com tenant_features.feature = about — ver 0039.';

COMMENT ON COLUMN public.tenants.ai_tone IS 'Tom da descrição gerada por IA. Rótulos em shared/models/ai-tone.ts — ver 0045.';

CREATE TABLE public.whatsapp_clicks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    property_id uuid,
    broker_id uuid,
    destination text NOT NULL,
    origin text NOT NULL,
    ip_hash text,
    lead_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    dismissed_at timestamp with time zone,
    dismissed_by uuid,
    CONSTRAINT whatsapp_clicks_destination_check CHECK ((destination = ANY (ARRAY['corretor'::text, 'imobiliaria'::text]))),
    CONSTRAINT whatsapp_clicks_origin_check CHECK ((origin = ANY (ARRAY['imovel'::text, 'card'::text, 'barra_fixa'::text, 'site'::text])))
);

ALTER TABLE public.whatsapp_clicks OWNER TO postgres;

COMMENT ON COLUMN public.whatsapp_clicks.dismissed_at IS 'Quando alguém da equipe dispensou o clique sem virar contato (0057). Nulo = pendente ou convertido.';

ALTER TABLE ONLY public.ai_generations
    ADD CONSTRAINT ai_generations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.brokers
    ADD CONSTRAINT brokers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.charge_items
    ADD CONSTRAINT charge_items_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.charge_settlements
    ADD CONSTRAINT charge_settlements_idempotency_tenant_key UNIQUE (tenant_id, idempotency_key);

ALTER TABLE ONLY public.charge_settlements
    ADD CONSTRAINT charge_settlements_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.contract_charges
    ADD CONSTRAINT contract_charges_id_tenant_id_key UNIQUE (id, tenant_id);

ALTER TABLE ONLY public.contract_charges
    ADD CONSTRAINT contract_charges_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.contract_internal
    ADD CONSTRAINT contract_internal_pkey PRIMARY KEY (contract_id);

ALTER TABLE ONLY public.contract_parties
    ADD CONSTRAINT contract_parties_contract_id_portal_user_id_role_key UNIQUE (contract_id, portal_user_id, role);

ALTER TABLE ONLY public.contract_parties
    ADD CONSTRAINT contract_parties_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.contracts
    ADD CONSTRAINT contracts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.contracts
    ADD CONSTRAINT contracts_tenant_id_code_key UNIQUE (tenant_id, code);

ALTER TABLE ONLY public.gestao_consultas
    ADD CONSTRAINT gestao_consultas_pkey PRIMARY KEY (tenant_id, id);

ALTER TABLE ONLY public.gestao_documentos
    ADD CONSTRAINT gestao_documentos_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.gestao_eventos
    ADD CONSTRAINT gestao_eventos_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.gestao_locacoes
    ADD CONSTRAINT gestao_locacoes_pkey PRIMARY KEY (tenant_id, id);

ALTER TABLE ONLY public.gestao_login_falhas
    ADD CONSTRAINT gestao_login_falhas_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.gestao_members
    ADD CONSTRAINT gestao_members_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.gestao_otp
    ADD CONSTRAINT gestao_otp_pkey PRIMARY KEY (tenant_id, user_id);

ALTER TABLE ONLY public.gestao_portal_vinculos
    ADD CONSTRAINT gestao_portal_vinculos_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.gestao_portal_vinculos
    ADD CONSTRAINT gestao_portal_vinculos_tenant_id_locacao_id_pessoa_ref_key UNIQUE (tenant_id, locacao_id, pessoa_ref);

ALTER TABLE ONLY public.gestao_rede_busca_conta
    ADD CONSTRAINT gestao_rede_busca_conta_pkey PRIMARY KEY (tenant_id);

ALTER TABLE ONLY public.gestao_sessions
    ADD CONSTRAINT gestao_sessions_pkey PRIMARY KEY (session_id, tenant_id);

ALTER TABLE ONLY public.gestao_settings
    ADD CONSTRAINT gestao_settings_pkey PRIMARY KEY (tenant_id);

ALTER TABLE ONLY public.gestao_vendas
    ADD CONSTRAINT gestao_vendas_pkey PRIMARY KEY (tenant_id, id);

ALTER TABLE ONLY public.gestao_vistoria_eventos
    ADD CONSTRAINT gestao_vistoria_eventos_pkey PRIMARY KEY (tenant_id, id);

ALTER TABLE ONLY public.gestao_vistoria_midias
    ADD CONSTRAINT gestao_vistoria_midias_pkey PRIMARY KEY (tenant_id, id);

ALTER TABLE ONLY public.gestao_vistoria_midias
    ADD CONSTRAINT gestao_vistoria_midias_tenant_id_storage_path_key UNIQUE (tenant_id, storage_path);

ALTER TABLE ONLY public.gestao_vistoria_ocorrencias
    ADD CONSTRAINT gestao_vistoria_ocorrencias_pkey PRIMARY KEY (tenant_id, id);

ALTER TABLE ONLY public.gestao_vistorias
    ADD CONSTRAINT gestao_vistorias_id_locacao_key UNIQUE (tenant_id, id, locacao_id);

ALTER TABLE ONLY public.gestao_vistorias
    ADD CONSTRAINT gestao_vistorias_pkey PRIMARY KEY (tenant_id, id);

ALTER TABLE ONLY public.lead_events
    ADD CONSTRAINT lead_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.lead_tasks
    ADD CONSTRAINT lead_tasks_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.leads
    ADD CONSTRAINT leads_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.neighborhood_aliases
    ADD CONSTRAINT neighborhood_aliases_pkey PRIMARY KEY (tenant_id, alias_slug);

ALTER TABLE ONLY public.neighborhoods
    ADD CONSTRAINT neighborhoods_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.neighborhoods
    ADD CONSTRAINT neighborhoods_tenant_id_slug_key UNIQUE (tenant_id, slug);

ALTER TABLE ONLY public.owner_payouts
    ADD CONSTRAINT owner_payouts_id_tenant_id_key UNIQUE (id, tenant_id);

ALTER TABLE ONLY public.owner_payouts
    ADD CONSTRAINT owner_payouts_idempotency_tenant_key UNIQUE (tenant_id, idempotency_key);

ALTER TABLE ONLY public.owner_payouts
    ADD CONSTRAINT owner_payouts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payment_customers
    ADD CONSTRAINT payment_customers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payment_customers
    ADD CONSTRAINT payment_customers_tenant_id_portal_user_id_provider_environ_key UNIQUE (tenant_id, portal_user_id, provider, environment);

ALTER TABLE ONLY public.payment_webhook_events
    ADD CONSTRAINT payment_webhook_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payment_webhook_events
    ADD CONSTRAINT payment_webhook_events_tenant_id_provider_event_id_key UNIQUE (tenant_id, provider, event_id);

ALTER TABLE ONLY public.payout_destinations
    ADD CONSTRAINT payout_destinations_id_tenant_id_key UNIQUE (id, tenant_id);

ALTER TABLE ONLY public.payout_destinations
    ADD CONSTRAINT payout_destinations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payout_items
    ADD CONSTRAINT payout_items_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.portal_document_access
    ADD CONSTRAINT portal_document_access_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.portal_documents
    ADD CONSTRAINT portal_documents_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.portal_feeds
    ADD CONSTRAINT portal_feeds_pkey PRIMARY KEY (tenant_id);

ALTER TABLE ONLY public.portal_feeds
    ADD CONSTRAINT portal_feeds_token_key UNIQUE (token);

ALTER TABLE ONLY public.portal_users
    ADD CONSTRAINT portal_users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.portal_users
    ADD CONSTRAINT portal_users_tenant_id_user_id_key UNIQUE (tenant_id, user_id);

ALTER TABLE ONLY public.properties
    ADD CONSTRAINT properties_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.properties
    ADD CONSTRAINT properties_tenant_id_code_key UNIQUE (tenant_id, code);

ALTER TABLE ONLY public.property_images
    ADD CONSTRAINT property_images_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.tenant_domains
    ADD CONSTRAINT tenant_domains_domain_key UNIQUE (domain);

ALTER TABLE ONLY public.tenant_domains
    ADD CONSTRAINT tenant_domains_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.tenant_features
    ADD CONSTRAINT tenant_features_pkey PRIMARY KEY (tenant_id, feature);

ALTER TABLE ONLY public.tenant_mail_sender
    ADD CONSTRAINT tenant_mail_sender_pkey PRIMARY KEY (tenant_id);

ALTER TABLE ONLY public.tenant_members
    ADD CONSTRAINT tenant_members_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.tenant_members
    ADD CONSTRAINT tenant_members_tenant_id_user_id_key UNIQUE (tenant_id, user_id);

ALTER TABLE ONLY public.tenant_payment_accounts
    ADD CONSTRAINT tenant_payment_accounts_pkey PRIMARY KEY (tenant_id);

ALTER TABLE ONLY public.tenant_payment_accounts
    ADD CONSTRAINT tenant_payment_accounts_webhook_id_key UNIQUE (webhook_id);

ALTER TABLE ONLY public.tenant_planos
    ADD CONSTRAINT tenant_planos_pkey PRIMARY KEY (tenant_id);

ALTER TABLE ONLY public.tenant_reviews
    ADD CONSTRAINT tenant_reviews_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.tenants
    ADD CONSTRAINT tenants_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.tenants
    ADD CONSTRAINT tenants_slug_key UNIQUE (slug);

ALTER TABLE ONLY public.whatsapp_clicks
    ADD CONSTRAINT whatsapp_clicks_pkey PRIMARY KEY (id);

CREATE INDEX ai_generations_tenant_created_idx ON public.ai_generations USING btree (tenant_id, created_at DESC);

CREATE UNIQUE INDEX brokers_id_tenant_idx ON public.brokers USING btree (id, tenant_id);

CREATE UNIQUE INDEX charge_items_estorno_unico_idx ON public.charge_items USING btree (tenant_id, reverses_item_id) WHERE (reverses_item_id IS NOT NULL);

CREATE UNIQUE INDEX charge_items_id_tenant_idx ON public.charge_items USING btree (id, tenant_id);

CREATE INDEX charge_items_tenant_idx ON public.charge_items USING btree (tenant_id, charge_id);

CREATE INDEX charge_settlements_data_idx ON public.charge_settlements USING btree (tenant_id, settled_on);

CREATE UNIQUE INDEX charge_settlements_estorno_unico_idx ON public.charge_settlements USING btree (tenant_id, reverses_settlement_id) WHERE (reverses_settlement_id IS NOT NULL);

CREATE UNIQUE INDEX charge_settlements_id_tenant_idx ON public.charge_settlements USING btree (id, tenant_id);

CREATE INDEX charge_settlements_tenant_idx ON public.charge_settlements USING btree (tenant_id, charge_id);

CREATE UNIQUE INDEX contract_charges_externo_idx ON public.contract_charges USING btree (tenant_id, provider, external_id) WHERE (external_id IS NOT NULL);

CREATE UNIQUE INDEX contract_charges_mensal_unica_idx ON public.contract_charges USING btree (contract_id, competence) WHERE ((kind = 'mensal'::text) AND (canceled_at IS NULL));

CREATE INDEX contract_charges_tenant_idx ON public.contract_charges USING btree (tenant_id, contract_id, competence);

CREATE UNIQUE INDEX contracts_id_tenant_idx ON public.contracts USING btree (id, tenant_id);

CREATE INDEX gestao_consultas_repeticao_idx ON public.gestao_consultas USING btree (tenant_id, produto, documento_hmac) WHERE (documento_hmac IS NOT NULL);

CREATE UNIQUE INDEX gestao_consultas_reserva_uidx ON public.gestao_consultas USING btree (tenant_id, produto, documento_hmac) WHERE (status = 'em-andamento'::text);

CREATE INDEX gestao_consultas_tenant_quando_idx ON public.gestao_consultas USING btree (tenant_id, quando DESC);

CREATE INDEX gestao_documentos_alvo_idx ON public.gestao_documentos USING btree (tenant_id, alvo_tipo, alvo_id);

CREATE INDEX gestao_documentos_lixeira_idx ON public.gestao_documentos USING btree (tenant_id, apagado_em) WHERE (apagado_em IS NOT NULL);

CREATE INDEX gestao_eventos_tenant_quando_idx ON public.gestao_eventos USING btree (tenant_id, quando DESC);

CREATE INDEX gestao_locacoes_encerrada_idx ON public.gestao_locacoes USING btree (tenant_id, encerrada_em) WHERE (encerrada_em IS NOT NULL);

CREATE INDEX gestao_locacoes_tenant_atualizado_idx ON public.gestao_locacoes USING btree (tenant_id, updated_at DESC);

CREATE INDEX gestao_locacoes_tenant_corretor_idx ON public.gestao_locacoes USING btree (tenant_id, corretor_id);

CREATE INDEX gestao_login_falhas_chave_idx ON public.gestao_login_falhas USING btree (tenant_id, chave, created_at);

CREATE UNIQUE INDEX gestao_members_id_tenant_idx ON public.gestao_members USING btree (id, tenant_id);

CREATE INDEX gestao_members_invite_idx ON public.gestao_members USING btree (tenant_id, invite_token_hash);

CREATE UNIQUE INDEX gestao_members_tenant_email_idx ON public.gestao_members USING btree (tenant_id, lower(email));

CREATE UNIQUE INDEX gestao_members_tenant_user_idx ON public.gestao_members USING btree (tenant_id, user_id);

CREATE INDEX gestao_portal_vinculos_usuario_idx ON public.gestao_portal_vinculos USING btree (tenant_id, portal_user_id);

CREATE INDEX gestao_sessions_tenant_user_idx ON public.gestao_sessions USING btree (tenant_id, user_id);

CREATE INDEX gestao_vendas_tenant_corretor_idx ON public.gestao_vendas USING btree (tenant_id, corretor_id);

CREATE INDEX gestao_vendas_tenant_updated_idx ON public.gestao_vendas USING btree (tenant_id, updated_at DESC);

CREATE UNIQUE INDEX gestao_vistoria_eventos_entrega_unica ON public.gestao_vistoria_eventos USING btree (tenant_id, vistoria_id, tipo, ((dados ->> 'mensagemId'::text))) WHERE (tipo = ANY (ARRAY['email_entregue'::text, 'email_devolvido'::text]));

CREATE INDEX gestao_vistoria_eventos_locacao_idx ON public.gestao_vistoria_eventos USING btree (tenant_id, locacao_id);

CREATE INDEX gestao_vistoria_eventos_vistoria_idx ON public.gestao_vistoria_eventos USING btree (tenant_id, vistoria_id, criado_em);

CREATE INDEX gestao_vistoria_midias_locacao_idx ON public.gestao_vistoria_midias USING btree (tenant_id, locacao_id);

CREATE INDEX gestao_vistoria_midias_vistoria_idx ON public.gestao_vistoria_midias USING btree (tenant_id, vistoria_id);

CREATE INDEX gestao_vistoria_ocorrencias_locacao_idx ON public.gestao_vistoria_ocorrencias USING btree (tenant_id, locacao_id);

CREATE INDEX gestao_vistoria_ocorrencias_nao_vistas_idx ON public.gestao_vistoria_ocorrencias USING btree (tenant_id, criado_em) WHERE (visto_em IS NULL);

CREATE INDEX gestao_vistorias_estado_idx ON public.gestao_vistorias USING btree (tenant_id, estado);

CREATE INDEX gestao_vistorias_locacao_idx ON public.gestao_vistorias USING btree (tenant_id, locacao_id);

CREATE INDEX gestao_vistorias_vistoriador_idx ON public.gestao_vistorias USING btree (tenant_id, vistoriador_member_id);

CREATE INDEX idx_brokers_tenant ON public.brokers USING btree (tenant_id, active);

CREATE INDEX idx_contract_parties_contract ON public.contract_parties USING btree (contract_id);

CREATE INDEX idx_contract_parties_user ON public.contract_parties USING btree (portal_user_id);

CREATE INDEX idx_contracts_property ON public.contracts USING btree (property_id);

CREATE INDEX idx_contracts_tenant_status ON public.contracts USING btree (tenant_id, status);

CREATE INDEX idx_leads_tenant ON public.leads USING btree (tenant_id, created_at DESC);

CREATE INDEX idx_leads_tenant_stage ON public.leads USING btree (tenant_id, stage);

CREATE INDEX idx_portal_doc_access_doc ON public.portal_document_access USING btree (document_id, created_at DESC);

CREATE INDEX idx_portal_doc_access_tenant ON public.portal_document_access USING btree (tenant_id, created_at DESC);

CREATE INDEX idx_portal_doc_access_user ON public.portal_document_access USING btree (portal_user_id);

CREATE INDEX idx_portal_documents_contract ON public.portal_documents USING btree (contract_id, category, competence DESC);

CREATE INDEX idx_portal_documents_storage_path ON public.portal_documents USING btree (storage_path);

CREATE INDEX idx_portal_documents_tenant ON public.portal_documents USING btree (tenant_id);

CREATE UNIQUE INDEX idx_portal_users_tenant_email ON public.portal_users USING btree (tenant_id, lower(email));

CREATE INDEX idx_portal_users_user ON public.portal_users USING btree (user_id);

CREATE INDEX idx_properties_tenant_purpose ON public.properties USING btree (tenant_id, purpose);

CREATE INDEX idx_properties_tenant_status ON public.properties USING btree (tenant_id, status);

CREATE INDEX idx_property_images_property ON public.property_images USING btree (property_id, "position");

CREATE INDEX idx_tenant_domains_domain ON public.tenant_domains USING btree (domain);

CREATE INDEX idx_tenant_members_tenant ON public.tenant_members USING btree (tenant_id);

CREATE INDEX idx_tenant_members_user ON public.tenant_members USING btree (user_id);

CREATE INDEX lead_events_lead_idx ON public.lead_events USING btree (tenant_id, lead_id, occurred_at DESC);

CREATE INDEX lead_tasks_agenda_idx ON public.lead_tasks USING btree (tenant_id, due_at) WHERE ((done_at IS NULL) AND (canceled_at IS NULL));

CREATE INDEX lead_tasks_lead_idx ON public.lead_tasks USING btree (tenant_id, lead_id);

CREATE UNIQUE INDEX leads_id_tenant_idx ON public.leads USING btree (id, tenant_id);

CREATE INDEX leads_tenant_ip_hash_created_at_idx ON public.leads USING btree (tenant_id, ip_hash, created_at DESC) WHERE (ip_hash IS NOT NULL);

CREATE INDEX neighborhood_aliases_neighborhood_idx ON public.neighborhood_aliases USING btree (neighborhood_id);

CREATE INDEX owner_payouts_destino_idx ON public.owner_payouts USING btree (tenant_id, destination_id);

CREATE INDEX owner_payouts_tenant_idx ON public.owner_payouts USING btree (tenant_id, contract_id, competence);

CREATE INDEX payment_webhook_events_externo_idx ON public.payment_webhook_events USING btree (tenant_id, external_id);

CREATE INDEX payout_destinations_tenant_idx ON public.payout_destinations USING btree (tenant_id, portal_user_id);

CREATE UNIQUE INDEX payout_items_estorno_unico_idx ON public.payout_items USING btree (tenant_id, reverses_item_id) WHERE (reverses_item_id IS NOT NULL);

CREATE UNIQUE INDEX payout_items_id_tenant_idx ON public.payout_items USING btree (id, tenant_id);

CREATE INDEX payout_items_source_charge_idx ON public.payout_items USING btree (tenant_id, source_charge_id);

CREATE INDEX payout_items_tenant_idx ON public.payout_items USING btree (tenant_id, payout_id);

CREATE UNIQUE INDEX portal_users_id_tenant_idx ON public.portal_users USING btree (id, tenant_id);

CREATE UNIQUE INDEX properties_id_tenant_idx ON public.properties USING btree (id, tenant_id);

CREATE INDEX tenant_reviews_tenant_status_idx ON public.tenant_reviews USING btree (tenant_id, status, reviewed_on DESC);

CREATE INDEX whatsapp_clicks_tenant_created_idx ON public.whatsapp_clicks USING btree (tenant_id, created_at DESC);

CREATE INDEX whatsapp_clicks_tenant_ip_idx ON public.whatsapp_clicks USING btree (tenant_id, ip_hash, created_at DESC) WHERE (ip_hash IS NOT NULL);

CREATE TRIGGER gestao_eventos_append_only BEFORE DELETE OR UPDATE ON public.gestao_eventos FOR EACH ROW EXECUTE FUNCTION public.gestao_eventos_append_only();

CREATE TRIGGER gestao_vistoria_eventos_append_only BEFORE DELETE OR UPDATE ON public.gestao_vistoria_eventos FOR EACH ROW EXECUTE FUNCTION public.gestao_vistoria_eventos_append_only();

CREATE TRIGGER gestao_vistoria_midias_trava_item BEFORE INSERT OR UPDATE ON public.gestao_vistoria_midias FOR EACH ROW EXECUTE FUNCTION public.gestao_vistoria_midias_trava_item();

CREATE TRIGGER gestao_vistorias_set_updated_at BEFORE UPDATE ON public.gestao_vistorias FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER gestao_vistorias_trava_laudo BEFORE UPDATE ON public.gestao_vistorias FOR EACH ROW EXECUTE FUNCTION public.gestao_vistorias_trava_laudo();

CREATE TRIGGER trg_brokers_updated BEFORE UPDATE ON public.brokers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_contract_internal_updated BEFORE UPDATE ON public.contract_internal FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_contracts_updated BEFORE UPDATE ON public.contracts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_lead_events_toca_lead AFTER INSERT ON public.lead_events FOR EACH ROW EXECUTE FUNCTION public.lead_events_toca_lead();

CREATE TRIGGER trg_lead_tasks_sincroniza_lead AFTER INSERT OR DELETE OR UPDATE ON public.lead_tasks FOR EACH ROW EXECUTE FUNCTION public.lead_tasks_sincroniza_lead();

CREATE TRIGGER trg_lead_tasks_updated BEFORE UPDATE ON public.lead_tasks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_leads_updated BEFORE UPDATE ON public.leads FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_limite_contrato BEFORE INSERT OR UPDATE OF status, property_id, tenant_id ON public.contracts FOR EACH ROW EXECUTE FUNCTION public.trava_limite_contrato();

CREATE TRIGGER trg_limite_imovel BEFORE INSERT OR UPDATE OF status, tenant_id ON public.properties FOR EACH ROW EXECUTE FUNCTION public.trava_limite_imovel();

CREATE TRIGGER trg_limite_locacao BEFORE INSERT OR UPDATE OF status, arquivado, imovel_id ON public.gestao_locacoes FOR EACH ROW EXECUTE FUNCTION public.trava_limite_locacao();

CREATE TRIGGER trg_limite_membro_admin BEFORE INSERT ON public.tenant_members FOR EACH ROW EXECUTE FUNCTION public.trava_limite_membro_admin();

CREATE TRIGGER trg_limite_membro_gestao BEFORE INSERT ON public.gestao_members FOR EACH ROW EXECUTE FUNCTION public.trava_limite_membro_gestao();

CREATE TRIGGER trg_portal_documents_caminho BEFORE INSERT OR UPDATE OF storage_path, tenant_id, contract_id ON public.portal_documents FOR EACH ROW EXECUTE FUNCTION public.portal_documents_valida_caminho();

CREATE TRIGGER trg_portal_users_updated BEFORE UPDATE ON public.portal_users FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_properties_updated BEFORE UPDATE ON public.properties FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_tenant_features_updated BEFORE UPDATE ON public.tenant_features FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_tenant_mail_sender_updated BEFORE UPDATE ON public.tenant_mail_sender FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_tenant_planos_updated BEFORE UPDATE ON public.tenant_planos FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_tenants_updated BEFORE UPDATE ON public.tenants FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE ONLY public.ai_generations
    ADD CONSTRAINT ai_generations_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.ai_generations
    ADD CONSTRAINT ai_generations_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.ai_generations
    ADD CONSTRAINT ai_generations_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.brokers
    ADD CONSTRAINT brokers_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.charge_items
    ADD CONSTRAINT charge_items_charge_id_tenant_id_fkey FOREIGN KEY (charge_id, tenant_id) REFERENCES public.contract_charges(id, tenant_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.charge_items
    ADD CONSTRAINT charge_items_reverses_item_tenant_fkey FOREIGN KEY (reverses_item_id, tenant_id) REFERENCES public.charge_items(id, tenant_id);

ALTER TABLE ONLY public.charge_items
    ADD CONSTRAINT charge_items_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.charge_settlements
    ADD CONSTRAINT charge_settlements_charge_id_tenant_id_fkey FOREIGN KEY (charge_id, tenant_id) REFERENCES public.contract_charges(id, tenant_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.charge_settlements
    ADD CONSTRAINT charge_settlements_reverses_settlement_tenant_fkey FOREIGN KEY (reverses_settlement_id, tenant_id) REFERENCES public.charge_settlements(id, tenant_id);

ALTER TABLE ONLY public.charge_settlements
    ADD CONSTRAINT charge_settlements_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.contract_charges
    ADD CONSTRAINT contract_charges_contract_id_tenant_id_fkey FOREIGN KEY (contract_id, tenant_id) REFERENCES public.contracts(id, tenant_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.contract_charges
    ADD CONSTRAINT contract_charges_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.contract_internal
    ADD CONSTRAINT contract_internal_contract_id_fkey FOREIGN KEY (contract_id) REFERENCES public.contracts(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.contract_parties
    ADD CONSTRAINT contract_parties_contract_id_fkey FOREIGN KEY (contract_id) REFERENCES public.contracts(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.contract_parties
    ADD CONSTRAINT contract_parties_portal_user_id_fkey FOREIGN KEY (portal_user_id) REFERENCES public.portal_users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.contracts
    ADD CONSTRAINT contracts_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.contracts
    ADD CONSTRAINT contracts_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_consultas
    ADD CONSTRAINT gestao_consultas_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_documentos
    ADD CONSTRAINT gestao_documentos_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_eventos
    ADD CONSTRAINT gestao_eventos_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_locacoes
    ADD CONSTRAINT gestao_locacoes_corretor_tenant_fk FOREIGN KEY (corretor_id, tenant_id) REFERENCES public.brokers(id, tenant_id) ON DELETE SET NULL (corretor_id);

ALTER TABLE ONLY public.gestao_locacoes
    ADD CONSTRAINT gestao_locacoes_imovel_tenant_fk FOREIGN KEY (imovel_id, tenant_id) REFERENCES public.properties(id, tenant_id) ON DELETE SET NULL (imovel_id);

ALTER TABLE ONLY public.gestao_locacoes
    ADD CONSTRAINT gestao_locacoes_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_login_falhas
    ADD CONSTRAINT gestao_login_falhas_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_members
    ADD CONSTRAINT gestao_members_broker_fk FOREIGN KEY (broker_id, tenant_id) REFERENCES public.brokers(id, tenant_id);

ALTER TABLE ONLY public.gestao_members
    ADD CONSTRAINT gestao_members_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_members
    ADD CONSTRAINT gestao_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_otp
    ADD CONSTRAINT gestao_otp_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_otp
    ADD CONSTRAINT gestao_otp_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_portal_vinculos
    ADD CONSTRAINT gestao_portal_vinculos_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_portal_vinculos
    ADD CONSTRAINT gestao_portal_vinculos_tenant_id_locacao_id_fkey FOREIGN KEY (tenant_id, locacao_id) REFERENCES public.gestao_locacoes(tenant_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_portal_vinculos
    ADD CONSTRAINT gestao_portal_vinculos_tenant_id_portal_user_id_fkey FOREIGN KEY (tenant_id, portal_user_id) REFERENCES public.portal_users(tenant_id, id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_rede_busca_conta
    ADD CONSTRAINT gestao_rede_busca_conta_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_sessions
    ADD CONSTRAINT gestao_sessions_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_sessions
    ADD CONSTRAINT gestao_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_settings
    ADD CONSTRAINT gestao_settings_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_vendas
    ADD CONSTRAINT gestao_vendas_corretor_id_tenant_id_fkey FOREIGN KEY (corretor_id, tenant_id) REFERENCES public.brokers(id, tenant_id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.gestao_vendas
    ADD CONSTRAINT gestao_vendas_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_vistoria_eventos
    ADD CONSTRAINT gestao_vistoria_eventos_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_vistoria_eventos
    ADD CONSTRAINT gestao_vistoria_eventos_tenant_id_locacao_id_fkey FOREIGN KEY (tenant_id, locacao_id) REFERENCES public.gestao_locacoes(tenant_id, id);

ALTER TABLE ONLY public.gestao_vistoria_eventos
    ADD CONSTRAINT gestao_vistoria_eventos_tenant_id_vistoria_id_locacao_id_fkey FOREIGN KEY (tenant_id, vistoria_id, locacao_id) REFERENCES public.gestao_vistorias(tenant_id, id, locacao_id);

ALTER TABLE ONLY public.gestao_vistoria_midias
    ADD CONSTRAINT gestao_vistoria_midias_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_vistoria_midias
    ADD CONSTRAINT gestao_vistoria_midias_tenant_id_locacao_id_fkey FOREIGN KEY (tenant_id, locacao_id) REFERENCES public.gestao_locacoes(tenant_id, id);

ALTER TABLE ONLY public.gestao_vistoria_midias
    ADD CONSTRAINT gestao_vistoria_midias_tenant_id_vistoria_id_locacao_id_fkey FOREIGN KEY (tenant_id, vistoria_id, locacao_id) REFERENCES public.gestao_vistorias(tenant_id, id, locacao_id);

ALTER TABLE ONLY public.gestao_vistoria_ocorrencias
    ADD CONSTRAINT gestao_vistoria_ocorrencias_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_vistoria_ocorrencias
    ADD CONSTRAINT gestao_vistoria_ocorrencias_tenant_id_locacao_id_fkey FOREIGN KEY (tenant_id, locacao_id) REFERENCES public.gestao_locacoes(tenant_id, id);

ALTER TABLE ONLY public.gestao_vistorias
    ADD CONSTRAINT gestao_vistorias_tenant_id_entrada_id_locacao_id_fkey FOREIGN KEY (tenant_id, entrada_id, locacao_id) REFERENCES public.gestao_vistorias(tenant_id, id, locacao_id);

ALTER TABLE ONLY public.gestao_vistorias
    ADD CONSTRAINT gestao_vistorias_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.gestao_vistorias
    ADD CONSTRAINT gestao_vistorias_tenant_id_locacao_id_fkey FOREIGN KEY (tenant_id, locacao_id) REFERENCES public.gestao_locacoes(tenant_id, id);

ALTER TABLE ONLY public.gestao_vistorias
    ADD CONSTRAINT gestao_vistorias_tenant_id_origem_id_locacao_id_fkey FOREIGN KEY (tenant_id, origem_id, locacao_id) REFERENCES public.gestao_vistorias(tenant_id, id, locacao_id);

ALTER TABLE ONLY public.gestao_vistorias
    ADD CONSTRAINT gestao_vistorias_vistoriador_member_id_tenant_id_fkey FOREIGN KEY (vistoriador_member_id, tenant_id) REFERENCES public.gestao_members(id, tenant_id) ON DELETE SET NULL (vistoriador_member_id);

ALTER TABLE ONLY public.lead_events
    ADD CONSTRAINT lead_events_lead_id_tenant_id_fkey FOREIGN KEY (lead_id, tenant_id) REFERENCES public.leads(id, tenant_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.lead_events
    ADD CONSTRAINT lead_events_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.lead_tasks
    ADD CONSTRAINT lead_tasks_broker_id_tenant_id_fkey FOREIGN KEY (broker_id, tenant_id) REFERENCES public.brokers(id, tenant_id) ON DELETE SET NULL (broker_id);

ALTER TABLE ONLY public.lead_tasks
    ADD CONSTRAINT lead_tasks_lead_id_tenant_id_fkey FOREIGN KEY (lead_id, tenant_id) REFERENCES public.leads(id, tenant_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.lead_tasks
    ADD CONSTRAINT lead_tasks_property_id_tenant_id_fkey FOREIGN KEY (property_id, tenant_id) REFERENCES public.properties(id, tenant_id) ON DELETE SET NULL (property_id);

ALTER TABLE ONLY public.lead_tasks
    ADD CONSTRAINT lead_tasks_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.leads
    ADD CONSTRAINT leads_broker_id_fkey FOREIGN KEY (broker_id) REFERENCES public.brokers(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.leads
    ADD CONSTRAINT leads_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.leads
    ADD CONSTRAINT leads_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.leads
    ADD CONSTRAINT leads_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.neighborhood_aliases
    ADD CONSTRAINT neighborhood_aliases_neighborhood_id_fkey FOREIGN KEY (neighborhood_id) REFERENCES public.neighborhoods(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.neighborhood_aliases
    ADD CONSTRAINT neighborhood_aliases_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.neighborhoods
    ADD CONSTRAINT neighborhoods_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.owner_payouts
    ADD CONSTRAINT owner_payouts_contract_id_tenant_id_fkey FOREIGN KEY (contract_id, tenant_id) REFERENCES public.contracts(id, tenant_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.owner_payouts
    ADD CONSTRAINT owner_payouts_destination_id_tenant_id_fkey FOREIGN KEY (destination_id, tenant_id) REFERENCES public.payout_destinations(id, tenant_id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.owner_payouts
    ADD CONSTRAINT owner_payouts_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.payment_customers
    ADD CONSTRAINT payment_customers_portal_user_id_tenant_id_fkey FOREIGN KEY (portal_user_id, tenant_id) REFERENCES public.portal_users(id, tenant_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.payment_customers
    ADD CONSTRAINT payment_customers_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.payment_webhook_events
    ADD CONSTRAINT payment_webhook_events_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.payout_destinations
    ADD CONSTRAINT payout_destinations_portal_user_id_tenant_id_fkey FOREIGN KEY (portal_user_id, tenant_id) REFERENCES public.portal_users(id, tenant_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.payout_destinations
    ADD CONSTRAINT payout_destinations_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.payout_items
    ADD CONSTRAINT payout_items_payout_id_tenant_id_fkey FOREIGN KEY (payout_id, tenant_id) REFERENCES public.owner_payouts(id, tenant_id) ON DELETE CASCADE;

ALTER TABLE ONLY public.payout_items
    ADD CONSTRAINT payout_items_reverses_item_tenant_fkey FOREIGN KEY (reverses_item_id, tenant_id) REFERENCES public.payout_items(id, tenant_id);

ALTER TABLE ONLY public.payout_items
    ADD CONSTRAINT payout_items_source_charge_tenant_fkey FOREIGN KEY (source_charge_id, tenant_id) REFERENCES public.contract_charges(id, tenant_id) ON DELETE SET NULL (source_charge_id);

ALTER TABLE ONLY public.payout_items
    ADD CONSTRAINT payout_items_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.portal_document_access
    ADD CONSTRAINT portal_document_access_document_id_fkey FOREIGN KEY (document_id) REFERENCES public.portal_documents(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.portal_document_access
    ADD CONSTRAINT portal_document_access_portal_user_id_fkey FOREIGN KEY (portal_user_id) REFERENCES public.portal_users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.portal_document_access
    ADD CONSTRAINT portal_document_access_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.portal_documents
    ADD CONSTRAINT portal_documents_contract_id_fkey FOREIGN KEY (contract_id) REFERENCES public.contracts(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.portal_documents
    ADD CONSTRAINT portal_documents_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.portal_documents
    ADD CONSTRAINT portal_documents_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.portal_feeds
    ADD CONSTRAINT portal_feeds_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.portal_users
    ADD CONSTRAINT portal_users_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.portal_users
    ADD CONSTRAINT portal_users_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.properties
    ADD CONSTRAINT properties_broker_id_fkey FOREIGN KEY (broker_id) REFERENCES public.brokers(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.properties
    ADD CONSTRAINT properties_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.properties
    ADD CONSTRAINT properties_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.property_images
    ADD CONSTRAINT property_images_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tenant_domains
    ADD CONSTRAINT tenant_domains_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tenant_features
    ADD CONSTRAINT tenant_features_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tenant_mail_sender
    ADD CONSTRAINT tenant_mail_sender_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tenant_members
    ADD CONSTRAINT tenant_members_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tenant_members
    ADD CONSTRAINT tenant_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tenant_payment_accounts
    ADD CONSTRAINT tenant_payment_accounts_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tenant_planos
    ADD CONSTRAINT tenant_planos_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tenant_reviews
    ADD CONSTRAINT tenant_reviews_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.tenant_reviews
    ADD CONSTRAINT tenant_reviews_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.tenants
    ADD CONSTRAINT tenants_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.whatsapp_clicks
    ADD CONSTRAINT whatsapp_clicks_broker_id_fkey FOREIGN KEY (broker_id) REFERENCES public.brokers(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.whatsapp_clicks
    ADD CONSTRAINT whatsapp_clicks_dismissed_by_fkey FOREIGN KEY (dismissed_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.whatsapp_clicks
    ADD CONSTRAINT whatsapp_clicks_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES public.leads(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.whatsapp_clicks
    ADD CONSTRAINT whatsapp_clicks_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.whatsapp_clicks
    ADD CONSTRAINT whatsapp_clicks_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;

ALTER TABLE public.ai_generations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.brokers ENABLE ROW LEVEL SECURITY;

CREATE POLICY brokers_member_all ON public.brokers TO authenticated USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

ALTER TABLE public.charge_items ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.charge_settlements ENABLE ROW LEVEL SECURITY;

CREATE POLICY cobranca_clientes_provedor_membro ON public.payment_customers FOR SELECT TO authenticated USING (public.is_tenant_member(tenant_id));

CREATE POLICY cobranca_webhooks_membro ON public.payment_webhook_events FOR SELECT TO authenticated USING (public.is_tenant_member(tenant_id));

ALTER TABLE public.contract_charges ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.contract_internal ENABLE ROW LEVEL SECURITY;

CREATE POLICY contract_internal_member_all ON public.contract_internal TO authenticated USING ((contract_id IN ( SELECT c.id
   FROM public.contracts c
  WHERE public.is_tenant_member(c.tenant_id)))) WITH CHECK ((contract_id IN ( SELECT c.id
   FROM public.contracts c
  WHERE public.is_tenant_member(c.tenant_id))));

ALTER TABLE public.contract_parties ENABLE ROW LEVEL SECURITY;

CREATE POLICY contract_parties_member_write ON public.contract_parties TO authenticated USING ((contract_id IN ( SELECT c.id
   FROM public.contracts c
  WHERE public.is_tenant_member(c.tenant_id)))) WITH CHECK ((contract_id IN ( SELECT c.id
   FROM public.contracts c
  WHERE public.is_tenant_member(c.tenant_id))));

CREATE POLICY contract_parties_read ON public.contract_parties FOR SELECT TO authenticated USING (((contract_id IN ( SELECT c.id
   FROM public.contracts c
  WHERE public.is_tenant_member(c.tenant_id))) OR (portal_user_id IN ( SELECT pu.id
   FROM public.portal_users pu
  WHERE ((pu.user_id = ( SELECT auth.uid() AS uid)) AND pu.active AND public.is_portal_user(pu.tenant_id))))));

ALTER TABLE public.contracts ENABLE ROW LEVEL SECURITY;

CREATE POLICY contracts_member_write ON public.contracts TO authenticated USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY contracts_read ON public.contracts FOR SELECT TO authenticated USING ((public.is_tenant_member(tenant_id) OR (EXISTS ( SELECT 1
   FROM public.portal_my_parties() p(contract_id, tenant_id, party_role)
  WHERE ((p.contract_id = contracts.id) AND (p.tenant_id = contracts.tenant_id))))));

CREATE POLICY financeiro_cobrancas_membro ON public.contract_charges TO authenticated USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY financeiro_destinos_membro ON public.payout_destinations TO authenticated USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY financeiro_itens_cobranca_membro ON public.charge_items TO authenticated USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY financeiro_itens_repasse_membro ON public.payout_items TO authenticated USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY financeiro_liquidacoes_membro ON public.charge_settlements TO authenticated USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY financeiro_repasses_membro ON public.owner_payouts TO authenticated USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

ALTER TABLE public.gestao_consultas ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_documentos ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_eventos ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_locacoes ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_login_falhas ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_members ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_otp ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_portal_vinculos ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_rede_busca_conta ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_sessions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_vendas ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_vistoria_eventos ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_vistoria_midias ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_vistoria_ocorrencias ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.gestao_vistorias ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.lead_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_events_membro_insere ON public.lead_events FOR INSERT TO authenticated WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY lead_events_membro_le ON public.lead_events FOR SELECT TO authenticated USING (public.is_tenant_member(tenant_id));

ALTER TABLE public.lead_tasks ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_tasks_membro ON public.lead_tasks TO authenticated USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;

CREATE POLICY leads_member_delete ON public.leads FOR DELETE USING (public.is_tenant_member(tenant_id));

CREATE POLICY leads_member_insert ON public.leads FOR INSERT WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY leads_member_read ON public.leads FOR SELECT USING (public.is_tenant_member(tenant_id));

CREATE POLICY leads_member_update ON public.leads FOR UPDATE USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

ALTER TABLE public.neighborhood_aliases ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.neighborhoods ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.owner_payouts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.payment_customers ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.payout_destinations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.payout_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY portal_doc_access_member_read ON public.portal_document_access FOR SELECT TO authenticated USING (public.is_tenant_member(tenant_id));

ALTER TABLE public.portal_document_access ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.portal_documents ENABLE ROW LEVEL SECURITY;

CREATE POLICY portal_documents_member_write ON public.portal_documents TO authenticated USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY portal_documents_read ON public.portal_documents FOR SELECT TO authenticated USING ((public.is_tenant_member(tenant_id) OR ((published_at IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM public.portal_my_parties() p(contract_id, tenant_id, party_role)
  WHERE ((p.contract_id = portal_documents.contract_id) AND (p.tenant_id = portal_documents.tenant_id) AND (p.party_role = ANY (portal_documents.audience))))))));

ALTER TABLE public.portal_feeds ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.portal_users ENABLE ROW LEVEL SECURITY;

CREATE POLICY portal_users_member_write ON public.portal_users TO authenticated USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY portal_users_read ON public.portal_users FOR SELECT TO authenticated USING ((public.is_tenant_member(tenant_id) OR (user_id = ( SELECT auth.uid() AS uid))));

ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;

CREATE POLICY properties_member_delete ON public.properties FOR DELETE USING (public.is_tenant_member(tenant_id));

CREATE POLICY properties_member_insert ON public.properties FOR INSERT WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY properties_member_update ON public.properties FOR UPDATE USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY properties_public_read ON public.properties FOR SELECT USING (((status = 'active'::public.property_status) OR public.is_tenant_member(tenant_id)));

ALTER TABLE public.property_images ENABLE ROW LEVEL SECURITY;

CREATE POLICY property_images_member_write ON public.property_images USING ((EXISTS ( SELECT 1
   FROM public.properties p
  WHERE ((p.id = property_images.property_id) AND public.is_tenant_member(p.tenant_id))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.properties p
  WHERE ((p.id = property_images.property_id) AND public.is_tenant_member(p.tenant_id)))));

CREATE POLICY property_images_public_read ON public.property_images FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.properties p
  WHERE ((p.id = property_images.property_id) AND ((p.status = 'active'::public.property_status) OR public.is_tenant_member(p.tenant_id))))));

ALTER TABLE public.tenant_domains ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_domains_member_read ON public.tenant_domains FOR SELECT USING (public.is_tenant_member(tenant_id));

CREATE POLICY tenant_domains_member_write ON public.tenant_domains USING (public.is_tenant_member(tenant_id)) WITH CHECK (public.is_tenant_member(tenant_id));

CREATE POLICY tenant_domains_public_read ON public.tenant_domains FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.tenants t
  WHERE ((t.id = tenant_domains.tenant_id) AND (t.active = true)))));

ALTER TABLE public.tenant_features ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_features_member_read ON public.tenant_features FOR SELECT TO authenticated USING (public.is_tenant_member(tenant_id));

ALTER TABLE public.tenant_mail_sender ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_mail_sender_member_read ON public.tenant_mail_sender FOR SELECT TO authenticated USING (public.is_tenant_member(tenant_id));

ALTER TABLE public.tenant_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_members_self_read ON public.tenant_members FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR public.is_tenant_member(tenant_id)));

ALTER TABLE public.tenant_payment_accounts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.tenant_planos ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.tenant_reviews ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenants_member_update ON public.tenants FOR UPDATE USING (public.is_tenant_member(id)) WITH CHECK (public.is_tenant_member(id));

CREATE POLICY tenants_public_read ON public.tenants FOR SELECT USING (((active = true) OR public.is_tenant_member(id)));

ALTER TABLE public.whatsapp_clicks ENABLE ROW LEVEL SECURITY;

CREATE POLICY whatsapp_clicks_member_read ON public.whatsapp_clicks FOR SELECT USING (public.is_tenant_member(tenant_id));

CREATE POLICY whatsapp_clicks_member_update ON public.whatsapp_clicks FOR UPDATE USING (public.is_tenant_member(tenant_id)) WITH CHECK ((public.is_tenant_member(tenant_id) AND ((lead_id IS NULL) OR (EXISTS ( SELECT 1
   FROM public.leads l
  WHERE ((l.id = whatsapp_clicks.lead_id) AND (l.tenant_id = whatsapp_clicks.tenant_id)))))));

REVOKE USAGE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;

REVOKE ALL ON FUNCTION public.chave_de_pessoa(p_user_id uuid, p_email text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.chave_de_pessoa(p_user_id uuid, p_email text) TO service_role;

REVOKE ALL ON FUNCTION public.contrato_soma(p_tenant_id uuid, p_status text, p_imovel_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.contrato_soma(p_tenant_id uuid, p_status text, p_imovel_id uuid) TO service_role;

REVOKE ALL ON FUNCTION public.entrar_na_trava(p_tenant_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.entrar_na_trava(p_tenant_id uuid) TO service_role;

REVOKE ALL ON FUNCTION public.gestao_eventos_append_only() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gestao_eventos_append_only() TO service_role;

REVOKE ALL ON FUNCTION public.gestao_vistoria_eventos_append_only() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gestao_vistoria_eventos_append_only() TO service_role;

REVOKE ALL ON FUNCTION public.gestao_vistoria_midias_trava_item() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gestao_vistoria_midias_trava_item() TO service_role;

REVOKE ALL ON FUNCTION public.gestao_vistoria_transicao(p_tenant_id uuid, p_id uuid, p_versao integer, p_estado_exigido text, p_campos jsonb, p_evento jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.gestao_vistoria_transicao(p_tenant_id uuid, p_id uuid, p_versao integer, p_estado_exigido text, p_campos jsonb, p_evento jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.gestao_vistorias_trava_laudo() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gestao_vistorias_trava_laudo() TO service_role;

GRANT ALL ON FUNCTION public.is_member_of_slug(folder text) TO anon;
GRANT ALL ON FUNCTION public.is_member_of_slug(folder text) TO authenticated;
GRANT ALL ON FUNCTION public.is_member_of_slug(folder text) TO service_role;

GRANT ALL ON FUNCTION public.is_portal_user(t_id uuid) TO anon;
GRANT ALL ON FUNCTION public.is_portal_user(t_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.is_portal_user(t_id uuid) TO service_role;

GRANT ALL ON FUNCTION public.is_tenant_member(t_id uuid) TO anon;
GRANT ALL ON FUNCTION public.is_tenant_member(t_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.is_tenant_member(t_id uuid) TO service_role;

GRANT ALL ON FUNCTION public.lead_events_toca_lead() TO anon;
GRANT ALL ON FUNCTION public.lead_events_toca_lead() TO authenticated;
GRANT ALL ON FUNCTION public.lead_events_toca_lead() TO service_role;

GRANT ALL ON FUNCTION public.lead_tasks_sincroniza_lead() TO anon;
GRANT ALL ON FUNCTION public.lead_tasks_sincroniza_lead() TO authenticated;
GRANT ALL ON FUNCTION public.lead_tasks_sincroniza_lead() TO service_role;

REVOKE ALL ON FUNCTION public.limites_do_plano(p_plano text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.limites_do_plano(p_plano text) TO service_role;

REVOKE ALL ON FUNCTION public.locacao_soma(p_tenant_id uuid, p_id text, p_status text, p_arquivado boolean, p_imovel_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.locacao_soma(p_tenant_id uuid, p_id text, p_status text, p_arquivado boolean, p_imovel_id uuid) TO service_role;

REVOKE ALL ON FUNCTION public.orphan_property_images(grace_hours integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.orphan_property_images(grace_hours integer) TO service_role;

REVOKE ALL ON FUNCTION public.orphan_sweep_token_valid(candidate text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.orphan_sweep_token_valid(candidate text) TO service_role;

REVOKE ALL ON FUNCTION public.pessoas_do_tenant(p_tenant_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pessoas_do_tenant(p_tenant_id uuid) TO service_role;

GRANT ALL ON FUNCTION public.portal_can_read_doc_path(p_path text) TO anon;
GRANT ALL ON FUNCTION public.portal_can_read_doc_path(p_path text) TO authenticated;
GRANT ALL ON FUNCTION public.portal_can_read_doc_path(p_path text) TO service_role;

GRANT ALL ON FUNCTION public.portal_documents_valida_caminho() TO anon;
GRANT ALL ON FUNCTION public.portal_documents_valida_caminho() TO authenticated;
GRANT ALL ON FUNCTION public.portal_documents_valida_caminho() TO service_role;

GRANT ALL ON FUNCTION public.portal_my_parties() TO anon;
GRANT ALL ON FUNCTION public.portal_my_parties() TO authenticated;
GRANT ALL ON FUNCTION public.portal_my_parties() TO service_role;

REVOKE ALL ON FUNCTION public.proximo_corretor_da_roleta(p_tenant_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.proximo_corretor_da_roleta(p_tenant_id uuid) TO service_role;

REVOKE ALL ON FUNCTION public.recusar_se_cheio(p_tenant_id uuid, p_recurso text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.recusar_se_cheio(p_tenant_id uuid, p_recurso text) TO service_role;

REVOKE ALL ON FUNCTION public.reservar_geracao_ia(p_tenant_id uuid, p_created_by uuid, p_property_id uuid, p_kind text, p_model text, p_cota_mes integer, p_cota_minuto integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.reservar_geracao_ia(p_tenant_id uuid, p_created_by uuid, p_property_id uuid, p_kind text, p_model text, p_cota_mes integer, p_cota_minuto integer) TO service_role;

GRANT ALL ON FUNCTION public.set_updated_at() TO anon;
GRANT ALL ON FUNCTION public.set_updated_at() TO authenticated;
GRANT ALL ON FUNCTION public.set_updated_at() TO service_role;

REVOKE ALL ON FUNCTION public.trava_limite_contrato() FROM PUBLIC;
GRANT ALL ON FUNCTION public.trava_limite_contrato() TO service_role;

REVOKE ALL ON FUNCTION public.trava_limite_imovel() FROM PUBLIC;
GRANT ALL ON FUNCTION public.trava_limite_imovel() TO service_role;

REVOKE ALL ON FUNCTION public.trava_limite_locacao() FROM PUBLIC;
GRANT ALL ON FUNCTION public.trava_limite_locacao() TO service_role;

REVOKE ALL ON FUNCTION public.trava_limite_membro_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.trava_limite_membro_admin() TO service_role;

REVOKE ALL ON FUNCTION public.trava_limite_membro_gestao() FROM PUBLIC;
GRANT ALL ON FUNCTION public.trava_limite_membro_gestao() TO service_role;

REVOKE ALL ON FUNCTION public.uso_do_plano(p_tenant_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.uso_do_plano(p_tenant_id uuid) TO service_role;

GRANT ALL ON TABLE public.ai_generations TO service_role;

GRANT ALL ON TABLE public.brokers TO authenticated;
GRANT ALL ON TABLE public.brokers TO service_role;

GRANT SELECT(id) ON TABLE public.brokers TO authenticated;

GRANT SELECT(name) ON TABLE public.brokers TO authenticated;

GRANT SELECT(creci) ON TABLE public.brokers TO authenticated;

GRANT SELECT(photo_url) ON TABLE public.brokers TO authenticated;

GRANT SELECT(bio) ON TABLE public.brokers TO authenticated;

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.charge_items TO authenticated;
GRANT ALL ON TABLE public.charge_items TO service_role;

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.charge_settlements TO authenticated;
GRANT ALL ON TABLE public.charge_settlements TO service_role;

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.contract_charges TO authenticated;
GRANT ALL ON TABLE public.contract_charges TO service_role;

GRANT ALL ON TABLE public.contract_internal TO authenticated;
GRANT ALL ON TABLE public.contract_internal TO service_role;

GRANT ALL ON TABLE public.contract_parties TO authenticated;
GRANT ALL ON TABLE public.contract_parties TO service_role;

GRANT ALL ON TABLE public.contracts TO authenticated;
GRANT ALL ON TABLE public.contracts TO service_role;

GRANT ALL ON TABLE public.gestao_consultas TO service_role;

GRANT ALL ON TABLE public.gestao_documentos TO service_role;

GRANT ALL ON TABLE public.gestao_eventos TO service_role;

GRANT ALL ON SEQUENCE public.gestao_eventos_id_seq TO anon;
GRANT ALL ON SEQUENCE public.gestao_eventos_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.gestao_eventos_id_seq TO service_role;

GRANT ALL ON TABLE public.gestao_locacoes TO service_role;

GRANT ALL ON TABLE public.gestao_login_falhas TO service_role;

GRANT ALL ON SEQUENCE public.gestao_login_falhas_id_seq TO anon;
GRANT ALL ON SEQUENCE public.gestao_login_falhas_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.gestao_login_falhas_id_seq TO service_role;

GRANT ALL ON TABLE public.gestao_members TO service_role;

GRANT ALL ON TABLE public.gestao_otp TO service_role;

GRANT ALL ON TABLE public.gestao_portal_vinculos TO service_role;

GRANT ALL ON TABLE public.gestao_rede_busca_conta TO service_role;

GRANT ALL ON TABLE public.gestao_sessions TO service_role;

GRANT ALL ON TABLE public.gestao_settings TO service_role;

GRANT ALL ON TABLE public.gestao_vendas TO service_role;

GRANT ALL ON TABLE public.gestao_vistoria_eventos TO service_role;

GRANT ALL ON TABLE public.gestao_vistoria_midias TO service_role;

GRANT ALL ON TABLE public.gestao_vistoria_ocorrencias TO service_role;

GRANT ALL ON TABLE public.gestao_vistorias TO service_role;

GRANT SELECT,INSERT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.lead_events TO authenticated;
GRANT ALL ON TABLE public.lead_events TO service_role;

GRANT ALL ON TABLE public.lead_tasks TO authenticated;
GRANT ALL ON TABLE public.lead_tasks TO service_role;

GRANT ALL ON TABLE public.leads TO authenticated;
GRANT ALL ON TABLE public.leads TO service_role;

GRANT ALL ON TABLE public.neighborhood_aliases TO service_role;

GRANT ALL ON TABLE public.neighborhoods TO service_role;

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.owner_payouts TO authenticated;
GRANT ALL ON TABLE public.owner_payouts TO service_role;

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.payment_customers TO authenticated;
GRANT ALL ON TABLE public.payment_customers TO service_role;

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.payment_webhook_events TO authenticated;
GRANT ALL ON TABLE public.payment_webhook_events TO service_role;

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.payout_destinations TO authenticated;
GRANT ALL ON TABLE public.payout_destinations TO service_role;

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.payout_items TO authenticated;
GRANT ALL ON TABLE public.payout_items TO service_role;

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.portal_document_access TO authenticated;
GRANT ALL ON TABLE public.portal_document_access TO service_role;

GRANT ALL ON TABLE public.portal_documents TO authenticated;
GRANT ALL ON TABLE public.portal_documents TO service_role;

GRANT ALL ON TABLE public.portal_feeds TO service_role;

GRANT ALL ON TABLE public.portal_users TO authenticated;
GRANT ALL ON TABLE public.portal_users TO service_role;

GRANT REFERENCES,TRIGGER,MAINTAIN ON TABLE public.properties TO anon;
GRANT INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.properties TO authenticated;
GRANT ALL ON TABLE public.properties TO service_role;

GRANT SELECT(id) ON TABLE public.properties TO anon;
GRANT SELECT(id) ON TABLE public.properties TO authenticated;

GRANT SELECT(tenant_id) ON TABLE public.properties TO anon;
GRANT SELECT(tenant_id) ON TABLE public.properties TO authenticated;

GRANT SELECT(code) ON TABLE public.properties TO anon;
GRANT SELECT(code) ON TABLE public.properties TO authenticated;

GRANT SELECT(title) ON TABLE public.properties TO anon;
GRANT SELECT(title) ON TABLE public.properties TO authenticated;

GRANT SELECT(type) ON TABLE public.properties TO anon;
GRANT SELECT(type) ON TABLE public.properties TO authenticated;

GRANT SELECT(purpose) ON TABLE public.properties TO anon;
GRANT SELECT(purpose) ON TABLE public.properties TO authenticated;

GRANT SELECT(price) ON TABLE public.properties TO anon;
GRANT SELECT(price) ON TABLE public.properties TO authenticated;

GRANT SELECT(neighborhood) ON TABLE public.properties TO anon;
GRANT SELECT(neighborhood) ON TABLE public.properties TO authenticated;

GRANT SELECT(city) ON TABLE public.properties TO anon;
GRANT SELECT(city) ON TABLE public.properties TO authenticated;

GRANT SELECT(state) ON TABLE public.properties TO anon;
GRANT SELECT(state) ON TABLE public.properties TO authenticated;

GRANT SELECT(bedrooms) ON TABLE public.properties TO anon;
GRANT SELECT(bedrooms) ON TABLE public.properties TO authenticated;

GRANT SELECT(bathrooms) ON TABLE public.properties TO anon;
GRANT SELECT(bathrooms) ON TABLE public.properties TO authenticated;

GRANT SELECT(parking) ON TABLE public.properties TO anon;
GRANT SELECT(parking) ON TABLE public.properties TO authenticated;

GRANT SELECT(area) ON TABLE public.properties TO anon;
GRANT SELECT(area) ON TABLE public.properties TO authenticated;

GRANT SELECT(high_standard) ON TABLE public.properties TO anon;
GRANT SELECT(high_standard) ON TABLE public.properties TO authenticated;

GRANT SELECT(description) ON TABLE public.properties TO anon;
GRANT SELECT(description) ON TABLE public.properties TO authenticated;

GRANT SELECT(features) ON TABLE public.properties TO anon;
GRANT SELECT(features) ON TABLE public.properties TO authenticated;

GRANT SELECT(status) ON TABLE public.properties TO anon;
GRANT SELECT(status) ON TABLE public.properties TO authenticated;

GRANT SELECT(featured) ON TABLE public.properties TO anon;
GRANT SELECT(featured) ON TABLE public.properties TO authenticated;

GRANT SELECT(created_at) ON TABLE public.properties TO anon;
GRANT SELECT(created_at) ON TABLE public.properties TO authenticated;

GRANT SELECT(updated_at) ON TABLE public.properties TO anon;
GRANT SELECT(updated_at) ON TABLE public.properties TO authenticated;

GRANT SELECT(suites) ON TABLE public.properties TO anon;
GRANT SELECT(suites) ON TABLE public.properties TO authenticated;

GRANT SELECT(accepts_mcmv) ON TABLE public.properties TO anon;

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.property_images TO anon;
GRANT ALL ON TABLE public.property_images TO authenticated;
GRANT ALL ON TABLE public.property_images TO service_role;

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.tenant_domains TO anon;
GRANT ALL ON TABLE public.tenant_domains TO authenticated;
GRANT ALL ON TABLE public.tenant_domains TO service_role;

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.tenant_features TO authenticated;
GRANT ALL ON TABLE public.tenant_features TO service_role;

GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON TABLE public.tenant_mail_sender TO authenticated;
GRANT ALL ON TABLE public.tenant_mail_sender TO service_role;

GRANT REFERENCES,TRIGGER,MAINTAIN ON TABLE public.tenant_members TO anon;
GRANT ALL ON TABLE public.tenant_members TO authenticated;
GRANT ALL ON TABLE public.tenant_members TO service_role;

GRANT ALL ON TABLE public.tenant_payment_accounts TO service_role;

GRANT ALL ON TABLE public.tenant_planos TO service_role;

GRANT ALL ON TABLE public.tenant_reviews TO service_role;

GRANT REFERENCES,TRIGGER,MAINTAIN ON TABLE public.tenants TO anon;
GRANT ALL ON TABLE public.tenants TO authenticated;
GRANT ALL ON TABLE public.tenants TO service_role;

GRANT SELECT(id) ON TABLE public.tenants TO anon;

GRANT SELECT(slug) ON TABLE public.tenants TO anon;

GRANT SELECT(name) ON TABLE public.tenants TO anon;

GRANT SELECT(tagline) ON TABLE public.tenants TO anon;

GRANT SELECT(hero_title) ON TABLE public.tenants TO anon;

GRANT SELECT(hero_subtitle) ON TABLE public.tenants TO anon;

GRANT SELECT(whatsapp) ON TABLE public.tenants TO anon;

GRANT SELECT(phone) ON TABLE public.tenants TO anon;

GRANT SELECT(email) ON TABLE public.tenants TO anon;

GRANT SELECT(creci) ON TABLE public.tenants TO anon;

GRANT SELECT(city) ON TABLE public.tenants TO anon;

GRANT SELECT(state) ON TABLE public.tenants TO anon;

GRANT SELECT(brand_primary) ON TABLE public.tenants TO anon;

GRANT SELECT(brand_accent) ON TABLE public.tenants TO anon;

GRANT SELECT(logo_url) ON TABLE public.tenants TO anon;

GRANT SELECT(active) ON TABLE public.tenants TO anon;

GRANT SELECT(instagram) ON TABLE public.tenants TO anon;

GRANT SELECT(website) ON TABLE public.tenants TO anon;

GRANT SELECT(alternate_names) ON TABLE public.tenants TO anon;

GRANT SELECT(hero_image) ON TABLE public.tenants TO anon;

GRANT SELECT(hero_image_position) ON TABLE public.tenants TO anon;

GRANT SELECT(hero_cta_label) ON TABLE public.tenants TO anon;

GRANT SELECT(hero_cta_href) ON TABLE public.tenants TO anon;

GRANT SELECT(footer_text) ON TABLE public.tenants TO authenticated;
GRANT SELECT(footer_text) ON TABLE public.tenants TO anon;

GRANT SELECT(footer_links) ON TABLE public.tenants TO authenticated;
GRANT SELECT(footer_links) ON TABLE public.tenants TO anon;

GRANT SELECT(footer_pages) ON TABLE public.tenants TO authenticated;
GRANT SELECT(footer_pages) ON TABLE public.tenants TO anon;

GRANT SELECT(favicon_url) ON TABLE public.tenants TO anon;

GRANT SELECT(address_street) ON TABLE public.tenants TO authenticated;
GRANT SELECT(address_street) ON TABLE public.tenants TO anon;

GRANT SELECT(address_number) ON TABLE public.tenants TO authenticated;
GRANT SELECT(address_number) ON TABLE public.tenants TO anon;

GRANT SELECT(address_complement) ON TABLE public.tenants TO authenticated;
GRANT SELECT(address_complement) ON TABLE public.tenants TO anon;

GRANT SELECT(address_neighborhood) ON TABLE public.tenants TO authenticated;
GRANT SELECT(address_neighborhood) ON TABLE public.tenants TO anon;

GRANT SELECT(address_zip) ON TABLE public.tenants TO authenticated;
GRANT SELECT(address_zip) ON TABLE public.tenants TO anon;

GRANT SELECT(latitude) ON TABLE public.tenants TO authenticated;
GRANT SELECT(latitude) ON TABLE public.tenants TO anon;

GRANT SELECT(longitude) ON TABLE public.tenants TO authenticated;
GRANT SELECT(longitude) ON TABLE public.tenants TO anon;

GRANT SELECT(about_content) ON TABLE public.tenants TO authenticated;
GRANT SELECT(about_content) ON TABLE public.tenants TO anon;

GRANT SELECT(whatsapp_button_color) ON TABLE public.tenants TO anon;

GRANT SELECT(portal_enabled) ON TABLE public.tenants TO anon;

GRANT SELECT(about_enabled) ON TABLE public.tenants TO anon;

GRANT SELECT(site_theme) ON TABLE public.tenants TO anon;

GRANT SELECT(header_style) ON TABLE public.tenants TO anon;

GRANT SELECT(seo_pages) ON TABLE public.tenants TO anon;

GRANT SELECT(opening_hours) ON TABLE public.tenants TO anon;

GRANT SELECT(google_business_url) ON TABLE public.tenants TO anon;

GRANT SELECT(site_layout) ON TABLE public.tenants TO anon;

GRANT SELECT(premium_site) ON TABLE public.tenants TO anon;

GRANT SELECT(site_sections) ON TABLE public.tenants TO anon;

GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.whatsapp_clicks TO authenticated;
GRANT ALL ON TABLE public.whatsapp_clicks TO service_role;

GRANT UPDATE(lead_id) ON TABLE public.whatsapp_clicks TO authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('gestao-docs', 'gestao-docs', 'f', 15728640, '{application/pdf,image/jpeg,image/png,image/webp}') on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('gestao-vistorias', 'gestao-vistorias', 'f', 52428800, '{image/jpeg,image/webp,video/mp4,video/quicktime}') on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('portal-docs', 'portal-docs', 'f', 20971520, '{application/pdf,image/jpeg,image/png,image/webp}') on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('property-images', 'property-images', 't', 5242880, '{image/jpeg,image/png,image/webp,image/avif}') on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('tenant-hero', 'tenant-hero', 't', 5242880, '{image/jpeg,image/png,image/webp,image/avif}') on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('tenant-logos', 'tenant-logos', 't', 2097152, '{image/jpeg,image/png,image/webp,image/avif,image/svg+xml,image/x-icon,image/vnd.microsoft.icon}') on conflict (id) do nothing;
drop policy if exists "auth delete property-images" on storage.objects; create policy "auth delete property-images" on storage.objects as PERMISSIVE for DELETE to authenticated using (((bucket_id = 'property-images'::text) AND public.is_member_of_slug((storage.foldername(name))[1])));
drop policy if exists "auth delete tenant-hero" on storage.objects; create policy "auth delete tenant-hero" on storage.objects as PERMISSIVE for DELETE to authenticated using (((bucket_id = 'tenant-hero'::text) AND public.is_member_of_slug((storage.foldername(name))[1])));
drop policy if exists "auth delete tenant-logos" on storage.objects; create policy "auth delete tenant-logos" on storage.objects as PERMISSIVE for DELETE to authenticated using (((bucket_id = 'tenant-logos'::text) AND public.is_member_of_slug((storage.foldername(name))[1])));
drop policy if exists "auth update property-images" on storage.objects; create policy "auth update property-images" on storage.objects as PERMISSIVE for UPDATE to authenticated using (((bucket_id = 'property-images'::text) AND public.is_member_of_slug((storage.foldername(name))[1])));
drop policy if exists "auth update tenant-hero" on storage.objects; create policy "auth update tenant-hero" on storage.objects as PERMISSIVE for UPDATE to authenticated using (((bucket_id = 'tenant-hero'::text) AND public.is_member_of_slug((storage.foldername(name))[1])));
drop policy if exists "auth update tenant-logos" on storage.objects; create policy "auth update tenant-logos" on storage.objects as PERMISSIVE for UPDATE to authenticated using (((bucket_id = 'tenant-logos'::text) AND public.is_member_of_slug((storage.foldername(name))[1])));
drop policy if exists "auth upload property-images" on storage.objects; create policy "auth upload property-images" on storage.objects as PERMISSIVE for INSERT to authenticated with check (((bucket_id = 'property-images'::text) AND public.is_member_of_slug((storage.foldername(name))[1])));
drop policy if exists "auth upload tenant-hero" on storage.objects; create policy "auth upload tenant-hero" on storage.objects as PERMISSIVE for INSERT to authenticated with check (((bucket_id = 'tenant-hero'::text) AND public.is_member_of_slug((storage.foldername(name))[1])));
drop policy if exists "auth upload tenant-logos" on storage.objects; create policy "auth upload tenant-logos" on storage.objects as PERMISSIVE for INSERT to authenticated with check (((bucket_id = 'tenant-logos'::text) AND public.is_member_of_slug((storage.foldername(name))[1])));
drop policy if exists "member delete portal-docs" on storage.objects; create policy "member delete portal-docs" on storage.objects as PERMISSIVE for DELETE to authenticated using (((bucket_id = 'portal-docs'::text) AND public.is_member_of_slug((storage.foldername(name))[1])));
drop policy if exists "member read portal-docs" on storage.objects; create policy "member read portal-docs" on storage.objects as PERMISSIVE for SELECT to authenticated using (((bucket_id = 'portal-docs'::text) AND public.is_member_of_slug((storage.foldername(name))[1])));
drop policy if exists "member update portal-docs" on storage.objects; create policy "member update portal-docs" on storage.objects as PERMISSIVE for UPDATE to authenticated using (((bucket_id = 'portal-docs'::text) AND public.is_member_of_slug((storage.foldername(name))[1])));
drop policy if exists "member upload portal-docs" on storage.objects; create policy "member upload portal-docs" on storage.objects as PERMISSIVE for INSERT to authenticated with check (((bucket_id = 'portal-docs'::text) AND public.is_member_of_slug((storage.foldername(name))[1])));
drop policy if exists "portal client reads own documents" on storage.objects; create policy "portal client reads own documents" on storage.objects as PERMISSIVE for SELECT to authenticated using (((bucket_id = 'portal-docs'::text) AND storage.allow_any_operation(ARRAY['object.get_authenticated'::text, 'object.get_authenticated_info'::text, 'object.sign'::text]) AND public.portal_can_read_doc_path(name)));
alter publication supabase_realtime add table public.leads;
