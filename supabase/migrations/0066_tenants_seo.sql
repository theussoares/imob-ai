-- Texto de SEO, horário de atendimento e Perfil do Google por imobiliária.
--
-- O sintoma a evitar: o texto próprio de cada página (title, description,
-- abertura) estava escrito direto no `.vue`, e assim o texto de UMA imobiliária
-- (a Olmi) seria publicado no site de todas as outras. Aqui ele vira dado do
-- tenant: `seo_pages` guarda só o que o cliente tem de próprio, e página sem
-- entrada cai no texto gerado, como hoje.
--
-- Os dados da Olmi NÃO entram nesta migration: ela também roda em banco limpo,
-- e conteúdo de cliente não é schema. Eles entram por SQL à parte.
--
-- As três colunas são públicas por natureza — vão inteiras para o HTML — e por
-- isso entram no grant por coluna do anon (0047/0049). O código sanitiza na
-- leitura (jsonb sem CHECK aceita qualquer coisa); o grant é só aditivo, o
-- `revoke select` da 0047 já aconteceu.
--
-- ⚠️ ORDEM DE DEPLOY: aplicar ESTA migration ANTES de subir o código que lê as
-- colunas (`TENANT_PUBLIC_COLUMNS`). Sem a coluna ou o grant, a resolução de
-- tenant cai com `permission denied` e TODO site de TODO cliente sai do ar.
--
-- Idempotente: `add column if not exists`, `grant` repetido não erra.

alter table public.tenants
  add column if not exists seo_pages jsonb not null default '{}'::jsonb,
  add column if not exists opening_hours jsonb not null default '[]'::jsonb,
  add column if not exists google_business_url text;

grant select (seo_pages, opening_hours, google_business_url) on public.tenants to anon;
