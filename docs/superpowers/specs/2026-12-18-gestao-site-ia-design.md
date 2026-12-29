# Gestão: descrição por IA e edição do site

Data: 2026-12-18 · Branch: `feat/gestao-site-ia`

## Motivo

O `/admin` está sendo descontinuado e o `/gestao` precisa cobrir o que a equipe usa nele. Dois pedaços faltavam:

1. a **descrição por IA** no cadastro de imóvel (o corretor e a recepção cadastram pelo gestão e não têm acesso ao `/admin`);
2. a **edição do site** (aparência, logos, destaque, contato, rodapé), que ficava só no `/admin/site`, restrito a `tenant_members`.

Além disso, a imobiliária só podia cadastrar **uma** logo. Cabeçalhos «Cor da marca» e «Escuro» e o rodapé são escuros, e a logo (traço escuro, fundo transparente) some neles.

## Escopo

- Bloco «Descrição por IA» no formulário de imóvel do gestão, com os mesmos limites do `/admin` (cota mensal, tom da imobiliária, flag `descricaoIa`, texto em prévia até a pessoa aceitar).
- Permissão nova `site` na matriz do gestão. Padrão: Recepção, Jurídico e Dono = sim; Corretor = não; Vistoriador = não (fixo).
- Tela `/gestao/site`: Aparência (tema, cabeçalho), Logos (clara, escura, ícone), Destaque da home, Contato, Rodapé (texto), com **prévia feita pelos próprios componentes do site** (`AppHeader`, `Hero`, `AppFooter`) alimentados pelo formulário.
- Coluna `tenants.logo_dark_url` (migration 0079) e escolha da logo por fundo (`shared/utils/logo-por-fundo.ts`).
- Endpoints `GET/PUT /api/gestao/site` e `POST /api/gestao/site/imagem`.

## Fora do escopo, por decisão

- «Quem somos» (`/admin/quem-somos`): fica para outra rodada.
- Endereço estruturado + mapa, links do rodapé e páginas do rodapé: o `PUT` já os aceita (`CAMPOS_SITE`), mas a tela ainda não os edita.
- Seletor de **layout** do site: continua em Configurações (exige `admin`, tem prévia própria). A tela Site só avisa onde está.
- Prévia em largura de celular: as media queries do site respondem à janela, não à moldura; uma prévia estreita mostraria o menu de desktop.

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Permissão própria `site` | Reaproveitar `admin` | `admin` também libera cores, IA, equipe e matriz; a Recepção precisa só do site. |
| `PUT` aceita só `CAMPOS_SITE` (recorte antes de validar) | Reaproveitar `TenantSettingsInput` inteiro como o `/admin/tenant` | Com o tipo inteiro, `site` valeria `admin` por baixo: cores, `aiTone`, portal, CRECI. |
| Upload por endpoint do servidor (data URL, bytes conferidos) | Subir direto ao Storage, como o `/admin` | A policy do Storage exige `tenant_members`; quem edita o site aqui não é. Mesma escolha das fotos de imóvel. |
| PNG, JPEG e WebP aceitos; SVG recusado | Aceitar SVG | Script dentro de imagem em bucket público. Logo transparente precisa de PNG, por isso o validador de fotos (só jpeg/webp) não serve. |
| URL de imagem só do bucket da imobiliária (ou a já gravada) | Aceitar qualquer URL | O site carregaria, para todo visitante, uma imagem que o dono do endereço troca quando quiser. |
| `logoDarkUrl` opcional; sem ela, fundo escuro usa a clara | Caixa branca atrás da logo clara; `filter: invert` | Caixa branca mudaria o site de todo cliente com cabeçalho escuro, sem pedido. `invert` destrói logo colorida. |
| Rodapé só mostra logo se houver a escura | Mostrar a clara no rodapé | O rodapé nunca teve logo; traço escuro sobre fundo escuro seria regressão. |
| Prévia usa os componentes reais via prop `tenant` opcional | Maquete própria no painel | A maquete diverge do site no primeiro ajuste de CSS. |
| Descrição gerada fica em prévia; endpoint não salva | Gravar direto | A IA pode inventar atributo a partir da foto: a leitura humana é a trava contra publicidade enganosa. |
| Endpoint da IA em `recursos/descricao-ia/[id]`, fora de `imoveis/` | Dentro de `imoveis/[id]/` | O guardrail de `imoveis/` exige o contexto do núcleo de imóveis e proíbe `tenant`/`serviceSupabase`; este endpoint é do recurso de IA. |

## Ordem de deploy

1. Aplicar `0079_tenants_logo_escura.sql` (e conferir que 0076–0078 são da branch `classificados`).
2. Subir o código. Código antes da migration quebra a resolução de tenant (`TENANT_PUBLIC_COLUMNS` pede a coluna).

## Privacidade (LGPD)

Nada muda no que o site coleta ou grava sobre o visitante: `privacidade.vue` não precisa mudar.
