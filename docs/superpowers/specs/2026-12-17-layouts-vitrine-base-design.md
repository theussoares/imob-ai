# Layouts da vitrine — base comum e divisão do trabalho

Continuação de `2026-12-16-layouts-vitrine-design.md`, que deixou a
implementação fora do escopo até um layout ser aprovado. Aprovados os dois,
Editorial e Portal são implementados em Nuxt, cada um num PR próprio, em
paralelo. Este documento é a base que os dois dividem e o acordo que evita que
um PR desfaça o outro.

## Motivo

Dois layouts feitos ao mesmo tempo mexem nas mesmas páginas (`index.vue`,
listagens, ficha), no mesmo `default.vue` e no mesmo modelo de tenant. Sem uma
base comum entregue antes, os dois PRs criariam cada um a sua coluna, a sua
troca de layout e o seu seletor no painel, e o segundo a entrar teria um
conflito em cada arquivo.

## Escopo da base

- Coluna `tenants.site_layout` (`vitrine | editorial | portal`, default
  `vitrine`), migration 0075, com grant ao `anon`.
- `shared/models/site-layout.ts`: lista, rótulos, `layoutValido`,
  `layoutEfetivo`, a trava `SITE_LAYOUT_PRONTO` e o contrato
  `ListagemDoLayout`.
- `useSiteLayout()`: o layout desenhado na requisição; `?layout=` vence fora
  de produção.
- Despacho: `default.vue` (cabeçalho, rodapé, `data-layout` no `<html>`),
  `index.vue`, `imoveis/[categoria].vue`, `imoveis/bairro/[bairro].vue` e
  `[slug]/[codigo].vue` escolhem o componente pelo layout.
- Esqueletos em `app/components/layout-editorial/` e `layout-portal/`
  (`Header`, `Footer`, `Home`, `Busca`, `Imovel`).
- Seletor "Layout do site" nas Configurações do painel de gestão
  (`/gestao/config`, permissão `admin`), que só aparece com mais de um layout
  pronto. Nasceu em `/admin/site` e saiu de lá em 17/12: o /admin está sendo
  descontinuado. Cada layout tem "Ver prévia": abre o site em aba nova com
  `?layout=`, sem gravar nada.
- Prévia em produção: `?layout=` passa a valer também em produção, mas só para
  layout pronto (`layoutDaPrevia`), com pílula "Prévia · não publicado" e
  `noindex`. Fora de produção continua aceitando qualquer layout válido.

## Fora do escopo, por decisão

- **Dado novo** (condomínio/IPTU, texto de bairro, agendamento de visita):
  fase 2. Nos layouts, o que dependeria dele não aparece — nada de selo
  "dado novo" em produção.
- Layout como degrau de plano (entitlement em `tenant_features`). Hoje o
  cliente escolhe no painel; a trava por plano vem quando houver preço.
- Mapa com ponto do imóvel. O Portal agrega por bairro (invariante 3).

## Acordo entre os dois PRs

| Pode mexer | Só o PR do layout |
| --- | --- |
| `app/components/layout-<nome>/**` | ✅ |
| CSS do layout via `[data-layout="<nome>"]` | ✅, dentro dos próprios componentes ou num arquivo próprio |
| `SITE_LAYOUT_PRONTO.<nome>` → `true` | ✅, a linha do próprio layout, no fim do PR |
| Composable/util novo, com nome do layout | ✅ |
| Páginas, `default.vue`, `site-layout.ts` (fora a linha acima), mapper, migrations | ❌ — se precisar, avisa o orquestrador |
| Componentes da Vitrine (`Hero`, `PropertyCard`, `AppHeader`…) | ❌ alterar; ✅ reutilizar |

A página continua dona de `<title>`, description, canônico, JSON-LD, 404, 410
e `noindex`. O layout só desenha: trocar de layout não muda a indexação de um
cliente.

## Decisões

| Decisão | Alternativa descartada | Motivo |
| --- | --- | --- |
| Despacho dentro das páginas existentes | Rotas novas por layout | Mantém as URLs (spec de URLs/SEO) e o SEO num lugar só. |
| `SITE_LAYOUT_PRONTO` no código | Confiar que ninguém grava a coluna antes | Develop e produção dividem o banco; um layout pela metade não pode chegar a cliente real. |
| `?layout=` fora de produção, sem cookie | Cookie como o `?tenant=` | Por aba, e a política de privacidade afirma que o site não grava cookie. |
| Pastas `layout-editorial/` e `layout-portal/` | `portal/` | `Portal*` já são os componentes da Área do Cliente. |
| Migration 0075 | 0073 | 0073 e 0074 estão na branch `claude/olmi-imoveis-seo-ui-4xohfo`. |
| Validação aceita só layout pronto | Aceitar qualquer válido | O site cairia na Vitrine e o cliente acharia que salvou e não funcionou. |
| Seletor em `/gestao/config`, endpoint `PUT /api/gestao/site-layout` | Manter em `/admin/site`; campo a mais em `configuracoes.put` | O /admin está sendo descontinuado. E as configurações do gestão vivem em `gestao_settings`: no mesmo salvamento, um CNPJ inválido barraria a troca de layout. |
| Prévia por `?layout=` público em produção, só layout pronto | Token assinado; iframe dentro do painel | O conteúdo é o mesmo já público, então não há o que proteger; token seria infraestrutura sem ameaça. O iframe espremeria o site no painel e esconderia justamente o celular e a navegação entre páginas. |

## Ordem de deploy

1. Aplicar a 0075.
2. Subir a base (lê `site_layout`).
3. Cada PR de layout entra quando pronto; o `true` em `SITE_LAYOUT_PRONTO` é
   o que libera o layout no painel e no site.
