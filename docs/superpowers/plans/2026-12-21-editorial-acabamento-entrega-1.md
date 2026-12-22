# Editorial, entrega 1: defeitos, cabeçalho e capa

**Goal:** corrigir os defeitos visíveis do Editorial, respeitar o estilo de
cabeçalho do cliente e animar a capa.

**Architecture:** regras em `shared/utils/editorial-vitrine.ts`, com teste;
desenho em `app/components/layout-editorial/*`. Vitrine e Portal não mudam.

**Spec:** `docs/superpowers/specs/2026-12-21-editorial-acabamento-motion-design.md`

## Global Constraints

- Sem dependência nova e sem migration.
- `PropertyGallery`, `LeadForm`, `useCatalog` e `main.css` não mudam.
- Conteúdo nasce visível no HTML; nada na capa começa em opacidade 0.

## Tarefas

- [x] **1. Medidas do cartão.** `medidasDoCartao(p: PropertySpecFields): PropertySpec[]`.
  Quartos, banheiros e área; suítes entram no lugar de quartos só quando não há
  quartos. Testes: 3 suítes e 0 quartos; quartos e suítes; terreno só com área.
- [x] **2. Fotos das coleções.** `colecoesEditorial(cards, jaNaTela: readonly PropertyCard[] = [])`.
  Pula capa já usada em destaque ou em outra coleção; sem alternativa, repete.
- [x] **3. Base e filtros.** `:where()` no prefixo de `.ed-wrap`; selects da lista
  com `width: 100%; min-width: 0`; atendimento sem rolagem lateral a 320px.
- [x] **4. Cabeçalho.** Variáveis `--hd-bg`, `--hd-fg`, `--hd-line` por
  `data-cabecalho`. Sobrepõe a capa só quando o estilo não é `claro`.
- [x] **5. Capa e botões.** Animação da foto, do H1 e do subtítulo; `:active`;
  movimento reduzido cobre pseudo-elementos.
- [x] **6. Validação.** `pnpm typecheck && pnpm test`; medir em 320, 390, 768 e
  1440px nos três estilos de cabeçalho e com movimento reduzido.

## Review Focus

- Cliente sem foto de capa: o texto continua legível sobre a cor da marca.
- Cliente sem subtítulo: nenhum vão nem sobreposição.
- Título longo no celular de 320px: a busca nunca cobre o texto.
- Acervo pequeno, em que toda foto já está nos destaques: a coleção repete a
  foto em vez de ficar vazia.
