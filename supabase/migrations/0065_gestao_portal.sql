-- Liga o portal do cliente (Área do Cliente) às locações do painel /gestao.
--
-- Sintoma que isto resolve: hoje o portal só enxerga o que o `contract` antigo
-- (0050) guarda, e a locação aberta no gestão não aparece para inquilino,
-- proprietário nem fiador. A equipe teria de copiar dados à mão entre os dois
-- lados, e a cópia diverge no primeiro aditivo.
--
-- Por que tabela e não um jsonb em `gestao_locacoes.dados`: o portal pergunta
-- «quais locações são minhas?» a partir do USUÁRIO logado. Num jsonb essa busca
-- varre todas as locações do tenant e abre o documento de cada uma; numa tabela
-- é um índice em `(tenant_id, portal_user_id)`. Também deixa o `on delete
-- cascade` apagar o acesso quando a locação ou a conta do portal some, sem
-- ninguém lembrar de limpar.
--
-- Por que a chave única é `(tenant_id, locacao_id, pessoa_ref)` e não o e-mail:
--   - uma pessoa da locação (locatário, locador, fiador:0..2) tem UM acesso;
--   - quem corrige o e-mail no cadastro não move o acesso para outra conta, o
--     que entregaria o contrato a um endereço digitado errado ou trocado de dono.
-- `pessoa_ref` é a posição na locação, não um dado da pessoa, justamente para
-- sobreviver à edição do cadastro. O servidor, nunca o navegador, define o par.
--
-- Tenant amarrado no banco: o vínculo só aceita usuário do portal DO MESMO tenant
-- (FK composta `(tenant_id, portal_user_id)` -> `portal_users (tenant_id, id)`, com o
-- unique `(id, tenant_id)` de `portal_users` que a 0041 já criou, `portal_users_id_tenant_idx`:
-- o Postgres casa o unique pelo conjunto de colunas, não pela ordem, então esta migration
-- não cria índice novo e a escrita em `portal_users` não mantém dois únicos iguais). Tenant é a
-- invariante nº 1 do projeto e a service_role ignora RLS: se o servidor errar o
-- tenant, o banco barra em vez de entregar a locação a uma conta de outra imobiliária.
-- Também o `papel` dirige o recorte do portal, então o check amarra papel a
-- pessoa_ref: um bug que gravasse o par errado mostraria ao cliente o recorte de
-- outro papel.
--
-- `encerrada_em` vira coluna (e não fica só em `dados`) porque o cron de
-- retenção filtra por ela: o índice parcial só carrega as locações encerradas,
-- que são poucas perto do total. Daqui em diante quem a preenche é o mapper, ao
-- gravar a locação; as que já existem são preenchidas pelo backfill logo abaixo
-- do `add column`.
--
-- `visivel_cliente` nasce `false`: documento interno (RG de terceiro, laudo)
-- não aparece no portal por esquecimento; a equipe marca o que libera.
--
-- Sem policy, de propósito: o acesso é só pela service_role, com `tenant_id` no
-- where. O revoke é o que fecha de verdade, porque o Supabase dá GRANT default a
-- anon e authenticated e a anon key vai no HTML de toda página.
--
-- Idempotente. NÃO aplicar sem conferir o banco: develop e produção o dividem.

create table if not exists public.gestao_portal_vinculos (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  locacao_id     text not null,
  papel          text not null check (papel in ('inquilino', 'proprietario', 'fiador')),
  pessoa_ref     text not null check (pessoa_ref ~ '^(locatario|locador|fiador:[0-2])$'),
  portal_user_id uuid not null,
  criado_por     text not null,
  created_at     timestamptz not null default now(),
  foreign key (tenant_id, portal_user_id) references public.portal_users (tenant_id, id) on delete cascade,
  check (
    (papel = 'inquilino' and pessoa_ref = 'locatario')
    or (papel = 'proprietario' and pessoa_ref = 'locador')
    or (papel = 'fiador' and pessoa_ref like 'fiador:%')
  ),
  foreign key (tenant_id, locacao_id) references public.gestao_locacoes (tenant_id, id) on delete cascade,
  unique (tenant_id, locacao_id, pessoa_ref)
);

create index if not exists gestao_portal_vinculos_usuario_idx
  on public.gestao_portal_vinculos (tenant_id, portal_user_id);

alter table public.gestao_portal_vinculos enable row level security;
revoke all on public.gestao_portal_vinculos from anon, authenticated;

alter table public.gestao_documentos
  add column if not exists visivel_cliente boolean not null default false;

alter table public.gestao_locacoes
  add column if not exists encerrada_em date;

-- Backfill de `encerrada_em` a partir de `dados->>'encerradaEm'`. Sem ele, a
-- locação encerrada antes desta coluna existir fica com `encerrada_em` null até
-- alguém regravá-la, e o cron de retenção, que filtra pela coluna, nunca revoga
-- o acesso do cliente nem expurga os dados dela — a política prometeria um prazo
-- que nada cumpre, sem nenhum aviso.
--
-- Linha a linha, e não um `update ... ::date` único: `dados` é jsonb e uma linha
-- antiga pode não ter passado pelo schema do mapper. Um valor fora do formato
-- (não casa com o regex) ou impossível (`2021-02-31`, que casa) abortaria a
-- migration inteira; aqui ele fica null e a locação simplesmente fica fora do
-- cron, como já estava. `where encerrada_em is null`: rodar de novo não mexe no
-- que o mapper já gravou. Não toca em `versao`: é espelho de um campo que já
-- estava em `dados`, e mudar a versão faria o painel aberto ver um conflito
-- que não existe.
do $$
declare
  r record;
begin
  for r in
    select tenant_id, id, dados->>'encerradaEm' as encerrada
      from public.gestao_locacoes
     where encerrada_em is null
       and dados->>'encerradaEm' ~ '^\d{4}-\d{2}-\d{2}$'
  loop
    begin
      update public.gestao_locacoes set encerrada_em = r.encerrada::date
       where tenant_id = r.tenant_id and id = r.id and encerrada_em is null;
    exception when datetime_field_overflow or invalid_datetime_format then
      null;
    end;
  end loop;
end $$;

create index if not exists gestao_locacoes_encerrada_idx
  on public.gestao_locacoes (tenant_id, encerrada_em) where encerrada_em is not null;
