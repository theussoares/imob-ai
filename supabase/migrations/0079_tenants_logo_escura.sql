-- Logo para fundo escuro, por imobiliária.
--
-- Sintoma: o cabeçalho "Cor da marca" e "Escuro" (0049) e o rodapé são escuros, mas
-- a imobiliária só tinha UMA logo, quase sempre com traço escuro e fundo
-- transparente. Nesses fundos ela sumia, e o site contornava com uma caixa branca
-- em volta, que funciona e não é bonita. A logo existente (`logo_url`) passa a ser
-- a de fundo claro; esta coluna é a de fundo escuro.
--
-- Opcional de propósito: nula = o site se comporta como hoje. Nenhum cliente muda
-- de aparência ao aplicar esta migration.
--
-- ⚠️ NÃO é 0076, 0077 nem 0078: esses números são da branch `feat/classificados`
-- (`classificados`, `classificados_rastreio`, `classificados_tentativas`).
--
-- ⚠️ ORDEM DE DEPLOY, a mesma da 0049 e da 0075:
--
--   1. aplicar ESTA migration;
--   2. só depois subir o código que lê `logo_dark_url` (`TENANT_PUBLIC_COLUMNS`).
--
-- Código antes da migration faz a resolução de tenant (anon key) pedir uma coluna
-- que não existe: erro em toda página de todo cliente. A migration antes do código
-- é inofensiva, porque o código atual não lê a coluna.
--
-- Grant de SELECT para `anon`: desde a 0047 o anon só lê as colunas listadas, e a
-- resolução de tenant roda com a anon key. A URL da logo é pública por natureza:
-- é o próprio site que a mostra.
--
-- Idempotente: `add column if not exists`; `grant` repetido não erra.

alter table public.tenants
  add column if not exists logo_dark_url text;

grant select (logo_dark_url) on public.tenants to anon;
