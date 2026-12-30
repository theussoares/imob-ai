-- Tipo de imóvel "loft".
--
-- `properties.type` é um ENUM do Postgres: sem este ALTER, o painel ofereceria
-- "Loft" (as opções saem de shared/models/property-type.ts) e o salvar
-- estouraria com "invalid input value for enum property_type". Precisa estar
-- aplicada ANTES do deploy do código.
--
-- Número 0080 porque a 0079 já está em uso em outra branch ainda não mesclada.
alter type property_type add value if not exists 'loft';
