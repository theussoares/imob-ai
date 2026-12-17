-- Rollback da 0076.
--
-- ⚠️ Apaga as credenciais da Rede Busca de todas as imobiliárias e, junto com as
-- colunas, o registro de cobrança das consultas reais. Consultas reais que voltaram
-- sem resultado (situação/score nulos) são apagadas: a 0063 não as comporta.

drop table if exists public.gestao_rede_busca_conta;

drop index if exists public.gestao_consultas_repeticao_idx;
drop index if exists public.gestao_consultas_reserva_uidx;

alter table public.gestao_consultas drop constraint if exists gestao_consultas_resultado_check;
alter table public.gestao_consultas drop constraint if exists gestao_consultas_faturavel_check;
alter table public.gestao_consultas drop constraint if exists gestao_consultas_status_check;
alter table public.gestao_consultas drop constraint if exists gestao_consultas_produto_check;
alter table public.gestao_consultas drop constraint if exists gestao_consultas_provedor_check;

delete from public.gestao_consultas where situacao is null or score is null;
alter table public.gestao_consultas alter column situacao set not null;
alter table public.gestao_consultas alter column score set not null;

alter table public.gestao_consultas
  drop column if exists expurgada_em,
  drop column if exists xml_cifrado,
  drop column if exists documento_hmac,
  drop column if exists faturavel,
  drop column if exists mensagem_retorno,
  drop column if exists codigo_retorno,
  drop column if exists status,
  drop column if exists produto,
  drop column if exists provedor;
