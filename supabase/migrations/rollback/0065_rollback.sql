-- Desfaz 0065: remove os vínculos do portal e as duas colunas novas.
-- Perde os acessos concedidos; o cliente volta a não ver a locação do gestão.
drop index if exists public.gestao_locacoes_encerrada_idx;
alter table public.gestao_locacoes drop column if exists encerrada_em;
alter table public.gestao_documentos drop column if exists visivel_cliente;
drop table if exists public.gestao_portal_vinculos;
