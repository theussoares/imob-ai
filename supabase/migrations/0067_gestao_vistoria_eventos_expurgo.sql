-- Abre o histórico das vistorias (`gestao_vistoria_eventos`) ao expurgo da
-- Área do Cliente, e só a ele.
--
-- Sintoma que esta migration evita: a política de privacidade promete apagar
-- a vistoria, as fotos, a contestação e o histórico `PORTAL_RETENCAO_ANOS`
-- (5) anos depois do encerramento da locação. O cron (server/utils/
-- portal-retencao.ts) apaga as quatro tabelas, mas o trigger append-only da
-- 0066 recusa todo DELETE em eventos que não venha do cascade de `tenants`.
-- Sem esta exceção o expurgo falharia na primeira locação com vistoria, em
-- produção, todo dia — os testes usam fakeSupabase e não veem trigger.
--
-- A exceção é derivada do próprio banco: o DELETE passa quando a locação do
-- evento tem `encerrada_em` (coluna da 0065) anterior a hoje menos 5 anos, no
-- fuso do painel (`FUSO_GESTAO`, America/Campo_Grande), o mesmo de
-- `corteRetencaoPortal`. É a mesma conta, com a mesma comparação estrita, que
-- escolhe a locação para o expurgo (`locacoesParaExpurgo`: `encerrada_em <
-- corte`). Com outro fuso, banco e cron discordariam do dia durante as horas de
-- diferença; o teste confere os dois números contra as constantes.
--
-- Alternativa descartada: liberar o DELETE quando `dados->>'expurgoDocumentos'`
-- ou outra marca em jsonb estiver presente. Qualquer gravação pela service_role
-- poria a marca, e o histórico — a prova numa disputa de caução — sairia de uma
-- locação em curso. Aqui, para apagar a prova antes do prazo, alguém teria de
-- reescrever a data de encerramento, que o painel mostra e o portal usa para
-- cortar o acesso: um erro que aparece, não um que passa calado.
--
-- O custo: o número 5 e o fuso moram aqui e em `PORTAL_RETENCAO_ANOS` /
-- `FUSO_GESTAO`.
-- `test/server/portal-retencao.test.ts` lê este arquivo e cai se divergirem —
-- prazo maior aqui travaria o expurgo, menor deixaria apagar a prova antes do
-- que a política promete.
--
-- UPDATE continua recusado sempre: o expurgo apaga, não reescreve.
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

drop trigger if exists gestao_vistoria_eventos_append_only on public.gestao_vistoria_eventos;
create trigger gestao_vistoria_eventos_append_only
  before update or delete on public.gestao_vistoria_eventos
  for each row execute function public.gestao_vistoria_eventos_append_only();

revoke execute on function public.gestao_vistoria_eventos_append_only() from public, anon, authenticated;
