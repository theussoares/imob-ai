-- Desfaz 0068_gestao_vistoria_eventos_expurgo: volta o trigger append-only à
-- forma da 0067, que só deixa apagar evento de tenant já apagado.
--
-- ⚠️ Depois deste rollback o expurgo da Área do Cliente falha em toda locação
-- vencida que tenha vistoria: o cron loga `portal.retencao_locacao_falhou` e a
-- locação fica na fila, com as fotos e o laudo além do prazo que a política de
-- privacidade promete. Só desfaça junto com a retirada das vistorias do expurgo
-- (server/utils/portal-retencao.ts), ou com a política dizendo outra coisa.
create or replace function public.gestao_vistoria_eventos_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.tenants t where t.id = old.tenant_id) then
    return old;
  end if;
  raise exception 'gestao_vistoria_eventos é append-only (%).', tg_op using errcode = 'P0001';
end;
$$;

revoke execute on function public.gestao_vistoria_eventos_append_only() from public, anon, authenticated;
