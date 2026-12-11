-- Desfaz a 0074. Antes, tire do ar o código que lê `site_sections`: sem a coluna,
-- a resolução de tenant cai com `permission denied`. Leads já gravados com
-- source 'atendimento' viram 'outro', senão a constraint antiga não volta.

alter table public.tenants drop column if exists site_sections;

delete from public.tenant_features where feature in (
  'header_flutuante', 'hero_tela_cheia', 'faixa_numeros', 'destaques_editoriais',
  'busca_bairro', 'tour_fotos', 'atendimento_form', 'rodape_completo'
);
alter table public.tenant_features drop constraint if exists tenant_features_feature_check;
alter table public.tenant_features
  add constraint tenant_features_feature_check
  check (feature in (
    'portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias',
    'mcmv', 'avaliacoes', 'corretor_home', 'guia_bairros'
  ));

update public.leads set source = 'outro' where source = 'atendimento';
alter table public.leads drop constraint if exists leads_source_check;
alter table public.leads
  add constraint leads_source_check
  check (source in (
    'property_page', 'catalog_empty', 'catalog_footer', 'quero_vender', 'manual', 'outro'
  ));
