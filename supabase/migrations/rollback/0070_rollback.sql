-- Desfaz 0070_gestao_locacoes_guarda: volta o trigger dos eventos ao da 0068 e
-- tira a coluna.
--
-- ⚠️ Locação com a guarda suspensa volta a ser expurgável pelo banco. O cron
-- do código novo continua pulando-a (lê `dados.guardaSuspensa`), mas o código
-- novo também grava `guarda_suspensa_em`: sem a coluna, TODA gravação de
-- locação falha. Só desfaça junto com a volta do código.
create or replace function public.gestao_vistoria_eventos_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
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
  ) then
    return old;
  end if;
  raise exception 'gestao_vistoria_eventos é append-only (%).', tg_op using errcode = 'P0001';
end;
$$;

alter table public.gestao_locacoes drop column if exists guarda_suspensa_em;
