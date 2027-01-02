# Bairros da imobiliária piloto: canônicos, aliases e faxina do cadastro

Junta as grafias do mesmo bairro, tira o título de anúncio do campo bairro e
registra cada grafia antiga como alias. Depois de rodar:

- filtros, páginas de bairro, sitemap e llms.txt passam a ter um bairro por lugar;
- `/imoveis/bairro/bela-vista-da-laga` (e toda URL antiga listada aqui) responde
  301 para a do bairro canônico (`server/middleware/00-bairro-alias.ts`);
- a URL de cada imóvel afetado muda de slug, e a antiga responde 301 sozinha
  (`redirectCanonicoDoImovel`);
- o próximo cadastro com "Bela Vista da Laga" grava "Bela Vista da Lagoa".

Spec: `docs/superpowers/specs/2026-12-11-seo-local-fase1-design.md`.
Mapa montado do banco em 11/12/2026 (todos os status).

## Antes de rodar

- A migration `0072_bairros_canonicos` precisa estar aplicada (já está em produção desde 2026-12-11; registro em `supabase/migrations/aplicadas-em-producao/20261211180300__0072_bairros_canonicos.sql`).
- **Develop e produção dividem o mesmo banco.** Rodar aqui vale para os dois.
- **Revise o mapa com a imobiliária piloto.** Ele é proposta, não fato: quem sabe se "Costa
  Leste" e "Condomínio Costa Leste" são o mesmo lugar é quem vende lá. As linhas
  marcadas `A CONFIRMAR` ficam comentadas e não mudam nada até alguém decidir.
- Idempotente: canônico e alias entram com `on conflict do nothing`, e o
  `update` só toca imóvel cuja grafia ainda não é a canônica.
- Troque `<slug>` pelo slug da imobiliária, nas quatro ocorrências. Slug que
  não existe não muda nada, mas o de **outra imobiliária altera os dados dela**:
  confira antes de rodar.
- Rode no SQL Editor do Supabase, o bloco inteiro de uma vez (a função
  `pg_temp.slug` só existe dentro da mesma sessão).

## Decisões do mapa

| Caso | Decisão |
|---|---|
| Caixa, espaço e acento ("Bela vista da lagoa ") | mesma grafia canônica |
| Erro de digitação ("BELA VISTA DA LAGA") | alias do canônico |
| Título no campo ("CASA BAIRRO SANTA HELENA", "CASA SANTA RITA") | alias do bairro que o título cita |
| Fase de loteamento ("Nova Três Lagoas 2", "Jardim dos Ipês 3") | bairro próprio, como já era: juntar apagaria uma diferença real |
| Condomínio × bairro ("Condomínio Costa Leste" × "Costa leste") | A CONFIRMAR |
| Rua no campo ("Avenida Sobral") | A CONFIRMAR: falta o bairro de verdade, só a imobiliária piloto sabe |
| Acento acrescentado ("Jardim Brasília", "Jardim das Américas") | aplicado; conferir a grafia oficial |

## SQL

```sql
begin;

-- Mesma regra de `slugify` (shared/utils/property-url.ts): sem acento,
-- minúsculo, hífen entre palavras. Precisa bater com o JS, ou o alias gravado
-- aqui nunca casa com a URL que o site gera.
create or replace function pg_temp.slug(t text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(lower(translate(coalesce(t, ''),
    'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
    'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn')), '[^a-z0-9]+', '-', 'g'), '(^-+|-+$)', '', 'g')
$$;

create temp table mapa (canonico text not null, grafia text not null) on commit drop;

-- bairros:inicio
insert into mapa (canonico, grafia) values
  -- Bela Vista da Lagoa: oito grafias e um erro de digitação
  ('Bela Vista da Lagoa', 'Bela Vista da Lagoa'),
  ('Bela Vista da Lagoa', 'BELA VISTA DA LAGA'),
  -- Bosque das Araras
  ('Bosque das Araras', 'Bosque das Araras'),
  ('Bosque das Araras', 'bairro Bosque das Araras'),
  ('Bosque das Araras', 'CASA BOSQUE DAS ARARAS'),
  -- título de anúncio no campo bairro
  ('Santa Helena', 'Santa Helena'),
  ('Santa Helena', 'CASA BAIRRO SANTA HELENA'),
  ('Mais Parque', 'Mais Parque'),
  ('Mais Parque', 'CASA MAIS PARQUE'),
  ('Nova Europa', 'Nova Europa'),
  ('Nova Europa', 'CASA NOVA EUROPA'),
  ('Nova Três Lagoas', 'Nova Três Lagoas'),
  ('Nova Três Lagoas', 'CASA NOVA TRÊS LAGOAS'),
  ('Santa Júlia', 'SANTA JULIA'),
  ('Santa Júlia', 'CASA SANTA JULIA'),
  ('Santa Rita', 'SANTA RITA'),
  ('Santa Rita', 'CASA SANTA RITA'),
  ('Vila Alegre', 'VILA ALEGRE'),
  ('Vila Alegre', 'Casa Vila Alegre'),
  ('Villa Dumont', 'TERRENO VILLA DUMONT'),
  ('Condomínio Terras do Jupiá', '| CONDOMÍNIO TERRAS DO JUPIÁ'),
  -- Jardim dos Ipês e as fases (cada fase segue bairro próprio)
  ('Jardim dos Ipês', 'Jardim dos Ipês'),
  ('Jardim dos Ipês 2', 'Jardim dos Ipês 2'),
  ('Jardim dos Ipês 3', 'Jardim dos Ipes3'),
  ('Jardim dos Ipês 3', 'CASA JARDIM IPÊ 3'),
  ('Jardim dos Ipês 4', 'Jardim dos Ipês 4'),
  ('Nova Três Lagoas 2', 'Nova Três Lagoas 2'),
  ('Nova Três Lagoas III', 'NOVA TRÊS LAGOAS III'),
  -- Jardim Alvorada
  ('Jardim Alvorada', 'Jardim alvorada'),
  ('Jardim Alvorada', 'jd alvorada'),
  -- só caixa alta / acento (conferir a grafia oficial)
  ('Alto da Boa Vista', 'ALTO DA BOA VISTA'),
  ('Jardim Brasília', 'JARDIM BRASILIA'),
  ('Jardim Carandá', 'JARDIM CARANDA'),
  ('Jardim das Américas', 'JARDIM DAS AMERICAS'),
  ('Jardim Flamboyant', 'JARDIM FLAMBOYANT'),
  ('Jardim Novo Aeroporto', 'JARDIM NOVO AEROPORTO'),
  ('Interlagos', 'INTERLAGOS'),
  ('Paranapunga', 'PARANAPUNGA'),
  ('Setsul', 'SETSUL'),
  ('Santa Luzia', 'SANTA LUZIA'),
  ('Santos Dumont', 'SANTOS DUMONT'),
  ('Colinos', 'COLINOS'),
  ('Condomínio Alto Capivari', 'CONDOMÍNIO ALTO CAPIVARI'),
  ('Condomínio Cartagena', 'CONDOMINIO CARTAGENA'),
  ('Condomínio Edifício Jacarandá', 'CONDOMÍNIO EDIFÍCIO JACARANDÁ'),
  ('Condomínio Village', 'Condominio village'),
  ('Condomínio Torres D’Italia', 'Condomínio Torres D’Italia'),
  -- já limpos: entram para a lista do painel ficar completa
  ('Jardim Guaporé', 'Jardim Guaporé'),
  ('Jardim Moçambique', 'Jardim Moçambique'),
  ('Jardim Morumbi', 'Jardim Morumbi'),
  ('Jardim Paineiras', 'Jardim Paineiras'),
  ('Jardim Progresso', 'Jardim Progresso'),
  ('Maresias', 'Maresias'),
  ('Nova Alvorada', 'Nova Alvorada'),
  ('Nova Americana', 'Nova Americana'),
  ('Vila Haro', 'Vila Haro'),
  ('Vila Nova', 'Vila Nova'),
  ('Vila Piloto', 'Vila piloto')
  -- A CONFIRMAR (descomente a linha escolhida, com vírgula, depois da decisão):
  -- ('Costa Leste', 'Costa leste'), ('Costa Leste', 'CONDOMINIO COSTA LESTE')            -- condomínio = bairro?
  -- ('Duetto', 'DUETTO'), ('Duetto', 'DUETTO IGUATEMI')                                  -- mesmo empreendimento?
  -- ('Lapa', 'LAPA'), ('Lapa', 'PRAIA DA LAPA')                                          -- mesmo lugar?
  -- ('Parque São Carlos', 'PARQUE SÃO CARLOS'), ('Parque São Carlos', 'São Carlos')      -- mesmo bairro?
  -- ('Jardim das Palmeiras', 'Jardim das Palmeiras'), ('Jardim das Palmeiras', 'JARDIM PALMEIRAS') -- mesmo bairro?
  -- ('Montanini', 'MONTANINI'), ('Montanini', 'Montanine')                               -- qual é a grafia certa?
  -- ('?', 'IPÊ'), ('?', 'CASA A VENDA IPÊ I')                                            -- Jardim dos Ipês ou fase I?
  -- ('?', 'AV CAPITAO OLINTO MANCINI'), ('?', 'Avenida Sobral')                          -- rua: qual é o bairro?
  -- ('?', 'Casa residencial à venda – Próxima à Lagoa Maior')                            -- qual é o bairro?
;
-- bairros:fim

-- 1. Bairros canônicos.
insert into public.neighborhoods (tenant_id, name, slug)
select distinct t.id, m.canonico, pg_temp.slug(m.canonico)
from mapa m cross join public.tenants t
where t.slug = '<slug>'
on conflict (tenant_id, slug) do nothing;

-- 2. Aliases: toda grafia cujo slug não é o do próprio canônico.
insert into public.neighborhood_aliases (tenant_id, alias_slug, neighborhood_id)
select n.tenant_id, pg_temp.slug(m.grafia), n.id
from mapa m
join public.tenants t on t.slug = '<slug>'
join public.neighborhoods n on n.tenant_id = t.id and n.slug = pg_temp.slug(m.canonico)
where pg_temp.slug(m.grafia) <> n.slug
on conflict (tenant_id, alias_slug) do nothing;

-- 3. Regrava o campo dos imóveis (todos os status: vendido também aparece
--    na página de 410 e no painel). Só onde a grafia ainda não é a canônica.
update public.properties p
set neighborhood = n.name
from public.tenants t, public.neighborhoods n
where t.slug = '<slug>'
  and p.tenant_id = t.id
  and n.tenant_id = t.id
  and p.neighborhood is distinct from n.name
  and (
    pg_temp.slug(p.neighborhood) = n.slug
    or exists (
      select 1 from public.neighborhood_aliases a
      where a.tenant_id = t.id and a.neighborhood_id = n.id and a.alias_slug = pg_temp.slug(p.neighborhood)
    )
  );

commit;
```

## Conferir depois

```sql
-- Grafias que sobraram (devem ser só as A CONFIRMAR):
select p.neighborhood, count(*)
from public.properties p join public.tenants t on t.id = p.tenant_id
where t.slug = '<slug>'
  and not exists (select 1 from public.neighborhoods n where n.tenant_id = t.id and n.name = p.neighborhood)
group by 1 order by 1;
```

O cache público é de 60 s: depois disso, o sitemap e o llms.txt já saem com os
bairros novos. As URLs de imóvel mudam de slug; a antiga responde 301.
