-- Vistorias do painel /gestao: laudo por cômodo feito pelo vistoriador no
-- celular, revisão da imobiliária e ciência do inquilino na Área do Cliente.
-- Spec: docs/superpowers/specs/2026-12-02-vistorias-design.md.
--
-- Sintoma que isto resolve: a vistoria era a etapa 6 da locação, guardada no
-- jsonb de `gestao_locacoes` como `{ data, responsavel, fotos, observacao }`, e
-- `fotos` guardava SÓ NOMES de arquivo. Nenhuma foto de vistoria era gravada,
-- não havia laudo por cômodo, vistoriador nem ciência do inquilino. Na disputa
-- de caução, a imobiliária não tinha prova nenhuma no sistema.
--
-- Por que tabela própria e não estender o jsonb da locação: a `versao` de
-- `gestao_locacoes` (0062) é a concorrência otimista da locação inteira. Cada
-- sincronização do vistoriador em campo colidiria com quem edita a locação no
-- escritório, 409 em série dos dois lados. E o vistoriador teria de gravar na
-- linha que guarda valores de aluguel e dados pessoais das partes, que ele não
-- pode ver. Aqui ele só toca o que é dele, e `gestao_vistorias.versao` é a
-- concorrência otimista do laudo, sem disputar com a locação.
--
-- Por que só service role (RLS ligada SEM policy, `revoke all` de anon e
-- authenticated): são fotos de dentro de casa habitada, contestação e problema
-- relatado pelo inquilino. O recorte de quem vê o quê (proprietário não vê
-- contestação, fiador não vê nada, vistoriador só a dele) mora no servidor, que
-- usa `serviceSupabase()` com `tenant_id` no where. Policy por papel seria
-- superfície a mais, e sem o revoke o GRANT default do Supabase deixaria
-- qualquer usuário logado de qualquer imobiliária ler isto pelo /rest/v1.
--
-- Por que o id da mídia vem do aparelho, sem default: o app de campo tem fila
-- offline e reenvia quando a rede volta. Se o servidor gerasse o id, o reenvio
-- de uma foto que já tinha chegado (a rede caiu depois da gravação) criaria
-- uma segunda linha. Com o id do aparelho, o reenvio é upsert pelo mesmo id.
-- Um default aqui esconderia o bug do cliente que esqueceu de mandar o id: a
-- linha seria aceita e a idempotência sumiria em silêncio.
--
-- Por que os eventos são append-only: o laudo publicado é prova. A linha da
-- vistoria guarda o estado atual para filtrar; quem abriu, aceitou, contestou e
-- quando fica em `gestao_vistoria_eventos`, que nem a service role consegue
-- alterar ou apagar. Mesma lição da 0059 (`gestao_eventos`).
--
-- Por que flag própria (`vistorias`) e não reusar `gestao`: a Olmi já tem
-- `gestao` ligada em produção. Reusar mostraria o módulo pela metade para ela
-- enquanto ele é construído, e develop e produção dividem o banco.
--
-- Por que bucket novo e não `gestao-docs` (0061): aquele recusa vídeo e tem
-- limite de 15 MB. Abrir vídeo e um limite maior nele afrouxaria o bucket que
-- guarda RG, CPF e certidões.
--
-- NÃO aplicada por quem executa o plano: develop e produção dividem o banco.
-- Aplicar é decisão do dono do projeto (supabase/migrations/README.md).
-- Requer Postgres 15+ (`on delete set null (coluna)`); o Supabase roda 17.
--
-- Idempotente: seguro rodar de novo. Rollback: rollback/0067_rollback.sql.

-- ---------------------------------------------------------------------------
-- 1. Perfil `vistoriador` no painel
--
-- O check da 0059 é inline e sem nome; o Postgres o nomeia
-- `gestao_members_perfil_check`. Se em algum banco ele tiver outro nome, o drop
-- abaixo não o acha e o check antigo continua recusando o vistoriador. Antes de
-- aplicar, conferir:
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--    where conrelid = 'public.gestao_members'::regclass and contype = 'c';
-- ---------------------------------------------------------------------------
alter table public.gestao_members drop constraint if exists gestao_members_perfil_check;
alter table public.gestao_members
  add constraint gestao_members_perfil_check check (perfil in ('corretor', 'recepcao', 'juridico', 'dono', 'vistoriador'));

-- ---------------------------------------------------------------------------
-- 2. Flag `vistorias`
--
-- Escrita por extenso, pelo mesmo motivo da 0045, 0055 e 0056: recriar a
-- constraint sem um dos valores existentes DESLIGA aquele recurso de toda
-- imobiliária que paga. Conferido em supabase/migrations e em
-- aplicadas-em-producao/: o último valor acrescentado foi `gestao`, na 0056.
-- ---------------------------------------------------------------------------
alter table public.tenant_features drop constraint if exists tenant_features_feature_check;
alter table public.tenant_features
  add constraint tenant_features_feature_check check (feature in ('portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias'));

-- O unique que a FK composta do vistoriador exige: `gestao_members` só tem PK em
-- `id`. Mesmo padrão da 0064 para brokers/properties.
create unique index if not exists gestao_members_id_tenant_idx on public.gestao_members (id, tenant_id);

-- ---------------------------------------------------------------------------
-- 3. Vistorias
--
-- `vistoriador_member_id` é FK composta com tenant_id: sem ela, um bug do
-- servidor poderia atribuir a vistoria a um membro de outra imobiliária, e esse
-- membro passaria a gravar o laudo. `on delete set null (vistoriador_member_id)`:
-- remover o membro do painel não pode apagar a vistoria, que é prova; quem fez
-- cada passo continua em `gestao_vistoria_eventos`, com o nome.
--
-- A locação é FK composta SEM cascade: apagar a locação não pode levar a prova
-- junto. Hoje o servidor nunca apaga locação; se um dia apagar, o banco recusa
-- enquanto houver vistoria, e é isso que se quer.
--
-- `origem_id` (nova vistoria vinculada a uma contestada) e `entrada_id` (saída
-- comparada com a entrada) apontam para a mesma tabela com tenant_id E
-- locacao_id. Só o tenant não bastava: a saída da locação X podia apontar para a
-- entrada da locação Y da mesma imobiliária, e o inquilino de X veria na
-- comparação as fotos de dentro da casa de Y (e o expurgo de Y travaria nesta
-- FK). Só a saída tem entrada.
--
-- `email_enviado_em` é separado de `publicada_em` porque o prazo de ciência
-- conta do e-mail aceito pelo provedor, não do clique em publicar: a vistoria
-- pode estar publicada e travada sem prazo correndo, se o envio falhou.
-- ---------------------------------------------------------------------------
create table if not exists public.gestao_vistorias (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  locacao_id text not null,
  tipo text not null check (tipo in ('entrada', 'saida')),
  estado text not null default 'rascunho' check (estado in ('rascunho', 'em_revisao', 'devolvida', 'publicada', 'aceita', 'contestada', 'aprovada_por_decurso', 'substituida')),
  vistoriador_member_id uuid,
  origem_id uuid,
  entrada_id uuid,
  publicada_em timestamptz,
  email_enviado_em timestamptz,
  prazo_ate timestamptz,
  laudo jsonb not null default '{"ambientes": []}'::jsonb check (jsonb_typeof(laudo) = 'object'),
  adendos jsonb not null default '[]'::jsonb check (jsonb_typeof(adendos) = 'array'),
  versao integer not null default 1 check (versao >= 1),
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  -- Alvo das FKs que amarram a locação à da vistoria (origem e entrada aqui;
  -- mídia e evento abaixo). Redundante com a PK, de propósito: o expurgo da Área
  -- do Cliente apaga por `locacao_id`, e uma linha gravada com a locação errada
  -- escaparia dele e ficaria guardada além do prazo que a política promete.
  -- Dentro do create, e não índice à parte: a FK para a própria tabela exige o
  -- unique já no mesmo comando.
  constraint gestao_vistorias_id_locacao_key unique (tenant_id, id, locacao_id),
  check (tipo = 'saida' or entrada_id is null),
  foreign key (vistoriador_member_id, tenant_id) references public.gestao_members (id, tenant_id) on delete set null (vistoriador_member_id),
  foreign key (tenant_id, locacao_id) references public.gestao_locacoes (tenant_id, id),
  foreign key (tenant_id, origem_id, locacao_id) references public.gestao_vistorias (tenant_id, id, locacao_id),
  foreign key (tenant_id, entrada_id, locacao_id) references public.gestao_vistorias (tenant_id, id, locacao_id)
);

create index if not exists gestao_vistorias_locacao_idx on public.gestao_vistorias (tenant_id, locacao_id);
create index if not exists gestao_vistorias_vistoriador_idx on public.gestao_vistorias (tenant_id, vistoriador_member_id);
create index if not exists gestao_vistorias_estado_idx on public.gestao_vistorias (tenant_id, estado);

drop trigger if exists gestao_vistorias_set_updated_at on public.gestao_vistorias;
create trigger gestao_vistorias_set_updated_at
  before update on public.gestao_vistorias
  for each row execute function public.set_updated_at();

alter table public.gestao_vistorias enable row level security;
revoke all on public.gestao_vistorias from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Mídias (uma linha por arquivo)
--
-- `vistoria_id` só é nulo para mídia de problema relatado (`ocorrencia`): o
-- problema é da locação, não de uma vistoria.
--
-- `capturada_em` é o relógio do aparelho (o laudo mostra essa hora, porque a
-- fila pode subir a foto horas depois); `recebida_em` é o do servidor, a
-- contraprova, já que o relógio do aparelho é ajustável. `sha256` entra na
-- confirmação, quando o servidor abre o objeto: é o que prova que a foto do PDF
-- assinado é a mesma guardada. Por isso mídia confirmada sem hash é recusada.
--
-- Remetente (`enviado_por_member` / `enviado_por_portal_user`) SEM FK, de
-- propósito. Com FK, as duas saídas são ruins: `on delete set null` zeraria o
-- autor e violaria o check de exatamente um remetente, e sem ação travaria
-- "remover membro" (que apaga a linha de `gestao_members`) e a exclusão da conta
-- no Auth (que apaga `portal_users` em cascata) para quem já enviou uma foto.
-- O autor é registro de prova, como `gestao_eventos.ator_user_id` na 0059: o
-- servidor o tira da sessão, nunca do corpo, e ele não concede acesso a nada.
-- ---------------------------------------------------------------------------
create table if not exists public.gestao_vistoria_midias (
  id uuid not null,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  locacao_id text not null,
  vistoria_id uuid,
  alvo_tipo text not null check (alvo_tipo in ('item', 'adendo', 'contestacao', 'ocorrencia')),
  alvo_id text not null,
  tipo text not null check (tipo in ('foto', 'video')),
  storage_path text not null,
  mime text not null,
  tamanho bigint not null check (tamanho >= 0),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  capturada_em timestamptz,
  recebida_em timestamptz,
  enviado_por_member uuid,
  enviado_por_portal_user uuid,
  confirmada boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  unique (tenant_id, storage_path),
  -- O caminho é do servidor, mas a linha de um tenant apontando para a pasta de
  -- outro faria o servidor assinar URL do arquivo alheio: o banco confere também.
  check (split_part(storage_path, '/', 1) = tenant_id::text),
  check (alvo_tipo = 'ocorrencia' or vistoria_id is not null),
  check (num_nonnulls(enviado_por_member, enviado_por_portal_user) = 1),
  check ((tipo = 'foto' and mime like 'image/%') or (tipo = 'video' and mime like 'video/%')),
  check (not confirmada or sha256 is not null),
  foreign key (tenant_id, locacao_id) references public.gestao_locacoes (tenant_id, id),
  foreign key (tenant_id, vistoria_id, locacao_id) references public.gestao_vistorias (tenant_id, id, locacao_id)
);

-- Mídia de item só entra (ou é confirmada) com a vistoria ainda aberta. A spec
-- manda o servidor recusar escrita nas mídias de vistoria publicada, mas conferir
-- no serviço e depois gravar deixa uma janela: o hash de um vídeo de 50 MB leva
-- segundos, e o escritório pode publicar nesse meio-tempo. A foto apareceria num
-- laudo que o inquilino já recebeu. `for share` trava a linha da vistoria até o
-- fim da transação: a publicação concorrente espera, ou esta espera por ela.
-- Adendo, contestação e ocorrência nascem justamente com o laudo travado e
-- ficam de fora.
create or replace function public.gestao_vistoria_midias_trava_item()
returns trigger
language plpgsql
set search_path = ''
as $$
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
  if atual is null or atual not in ('rascunho', 'devolvida', 'em_revisao') then
    raise exception 'mídia de item em vistoria travada (%).', coalesce(atual, 'inexistente') using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists gestao_vistoria_midias_trava_item on public.gestao_vistoria_midias;
create trigger gestao_vistoria_midias_trava_item
  before insert or update on public.gestao_vistoria_midias
  for each row execute function public.gestao_vistoria_midias_trava_item();

revoke execute on function public.gestao_vistoria_midias_trava_item() from public, anon, authenticated;

create index if not exists gestao_vistoria_midias_vistoria_idx on public.gestao_vistoria_midias (tenant_id, vistoria_id);
create index if not exists gestao_vistoria_midias_locacao_idx on public.gestao_vistoria_midias (tenant_id, locacao_id);

alter table public.gestao_vistoria_midias enable row level security;
revoke all on public.gestao_vistoria_midias from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Eventos (append-only)
--
-- `vistoria_id` é nulo para evento de problema relatado (registrado, visto): o
-- "marcar visto" é um update em `gestao_vistoria_ocorrencias`, e a prova de
-- quem viu e quando precisa morar num lugar que não se reescreve. `locacao_id`
-- vem sempre, e é por ele que o expurgo encontra os eventos.
--
-- Ator sem FK, mesma lição da 0059: apagar a conta de quem agiu não pode apagar
-- nem travar o registro do que ela fez. O nome vai junto pelo mesmo motivo.
-- Os dois ids nulos é o cron (decurso de prazo); os dois preenchidos não existe.
-- ---------------------------------------------------------------------------
create table if not exists public.gestao_vistoria_eventos (
  id uuid not null default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  vistoria_id uuid,
  locacao_id text not null,
  tipo text not null,
  ator_member_id uuid,
  ator_portal_user_id uuid,
  ator_nome text not null default '',
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  primary key (tenant_id, id),
  check (ator_member_id is null or ator_portal_user_id is null),
  foreign key (tenant_id, locacao_id) references public.gestao_locacoes (tenant_id, id),
  foreign key (tenant_id, vistoria_id, locacao_id) references public.gestao_vistorias (tenant_id, id, locacao_id)
);

create index if not exists gestao_vistoria_eventos_vistoria_idx on public.gestao_vistoria_eventos (tenant_id, vistoria_id, criado_em);
create index if not exists gestao_vistoria_eventos_locacao_idx on public.gestao_vistoria_eventos (tenant_id, locacao_id);

alter table public.gestao_vistoria_eventos enable row level security;
revoke all on public.gestao_vistoria_eventos from anon, authenticated;

-- A única exceção é a da 0059: o `on delete cascade` de `tenants`, sem o qual a
-- limpeza do tenant `e2e-*` (e2e/support/tenant.ts) falharia no primeiro evento.
--
-- ⚠️ O expurgo da Área do Cliente (plano, Task 23) vai precisar apagar os
-- eventos da locação expurgada, e este trigger recusa. A exceção para o expurgo
-- NÃO está aqui de propósito: depende de como a Task 23 marca a locação, e
-- abri-la antes seria abrir a prova sem saber para quem. Os testes do
-- repository usam fakeSupabase e não veem trigger: a recusa só apareceria no
-- cron de produção.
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

drop trigger if exists gestao_vistoria_eventos_append_only on public.gestao_vistoria_eventos;
create trigger gestao_vistoria_eventos_append_only
  before update or delete on public.gestao_vistoria_eventos
  for each row execute function public.gestao_vistoria_eventos_append_only();

revoke execute on function public.gestao_vistoria_eventos_append_only() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Problemas relatados pelo inquilino (goteira, infiltração)
--
-- Registro, não chamado de manutenção: a imobiliária marca "visto" e o problema
-- aparece como referência na vistoria de saída, onde decide caução.
--
-- `portal_user_id` e `visto_por_member` sem FK pelo mesmo motivo do remetente
-- da mídia: a conta do inquilino sai em cascata quando a do Auth é apagada, e
-- o relato dele não pode sumir nem travar essa exclusão. A locação é FK SEM
-- cascade, como em `gestao_vistorias`.
-- ---------------------------------------------------------------------------
create table if not exists public.gestao_vistoria_ocorrencias (
  id uuid not null default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  locacao_id text not null,
  texto text not null check (length(texto) between 1 and 4000),
  portal_user_id uuid not null,
  criado_em timestamptz not null default now(),
  visto_por_member uuid,
  visto_em timestamptz,
  primary key (tenant_id, id),
  check ((visto_em is null) = (visto_por_member is null)),
  foreign key (tenant_id, locacao_id) references public.gestao_locacoes (tenant_id, id)
);

create index if not exists gestao_vistoria_ocorrencias_locacao_idx on public.gestao_vistoria_ocorrencias (tenant_id, locacao_id);
-- A fila "Problemas não vistos" do /gestao: poucos perto do total.
create index if not exists gestao_vistoria_ocorrencias_nao_vistas_idx
  on public.gestao_vistoria_ocorrencias (tenant_id, criado_em) where visto_em is null;

alter table public.gestao_vistoria_ocorrencias enable row level security;
revoke all on public.gestao_vistoria_ocorrencias from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Bucket privado `gestao-vistorias`
--
-- Mesmo regime do `gestao-docs` (0061): privado, nenhuma policy em
-- storage.objects para anon NEM authenticated, caminho do objeto definido pelo
-- servidor (`createSignedUploadUrl`) e download por URL assinada curta. O
-- Storage recusa pelo Content-Type declarado; o servidor confere os primeiros
-- bytes na confirmação.
--
-- ⚠️ `file_size_limit` de 50 MB NÃO foi medido. O bucket não pode passar do
-- limite global do projeto, e esse só se lê no painel do Supabase (Storage >
-- Settings > limite global de upload). CONFERIR ANTES DE APLICAR e ajustar os
-- dois valores abaixo para o menor entre 100 MB e o global. Vídeo de 60 s em
-- 1080p no celular pode passar de 50 MB; se o global também for 50 MB, o app de
-- campo precisa limitar a resolução do vídeo, não só a duração.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'gestao-vistorias', 'gestao-vistorias', false,
  50 * 1024 * 1024,
  array['image/jpeg', 'image/webp', 'video/mp4', 'video/quicktime']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 50 * 1024 * 1024,
      allowed_mime_types = array['image/jpeg', 'image/webp', 'video/mp4', 'video/quicktime'];

-- Nenhuma policy em storage.objects para este bucket, de propósito.
