-- Suspensão do prazo de guarda por locação (lacuna L11 do documento jurídico
-- das vistorias, docs/juridico/2026-12-09-vistorias-clausulas.md).
--
-- Sintoma: a 0068 abre o histórico das vistorias ao DELETE do expurgo assim
-- que a locação passa de 5 anos encerrada. Uma locação em disputa judicial
-- (cobrança de reparos, devolução de caução) perderia, no dia do aniversário,
-- o laudo, as fotos, a contestação e a trilha de eventos — justamente a prova
-- do processo. Não havia como dizer ao sistema "esta não".
--
-- `guarda_suspensa_em` é o espelho de `dados.guardaSuspensa.desde`, gravado
-- pelo mapper (`toLocacaoRow`), como `encerrada_em` espelha `dados.encerradaEm`
-- (0065). Coluna, e não só jsonb, por dois motivos:
--   - o trigger dos eventos lê a coluna: não precisa interpretar o jsonb dentro
--     do banco, e a coluna aparece no editor de tabela de quem investigar;
--   - o cron filtra por ela (`locacoesParaExpurgo`) sem abrir `dados`.
--
-- Alternativa descartada: tabela própria de "retenção legal" com histórico de
-- suspensões. Daria trilha à parte, mas o histórico da locação (`dados.hist`)
-- já registra quem suspendeu, quando e por quê, e uma segunda fonte de verdade
-- para a mesma trava convidaria as duas a divergirem. O custo aceito: quem
-- grava a locação inteira (todo `gravarLocacao`) regrava a coluna a partir do
-- modelo; um bug que perdesse `guardaSuspensa` no caminho soltaria a trava. O
-- schema do mapper e `test/server/portal-retencao.test.ts` cobrem a ida e a
-- volta.
--
-- A data é `date` (dia no fuso do painel), como `encerrada_em`.
alter table public.gestao_locacoes
  add column if not exists guarda_suspensa_em date;

-- Backfill: nenhuma linha tem `guardaSuspensa` hoje (a ação nasce junto com
-- esta migration), mas a migration pode rodar depois do deploy, quando alguma
-- já tiver sido suspensa pela tela. `where ... is null` deixa rodar de novo.
update public.gestao_locacoes
   set guarda_suspensa_em = (dados->'guardaSuspensa'->>'desde')::date
 where guarda_suspensa_em is null
   and dados->'guardaSuspensa'->>'desde' ~ '^\d{4}-\d{2}-\d{2}$';

-- A mesma função da 0068, com uma condição a mais: guarda suspensa recusa o
-- DELETE mesmo vencido o prazo. Prazo (5 anos) e fuso (America/Campo_Grande)
-- continuam os de `PORTAL_RETENCAO_ANOS` e `FUSO_GESTAO`; o teste confere esta
-- migration como confere a 0068.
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
       and l.guarda_suspensa_em is null
  ) then
    return old;
  end if;
  raise exception 'gestao_vistoria_eventos é append-only (%).', tg_op using errcode = 'P0001';
end;
$$;

revoke execute on function public.gestao_vistoria_eventos_append_only() from public, anon, authenticated;
