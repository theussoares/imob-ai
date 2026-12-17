-- Classificados: rastreamento próprio, sem cookie e sem IP guardado.
-- Spec: docs/superpowers/specs/2026-12-16-classificados-design.md ("Rastreamento próprio").
--
-- Problema operacional: o canal precisa provar às metas (anúncios, cadastros,
-- cliques no WhatsApp) e mostrar ao anunciante quantas pessoas viram o anúncio,
-- sem banner de cookie e sem script de terceiro. O visitante é identificado só por
-- um hash (`visitante`) calculado no servidor com um sal que muda todo dia (dia
-- de Brasília): o mesmo visitante conta uma vez por dia e não dá para ligar o dia
-- de hoje ao de ontem. Nada de IP, cookie ou storage no navegador.
--
-- O sal fica em tabela própria e SEM `tenant_id`: é da plataforma. Por tenant, o
-- mesmo visitante teria hashes diferentes por canal sem ganho de privacidade, e a
-- tabela passaria a depender de um tenant só para existir. O sal do dia antigo
-- pode ser apagado: sem ele o hash guardado não se refaz.
--
-- Deduplicação por índice único parcial (abertura e clique no WhatsApp: uma por
-- visitante, imóvel e dia), não por "ler e depois gravar". Duas requisições
-- simultâneas passariam as duas pela leitura e gravariam as duas; o índice recusa
-- a segunda de forma atômica e o servidor trata o conflito como "já contado".
-- Os outros tipos (busca, visita) repetem de propósito e não entram no índice.
--
-- `classificados_aparicoes` é só contador diário por anúncio: um evento por
-- aparição numa listagem seria o maior volume da tabela de eventos, sem utilidade
-- além da soma. A rpc soma em uma instrução (insert ... on conflict do update),
-- atômica, e só para imóveis do próprio tenant: um id de outro tenant não gera
-- linha, então o servidor não consegue, por engano, inflar contador alheio.
--
-- `classificados_encerrados` guarda o resumo anônimo do anúncio que acabou
-- (faixa de preço, bairro, dias no ar, contagens), para as estatísticas
-- sobreviverem ao apagamento do imóvel aos 60 dias. Sem dado pessoal, sem prazo.
-- Eventos brutos têm retenção de 180 dias (RETENCAO_EVENTOS_DIAS).
--
-- ⚠️ Nenhuma policy, `revoke all` de anon E authenticated em toda tabela
-- (padrão da 0059 e da 0076): acesso só pela service_role.
--
-- Lista de tipos de evento copiada de EVENTOS em shared/models/classificados.ts,
-- fonte única; mudou lá, muda aqui em migration nova.
--
-- NÃO aplicada por esta sessão: develop e produção dividem o banco.
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. Sal diário
-- ---------------------------------------------------------------------------
create table if not exists public.classificados_sal (
  dia date primary key,
  sal text not null
);

alter table public.classificados_sal enable row level security;
revoke all on public.classificados_sal from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Eventos brutos
--
-- `chave_ip` é um SEGUNDO hash, sha256(sal do dia : IP), sem o user-agent, só
-- para o limite de eventos por IP. O `visitante` leva o user-agent e um abusador
-- troca o user-agent a cada requisição para ganhar um visitante novo e escapar
-- de qualquer limite (e da deduplicação); sem o user-agent a chave dele não muda.
-- Usa o MESMO sal diário: gira junto com o visitante e, apagado o sal, não se
-- refaz. Nunca o IP puro. Alternativa descartada: guardar o IP, que é dado
-- pessoal sem necessidade.
--
-- `property_id` com set null: apagar o imóvel (dia 60) não pode apagar o
-- histórico de funil nem ser bloqueado por ele. `filtros` já vem reduzido ao
-- conjunto fechado de filtros; `caminho` é só o path, sem query string.
-- ---------------------------------------------------------------------------
create table if not exists public.classificados_eventos (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  tipo text not null,
  dia date not null,
  property_id uuid references public.properties(id) on delete set null,
  visitante text,
  chave_ip text,
  origem text,
  referencia text,
  filtros jsonb,
  resultados int,
  caminho text,
  created_at timestamptz not null default now(),
  constraint classificados_eventos_tipo_check
    check (tipo in (
      'visita', 'busca', 'busca_sem_resultado', 'aparicao', 'abertura',
      'clique_whatsapp', 'denuncia', 'cadastro_inicio', 'cadastro_fotos',
      'cadastro_concluido'
    ))
);

-- Painel: eventos do tenant por período; também serve à limpeza de 180 dias.
create index if not exists classificados_eventos_tenant_dia_idx
  on public.classificados_eventos (tenant_id, dia);
-- Funil por visitante no dia.
create index if not exists classificados_eventos_tenant_visitante_dia_idx
  on public.classificados_eventos (tenant_id, visitante, dia);
-- Limite por IP do endpoint de eventos: conta as linhas da chave nos últimos minutos.
create index if not exists classificados_eventos_tenant_chave_ip_idx
  on public.classificados_eventos (tenant_id, chave_ip, created_at);
-- Deduplicação atômica (ver topo).
create unique index if not exists classificados_eventos_dedup_idx
  on public.classificados_eventos (tenant_id, tipo, property_id, visitante, dia)
  where tipo in ('abertura', 'clique_whatsapp');

alter table public.classificados_eventos enable row level security;
revoke all on public.classificados_eventos from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Aparições por dia
-- ---------------------------------------------------------------------------
create table if not exists public.classificados_aparicoes (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  dia date not null,
  total int not null default 0,
  primary key (property_id, dia)
);

create index if not exists classificados_aparicoes_tenant_dia_idx
  on public.classificados_aparicoes (tenant_id, dia);

alter table public.classificados_aparicoes enable row level security;
revoke all on public.classificados_aparicoes from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Resumo anônimo dos anúncios encerrados
--
-- `id` é o do imóvel que existiu, sem FK: o imóvel some e a linha fica.
-- ---------------------------------------------------------------------------
create table if not exists public.classificados_encerrados (
  id uuid primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  tipo text,
  finalidade text,
  bairro text,
  faixa_preco text,
  dias_no_ar int,
  encerramento text,
  pelo_site boolean,
  aparicoes int,
  aberturas int,
  cliques int,
  encerrado_em timestamptz
);

create index if not exists classificados_encerrados_tenant_encerrado_idx
  on public.classificados_encerrados (tenant_id, encerrado_em);

alter table public.classificados_encerrados enable row level security;
revoke all on public.classificados_encerrados from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Soma de aparições
--
-- `security definer` faz a função rodar como o dono dela, acima do RLS. Não é
-- isso que dá acesso à service_role, que já escreve na tabela por grant e
-- BYPASSRLS; para ela tanto faz definer ou invoker. O que importa é o execute:
-- o Supabase concede EXECUTE de toda função nova a anon e authenticated (default
-- privileges), e com definer, sem o revoke abaixo, qualquer um com a anon key
-- somaria aparições de qualquer imóvel pelo /rest/v1/rpc, por cima do RLS. Por
-- isso o revoke de public/anon/authenticated e o grant só à service_role são a
-- trava, e o teste da migration confere os dois. Alternativa não adotada:
-- `security invoker`, que somaria o RLS como segunda barreira se o execute
-- vazasse; fica registrada para a próxima mexida na função. `search_path` fixo
-- contra sequestro de nome, que só pesa porque a função é definer. `distinct` nos ids: o mesmo id duas vezes no array faria o
-- on conflict tocar a mesma linha duas vezes na mesma instrução e dar erro.
-- ---------------------------------------------------------------------------
create or replace function public.classificados_somar_aparicoes(
  p_tenant uuid,
  p_dia date,
  p_ids uuid[]
) returns void
language sql
security definer
set search_path = public
as $$
  insert into public.classificados_aparicoes (tenant_id, property_id, dia, total)
  select p.tenant_id, p.id, p_dia, 1
  from public.properties p
  where p.tenant_id = p_tenant
    and p.id in (select distinct unnest(p_ids))
  on conflict (property_id, dia)
  do update set total = public.classificados_aparicoes.total + 1;
$$;

revoke execute on function public.classificados_somar_aparicoes(uuid, date, uuid[])
  from public, anon, authenticated;
grant execute on function public.classificados_somar_aparicoes(uuid, date, uuid[])
  to service_role;
