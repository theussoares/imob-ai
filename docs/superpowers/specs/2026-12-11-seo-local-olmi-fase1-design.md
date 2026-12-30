# SEO local da Olmi, fase 1: dados e higiene do template

**Data:** 2026-12-11
**Origem:** handoff "SEO local + paridade de UI da OLMI Imóveis" (auditoria de
11/12, só leitura). Ele tem quatro fases; esta spec cobre a primeira. As fases
2 a 4 ganham spec própria.

## Motivo

A Olmi não aparece nas buscas locais. A base técnica existe (sitemap, llms.txt,
JSON-LD, 410 do encerrado, textos por tenant da spec de 02/12). O que falta é
dado limpo: o mesmo bairro digitado de oito jeitos, título de anúncio gravado
no campo bairro, quarto zerado em casa de três suítes. Página nova sobre dado
sujo só multiplica o problema, por isso a higiene vem antes.

## O que o código já fazia (conferido antes de escrever)

| Item do handoff | Situação no código |
|---|---|
| BreadcrumbList "só na demo" | Já existe no imóvel, na listagem, no bairro e no Quem somos (`ImovelAtivo.vue`). A Olmi está no mesmo deploy (migration 0025). Se o teste do Google não detectou, é deploy ou URL, não template. |
| H1 do imóvel em caixa alta | O H1 é "{Tipo} em {bairro}", e o `<title>` é composto (`propertyTitle`). A caixa alta vem do **bairro** cru. |
| Título longo da home | É dado da Olmi em `tenants.seo_pages` (runbook `seo-olmi.md`), não template. |
| Página sobre/corretor | Existe (`/quem-somos`, recurso `about`). Para a Olmi responde 404 porque o recurso está desligado ou vazio. |
| Página da cidade no breadcrumb | Saiu de propósito em 02/12 (301 para `/`). A home é a página da cidade. |
| Zero na ficha do imóvel | `propertySpecs` já esconde zero. O vazamento é só no `llms.txt`/markdown. |
| Sitemap do institucional com 1 URL | A landing é uma página só; a lista está completa. Falta o `llms.txt`. |
| "disponíveisna" | Não reproduzido: o template compilado (SSR e cliente) mantém o espaço. A frase passou para um `computed` mesmo assim. |
| Sufixo de marca longo no título | Vem do **dado**: `tenants.name` da Olmi é "OLMI Imóveis \| Imobiliária em Três Lagoas", e o `titleTemplate` acrescenta "· {nome}" a todo título. Correção é renomear no cadastro, não código. |

Conferido no banco de produção (leitura), tenant `olmi`: "Bela Vista da Lagoa"
em 8 grafias e "BELA VISTA DA LAGA"; "CASA BAIRRO SANTA HELENA", "CASA SANTA
RITA", "Casa residencial à venda – Próxima à Lagoa Maior" no campo bairro; ruas
("AV CAPITAO OLINTO MANCINI", "Avenida Sobral"); VD-102 com `bedrooms 0,
suites 3`; VD3315 todo zerado; código "LC 012". O imóvel de teste IM-9002 da
demo virou rascunho em 11/12 (autorizado).

## Escopo

| Frente | O que muda | Quem vê |
|---|---|---|
| A. Bairro canônico | tabelas `neighborhoods` + `neighborhood_aliases`; escrita resolve pelo alias; 301 de URL antiga de bairro; recusa título/rua no campo bairro | todos os tenants |
| B. Runbook da Olmi | SQL revisável que cria os bairros canônicos, os aliases e regrava o campo dos imóveis | só a Olmi, rodado à mão |
| C. Quartos efetivos | suíte conta como quarto quando quartos = 0: ficha, título, slug, JSON-LD, llms | todos |
| D. Publicar exige medida | imóvel ativo com quartos (ou suítes) e banheiros; área já era exigida no `/gestao` | todos |
| E. Código novo sem espaço/ponto | só em código novo ou alterado no `/admin` | todos |
| F. Slug | "1-quarto" no singular; tipo repetido no começo do bairro some | todos |
| G. Sitemap e llms.txt | `/privacidade` e `/quem-somos` (quando ativa); `lastmod` real em home, listagem e bairro; HTML e zero fora do texto; títulos em caixa normal | todos |
| H. "disponíveisna" | espaço que sumia entre o número e o nome da imobiliária | todos |
| I. Institucional | `llms.txt` na raiz da plataforma | usemoradi.com.br |

**Flag premium:** decisão do usuário (11/12). As fases 2 e 3 (páginas e seções
novas) ficam atrás de um recurso único `premium` em `tenant_features`. A fase 1
não tem flag: é correção de dado e de bug, e vale para todos.

**Fora do escopo, por decisão:**

- **Renomear código existente** ("LC 012", "VD3315", "V.D- 0010"). O código é o
  `ListingID` do feed dos portais (`vrsync-feed.ts`); trocar duplica o anúncio
  no ZAP/OLX. Só código novo ou alterado segue o padrão.
- **Exigir vaga > 0.** Kitnet e casa sem garagem existem. Zero de vaga já não
  aparece em lugar nenhum.
- **Reescrever bairro na migration.** Dev e produção dividem o banco, e a
  migration também roda num banco limpo. O dado da Olmi vai no runbook.
- **Sugestão de título limpo por IA.** Fica para depois da fase 2; aqui só a
  caixa do título é normalizada na exibição.

## Decisões e o porquê

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Tabela de bairros + aliases, com o texto do imóvel regravado pelo runbook | resolver o alias em toda leitura pública | o texto cru aparece em card, título, URL, feed e painel; resolver na leitura exigiria tocar todos os leitores. Regravado uma vez e canonizado na escrita, o acervo fica limpo na fonte |
| Alias aponta para bairro canônico por id | alias como texto livre | trocar a grafia do canônico não pode deixar alias órfão |
| Tenant sem linha em `neighborhoods` cai no comportamento atual (`canonicalNeighborhood` sobre os bairros já gravados) | exigir a tabela de todos | quem não passou pelo runbook não pode quebrar |
| Bairro digitado que não existe vira canônico novo na hora | recusar bairro fora da lista | a imobiliária abre loteamento novo; travar o cadastro por isso seria pior que a duplicata, e a recusa de título/rua já tira o pior caso |
| Recusa de "Casa ...", "Terreno ...", "à venda", "Rua"/"Avenida" no bairro | lista de bairros oficiais por cidade | não há fonte oficial confiável por município; os casos reais do banco são esses padrões |
| URL antiga de bairro: 301 só por alias registrado | 301 por semelhança de texto | adivinhar junta bairros que existem separados ("Nova Três Lagoas 2") |
| Quartos efetivos = quartos, ou suítes quando quartos = 0 | somar quartos + suítes | no cadastro suíte é um tipo de quarto (a regra do `/gestao` já diz suítes ≤ quartos) |
| Publicar exige quartos ou suítes e banheiros só em tipo com quarto | exigir em todo tipo | terreno, sala e galpão não têm quarto (`temQuartos`) |
| Exigência vale ao gravar, não no acervo | despublicar o que está zerado | tirar anúncio do ar por falta de dado derruba página indexada; ao editar, o corretor completa |
| `lastmod` de listagem/bairro = maior `updated_at` dos imóveis dela | data do pedido | data do pedido muda a cada leitura e ensina o Google a ignorar o campo |
| Página fixa (`/quero-vender`, `/privacidade`) sem `lastmod` | data do deploy | o deploy não muda o conteúdo dela |

## A. Bairro canônico

```sql
neighborhoods(id uuid, tenant_id, name text, slug text, created_at)
  unique (tenant_id, slug)
neighborhood_aliases(tenant_id, alias_slug text, neighborhood_id → neighborhoods)
  unique (tenant_id, alias_slug)
```

RLS ligada, sem policy, `revoke all` de `anon` e `authenticated`: só o servidor
lê e grava, por `serviceSupabase()` com `tenant_id` no `where`.

Resolução (`shared/utils/neighborhood.ts`, pura): `slugify(entrada)` → alias? →
canônico; senão slug de um canônico? → canônico; senão o texto limpo, que vira
canônico novo. Sem linhas na tabela, o fluxo antigo.

Escrita: `/admin` (`properties.post`, `[id].put`) e `/gestao`
(`criarImovel`, `atualizarImovel`) passam pela mesma função de servidor.

Página `/imoveis/bairro/{slug}` que não existe: se o slug é alias registrado,
301 para o slug do canônico; senão 404, como hoje.

## B. Runbook

`docs/runbooks/bairros-olmi.md`: o mapa grafia → canônico proposto a partir do
banco de 11/12, em SQL idempotente. Itens que pedem decisão humana (rua no campo
bairro, "Próxima à Lagoa Maior", "Condomínio X" × bairro) vêm marcados e fora do
`update` até alguém confirmar.

## Testes

- resolução de bairro (alias, canônico, novo, tenant sem tabela) e recusa de
  título/rua;
- slug com quartos efetivos, singular e tipo repetido;
- quartos efetivos no JSON-LD e no título;
- validação de publicação (`/admin` e `/gestao`);
- sitemap: páginas fixas, `/quem-somos` condicional, `lastmod`;
- llms.txt: sem HTML, sem zero, título em caixa normal; `llms.txt` da raiz.
