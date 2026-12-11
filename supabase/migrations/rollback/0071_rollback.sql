-- Desfaz 0071_portal_aviso_fim_acesso: tira a marca de aviso do vínculo.
--
-- ⚠️ O código novo do cron lê e grava `aviso_fim_acesso_em`: sem a coluna, o
-- cron de retenção falha na reserva do aviso. Só desfaça junto com a volta do
-- código. As marcas gravadas se perdem; reaplicar a 0071 depois faria o cron
-- reenviar o aviso a quem já o recebeu, enquanto durar a janela.
alter table public.gestao_portal_vinculos drop column if exists aviso_fim_acesso_em;
