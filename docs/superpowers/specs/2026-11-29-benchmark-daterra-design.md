# Benchmark Daterra Imóveis: o que vale trazer para o imob-ai

**Data:** 2026-11-29
**Motivo:** análise do site `daterraimoveis.com.br` (imobiliária de Três Lagoas
sobre o CRM Imoview, mesmo mercado do hub local) para separar o que o imob-ai já
faz melhor do que eles, o que eles têm e nós não, e o que vale copiar. Leitura
feita só do HTML público, sem ficha de imóvel (os cards da listagem vêm por JS e
não aparecem no HTML servido).

## O que a análise encontrou

**Eles têm, e nós já temos melhor:** `robots.txt` e `sitemap.xml` respondem 410 lá
(não existem); aqui são dinâmicos por host, com `Content-Signal` e `lastmod`.
O JSON-LD deles é só `Organization`, com campos mal formados (`"URL"`,
`addressRegion: "ms"`); aqui há `RealEstateAgent`, `Product`+`Offer` e
`BreadcrumbList`. Listagem é renderizada em JS lá; aqui é SSR. Vazamento de PHP
no HTML (`<?= IMOBILIARIA ?>`) e título de listagem truncado: não se aplicam.

**Eles têm, e nós não:**

| # | Item deles | Situação aqui |
|---|---|---|
| 1 | Busca por **código do imóvel** na home | não existe |
| 2 | **Imóveis favoritos** (`/imoveis-favoritos`) | não existe |
| 3 | Filtros por **característica** em URL própria (piscina, mobiliado, varanda gourmet, aceita permuta, lançamentos) | só categoria e bairro |
| 4 | Página de **condomínios** | não existe; `condominio` não é campo estruturado |
| 5 | **FAQ** e **blog** | não existem; sem `FAQPage` |
| 6 | Páginas de confiança: equipe, ouvidoria, documentos, trabalhe conosco | só `quem-somos` (recurso `about`) |
| 7 | `llms.txt` | já existe; vale comparar o conteúdo |

**Achado nosso, não deles:** em `robots.txt.get.ts` a linha `Disallow: /admin`
está comentada. O host `painel.<dominio>` já sai com `Disallow: /`, mas o
`/admin` servido no domínio do tenant fica rastreável.

## Escopo

Quatro frentes, em ordem de retorno por esforço.

### A. Busca por código e favoritos (conversão)

- Campo "Buscar por código" na home que leva a `/<slug>/<codigo>` pelo código
  digitado. O código é texto livre (`V.D 005`, `A.D-0016`), então a busca é por
  igualdade exata normalizada (trim, maiúsculas) contra `properties.code` do
  tenant, via endpoint que já escopa por `tenant_id`.
- Favoritos no navegador (`localStorage`, lista de códigos) e página
  `/imoveis-favoritos`, `noindex`. Sem conta, sem coluna nova, sem tráfego ao
  servidor além de buscar os imóveis pelos códigos.
- **LGPD:** a política afirma que o site "não grava cookie". `localStorage` não é
  cookie, mas é gravação no dispositivo do visitante: a frase e a tabela em
  `docs/runbooks/lgpd-site-publico.md` mudam **no mesmo PR**, e o
  `privacidade-guardrail.test.ts` precisa reconhecer o uso.

### B. Filtros por característica como página

- Rota `/imoveis/com-<caracteristica>` (ex.: `/imoveis/com-piscina`), gerada só a
  partir de **lista fechada** em `shared/models/*` (piscina, mobiliado, varanda
  gourmet, aceita permuta), nunca de texto livre.
- Mesma regra de piso das categorias e bairros: abaixo do piso, 200 + `noindex`
  e fora do sitemap. Canonical próprio, sem query de filtro.
- Primeiro verificar quais dessas características existem como coluna estruturada
  em `properties`. As que não existirem não entram: não se infere de descrição.

### C. Condomínios

- Depende de modelagem: hoje `condominio` não é campo estruturado. Fase própria,
  com migration (coluna ou tabela, escopada por `tenant_id`, RLS e grants no
  padrão da casa) e página `/condominios` + `/condominio/<slug>`, com o mesmo
  piso de conteúdo.
- **Só entra depois de A e B**, e só se houver tenant com condomínios cadastráveis
  de verdade.

### D. Confiança e conteúdo

- **FAQ** por tenant, com `FAQPage` em JSON-LD, só a partir de perguntas
  cadastradas no painel. Sem texto genérico gerado para preencher.
- **Blog:** descartado por ora (ver tabela). Revisitar se o hub local não
  sustentar as buscas de cauda longa.
- **`robots.txt`:** descomentar `Disallow: /admin` (e `/api/admin`, `/api/painel`,
  `/area-cliente`), mantendo `Allow: /`.
- **`llms.txt`:** conferir se traz CRECI, telefone, endereço e os links de
  conversão; o da Daterra lista os cinco principais, o nosso deve listar também
  hub, categorias e bairros qualificados.

**Fora do escopo, por decisão:**

- **Ouvidoria, documentos, trabalhe conosco.** Páginas de crédito institucional
  sem efeito de busca ou conversão medido; cada tenant pode usar o `quem-somos`.
- **Copiar o formato de URL deles** (`/venda/imovel/<regiao>/<bairro>/<condominio>/<opcao>`
  e `?&pagina=1&ordenacao=desc`). Filtro em query e caminho de cinco níveis geram
  duplicidade; a spec de URLs de 2026-08-25 já decidiu por caminho curto e canonical.
- **Banner de cookies.** Continua desnecessário enquanto não houver cookie não
  essencial (ver runbook de LGPD).

## Decisões e o porquê

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Favoritos em `localStorage` | tabela `favoritos` com conta | sem login no site público; evita dado pessoal novo e migration |
| Busca por código exata | busca textual/fuzzy | código é chave natural e irregular; fuzzy traria falso positivo |
| Característica vira página só de lista fechada | página por qualquer termo | texto livre multiplica combinações finas e quebra o piso de conteúdo |
| Condomínios depois, em migration própria | inferir condomínio do endereço | dado inferido gera página errada e ninguém corrige |
| FAQ só com pergunta cadastrada | FAQ padrão por tenant | `FAQPage` com texto genérico é conteúdo duplicado entre tenants |
| Blog fora agora | blog por tenant | exige fluxo editorial no painel; o hub local cobre a busca principal |
| `Disallow` do admin no robots | deixar só o `noindex` | robots poupa orçamento de rastreio; o `noindex` continua como segunda camada |

## Ordem e critério de pronto

1. D (robots/llms): menor risco, sem migration.
2. A (código + favoritos), com a atualização da política de privacidade.
3. B (características), após conferir as colunas.
4. D (FAQ), depois C (condomínios) se houver demanda.

Cada etapa: `pnpm typecheck && pnpm test` verdes; páginas novas no sitemap só
quando passam do piso; teste de guardrail do payload público atualizado se entrar
coluna nova; revisão `tenant-security-reviewer` antes do commit em
`server/api`, `server/repositories` ou migrations.
