-- Desfaz 0069_gestao_vistorias_prova: tira a trava do laudo e a função de
-- transição com evento.
--
-- ⚠️ O servidor que já usa `gestao_vistoria_transicao` passa a falhar em toda
-- ação de vistoria (publicar, aceitar, contestar, decurso). Só desfaça junto
-- com a volta do código a `gravarVistoria` + `registrarEvento`.
drop index if exists public.gestao_vistoria_eventos_entrega_unica;
drop trigger if exists gestao_vistorias_trava_laudo on public.gestao_vistorias;
drop function if exists public.gestao_vistorias_trava_laudo();
drop function if exists public.gestao_vistoria_transicao(uuid, uuid, integer, text, jsonb, jsonb);
