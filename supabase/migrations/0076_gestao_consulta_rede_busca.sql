-- Consulta cadastral REAL no /gestao: Rede Busca WS v1.00 (Rede Acerta 28, Rede Define 29).
-- Spec: docs/superpowers/specs/2026-12-17-consulta-rede-busca-design.md
--
-- Revê a decisão da 0063, que proibia guardar qualquer coisa além do documento
-- mascarado. A consulta real é PAGA a cada código 0, mesmo repetida, e a Rede Busca
-- não devolve consulta antiga: sem achar «este documento já foi consultado», a
-- imobiliária paga duas vezes pelo mesmo CPF por descuido. A revisão é a mínima
-- para isso:
--
-- * `documento_hmac`: HMAC-SHA256 do documento com chave que mora só no servidor
--   (`server/utils/cofre.ts`). Acha a repetição sem permitir ler o número de volta.
--   Alternativa descartada: o documento inteiro cifrado — reversível por quem tiver
--   a chave, e a busca nem precisa do número.
-- * `xml_cifrado`: a resposta bruta, para análise e conferência. Traz nome, CPF e
--   crédito inteiros, por isso só cifrada.
-- * Os dois, mais score e restrições, são apagados após 6 meses
--   (`CONSULTA_RETENCAO_MESES`, expurgo no cron). A linha fica — máscara, quem,
--   quando, finalidade, código e se foi cobrada — porque responde «quem consultou e
--   para quê» e confere a fatura da Rede Busca.
--
-- O check da 0063 que recusa documento sem máscara continua valendo.
--
-- Uma linha por CHAMADA (não por resultado): erro, documento sem dados e timeout
-- também entram, com `faturavel`, senão a conferência da fatura não fecha.
-- `faturavel` é texto de três valores porque no timeout a Rede Busca pode ter
-- concluído e cobrado: é «indefinido», não «não».
--
-- NÃO aplicar sem conferir o banco: ver supabase/migrations/README.md.

alter table public.gestao_consultas add column if not exists provedor text not null default 'simulado';
alter table public.gestao_consultas add column if not exists produto smallint;
alter table public.gestao_consultas add column if not exists status text not null default 'concluida';
alter table public.gestao_consultas add column if not exists codigo_retorno integer;
alter table public.gestao_consultas add column if not exists mensagem_retorno text;
alter table public.gestao_consultas add column if not exists faturavel text;
alter table public.gestao_consultas add column if not exists documento_hmac text;
alter table public.gestao_consultas add column if not exists xml_cifrado text;
alter table public.gestao_consultas add column if not exists expurgada_em timestamptz;

-- Só `concluida` tem resultado; o expurgo também zera situação e score.
alter table public.gestao_consultas alter column situacao drop not null;
alter table public.gestao_consultas alter column score drop not null;

alter table public.gestao_consultas drop constraint if exists gestao_consultas_provedor_check;
alter table public.gestao_consultas add constraint gestao_consultas_provedor_check
  check (provedor in ('simulado', 'rede-busca'));

alter table public.gestao_consultas drop constraint if exists gestao_consultas_produto_check;
alter table public.gestao_consultas add constraint gestao_consultas_produto_check
  check (produto in (28, 29));

alter table public.gestao_consultas drop constraint if exists gestao_consultas_status_check;
alter table public.gestao_consultas add constraint gestao_consultas_status_check
  check (status in ('em-andamento', 'concluida', 'sem-dados', 'credencial-invalida', 'erro', 'nao-concluida'));

alter table public.gestao_consultas drop constraint if exists gestao_consultas_faturavel_check;
alter table public.gestao_consultas add constraint gestao_consultas_faturavel_check
  check (faturavel in ('sim', 'nao', 'indefinido'));

-- Consulta concluída tem situação enquanto não foi expurgada. Sem isto, um bug que
-- gravasse `concluida` sem situação apareceria na tela como resultado em branco. Score
-- fica de fora: nem todo produto devolve pontuação.
alter table public.gestao_consultas drop constraint if exists gestao_consultas_resultado_check;
alter table public.gestao_consultas add constraint gestao_consultas_resultado_check
  check (
    status <> 'concluida'
    or expurgada_em is not null
    or provedor = 'simulado'
    or (status = 'concluida' and situacao is not null)
  );

-- A busca «já consultado?»: mesmo tenant, produto e documento. Parcial porque a
-- linha expurgada (sem HMAC) não é mais candidata.
create index if not exists gestao_consultas_repeticao_idx
  on public.gestao_consultas (tenant_id, produto, documento_hmac)
  where documento_hmac is not null;

-- No máximo uma reserva em andamento por documento e produto. A checagem «já em
-- andamento?» do servidor e o insert da reserva são idas separadas ao banco: duas abas
-- que intercalam passavam as duas pela checagem e as duas pagavam. Com o índice, o
-- segundo insert cai em 23505 e vira 409 antes de chamar a Rede Busca. A órfã (função
-- morta no meio) é encerrada pelo servidor antes de reservar, senão travaria o
-- documento até o cron.
create unique index if not exists gestao_consultas_reserva_uidx
  on public.gestao_consultas (tenant_id, produto, documento_hmac)
  where status = 'em-andamento';

-- Credencial da Rede Busca de cada imobiliária: quem paga a consulta é ela, com o
-- próprio login (a Moradi não tem conta central). Senha cifrada com a chave
-- `consulta` do cofre, nunca devolvida pela API.
--
-- Só a service role: RLS ligada SEM policy e revoke, como a 0063 — a RLS sem policy
-- só barra linha depois do GRANT default do Supabase a anon/authenticated.
create table if not exists public.gestao_rede_busca_conta (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  login text not null check (length(login) between 1 and 200),
  senha_cifrada text not null,
  atualizado_por uuid not null,
  atualizado_por_nome text,
  atualizado_em timestamptz not null default now()
);

alter table public.gestao_rede_busca_conta enable row level security;

revoke all on public.gestao_rede_busca_conta from anon, authenticated;

comment on table public.gestao_rede_busca_conta is
  'Login da Rede Busca por imobiliária; senha cifrada (cofre consulta). Só service role. Ver 0076.';

comment on column public.gestao_consultas.documento_hmac is
  'HMAC do documento (chave só no servidor) para achar repetição. Apagado após CONSULTA_RETENCAO_MESES. Ver 0076.';
