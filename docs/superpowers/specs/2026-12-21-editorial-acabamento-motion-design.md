# Editorial: acabamento e motion

Status: aprovada pelo dono do produto em 21/12/2026. Entregas 1 a 4 feitas; falta Safari, celular real e LCP.

## Motivo

O cliente achou o Editorial mais sofisticado, mas cru: sem animação e com
acabamento fraco, sobretudo em venda e locação. A medição em produção
(21/12/2026, 1440x900 e 390x844) mostrou que parte do "cru" é defeito:

- O subtítulo da capa fica sob a busca (663 a 720px contra 664 a 776px no
  desktop). `.ed-wrap` empata em especificidade com `.ed-capa-in` e zera o padding.
- O select de Bairro mede 376px numa caixa de 220px: invade "Preço até" e, no
  celular, sai da tela.
- Imóvel com suítes e 0 quartos aparece sem dormitório (6 de 127), inclusive o
  primeiro destaque.
- O logo escuro some na barra azul: o cliente escolheu cabeçalho "Claro" e o
  Editorial ignora a escolha.
- A mesma foto aparece três vezes na home.
- Na venda pelo celular, o primeiro imóvel começa em 915px de 844.
- Trocar um filtro substitui a lista sem transição, e os cartões têm todos o mesmo peso.

## Escopo

`app/components/layout-editorial/*` e `shared/utils/editorial-vitrine.ts`.
Sem dependência nova e sem migration. `LeadForm` e `useCatalog` são
compartilhados com os outros layouts e não mudam. `PropertyGallery` ganhou a prop
`dissolve`, desligada por padrão. `PropertyStickyCta` passou a dizer "Sob
consulta" no lugar de "R$ 0", em todos os layouts.

### Entrega 1: defeitos, cabeçalho e capa

1. `:where()` no prefixo de `.ed-wrap`. Aceite: subtítulo termina 24px ou mais
   acima da busca.
2. Selects com `width: 100%; min-width: 0`.
3. Cartão mostra suítes quando não há quartos. Com teste.
4. Coleções evitam foto já usada na home, se houver alternativa. Com teste.
5. O cabeçalho respeita `tenants.header_style`, que o admin já oferece (Claro, Cor
   da marca, Escuro) e o Editorial ignorava, pintando tudo com a cor da marca.
   - Claro: fundo `--ed-paper`, texto `--ed-ink`, fio `--ed-line`, em todas as
     páginas. Na home a capa começa abaixo da barra e desconta `--ed-hh`.
   - Cor da marca e Escuro: texto branco; na home seguem transparentes sobre a
     foto até rolar, como hoje. O botão de WhatsApp ganha fio claro, porque marca
     e destaque podem ser quase iguais.
   - Burger, menu do celular e foco acompanham a cor do texto da barra.
   Aceite: busca inteira na primeira tela nos dois tamanhos.
6. Capa animada e `:active` nos botões (tabela de motion).

### Entrega 2: lista de venda e locação

7. Topo: trilha, H1 `clamp(32px, 4.2vw, 52px)` sem `max-width: 18ch`, alternador
   Comprar | Alugar nas páginas de categoria. O texto de abertura vai inteiro
   para depois da grade, ainda no HTML. Aceite, sem filtro ativo: primeira foto
   até 460px no desktop e até 420px no celular.
8. Grade com abertura, em função pura com teste:
   - 3 colunas (1100px ou mais), 6 ou mais visíveis: sobra 0, abertura 2x2;
     sobra 1, cartão horizontal na linha inteira (foto 2/3 em 16:10, texto 1/3);
     sobra 2, dois cartões de meia largura em 4:3, numa grade de 6 trilhas.
   - 3 a 5 visíveis: grade comum. 2: duas colunas. 1: cartão horizontal.
   - 2 colunas (700 a 1099px): total ímpar, o primeiro é horizontal; par, comum.
   - Celular: cartões iguais.
   - Só com ordem "Relevância" e primeiro imóvel com foto. Nunca reordena para
     achar foto melhor: quem decide é o destaque marcado pela imobiliária.
   - Foto da abertura com `srcset` das derivadas de 640 e 1600px já existentes.
   - "Ver mais" pode deixar sobra na última linha.
9. Cartão: "Casa · Alto padrão" em texto. A cidade some quando todos os
   `props.itens` são da mesma, salvo imóvel sem bairro. Preço 0 vira "Sob
   consulta", sem "/mês", também na ficha; vai ao fim em "Menor preço" e sai
   quando há "Preço até". Função pura do Editorial, com teste.

### Entrega 3: filtros e menu

10. Um só `<form>`: em linha no desktop, gaveta abaixo de 900px, sem duplicar
    campos nem ids. Select com seta própria e estado ativo visível.
11. Celular: barra fixa de 52px com "Filtrar (n)" e o select nativo de ordenar. O
    filtro aplica na hora; "Ver N imóveis" fecha e leva ao topo da lista. Com
    zero, o botão diz "Nenhum imóvel". O primeiro e o último focáveis são
    botões, por limite do `useModalDialog`.
12. Etiqueta removível por filtro ativo, alvo de 44px, e "Limpar tudo". O tipo
    fixo da rota não vira etiqueta nem entra no (n).

### Entrega 4: fecho e coerência

13. Formulário e links lado a lado em 900px ou mais; uma coluna abaixo.
14. Galeria e formulário com cantos retos, sobrescritos a partir do Editorial.

### Pacote aprovado em 21/12/2026: entregas 2 e 3 juntas, mais estes itens

15. Botões e links: brilho com transição e seta que anda 4px no principal; cor que
    preenche da esquerda no de contorno; linha que se desenha nos links; fundo que
    desliza em Comprar | Alugar; borda e seta própria nos campos. Efeito de mouse
    só em `@media (hover: hover)`, para não grudar depois do toque.
16. Cartão: segunda foto e "Ver imóvel" ao passar o mouse. A segunda foto só é
    baixada na primeira passada, e nunca no toque.
17. Menu do celular: itens em sequência (30ms entre eles) e burger que vira X.
18. Contagem de imóveis troca com transição curta. Sem contar do zero.

### Home e ficha, aprovadas em 21/12/2026

19. Coleções: a foto se revela ao rolar sobre um painel escuro (o título branco lê
    desde o começo) e a quantidade ganha seta.
20. Bairros: com mouse, a miniatura amplia, o nome desliza 8px, o fio se desenha e a
    seta aparece. No toque a seta fica sempre à vista.
21. Ficha: a foto anterior se dissolve na nova (450ms, depois que a nova carrega). Não
    vale na tela cheia, onde as proporções diferem. No desktop a foto deixa título e
    preço na primeira tela.
22. Mapa: desenho genérico de ruas até o pedido; o mapa aparece quando carrega.
23. Confirmação do formulário: o "certo" se desenha; o texto nasce visível.
24. Filtro vindo da URL vale uma vez por visita: voltar de um imóvel mantém o que a
    pessoa mudou.

A forma da abertura sai do primeiro lote, não do que está visível: senão "Ver
mais" redesenharia o topo de uma lista que a pessoa já percorreu.

## Motion

Curva `cubic-bezier(.16, 1, .3, 1)`.

| Momento | Movimento | Tempo |
| --- | --- | --- |
| Capa, foto | escala 1.04 para 1 | 1200ms |
| Capa, H1 e subtítulo | sobem 16px, sem opacidade | 400ms, intervalo de 80ms |
| Lista, foto de abertura | escala 1.05 para 1, sem opacidade | 900ms |
| Lista (da 2ª fila) e coleções, 900px ou mais | só a foto: `clip-path: inset(0 0 55% 0)` para `inset(0)` | `view()`, `entry 20%` a `cover 35%` (coleções, `cover 45%`) |
| Filtrar ou ordenar | grade: opacidade .3 para 1, sobe 8px | 260ms |
| "Ver mais" | só os novos, mesmo movimento | 260ms |
| Menu do celular | opacidade e 8px | 220ms, sai em 160ms |
| Gaveta | sobe da base | 280ms, sai em 220ms |
| Botão pressionado | escala .98 | 100ms |

- O conteúdo nasce visível no HTML. A animação de rolagem fica em `@supports` e
  em `prefers-reduced-motion: no-preference`; sem suporte, a foto fica parada.
- A linha do tempo é de `.ed-pc-foto` e o corte é no `<img>`. O primeiro
  intervalo, `entry 0%` a `entry 70%`, era invisível: a parte cortada ficava
  sempre abaixo da borda da tela.
- A regra de movimento reduzido passa a cobrir `::before` e `::after`.

## Fora do escopo por decisão

- Números contando do zero, parallax, fade em texto, rolagem infinita.
- Condomínio e IPTU: o dado não existe no modelo.
- Foto do cartão virando a foto da ficha (View Transitions): experimento à
  parte. A tela congela enquanto a ficha carrega; precisa de aparelho real.
- Sugestões para zero resultado e tratamento de foto quebrada: depois.

## Decisões

| Decisão | Alternativa descartada | Motivo |
| --- | --- | --- |
| Respeitar o estilo de cabeçalho escolhido no admin | Forçar cabeçalho claro para todos; campo de logo claro; inverter o logo por CSS | A cor da barra é escolha do cliente, e o logo tem de combinar com ela. O campo já existe e já vale na Vitrine. |
| Revelar foto na rolagem, na lista e nas coleções | Manter a exclusão da spec de 16/12 | Sem isso a lista quase não se move, que é a queixa. Só foto, só desktop, sem esconder texto. |
| Texto de abertura depois da grade | Mostrar só a primeira frase no topo | Na venda, a primeira frase já ocupa 7 linhas no celular. O efeito em busca não foi medido. |
| Animar a grade inteira ao filtrar | `TransitionGroup` nos cartões que entram | Quando o resultado é parte do que já estava na tela, nada entra e nada se moveria. |

## Validação

`pnpm typecheck && pnpm test`. Telas em 320, 390, 768 e 1440px, sem rolagem
lateral. Tema `alto_padrao` e um tenant de marca clara. Teclado na gaveta. LCP
não piora mais de 100ms na mediana de 5 medições. Com movimento reduzido, nada
se desloca. Conferir em Safari e em celular real, o que ainda não foi feito.
