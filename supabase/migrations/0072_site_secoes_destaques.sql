-- Duas seções opcionais do site liberadas por cliente: destaques em cartões
-- grandes (`destaques_editoriais`) e tour de fotos ao passar o mouse nos
-- destaques (`tour_fotos`).
--
-- Sem isto o site tem um desenho só, e "Destaque" era um checkbox que quase não
-- mudava nada na página. Vale só para quem tiver a linha em `tenant_features`
-- (por SQL, como `vistorias` na 0067): develop e produção dividem o banco, então
-- ligar para todos de uma vez mostraria o desenho novo à Olmi sem ninguém ter
-- avaliado. Começa ligado só na demo.
--
-- Não cria coluna nem grant: o payload público lê o recurso pelo servidor
-- (service role), e a plataforma é quem liga. O interruptor do cliente no
-- /gestao fica para quando a seção sair da avaliação.
--
-- Os nomes das chaves são os da branch `claude/olmi-imoveis-seo-ui-4xohfo`
-- (0074), para que ela encontre estas chaves já valendo quando entrar.
--
-- Constraint escrita por extenso, pelo mesmo motivo da 0045, 0055, 0056 e 0067:
-- recriar sem um dos valores existentes DESLIGA aquele recurso de toda
-- imobiliária que paga. O último valor acrescentado foi `vistorias` (0067).
--
-- ⚠️ ORDEM DE DEPLOY: aplicar ANTES do código. Com o código novo e a constraint
-- antiga, só a linha nova (feita por SQL) é recusada; o site segue como estava.
--
-- Idempotente: constraint recriada, nada mais.

alter table public.tenant_features drop constraint if exists tenant_features_feature_check;
alter table public.tenant_features
  add constraint tenant_features_feature_check
  check (feature in (
    'portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias',
    'destaques_editoriais', 'tour_fotos'
  ));
