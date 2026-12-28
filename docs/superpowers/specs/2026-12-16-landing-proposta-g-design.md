# Landing da Moradi — proposta G (proporção áurea e animação no scroll)

Entregue no PR #192 (squash `0126ff0`). Substitui o layout descrito em
`2026-09-24-landing-moradi-design.md`. A identidade daquela spec continua valendo:
ipê, grafite, as três fontes, prints reais da demo, nenhum número de vitrine e
nenhum botão "Entrar". Aqui mudam só a composição e o movimento.

## Motivo

A landing de setembro resolveu a identidade, mas era uma pilha de seções iguais
(título, texto e imagem) e totalmente estática: nada se mexia ao rolar, além do
hover dos botões. Nada mostrava o produto em uso, e o visitante saía sem ter
visto o dia de quem usa o painel.

Foram feitas sete propostas num canvas de design (A a G):

- **A:** proporção áurea, espiral e animação no scroll.
- **B:** retângulos áureos, em tema noturno.
- **C:** girassol (filotaxia).
- **D:** a C com referências de animação do Dribbble.
- **E:** a C com um catálogo de padrões de animação (P1 a P15).
- **F:** o conceito "casa", com "Um dia com o Moradi", "Fachadas" e "A chave fica com você".

A G junta a base da A, as três seções da F e o card do plano Imobiliária da E.
Foi a escolhida.

## Escopo

- `app/components/MoradiLanding.vue`: template e CSS reescritos, e o script ganhou
  só dados de apresentação (`momentos`, `skyline`, tema ativo das fachadas).
  Preços continuam vindo de `PRECOS`, e a cota da IA de `COTA_MENSAL_DESCRICAO`.
- **Medidas pela sequência de Fibonacci.** Raios de 13/21/34px, espaçamentos de
  34/55/89/144px, o hero em 1,618 : 1, a foto do hero em 89 × 144, as barras
  da vistoria em 38,2%, 61,8% e 100%, e o preço do plano em destaque com 89px.
- **Seções, na ordem:**
  1. hero;
  2. faixa do incluso (01 a 04);
  3. vitrine;
  4. "Um dia com o Moradi" (nova);
  5. IA;
  6. recursos em bento;
  7. gestão (escura);
  8. vistoria;
  9. "Fachadas", no lugar de "Sua marca";
  10. como funciona;
  11. planos (escura, aberta por "A chave fica com você");
  12. dúvidas;
  13. CTA final.
- **"Um dia com o Moradi".** São 2800px de rolagem sobre um palco preso na tela.
  O sol cruza o arco, o céu escurece, as portas das casinhas acendem e cinco
  momentos se alternam, das 08h às 20h. Cada momento é um recurso que existe
  hoje. O das 20h (Área do Cliente) diz que é do plano Imobiliária.
- **"Fachadas".** Três casas trocam o tema mostrado no celular, com `aria-pressed`
  nos botões e legenda `aria-live`. Os temas usam os mesmos prints de antes
  (`tema-*.webp`).
- **Saíram:**
  - a seção "O painel", com a foto `corretora-mesa`, que continua em uso no
    `PainelAuthShell`;
  - a tabela de comparação Rede social × Portal × Moradi, com a foto
    `casal-tablet`. Essa foto ficou sem uso em `public/moradi/`.
- **Ficaram, embora a G não tivesse:**
  - a seção de IA, porque o chat linka `#ia`;
  - os prints de gestão e vistoria do #191;
  - as oito perguntas das dúvidas;
  - os links "Peça para ver…".

  `test/app/moradi-roteiro.test.ts` cobre os ids das seções que o chat cita e
  barra preço digitado na mão.

## Movimento

- **Só CSS.** As animações usam `animation-timeline: view()` para a entrada de
  cada bloco, `scroll(root)` para a barra de progresso e uma
  `view-timeline: --dia` nomeada para o palco do "Um dia".
- **Faixas por `entry`.** O elemento termina de animar quando acaba de entrar na
  tela, e não quando já está saindo dela.
- **Duas condições para animar.** Todo o movimento fica dentro de
  `@media (prefers-reduced-motion: no-preference)` e de
  `@supports (animation-timeline: view())`. Fora delas a página aparece
  completa e parada: o "Um dia" vira uma lista de horários, o sol fica no alto
  do arco e a barra de progresso some.
- **Altura do palco.** O palco do "Um dia" só fica preso em janelas com 560px de
  altura ou mais, com `height: min(100svh, 960px)`. Abaixo disso, num celular
  deitado por exemplo, a lista parada lê melhor que um palco cortado.

## Fora do escopo por decisão

- **Biblioteca de animação** (GSAP, Lenis, Framer Motion). Seria o primeiro
  script de terceiro na raiz, para um efeito que o CSS já faz fora da thread
  principal. Ver a tabela abaixo.
- **Rolagem suave forçada ou sequestro do scroll.** O palco do "Um dia" é
  `position: sticky` comum: a roda e o trackpad continuam do visitante.
- **Animação nos sites dos clientes.** O movimento é só da landing. O catálogo dos
  tenants segue sem animação de scroll, porque lá a prioridade é carregar rápido
  no celular.
- **Apagar `casal-tablet.webp`.** A foto pode voltar numa seção de depoimentos.
  Ela ocupa ~44 KB no repositório e não vai para nenhuma página.
- **Navegadores sem `animation-timeline`** (Firefox e Safari antes do 26). Não
  há polyfill: eles recebem a página parada, que já é a versão completa.

## Decisões

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Animação só em CSS (`view()`, `scroll()`) | GSAP + ScrollTrigger ou IntersectionObserver | Nenhum script novo na raiz. O navegador anima fora da thread principal, e quem não tem suporte vê a página completa, sem estado intermediário quebrado. |
| Faixas por `entry` | Faixas por `cover` | Com `cover` o elemento só termina de animar quando já está saindo da tela, e quem para de rolar vê tudo pela metade. |
| Movimento dentro de `prefers-reduced-motion: no-preference` | `* { animation: none !important }` no `reduce` | Sem `!important` global. O estado padrão já é o final, então desligar o movimento não deixa nada escondido. |
| Palco do "Um dia" preso só com 560px de altura ou mais | `clamp(640px, 100vh, 960px)` sempre | Com piso de 640px, numa janela baixa o texto do momento ficava abaixo da dobra durante os 2800px da seção. |
| Classe `.noite` nas seções escuras | `.dark` | `.dark` colidia com `.btn.dark` e transformava o botão "Abrir o site de demonstração" num bloco de 300px. |
| Foco em grafite no papel e em ipê no escuro | Ipê em toda a página | Ipê sobre o papel dá ~1,9:1, abaixo dos 3:1 do WCAG 1.4.11, e o foco do teclado some. |
| Instrument Serif só em itálico | Números retos em serifa | O `nuxt.config` carrega só o itálico. Uma versão reta seria inventada pelo navegador a partir do itálico, ou pediria mais um arquivo de fonte só para números. |
| "Um dia" com recursos que existem hoje | Momentos com o que está no roadmap (CRM, assinatura) | A regra de `recursos` vale aqui também: landing que promete o que o painel não tem vira chamado de suporte. |
| Fachadas trocando o tema no celular | Três prints lado a lado ("Sua marca") | Escolher uma casa e ver o site mudar mostra que o tema é do cliente, e não montagem nossa, com os mesmos prints de antes. |
| Âncora nova `#fachada` sem alias para `#marca` | Manter um `id="marca"` | Nada no código nem no chat aponta para `#marca`. Se aparecer link antigo, o alias é uma linha. |

## Como validar

- `pnpm typecheck && pnpm test`.
- `pnpm test:css-inline` quando mexer em fonte ou no CSS da landing. Ele confere
  que as fontes da landing não vazam para os sites de clientes.
- No navegador, com o dev server no ar com `NUXT_DEFAULT_TENANT=` vazio (senão
  a raiz cai no tenant padrão do `.env`) e `?tenant=` vazio na URL para limpar
  o cookie, conferir:
  - em 1440 e 375 de largura, que não há rolagem lateral;
  - o "Um dia" no começo, no meio e na noite;
  - o "Um dia" numa janela com menos de 560px de altura, que deve virar lista;
  - a troca de fachada;
  - a troca de modalidade dos planos.
- **Ainda não conferido renderizado:** o modo `prefers-reduced-motion: reduce` e
  o Firefox. Pelo CSS, os dois caem na página parada.

## Acréscimo de 28/12/2026: seção "Escolha a planta"

Os layouts Editorial e Portal foram ao ar (#198) e a landing só mostrava os temas.
Entrou a seção `#layouts`, logo antes de "Fachadas": três botões com a miniatura da
estrutura, o print no computador e no celular, e o link "ver ao vivo", que abre a
demo com `?layout=`. As fachadas não mudaram.

| Decisão | Alternativa descartada | Motivo |
|---|---|---|
| Seção própria, antes das fachadas | Juntar layouts e temas num seletor só | O tema troca a pele e o layout troca a estrutura. Seis opções numa fileira fariam parecer que se escolhe um ou outro. |
| Nome, resumo e lista vindos de `site-layout.ts` | Textos próprios da landing | A landing e o seletor do painel não podem descrever o mesmo layout de dois jeitos. |
| Print do Editorial no computador começa nos destaques | Topo da página | Com capa, o topo da Vitrine e o do Editorial ficam parecidos. Os destaques grandes só o Editorial tem, e a capa aparece no print do celular. |
| Foto de capa cadastrada na demo, na posição "fundo" | Injetar a foto só na captura; ou posição "à direita" | Injetada, o "ver ao vivo" não bateria com o print. À direita, a busca da Vitrine saía da primeira tela no computador. |
| Ressalva "a partir do plano Imobiliária Essencial" | Não falar de plano | O seletor fica no painel de gestão, que o Corretor não tem. |
