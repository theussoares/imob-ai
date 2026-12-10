-- O laudo publicado e o histórico dele passam a ser garantidos pelo banco, e
-- não só pela aplicação. Duas lacunas do parecer jurídico das vistorias
-- (docs/juridico/2026-12-09-vistorias-clausulas.md, L5 e L7):
--
-- 1. Trava do texto do laudo (L5). A 0067 travou as FOTOS do item fora do
--    campo (`gestao_vistoria_midias_trava_item`), mas o TEXTO ficou protegido
--    só por `podeGravarLaudo`. O sintoma: toda transição regravava as colunas
--    `laudo` e `adendos` inteiras (`gravarVistoria`), passando pelo schema do
--    mapper. Uma normalização do Zod, ou um serviço novo que montasse
--    `{ ...atual, ...corpo }`, mudaria o laudo que o inquilino aceitou sem
--    rastro, e a cláusula do contrato diz que ele não muda. Agora:
--      - `laudo` só muda com a vistoria em `rascunho` ou `devolvida`;
--      - `adendos` só cresce: os que já existem ficam byte a byte iguais;
--      - `publicada_em`, uma vez gravada, não muda.
--
-- 2. Estado e evento na mesma transação (L7). O evento era gravado DEPOIS do
--    estado, pelo PostgREST, e a falha ia só ao log. Um aceite sem o evento
--    `aceita` deixava o laudo impresso sem a data do aceite, e ninguém via.
--    `gestao_vistoria_transicao` faz o UPDATE (com a versão, como a
--    concorrência otimista que já existia) e o INSERT do evento numa função:
--    ou os dois ficam, ou nenhum.
--
--    O evento sai com `laudoSha256` (e `adendosSha256`, se houver adendo),
--    calculados AQUI sobre a linha recém-gravada. Calcular no servidor
--    Node foi descartado: ele leria o laudo pelo mapper, e o hash seria do
--    texto normalizado, não do que está no banco. `jsonb::text` é a forma
--    canônica do Postgres (chaves ordenadas, espaçamento fixo): quem refizer a
--    conta com `encode(sha256(convert_to(laudo::text, 'UTF8')), 'hex')` chega
--    ao mesmo número.
--
-- Só a service_role executa a função: pelo /rest/v1/rpc um usuário logado
-- poderia publicar a vistoria de outra imobiliária.
--
-- Os testes do repository usam banco em memória e não veem trigger: a recusa
-- só apareceria em produção. `test/server/gestao-vistorias-prova-migration.test.ts`
-- lê este arquivo.

-- ---------------------------------------------------------------------------
-- 1. Trava do laudo
-- ---------------------------------------------------------------------------
create or replace function public.gestao_vistorias_trava_laudo()
returns trigger
language plpgsql
set search_path = ''
as $$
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

drop trigger if exists gestao_vistorias_trava_laudo on public.gestao_vistorias;
create trigger gestao_vistorias_trava_laudo
  before update on public.gestao_vistorias
  for each row execute function public.gestao_vistorias_trava_laudo();

revoke execute on function public.gestao_vistorias_trava_laudo() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Transição com evento
--
-- `p_campos` traz só as colunas do ciclo (estado, vistoriador, datas e prazo)
-- e, no adendo, `adendos`. Chave ausente = coluna intocada. `laudo` não está na
-- lista de propósito: ele só é escrito pelo vistoriador no campo, por
-- `gravarLaudoDaVistoria`, que não gera evento.
--
-- `p_estado_exigido` é a trava do decurso: o cron só grava se a vistoria
-- ainda estiver `publicada` (o inquilino pode ter respondido no meio).
--
-- Devolve false quando nenhuma linha casou (versão ou estado mudaram): o
-- serviço responde 409, como antes.
-- ---------------------------------------------------------------------------
create or replace function public.gestao_vistoria_transicao(
  p_tenant_id uuid,
  p_id uuid,
  p_versao integer,
  p_estado_exigido text,
  p_campos jsonb,
  p_evento jsonb
)
returns boolean
language plpgsql
set search_path = ''
as $$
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

revoke execute on function public.gestao_vistoria_transicao(uuid, uuid, integer, text, jsonb, jsonb) from public, anon, authenticated;

-- Um aviso de entrega ou devolução por mensagem (webhook do provedor, server/utils/vistoria-entrega.ts). O
-- servidor já confere antes de gravar, mas o provedor reenvia o mesmo aviso sem esperar a resposta do primeiro:
-- duas requisições ao mesmo tempo passariam as duas pela conferência e o histórico, que é append-only e não
-- se corrige depois, ficaria com o evento em dobro. O índice decide a corrida; o servidor trata a violação
-- (23505) como aviso repetido. Parcial: os outros tipos de evento não têm `mensagemId` e não entram.
create unique index if not exists gestao_vistoria_eventos_entrega_unica
  on public.gestao_vistoria_eventos (tenant_id, vistoria_id, tipo, (dados ->> 'mensagemId'))
  where tipo in ('email_entregue', 'email_devolvido');
grant execute on function public.gestao_vistoria_transicao(uuid, uuid, integer, text, jsonb, jsonb) to service_role;
