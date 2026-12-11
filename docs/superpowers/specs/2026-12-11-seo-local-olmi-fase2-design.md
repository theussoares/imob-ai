# SEO local, fase 2 — conteúdo premium por imobiliária

Continuação de `2026-12-11-seo-local-olmi-fase1-design.md`. Cliente de referência: OLMI
Imóveis (Três Lagoas/MS). Tudo aqui é recurso do template, ligado por imobiliária.

## Motivo

A fase 1 limpou os dados. Falta o que dá ao Google e à pessoa motivo para escolher a página
da imobiliária e não a de um portal: página do programa habitacional na cidade, quem é o
corretor, o que clientes reais disseram, e páginas de bairro e categoria que digam algo além
da lista de cards. Hoje bairro e categoria têm uma frase de abertura; o imóvel não aponta para
o bairro dele; o título carrega a marca duas vezes quando o nome do tenant tem "|".

## O que o código já fazia (evidência antes de mudar)

| Pedido do handoff | Estado encontrado |
| --- | --- |
| RealEstateAgent na home e no Sobre | Já existe (`shared/utils/tenant-jsonld.ts`, mesmo `@id` nas duas). Só ganha `areaServed`. |
| BreadcrumbList em imóvel, listagem e bairro | Já existe nos três. O do imóvel parava na pretensão, sem tipo nem bairro. |
| Página do corretor | `/quem-somos` existe, em blocos, atrás do recurso `about`. Não precisa de rota nova. |
| Marca duplicada no título | `app.vue` faz `${título} · ${tenant.name}`; o nome da OLMI no banco é "OLMI Imóveis \| Imobiliária em Três Lagoas". |
| Endereço com bairro no imóvel | `PostalAddress` do schema.org não tem campo de bairro. Ver decisões. |
| Disponibilidade quando vendido | Vendido/alugado responde 410 sem JSON-LD (spec 2026-12-02). Não há o que marcar. |

## Escopo

Cada seção tem o **seu** recurso em `tenant_features` (`mcmv`, `avaliacoes`, `corretor_home`,
`guia_bairros`; mapa em `PREMIUM_SECTION_FEATURE`) e um interruptor em `tenants.premium_site`
(o cliente pode desligar o que contratou). O payload público carrega o valor **efetivo**:
seção vale só ligada no painel E contratada; sem isso ela sai desligada e o conteúdo dela
zerado, como `portalEnabled` já faz.

1. **Página Minha Casa Minha Vida** (`/minha-casa-minha-vida`). Texto, faixas e perguntas
   vêm do painel; a data de conferência das faixas é obrigatória e aparece na página com o
   link do programa no gov.br. Imóveis elegíveis vêm do campo novo "aceita MCMV" do imóvel.
   O parágrafo de abertura usa dado real da carteira (quantos, faixa de preço, bairros com
   link). Sem faixa ou sem data, a página não existe (404) — não publicamos valor sem data.
2. **Avaliações** (`tenant_reviews`). Cadastro manual no painel com situação
   (pendente / publicada / oculta). Seção na home e no Quem somos só com publicadas; sem
   nenhuma, a seção não aparece. Botão "Avaliar no Google" com o link do cliente.
3. **Chamada do corretor na home**: foto, nome, CRECI, texto curto e link para o Quem somos.
4. **Bloco de vídeo do Instagram** no Quem somos, carregado só no clique. É bloco do Quem
   somos (recurso `about`, já pago), não do pacote premium: depender de dois recursos
   para um bloco esconderia o vídeo de quem desligou todas as seções premium.
5. **Guia do bairro e da categoria**: bloco gerado da carteira (quantos imóveis, faixa de
   preço por finalidade, tipos, outros bairros com link).
6. **Trilha do imóvel** (para todos, é correção): Início › tipo ou pretensão › bairro › código,
   com o degrau de tipo e o de bairro só quando a página deles existe.
7. **Marca no título** (para todos, é correção): o sufixo usa só o trecho antes de " | ".
8. Painel: `/admin/site-premium` (seções, MCMV, chamada do corretor, link de avaliação,
   moderação das avaliações) e o campo "aceita MCMV" nos formulários de imóvel.

## Fora do escopo, por decisão

- **Importar avaliações do Perfil da Empresa no Google.** A API de reviews do GBP exige
  OAuth do dono do perfil e acesso aprovado pelo Google. A tabela já tem `source`, e a
  importação entra depois gravando `source = 'google'` e situação pendente.
- **`Review`/`AggregateRating` no JSON-LD.** Avaliação de uma empresa no próprio site é
  "self-serving" para o Google e não gera estrelas no resultado. Marcar só serviria para
  prometer o que não aparece.
- **`FAQPage`** na página MCMV: o Google só mostra para sites de governo e saúde (decisão já
  registrada em 2026-12-02).
- **Tabela oficial de faixas no código.** Faixas mudam por portaria; número fixo no template
  ficaria errado para todo cliente ao mesmo tempo. Cada imobiliária confere e data.
- **Rota própria do corretor** (`/corretor/:nome`). O Quem somos já é essa página.
- Editar isto no `/gestao`: as telas de site ainda moram no `/admin`.

## Decisões

| Decisão | Alternativa descartada | Motivo |
| --- | --- | --- |
| Uma linha de `tenant_features` por seção + interruptor no painel | Um recurso `premium` só para o pacote | Pedido do Matheus (11/12): vender seção avulsa. As seções premium são lidas numa consulta só (`recursosLigados`), sem custo extra por seção na resolução do tenant. O interruptor deixa o cliente esconder seção sem mexer no que é cobrado. |
| Configuração num jsonb `tenants.premium_site`, saneado na leitura | Uma coluna por campo | Mesmo padrão de `seo_pages`/`about_content`; a fase 3 acrescenta seções sem migration. |
| Valor efetivo colapsado no payload | Campo `premiumEnabled` separado | "Tem o pacote mas desligou" é informação comercial; de fora os casos ficam iguais. |
| Avaliações em tabela só do servidor (`revoke all` de anon e authenticated) | Ler pela anon key com RLS | Tabela com dado de pessoa (nome do autor); o servidor lista colunas e filtra `approved`. |
| Nome do autor abreviado na página ("Maria S.") | Nome completo | Menos dado pessoal exposto, e é o suficiente para a prova social. |
| Vídeo do Instagram por clique (fachada) | `<iframe>` direto ou `embed.js` | O iframe grava cookie do Meta ao abrir a página; com a fachada, nada é pedido ao Instagram até o clique. Política de privacidade atualizada. |
| Bairro do imóvel em `containedInPlace` | Bairro em `streetAddress` ou `addressLocality` | `PostalAddress` não tem bairro; pôr no campo de rua ou cidade seria dado errado. |
| Sem nota média na seção de avaliações | Média das publicadas | A lista é a que a imobiliária escolheu publicar; a média dela leria como a nota da empresa. A nota real fica no Google, com link. |
| Editor no `/admin/site-premium`, lendo a configuração crua | Editar pelo tenant em memória | O payload público vem zerado quando tudo está desligado; editar dali apagaria o texto guardado. |
| Trilha por endpoint pequeno sobre o cache do catálogo | Carregar o catálogo no SSR do imóvel | O catálogo no HTML da página mais aberta no celular; o cache `properties:cards` já existe. |
| Marca do título = trecho antes de " \| " | Só corrigir o nome da OLMI no banco | Os dois: o runbook corrige a OLMI, o código protege o próximo cliente que fizer igual. |

## Material do cliente (pendente)

- Faixas do MCMV conferidas e a data, texto de abertura, perguntas reais.
- Quais imóveis aceitam MCMV.
- Foto, texto e CRECI do corretor; links de vídeos do Instagram.
- Avaliações reais (nome, nota, texto, data) e o link "escrever avaliação" do Google.

## Testes

- `premium_site`: saneador (seções, datas, faixas, links), colapso por seção sem recurso (`premiumEfetivo`).
- Avaliações: só publicadas saem, colunas explícitas, nome abreviado, escopo por tenant.
- Resumo de catálogo e trilha do imóvel: contagem, faixa de preço, bairro sem página.
- MCMV: elegibilidade, 404 sem data/faixa, sitemap e llms.txt só com a página ativa.
- Grants: `premium_site` e `accepts_mcmv` no grant do anon; tabela nova fora.
- Marca do título.
