-- ⚠️ JÁ ESTÁ EM PRODUÇÃO — registro, não fila.
--
-- Aplicada em 2026-12-11 a partir da branch claude/olmi-imoveis-seo-ui-4xohfo, que
-- não foi mesclada: a main não tinha o arquivo. Copiada de lá em 2026-12-29; a
-- estrutura que ela produz confere com a produção (docs/runbooks/homologacao-docker.md).
--
-- Identidade no banco: version=20261211182436, name=0074_site_tema
--
-- Seções opcionais do tema (fase 3 do SEO local): header flutuante, hero em
-- tela cheia, faixa de números, destaques editoriais, busca por bairro, tour de
-- fotos no card, formulário de atendimento e rodapé completo.
--
-- Mesmo desenho da 0073, decidido com o Matheus em 11/12: a plataforma LIBERA
-- cada seção por cliente (uma linha em `tenant_features`, por SQL) e o cliente
-- liga e desliga as liberadas no /gestao. Vale no site o que tiver os dois. Um
-- recurso só para o pacote foi descartado: ele quer liberar seção avulsa.
--
-- O interruptor mora numa coluna própria, `tenants.site_sections`, e não dentro de
-- `premium_site`: quem grava cada uma é um painel diferente (/gestao e /admin).
-- No mesmo jsonb, salvar uma tela devolveria ao banco a cópia que a outra tinha
-- aberta e desfaria o que a outra acabou de gravar.
--
-- ⚠️ NÃO é `site_theme`: esse nome já existe (texto, tema da vitrine, 0049), e
-- o `add column if not exists` passaria calado sobre ele, deixando o código ler
-- um jsonb que nunca foi criado.
--
-- `site_sections` é público por natureza (decide o desenho do HTML): grant por
-- coluna do anon, como `premium_site` (0073). Sem o grant a resolução de
-- tenant cai com `permission denied` em TODO site.
--
-- `leads.source` ganha 'atendimento' (o formulário estruturado da home). Pela
-- regra da 0018, ACRESCENTAR valor aceito é compatível com o código no ar e
-- pode ir antes do deploy; apertar a lista é que não pode.
--
-- ⚠️ ORDEM DE DEPLOY: aplicar ANTES do código que lê `site_sections`.
--
-- Idempotente: constraints recriadas, `if not exists`, grant repetido não erra.

alter table public.tenant_features drop constraint if exists tenant_features_feature_check;
alter table public.tenant_features
  add constraint tenant_features_feature_check
  check (feature in (
    'portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias',
    'mcmv', 'avaliacoes', 'corretor_home', 'guia_bairros',
    'header_flutuante', 'hero_tela_cheia', 'faixa_numeros', 'destaques_editoriais',
    'busca_bairro', 'tour_fotos', 'atendimento_form', 'rodape_completo'
  ));

alter table public.tenants
  add column if not exists site_sections jsonb not null default '{}'::jsonb;

grant select (site_sections) on public.tenants to anon;

alter table public.leads
  drop constraint if exists leads_source_check;
alter table public.leads
  add constraint leads_source_check
  check (source in (
    'property_page', 'catalog_empty', 'catalog_footer', 'quero_vender', 'manual', 'outro',
    'atendimento'
  ));
