-- Layout da vitrine, por imobiliária: Vitrine (o site de hoje), Editorial ou
-- Portal. Ver docs/superpowers/specs/2026-12-16-layouts-vitrine-design.md.
--
-- Os quatro temas (0049) trocam pele, não estrutura: com qualquer tema, todo
-- site tinha a mesma ordem de seções, o mesmo cabeçalho e a mesma ficha. O
-- layout é o eixo que faltava, e é separado do tema de propósito — misturar os
-- dois no `site_theme` faria 4×3 combinações viverem num `check` só.
--
-- Default = o site de hoje (`vitrine`): aplicar esta migration não muda a
-- aparência de nenhum cliente. E mesmo com a coluna preenchida, o código só
-- desenha Editorial ou Portal depois que o PR de cada um ligar
-- `SITE_LAYOUT_PRONTO` em shared/models/site-layout.ts — develop e produção
-- dividem o banco, e um valor gravado antes da hora não pode mostrar tela pela
-- metade a um cliente real.
--
-- ⚠️ NÃO é 0073 nem 0074: esses números estão na branch
-- `claude/olmi-imoveis-seo-ui-4xohfo` (`premium_site`, `site_sections`), que
-- ainda vai entrar.
--
-- ⚠️ ORDEM DE DEPLOY, a mesma da 0049:
--
--   1. aplicar ESTA migration;
--   2. só depois subir o código que lê `site_layout` (`TENANT_PUBLIC_COLUMNS`).
--
-- Código antes da migration faz a resolução de tenant (anon key) pedir uma
-- coluna que não existe ou sem grant — erro em toda página de todo cliente.
-- A migration antes do código é inofensiva: o código atual não lê a coluna.
--
-- `text` com `check`, e não enum do Postgres, pelo mesmo motivo da 0049:
-- acrescentar um layout vira trocar a constraint, sem o `alter type ... add
-- value` que não roda em transação. A lista é a de
-- `shared/models/site-layout.ts`, a fonte única; o código ainda normaliza na
-- leitura (`layoutValido`), porque a constraint não impede tudo.
--
-- Grant de SELECT para `anon`: desde a 0047 o anon só lê as colunas listadas,
-- e a resolução de tenant roda com a anon key. É público por natureza — é o
-- próprio site que o usa para se desenhar.
--
-- Idempotente: `add column if not exists`, `drop constraint if exists` antes
-- do `add constraint`, `grant` repetido não erra.

alter table public.tenants
  add column if not exists site_layout text not null default 'vitrine';

alter table public.tenants drop constraint if exists tenants_site_layout_check;
alter table public.tenants
  add constraint tenants_site_layout_check
  check (site_layout in ('vitrine', 'editorial', 'portal'));

grant select (site_layout) on public.tenants to anon;
