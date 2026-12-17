-- Desfaz a 0077: rastreamento dos classificados.
-- ⚠️ Destrutivo: perde eventos, contadores de aparição, sais e o resumo dos
-- anúncios encerrados (esse último não se reconstrói: o imóvel já foi apagado).
drop function if exists public.classificados_somar_aparicoes(uuid, date, uuid[]);
drop table if exists public.classificados_encerrados;
drop table if exists public.classificados_aparicoes;
drop table if exists public.classificados_eventos;
drop table if exists public.classificados_sal;
