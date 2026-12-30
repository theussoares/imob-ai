-- Desfaz 0072_bairros_canonicos (registro em aplicadas-em-producao/20261211180300__0072_bairros_canonicos.sql).
--
-- ⚠️ O código novo lê as duas tabelas na escrita de imóvel e na página de
-- bairro. Sem elas a leitura falha e cai no comportamento antigo (ver
-- `listarBairrosCanonicos`), mas os aliases cadastrados se perdem e as URLs
-- antigas de bairro voltam a dar 404. O texto dos imóveis não é tocado.
drop table if exists public.neighborhood_aliases;
drop table if exists public.neighborhoods;
