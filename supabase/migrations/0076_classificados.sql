-- Classificados: anúncios grátis de proprietário, num tenant especial da
-- plataforma. Spec: docs/superpowers/specs/2026-12-16-classificados-design.md.
--
-- Problema operacional: o proprietário que quer alugar ou vender sem pagar
-- imobiliária não tem onde anunciar com alguém conferindo o telefone antes de ir
-- ao ar. Um anúncio é um `properties` (catálogo, SEO, fotos reaproveitados) mais
-- uma extensão aqui com o que é só de classificado: situação, moderação, prazos
-- e quem anuncia. Sem a moderação o canal vira vitrine de golpe de falso
-- proprietário, que é o risco que o produto existe para controlar.
--
-- ⚠️ Nenhuma policy, de propósito, e `revoke all` de anon E authenticated em
-- toda tabela. O anunciante loga no MESMO pool do Supabase Auth que o /admin e a
-- Área do Cliente, então o papel `authenticated` dele existe e a anon key está
-- no HTML de toda página. Sem o revoke de `authenticated`, qualquer anunciante
-- (ou cliente de qualquer imobiliária) leria WhatsApp e e-mail dos outros pelo
-- /rest/v1, porque o Supabase dá GRANT default em tabela nova. Policy por papel
-- seria superfície a mais: tudo passa por `serviceSupabase()` com `tenant_id` e,
-- nas rotas do anunciante, `anunciante_id` da sessão no where (padrão da 0059).
--
-- Listas fechadas (situação, encerramento, motivos de denúncia) copiadas de
-- shared/models/classificados.ts, fonte única. Mudou lá, muda aqui em migration
-- nova: o CHECK é a última barreira se o servidor deixar passar valor inventado.
--
-- Bucket privado para foto de edição pendente: a versão aprovada continua
-- pública em `property-images`; a nova só ganha esse caminho depois da
-- moderação. Em bucket público, quem adivinhasse a URL veria foto reprovada.
--
-- NÃO aplicada por esta sessão: develop e produção dividem o banco. Aplicar é
-- decisão do dono do projeto (supabase/migrations/README.md).
--
-- Idempotente: seguro rodar de novo.

-- ---------------------------------------------------------------------------
-- 1. Recurso `classificados`
--
-- A constraint é refeita com a lista da 0072 mais o valor novo. Recriar com lista
-- menor derrubaria a migration em produção (lição da 0056): o conteúdo vem da
-- 0072, a última a redefini-la.
-- ---------------------------------------------------------------------------
alter table public.tenant_features drop constraint if exists tenant_features_feature_check;
alter table public.tenant_features
  add constraint tenant_features_feature_check
  check (feature in (
    'portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias',
    'destaques_editoriais', 'tour_fotos', 'classificados'
  ));

-- ---------------------------------------------------------------------------
-- 2. Configuração do tenant de classificados
--
-- `lancado_em` é o marco zero das metas do painel (anúncios, cadastros, cliques):
-- sem data, a meta contaria também o que foi testado antes do lançamento.
-- ---------------------------------------------------------------------------
create table if not exists public.classificados_config (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  lancado_em date
);

alter table public.classificados_config enable row level security;
revoke all on public.classificados_config from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Anunciantes
--
-- `user_id` aponta para o Auth com cascade: apagar o usuário apaga a linha do
-- anunciante, e esta (pela FK `anunciante_id` da seção 4) apaga as laterais
-- `classificados_anuncios` dele. Nada além disso: o cascade NÃO alcança o
-- `properties` (a FK da lateral aponta para ele, não o contrário), as fotos
-- públicas em `property-images` nem os arquivos de `classificados-pendentes`.
-- O imóvel fica com descrição, fotos e bairro, e se estava ativo continua
-- público, agora sem lateral que diga de quem é. A exclusão de verdade (LGPD) é
-- feita pela aplicação (`DELETE /api/classificados/conta` e o ciclo diário), que
-- apaga imóvel, fotos e pendentes explicitamente antes de remover o usuário do
-- Auth. Alternativa descartada: trigger no banco, que não alcança o Storage.
-- Custo: apagar o usuário direto no painel do Supabase deixa o imóvel órfão e
-- público; o caminho é o endpoint.
--
-- `criado_por` e `consentimento_verbal_em` cobrem o cadastro assistido, em que
-- a equipe cadastra quem não sabe fazer sozinho: quem registrou e quando o dono
-- consentiu de viva voz, já que ele não clicou no aceite dos termos. Sem FK em `criado_por`:
-- sair o usuário da equipe não pode apagar nem bloquear o registro de quem foi
-- cadastrado por ele.
-- ---------------------------------------------------------------------------
create table if not exists public.classificados_anunciantes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nome text not null,
  email text not null,
  whatsapp text not null,
  termos_aceitos_em timestamptz,
  criado_por uuid,
  consentimento_verbal_em timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists classificados_anunciantes_tenant_user_idx
  on public.classificados_anunciantes (tenant_id, user_id);

alter table public.classificados_anunciantes enable row level security;
revoke all on public.classificados_anunciantes from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Anúncios (extensão de properties)
--
-- `property_id` é a chave: um anúncio por imóvel, e apagar o imóvel leva a
-- extensão junto (o inverso não vale: apagar a extensão deixa o imóvel).
-- `anunciante_id` com cascade só limpa a extensão, sem dono ela não tem a quem
-- responder nem quem renovar; o imóvel é apagado pelo endpoint de exclusão de conta.
--
-- `whatsapp` mora aqui, não em `properties`: nunca sai em payload público, só no
-- redirect de contato. `pendencia` guarda a edição que espera moderação enquanto
-- o público segue vendo a versão aprovada; `fotos_pendentes` lista os arquivos
-- dela no bucket privado, para o cron conseguir apagá-los ao expirar o anúncio.
-- `numero_conferido` é o número que o moderador confirmou por contato direto;
-- aprovar só vale se ele ainda for o número efetivo (podeAprovar).
-- ---------------------------------------------------------------------------
create table if not exists public.classificados_anuncios (
  property_id uuid primary key references public.properties(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  anunciante_id uuid not null references public.classificados_anunciantes(id) on delete cascade,
  situacao text not null default 'em_analise',
  whatsapp text not null,
  pendencia jsonb,
  fotos_pendentes jsonb not null default '[]'::jsonb,
  motivo_recusa text,
  numero_conferido text,
  numero_conferido_em timestamptz,
  publicado_em timestamptz,
  expira_em timestamptz,
  saiu_do_ar_em timestamptz,
  recusado_em timestamptz,
  -- Marca de remoção por denúncia: sobrevive à edição do anunciante (que limpa `recusado_em` e o motivo ao reenviar),
  -- para o moderador ver, na fila, que aquele anúncio já foi tirado do ar por abuso uma vez.
  removido_por_abuso_em timestamptz,
  encerramento text,
  pelo_site boolean,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint classificados_anuncios_situacao_check
    check (situacao in ('em_analise', 'recusado', 'no_ar', 'fora_do_ar', 'encerrado')),
  constraint classificados_anuncios_encerramento_check
    check (encerramento is null or encerramento in ('alugado', 'vendido', 'expirou'))
);

-- Fila de moderação e cron de expiração filtram por tenant + situação.
create index if not exists classificados_anuncios_tenant_situacao_idx
  on public.classificados_anuncios (tenant_id, situacao);
-- "Meus anúncios" e a contagem do limite de 3 filtram por anunciante.
create index if not exists classificados_anuncios_anunciante_idx
  on public.classificados_anuncios (anunciante_id);

drop trigger if exists classificados_anuncios_set_updated_at on public.classificados_anuncios;
create trigger classificados_anuncios_set_updated_at
  before update on public.classificados_anuncios
  for each row execute function public.set_updated_at();

alter table public.classificados_anuncios enable row level security;
revoke all on public.classificados_anuncios from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Denúncias
--
-- Sem identificação do denunciante, de propósito: é formulário público sem
-- login, e guardar IP ou contato seria dado pessoal sem necessidade. O limite de
-- 1000 caracteres no texto evita o campo livre virar depósito de conteúdo.
-- `resolvida_em` tira a denúncia da fila sem apagar o histórico.
-- ---------------------------------------------------------------------------
create table if not exists public.classificados_denuncias (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  motivo text not null,
  texto text,
  resolvida_em timestamptz,
  created_at timestamptz not null default now(),
  constraint classificados_denuncias_motivo_check
    check (motivo in ('golpe', 'nao_e_proprietario', 'imovel_indisponivel', 'dados_errados', 'conteudo_improprio', 'outro')),
  constraint classificados_denuncias_texto_check
    check (texto is null or char_length(texto) <= 1000)
);

-- A fila lista as denúncias em aberto do tenant.
create index if not exists classificados_denuncias_tenant_aberta_idx
  on public.classificados_denuncias (tenant_id, resolvida_em);
create index if not exists classificados_denuncias_property_idx
  on public.classificados_denuncias (property_id);

alter table public.classificados_denuncias enable row level security;
revoke all on public.classificados_denuncias from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Bucket privado das fotos pendentes
--
-- Mesmo padrão do `gestao-vistorias` (0067): privado, com limite e tipos. 5 MB e
-- só jpeg/webp porque o navegador já redimensiona antes do envio. Caminho:
-- <slug>/<property_id>/<ts>-<rand>.<ext>.
--
-- Nenhuma policy em storage.objects para este bucket, de propósito: sem policy o
-- papel anon/authenticated não lê nem grava; só a service_role (que ignora RLS)
-- acessa, via URL assinada gerada pelo servidor.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'classificados-pendentes', 'classificados-pendentes', false,
  5 * 1024 * 1024,
  array['image/jpeg', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 5 * 1024 * 1024,
      allowed_mime_types = array['image/jpeg', 'image/webp'];
