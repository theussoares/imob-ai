# SEO da Olmi: textos próprios, horário e Perfil do Google

Carrega no banco os textos de título, descrição, H1 e introdução que a Olmi
mandou no handoff de SEO de 02/12. Não existe tela para isso: os textos entram
por SQL, uma vez, e a Olmi pede troca a quem mantém o sistema.

## Antes de rodar

- A migration `0066_tenants_seo.sql` precisa estar aplicada. Sem as colunas
  `seo_pages`, `opening_hours` e `google_business_url`, o `update` falha.
- **Develop e produção dividem o mesmo banco.** Rodar aqui vale para os dois
  ambientes de uma vez. Isso é inofensivo enquanto o código novo não está no ar:
  a coluna é lida só por quem já a conhece.
- Idempotente: o `update` troca a coluna inteira pelo mesmo valor, então rodar
  duas vezes dá o mesmo resultado. Para mudar um texto, edite o JSON e rode de
  novo; chaves que você tirar do JSON somem do banco.
- Rode no SQL Editor do Supabase.

## Textos (`seo_pages`)

As chaves são `home` e os slugs das cinco listagens. `{total}` na description de
`a-venda` vira a contagem ao vivo de imóveis da página; é por isso que não há
número fixo ali (o handoff dizia 99, que envelheceria no primeiro anúncio novo).

Os marcadores são comentários SQL e ficam **fora** do literal: um comentário
dentro das aspas viraria texto e quebraria o JSON. Entre eles está o literal
SQL inteiro, com as aspas externas; dentro dele a aspa simples é escrita `''`. O
teste `test/shared/seo-olmi-runbook.test.ts` lê esse trecho e confere que o JSON
passa pelo `sanitizeSeoPages` sem perder nada (texto acima do teto seria cortado
em silêncio). Não mude os marcadores.

```sql
update public.tenants
set seo_pages =
-- seo_pages:inicio
'{
  "home": {
    "title": "Imobiliária em Três Lagoas | Casas, Apartamentos e Terrenos | OLMI",
    "description": "OLMI Imóveis: casas, apartamentos, terrenos e aluguéis em Três Lagoas/MS. Veja fotos e valores e fale direto com o corretor pelo WhatsApp."
  },
  "a-venda": {
    "title": "Imóveis à Venda em Três Lagoas | Casas, Apartamentos e Terrenos | OLMI",
    "description": "{total} imóveis à venda em Três Lagoas/MS, de terrenos a casas de alto padrão. Filtre por bairro e valor e fale com a OLMI no WhatsApp.",
    "h1": "Imóveis à venda em Três Lagoas",
    "intro": "A OLMI Imóveis reúne casas, sobrados, apartamentos, terrenos e ranchos à venda em Três Lagoas, nos bairros mais procurados da cidade, como Jardim dos Ipês, Jardim Morumbi, Nova Três Lagoas e Mais Parque, e em condomínios como o Duetto. Cada anúncio traz fotos, metragem, quartos, suítes, vagas e o valor atualizado, e um corretor acompanha a visita e a negociação até a documentação. Use os filtros de bairro, tipo, quartos e valor ou chame no WhatsApp se não encontrar o imóvel ideal: avisamos quando ele aparecer."
  },
  "casas-a-venda": {
    "title": "Casas à Venda em Três Lagoas/MS | 2, 3 e 4 Quartos | OLMI Imóveis",
    "description": "Casas à venda em Três Lagoas com 2, 3 e 4 quartos, piscina e área gourmet. Veja fotos, valores e agende sua visita com a OLMI.",
    "h1": "Casas à venda em Três Lagoas",
    "intro": "Procurando casa para comprar em Três Lagoas? Aqui estão casas de 2, 3 e 4 quartos, com opções simples para o primeiro imóvel e residências de alto padrão com suítes, piscina e área gourmet. Compare metragem, valor e bairro e fale com a OLMI para marcar a visita."
  },
  "para-alugar": {
    "title": "Imóveis para Alugar em Três Lagoas/MS | Casas e Apartamentos | OLMI",
    "description": "Casas, apartamentos e salas para alugar em Três Lagoas/MS. Veja valores, fotos e fale com a OLMI no WhatsApp para alugar com segurança.",
    "h1": "Imóveis para alugar em Três Lagoas",
    "intro": "Veja casas, apartamentos, barracões e salas para alugar em Três Lagoas. Todos os anúncios têm valor mensal, metragem e fotos. Tem dúvida sobre documentos e garantia (fiador, seguro fiança ou título de capitalização)? Fale com a OLMI antes de visitar."
  },
  "casas-para-alugar": {
    "title": "Casas para Alugar em Três Lagoas/MS | OLMI Imóveis",
    "description": "Casas para alugar em Três Lagoas com 1, 2 e 3 quartos. Valores, fotos e atendimento direto pelo WhatsApp com a OLMI Imóveis.",
    "h1": "Casas para alugar em Três Lagoas",
    "intro": "Casas para alugar em Três Lagoas de 1 a 3 quartos, em bairros como Santa Julia, Jardim Palmeiras e Jardim Paineiras. Confira o valor mensal de cada imóvel e agende a visita pelo WhatsApp."
  },
  "terrenos-a-venda": {
    "title": "Terrenos à Venda em Três Lagoas/MS | Lotes a partir de R$ 25 mil | OLMI",
    "description": "Terrenos e lotes à venda em Três Lagoas, de 250 a 560 m², em bairros como Jardim dos Ipês, Santa Helena e Jardim Vila Verde. Fale com a OLMI.",
    "h1": "Terrenos à venda em Três Lagoas",
    "intro": "Lotes em loteamentos abertos e em condomínio para quem quer construir em Três Lagoas. Compare metragem e valor de cada terreno, confira o bairro e fale com a OLMI para tirar dúvidas sobre documentação e financiamento."
  }
}'
-- seo_pages:fim
  ::jsonb
where slug = 'olmi';
```

## Horário e Perfil do Google (aguardam confirmação)

Os dois `update`s abaixo ficam **comentados**: dependem do endereço e do horário
confirmados pela Olmi (ponto aberto 1 do handoff). Publicar horário errado no
JSON-LD é pior do que não publicar, porque o Google o mostra como fato no
resultado da marca. Preencha os valores, descomente e rode.

```sql
-- update public.tenants
-- set opening_hours = '[
--   {"days": ["Mo", "Tu", "We", "Th", "Fr"], "opens": "08:00", "closes": "18:00"}
-- ]'::jsonb
-- where slug = 'olmi';

-- update public.tenants
-- set google_business_url = 'https://...'  -- só https; outro esquema é descartado
-- where slug = 'olmi';
```

Dias usam as siglas do schema.org (`Mo` a `Su`). Os valores acima são exemplo de
formato, não o horário da Olmi.

## Verificar

```sql
select jsonb_object_keys(seo_pages) from public.tenants where slug = 'olmi';
```

Devem sair as seis chaves. O site cacheia o tenant por 60 s; depois disso a
home e as listagens já mostram os textos.

## O que não é SQL

- **E-mail:** o e-mail pessoal que aparece no rodapé hoje sai no trecho do
  resultado da marca. A Olmi troca no cadastro por um e-mail institucional. O
  `data-nosnippet` do rodapé ajuda, mas a troca é o que resolve.
- **Primeiro parágrafo da home:** a Olmi põe "imobiliária em Três Lagoas" no
  `heroSubtitle` (cadastro, Meu site). A home não tem H1 nem intro próprios.
- **Depois do deploy:** a Olmi cria ou ajusta o Perfil da Empresa no Google e
  envia o sitemap e pede reindexação no Search Console. Só então preencha
  `google_business_url`.
- **Texto envelhece:** "a partir de R$ 25 mil", "de 250 a 560 m²", "1, 2 e 3
  quartos" e os bairros citados descrevem o acervo de 02/12 e não se atualizam
  sozinhos. Quem mantém é a Olmi; para trocar, edite o JSON e rode de novo.
