# SEO do handoff da Olmi: textos por tenant, imóvel encerrado e links rastreáveis

**Data:** 2026-12-02
**Origem:** handoff de SEO da Olmi (02/12), com dados do Search Console. A meta
dele é o CTR das cinco listagens acima de 4% em 60 dias. Hoje vai de 1,1% a 6%.

## Motivo

O handoff pede títulos, descrições e textos próprios para a home e para cinco
listagens, além de correções de rastreio. Quase todo o texto é da Olmi, mas o
código atende todos os tenants. Escrever "Três Lagoas" num `.vue` publicaria a
Olmi no site dos outros clientes. Por isso entram duas camadas: um texto padrão
melhor, gerado para todos, e um texto próprio por tenant e por página, que
substitui o padrão quando existe.

Comparado com o código, o handoff tem itens que já estão atendidos e itens que
esbarram em decisões anteriores. A seção "Itens do handoff" diz o destino de
cada um.

## Escopo

| Frente | O que muda | Quem vê |
|---|---|---|
| A. Textos padrão | título da home com cidade; título de listagem com UF | todos os tenants |
| B. Texto próprio | coluna `tenants.seo_pages`; textos da Olmi gravados nela | só quem tiver texto gravado |
| C. Imóvel encerrado | vendido ou alugado responde 410 com uma página útil | todos |
| D. Links rastreáveis | todo imóvel de uma lista vira `<a>` no HTML, não só os 12 do primeiro lote | todos |
| E. Página da cidade sai | `/imobiliaria-{cidade}` redireciona (301) para `/` | todos |
| F. Dados estruturados | horário e Perfil do Google no `RealEstateAgent` | quem preencher |
| G. Rodapé | contato com `data-nosnippet` | todos |

**Fora do escopo, por decisão:**

- **Rotas tipo + bairro** (`/imoveis/casas-a-venda/jardim-dos-ipes`). A spec
  [2026-08-25-urls-seo](2026-08-25-urls-seo-design.md) já descartou essas rotas
  para não gerar página com pouquíssimo conteúdo. As páginas por bairro já
  existem em `/imoveis/bairro/{slug}`, com piso de 3 imóveis. Os seis bairros do
  handoff ganham presença por elas, e por texto próprio quando houver (ver B).
- **`LocalBusiness` ao lado do `RealEstateAgent`.** `RealEstateAgent` já é
  subtipo de `LocalBusiness`, e declarar os dois apresenta a mesma empresa duas
  vezes ao buscador.
- **`FAQPage`.** Desde agosto de 2023, o Google só exibe resultado de FAQ para
  sites de governo e de saúde. Para uma imobiliária, o ganho seria nulo.
- **Tela para editar os textos.** O `/admin` está sendo descontinuado, e a tela
  vai para o `/gestao` numa entrega própria. Nesta, os dados entram por SQL
  (ver B e F).
- **Ações no Google** (Perfil da Empresa, "Validar a correção", pedidos de
  indexação). São ações de conta, feitas por quem administra a Olmi no Google,
  e só depois do deploy.

## Decisões e o porquê

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Padrão gerado para todos + texto próprio por tenant | só texto próprio | os outros tenants também ganham título com cidade; a Olmi recebe o texto exato do handoff |
| Texto próprio numa coluna `jsonb` em `tenants` | tabela `tenant_seo_pages` | são poucas páginas por tenant, lidas junto com o tenant que o middleware já carrega e cacheia; uma tabela pediria outra query por página |
| Texto próprio substitui o título inteiro, sem o "· Marca" do template | manter o template | os títulos do handoff já terminam em "OLMI" e sairiam com a marca duas vezes |
| `{total}` como marcador na descrição | número fixo no texto | "99 imóveis" envelhece no primeiro imóvel novo; o handoff mesmo aponta isso (ponto aberto 3) |
| Encerrado responde 410 com página útil | 301 para a listagem | o Google costuma tratar redirecionamento para página genérica como soft 404, e a pessoa não fica sabendo o que houve com o imóvel |
| Encerrado responde 410 com página útil | manter 404 | quem chega por link antigo de WhatsApp ou de anúncio vê erro e vai embora |
| Rascunho responde 410 com página genérica, sem tipo nem bairro | 404 | o `/gestao` orienta trocar para rascunho em vez de excluir (`server/utils/gestao-imoveis.ts`), então rascunho é como imóvel publicado sai do ar; sem detalhes porque um rascunho que nunca foi publicado não pode antecipar o anúncio |
| Excluído de vez continua 404 | exclusão lógica | trocar a exclusão do `/admin` e do `/gestao` é outro projeto |
| Sem flag em `tenant_features`: vai a todos os tenants | flag `seo` ligada para a Olmi | decisão do usuário (02/12). A regra de flag existe para recurso aparecer a todos sem querer; aqui, mudar o site público de todos é o objetivo, e a meta é a Olmi em produção |
| Página da cidade vira 301 para a home | manter as duas | Search Console (3 meses, buscas com "imobili"): home com 340 impressões e 78 cliques, página da cidade com 29 e 11. As duas estão perto da posição 30, disputando a mesma busca |
| Lista de links do restante do catálogo dentro de `<details>` | paginação com `?lote=N` | a paginação acumulada pede regra de canonical para página que é superconjunto de outra; links num `<details>` fechado são rastreados igual e não mudam a tela |

## A. Textos padrão (todos os tenants)

**Home**, quando o tenant tem cidade:

- `title`: `hubTitulo(cidade, uf)`, que gera `Imobiliária em {Cidade} - {UF}`.
  O `titleTemplate` acrescenta `· {Marca}`.
- `description`: `hubDescricao(...)`, com a contagem real.

Os dois helpers já existem em `hub-local.ts` e passam para a home quando a
página da cidade sai (ver E). **Decisão minha:** o padrão não cita tipos de
imóvel. `hubDescricao` descartou "casas, apartamentos e terrenos" de propósito,
porque seria uma promessa falsa para quem só trabalha com aluguel. Quem quiser
citar os tipos, como a Olmi, faz isso por texto próprio (B).

Hoje a description da home é o `heroSubtitle`, que é um slogan, e o título é o
`heroTitle`, que também é o H1. O H1 continua sendo o `heroTitle`.

Sem cidade, a home continua como está.

**Listagens** (`/imoveis/{categoria}`): `title` passa a `{Categoria} em
{Cidade}/{UF}`. A description gerada continua com a contagem ao vivo, como hoje.

`hub-local.ts` já tem helpers de cidade e UF (`hubLugar`, `hubMarca`). Eles
devem ser reaproveitados, não copiados.

## B. Texto próprio por tenant

**Coluna:** `tenants.seo_pages jsonb not null default '{}'`.

```jsonc
{
  "home":          { "title": "...", "description": "..." },
  "a-venda":       { "title": "...", "description": "...", "h1": "...", "intro": "..." },
  "casas-a-venda": { ... },
  "bairro:jardim-dos-ipes": { ... }
}
```

- **Chave:** `home`, o slug da categoria (o mesmo de `categorySlug`) ou
  `bairro:{slug}`. Chave que não corresponde a nenhuma página existente é
  ignorada. Não cria rota.
- **Campos**, todos opcionais e todos texto puro:
  - `title`: substitui o título inteiro, sem template;
  - `description`;
  - `h1`;
  - `intro`: parágrafos separados por linha em branco.

  Campo ausente cai no padrão gerado, campo a campo.
- **`{total}`** em `description` e `intro` vira a contagem ao vivo daquela
  página.
- **Renderização em texto, nunca `v-html`.** A coluna é gravada por SQL hoje e
  por tela amanhã. HTML ali seria XSS no site público.
- A home não ganha `h1` nem `intro` próprios. O H1 continua sendo o
  `heroTitle`, e o "imobiliária em Três Lagoas" no primeiro parágrafo é o
  `heroSubtitle` da Olmi, editado no cadastro, sem código.

**Leitura:** a coluna entra em `TENANT_PUBLIC_SELECT` e no modelo `Tenant` como
`seoPages`. É conteúdo público, já que tudo nela vai para o HTML. Ainda assim,
precisa de um parser em `shared/` que valide a forma e descarte o que não
reconhece. O banco aceita qualquer `jsonb`, e a página não pode quebrar por um
campo malformado.

**Escrita:** a migration cria a coluna, vazia. Os textos da Olmi vão num SQL à
parte, em `docs/runbooks/`, rodado uma vez no SQL Editor. Não vão na
migration, porque ela também roda num banco limpo, onde a Olmi não existe.

**Textos da Olmi:** os do Apêndice, copiados do handoff, com duas adaptações:

- a description de `/imoveis/a-venda` usa `{total}` no lugar de "99";
- os títulos entram como o handoff os escreveu, terminando em "OLMI".

São seis chaves: `home` e cinco listagens. O handoff não traz texto de bairro,
então nenhuma chave `bairro:` entra agora.

## C. Imóvel encerrado (410)

**Hoje:** `getPropertyByCodeWithCaptador` filtra `status = 'active'`. Vendido,
alugado e rascunho dão 404, e a página de detalhe mostra erro.

**Depois:**

| status | resposta | página |
|---|---|---|
| `active` | 200 | detalhe, como hoje |
| `sold` / `rented` | 410 | "Este imóvel foi vendido / alugado", imóveis semelhantes e CTA para a listagem da pretensão |
| `draft` | 410 | "Este imóvel não está mais disponível" e link da listagem da pretensão; sem tipo, bairro nem semelhantes |
| inexistente (excluído) | 404 | erro, como hoje |

- **O que a página do encerrado mostra:** tipo, quartos, bairro, cidade e o
  status. **Não mostra** preço, fotos, descrição nem corretor. O valor de um
  negócio fechado não é informação de vitrine, e a página só precisa dizer o
  que o link era.
- **Leitura nova no repository,** com colunas listadas explicitamente e
  `tenant_id` no `where`, passando pelo mapper. Ela devolve um modelo próprio
  e enxuto (por exemplo, `PropertyEncerrado`), não `Property`. Assim fica
  impossível vazar campo pelo caminho de sempre. A função entra no guardrail
  (`public-payload-guardrail.test.ts`).
- **Semelhantes:** reaproveitar `similarProperties` com o encerrado como
  referência. Tipo, pretensão, bairro e quartos bastam.
- **Slug divergente:** sem 301. A página responde 410 em qualquer slug, porque
  redirecionar algo que vai sair do índice não ajuda ninguém.
- **Imóvel alugado que volta a `active`:** volta a responder 200 sem nada
  especial. O Google rastreia de novo.
- **URL antiga `/imovel/{codigo}`:** `server/middleware/00-legacy-urls.ts` só
  resolve imóveis ativos. Para código fora da lista, `legacyRedirectFor`
  devolve `null`, e a requisição segue para a rota `[slug]/[codigo]` com slug
  `imovel`, onde o 410 responde. Não precisa mudar o middleware, só conferir o
  caminho (plano, Task 7). Redirecionar para o slug canônico revelaria tipo e
  bairro de rascunho na URL.

**As cinco URLs do item 4,** a conferir no banco antes de fechar o item:

- `/casa-2-quartos-bela-vista-da-lagoa/LC-010`
- `/casa-3-quartos-nova-tres-lagoas/VD-63`
- `/casa-2-quartos-nova-europa/VD-055`
- `/casa-2-quartos-vila-nova/LC-009`
- `/casa-4-quartos-jardim/LC-007`

Se alguma foi excluída ou virou rascunho, C não a cobre.

## D. Links rastreáveis do catálogo

A home, `/imoveis/{categoria}` e `/imoveis/bairro/{slug}` mostram 12 cards por
lote (`CARDS_POR_LOTE`). O resto chega no payload, mas não vira `<a>` no HTML.
Assim, o rastreador só alcança esses imóveis pelo sitemap e pelo `ItemList` em
JSON-LD da categoria. Isso explica bem as 18 páginas "detectadas, mas não
indexadas", entre elas o VD-102, em destaque.

Abaixo do botão "Ver mais", um `<details>` fechado ("Todos os imóveis desta
lista") lista em texto o link de cada imóvel que ficou fora do lote visível:
título e bairro. São ~150 bytes por imóvel, contra os 479 KB de cards que o
lote evitou.

## E. Página da cidade sai

- `/imobiliaria-{cidade}` responde 301 para `/`, inclusive com cidade errada. É
  um redirect, não conteúdo, então não há duplicata infinita.
- Sai do sitemap, do rodapé (`AppFooter.vue`), da home e do `llms.txt`
  (`server/utils/markdown.ts`).
- O que ela tinha de útil (links para categorias e bairros) a home já tem
  (`catLinks` e `hoodLinks`). Nada precisa ser levado.
- Se `hub-local.ts` ficar só com helpers usados em A, o nome do arquivo e o
  `hubPath` são decisão de quem implementa.

## F. Dados estruturados

Duas colunas novas em `tenants`, as duas públicas e as duas preenchidas por SQL
nesta entrega:

- `opening_hours jsonb`: lista de `{ days: ['Mo', ...], opens: '08:00',
  closes: '18:00' }`. Vira `openingHoursSpecification`.
- `google_business_url text`: entra no `sameAs`, ao lado do Instagram.

Os valores da Olmi dependem do ponto aberto 1 do handoff (endereço e horário
confirmados). O SQL do runbook fica com eles comentados até a confirmação.

## G. Rodapé

O bloco `.foot-contacts` de `AppFooter.vue` ganha `data-nosnippet`, para o
e-mail e o telefone não saírem como descrição no resultado da marca. A troca do
e-mail da Olmi para um institucional é um dado do cadastro, feito no painel.

## Itens do handoff

| # | Item | Destino |
|---|---|---|
| 1 | Title e description da home | A + B |
| 2 | E-mail no snippet | G + troca de dado pela Olmi |
| 3 | Listagens com texto próprio | B (cinco chaves da Olmi) |
| 4 | 5 URLs com 404 | C. Viram 410; código irregular (`VD-63`/`VD-055`) é texto livre do corretor, não erro de rota |
| 5 | Detectadas, não indexadas | D. Canonical e `lastmod` no sitemap já existem |
| 6 | Redirect http→https | nenhuma ação |
| 7 | Dados estruturados | F; sem `LocalBusiness` e `FAQPage` (ver fora do escopo) |
| 8 | Páginas por bairro | já existem; texto próprio por `bairro:{slug}` em B |
| 9 | Contagens atualizadas | já atendido: SSR com contagem ao vivo e sitemap gerado a cada pedido |
| 10 | Imagem sem `alt` | já atendido nos cards; a imagem apontada é o logo do cabeçalho, com `alt=""` de propósito porque o link já tem o nome |
| 11 | Página da cidade | E |

**Critério de aceite revisado:**

- **404 = 0** não é meta alcançável. Cada venda gera um link encerrado, que
  passa a responder 410, e o Search Console agrupa 404 e 410 como "não
  encontrada". A meta passa a ser: nenhum 404 de imóvel que ainda existe no
  banco. Só o excluído de vez continua dando 404.
- **Páginas indexadas ≥ 124** e **CTR das listagens > 4%** continuam, medidos
  pela Olmi.

## Privacidade

Nada aqui coleta dado de visitante, grava cookie ou fala com terceiro. O link
do Perfil do Google é só um link. `privacidade.vue` não muda.

## Deixado para quem implementa

- Como desligar o `titleTemplate` quando há `title` próprio.
- Formato exato do parser de `seo_pages`, `opening_hours` e onde ele mora em
  `shared/`.
- Se o 410 sai pelo endpoint atual (`/api/properties/[code]`) ou por um
  endpoint próprio do encerrado.
- Testes: o parser e a resolução padrão/próprio com `{total}` (lógica pura); a
  leitura do encerrado no guardrail; o sitemap sem a página da cidade.

## Apêndice: textos da Olmi (handoff de 02/12, seção 2)

Literais, exceto o `{total}` marcado. Vão para `seo_pages` pelo SQL do runbook.

**`home`**
- title: `Imobiliária em Três Lagoas | Casas, Apartamentos e Terrenos | OLMI`
- description: `OLMI Imóveis: casas, apartamentos, terrenos e aluguéis em Três Lagoas/MS. Veja fotos e valores e fale direto com o corretor pelo WhatsApp.`

**`a-venda`**
- title: `Imóveis à Venda em Três Lagoas | Casas, Apartamentos e Terrenos | OLMI`
- description: `{total} imóveis à venda em Três Lagoas/MS, de terrenos a casas de alto padrão. Filtre por bairro e valor e fale com a OLMI no WhatsApp.` (o handoff dizia "99")
- h1: `Imóveis à venda em Três Lagoas`
- intro: `A OLMI Imóveis reúne casas, sobrados, apartamentos, terrenos e ranchos à venda em Três Lagoas, nos bairros mais procurados da cidade, como Jardim dos Ipês, Jardim Morumbi, Nova Três Lagoas e Mais Parque, e em condomínios como o Duetto. Cada anúncio traz fotos, metragem, quartos, suítes, vagas e o valor atualizado, e um corretor acompanha a visita e a negociação até a documentação. Use os filtros de bairro, tipo, quartos e valor ou chame no WhatsApp se não encontrar o imóvel ideal: avisamos quando ele aparecer.`

**`casas-a-venda`**
- title: `Casas à Venda em Três Lagoas/MS | 2, 3 e 4 Quartos | OLMI Imóveis`
- description: `Casas à venda em Três Lagoas com 2, 3 e 4 quartos, piscina e área gourmet. Veja fotos, valores e agende sua visita com a OLMI.`
- h1: `Casas à venda em Três Lagoas`
- intro: `Procurando casa para comprar em Três Lagoas? Aqui estão casas de 2, 3 e 4 quartos, com opções simples para o primeiro imóvel e residências de alto padrão com suítes, piscina e área gourmet. Compare metragem, valor e bairro e fale com a OLMI para marcar a visita.`

**`para-alugar`**
- title: `Imóveis para Alugar em Três Lagoas/MS | Casas e Apartamentos | OLMI`
- description: `Casas, apartamentos e salas para alugar em Três Lagoas/MS. Veja valores, fotos e fale com a OLMI no WhatsApp para alugar com segurança.`
- h1: `Imóveis para alugar em Três Lagoas`
- intro: `Veja casas, apartamentos, barracões e salas para alugar em Três Lagoas. Todos os anúncios têm valor mensal, metragem e fotos. Tem dúvida sobre documentos e garantia (fiador, seguro fiança ou título de capitalização)? Fale com a OLMI antes de visitar.`

**`casas-para-alugar`**
- title: `Casas para Alugar em Três Lagoas/MS | OLMI Imóveis`
- description: `Casas para alugar em Três Lagoas com 1, 2 e 3 quartos. Valores, fotos e atendimento direto pelo WhatsApp com a OLMI Imóveis.`
- h1: `Casas para alugar em Três Lagoas`
- intro: `Casas para alugar em Três Lagoas de 1 a 3 quartos, em bairros como Santa Julia, Jardim Palmeiras e Jardim Paineiras. Confira o valor mensal de cada imóvel e agende a visita pelo WhatsApp.`

**`terrenos-a-venda`**
- title: `Terrenos à Venda em Três Lagoas/MS | Lotes a partir de R$ 25 mil | OLMI`
- description: `Terrenos e lotes à venda em Três Lagoas, de 250 a 560 m², em bairros como Jardim dos Ipês, Santa Helena e Jardim Vila Verde. Fale com a OLMI.`
- h1: `Terrenos à venda em Três Lagoas`
- intro: `Lotes em loteamentos abertos e em condomínio para quem quer construir em Três Lagoas. Compare metragem e valor de cada terreno, confira o bairro e fale com a OLMI para tirar dúvidas sobre documentação e financiamento.`

> Atenção: "a partir de R$ 25 mil", "de 250 a 560 m²", "1, 2 e 3 quartos" e os
> bairros citados descrevem o acervo de 02/12 e não se atualizam sozinhos. Quem
> mantém o texto é a Olmi.
