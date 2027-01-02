# Três layouts da vitrine — mockups

Mockup estático (HTML) de dois layouts novos para o site público do tenant, ao
lado do layout de hoje. Não é código de produto: serve para decidir direção
antes de mexer em `app/pages`, `site_theme` ou `tenant_features`.

## Motivo

Hoje o site do tenant tem **uma estrutura só** (faixa branca, hero de texto,
busca, destaques em carrossel, grade). Os quatro temas (`classico`, `moderno`,
`alto_padrao`, `acolhedor`, 0049) trocam pele — fonte, cor, raio, sombra — e
não estrutura. A branch `claude/olmi-imoveis-seo-ui-4xohfo` começou o caminho
"premium" como **oito seções avulsas** ligadas por flag (capa em tela cheia,
faixa de números, destaques editoriais 1+4, busca por bairro, tour de fotos,
formulário de atendimento, rodapé completo, cabeçalho flutuante), para igualar
a demo concorrente da imobiliária piloto.

Seção avulsa resolve um cliente; não vira produto que se mostra numa venda. A
proposta é ter três **layouts** — estruturas de página inteiras — que o cliente
escolhe como escolhe o tema, e que a Moradi pode usar como degrau de plano.

## Os três layouts

| Layout | Para quem | Ideia central |
| --- | --- | --- |
| **Vitrine** (o de hoje) | imobiliária pequena, começando | busca + grade, leve, tudo à vista |
| **Editorial** (novo) | boutique, médio/alto padrão, venda | a casa e o bairro contam a história; menos imóveis, mais desejo |
| **Portal** (novo) | carteira grande, locação forte | achar rápido: busca na dobra, filtros sempre à mão, lista + mapa por bairro |

Layout e tema são eixos diferentes: o layout decide a ordem e a forma das
seções; o tema continua decidindo a pele. No mockup cada layout aparece com um
tema sugerido (Editorial ≈ `alto_padrao`, Portal ≈ `moderno`).

### Editorial

Herda e organiza as seções da branch premium: capa em tela cheia, faixa de
números, destaques 1+4, guia de bairro, corretor, avaliações, atendimento
estruturado. Acrescenta: coleções curadas ("Com quintal", "Perto do centro",
geradas de `features`/tipo/bairro), ficha do imóvel em formato de matéria
(galeria grande, texto longo, bairro em seguida) e chamada de captação
"Quero vender / colocar para alugar".

### Portal

Busca na primeira dobra com abas Comprar/Alugar; cabeçalho que vira barra de
busca ao rolar; página de resultados com filtros laterais (gaveta no celular),
cards de preço/quartos/área em posição fixa, alternância lista ⇄ mapa por
bairro; atalhos por bairro com contagem; "Novos esta semana" (`createdAt`);
botão flutuante "Anuncie seu imóvel".

## Restrições que o mockup já respeita

- **Só campos que existem** em `shared/models/property.ts`: preço, quartos,
  suítes, banheiros, vagas, área, bairro, cidade, `highStandard`, `featured`,
  `features`, fotos, código, telefone do corretor captador.
- **Sem mapa com ponto do imóvel.** `location` é coluna interna (invariante 3
  do CLAUDE.md). O mapa do Portal agrega por **bairro** (contagem/faixa de
  preço), nunca por endereço.
- **Condomínio e IPTU não existem no modelo.** Se o mock mostrar "valor total
  do aluguel", fica marcado como dado novo a criar.
- **Cor da marca por CSS var** (`--brand-primary`, `--brand-accent`): cada mock
  tem um seletor que troca entre dois tenants fictícios sem recarregar.
- **Sem cookie, pixel ou script de terceiro** no desenho (LGPD,
  `app/pages/privacidade.vue`). Fontes e fotos externas só no mock.
- Mobile primeiro; o desktop é a ampliação.

## Fora do escopo, por decisão

- Implementar em Nuxt, migration de `site_layout`, painel de escolha. Vem
  depois que um dos layouts for aprovado.
- Animação de rolagem e números que contam do zero (mesmo motivo da fase 3:
  LCP e rastreador).
- Busca por mapa com pino de imóvel (exige expor localização).

## Decisões

| Decisão | Alternativa descartada | Motivo |
| --- | --- | --- |
| Layout como eixo novo, separado do tema | Mais um valor em `site_theme` | Tema é pele; misturar faria 4×3 combinações viverem num enum só. |
| Editorial absorve as seções da branch premium | Seções avulsas para sempre | Avulsa não se mostra numa venda; layout sim. As flags continuam servindo para ligar peça a peça. |
| Mapa por bairro | Mapa por imóvel | `location` é interna; bairro já é público e já tem página indexável. |
| Mock em HTML estático em `docs/mockups/` | Página em `app/pages/mock/` | Não entra no build, não passa pelos guardrails e dá para abrir sem subir o Nuxt. |
| Três telas por layout (home, resultados, imóvel) | Só a home | O cliente compara a vitrine, mas decide pela ficha do imóvel. |

## Entregáveis

```
docs/mockups/2026-12-16-layouts-vitrine/
  index.html            comparação lado a lado dos três
  editorial/{index,busca,imovel}.html
  portal/{index,busca,imovel}.html
```
