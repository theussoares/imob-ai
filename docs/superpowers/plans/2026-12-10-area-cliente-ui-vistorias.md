# Área do Cliente, fatia 5: Vistorias do cliente — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refazer as telas de vistoria da Área do Cliente como aprovado no canvas.
- **Lista:** a vistoria que espera resposta vem no topo, com prazo e fuso, e a barra do pé leva a ela.
- **Detalhe:** prazo com contagem arredondada para baixo, aviso de ciência e ambientes recolhidos. Aceitar e contestar têm o mesmo peso, e cada confirmação é uma folha.
- **Problemas no imóvel:** tela própria.
- **Fiador:** uma frase, sem chamada ao servidor.

**Architecture:**
- Tudo o que decide vira função pura em `shared/utils/portal-vistoria.ts`, testada em Node: textos jurídicos, ordem da lista, símbolo, contagem do ambiente, ambiente a abrir, tempo até o prazo, saída de uma falha e resumo dos relatos.
- As páginas só montam o template.
- A casca da fatia 1 entra pronta: `PortalBarraAcao` para a barra do pé e `GestaoFolha` para as folhas. `GestaoVisualizadorMidia` continua o visualizador de foto e vídeo.
- Nada muda no servidor.

**Tech Stack:** Nuxt 4, Vue 3.5, Vitest em Node puro.

**Spec:** `docs/superpowers/specs/2026-12-10-area-cliente-ui-design.md`, seções «5. Vistorias (cliente)» e «Textos jurídicos».
- Telas: quadros `VistoriaCliente` e `VistoriaOutros` do canvas https://claude.ai/artifact/7eHyXkZYePxNva3Rc7wZX7.
- Os textos do canvas estão copiados abaixo; não é preciso abrir o canvas.

## Global Constraints

- **Corte do celular:** `max-width: 767px`. Nunca `min-width` em `app/pages/area-cliente/**` (`test/shared/portal-mobile.test.ts`).
- **Amarelo da marca (`--brand` como fundo):** nas telas de vistoria, só em três botões:
  - «Conferir e responder», na barra da lista;
  - «Enviar contestação», na barra do detalhe, com item marcado;
  - «Enviar à imobiliária», dentro da folha de problema.
- **Botões que nunca são amarelos:**
  - Aceitar e contestar têm o mesmo peso, contornados (D4): «Aceitar vistoria» e «Contestar itens».
  - Escuros (`--ink` de fundo, texto `--paper`): «Sim, aceitar», o «Enviar contestação» de dentro da folha e o «Registrar problema».
  - Desfecho nenhum tem amarelo.
- **Toda situação leva símbolo e texto.** O símbolo vai num `<span aria-hidden="true">`. Símbolos:
  - «↑» aguardando ou contestada;
  - «✓» aceita ou decurso;
  - «→» substituída;
  - «i» publicada sem prazo;
  - «!» erro.
- **Textos jurídicos palavra por palavra** (spec, «Textos jurídicos»). Vivem só em `TEXTO_VISTORIA` (Task 1), e o teste compara com a spec.
- **Prazo:**
  - A data, a hora e «(horário de Mato Grosso do Sul)» ficam sempre visíveis ao lado da contagem.
  - A contagem vem de `contagemDoPrazo`, que já arredonda para baixo.
  - Nunca aparece «Faltam 0»: no instante do prazo a tela busca de novo. O desfecho é do servidor.
- **Proprietário:** vê só o estado. Nunca vê contestação (nem texto nem foto), botão de resposta ou «Contestar este item».
- **Fiador:** nas três rotas (lista, detalhe e problemas) a tela diz «Vistorias não ficam disponíveis para fiador.» e não chama `/vistorias` nem `/ocorrencias`.
- **Nada de `confirm()`** nas telas de vistoria.
- **Navegador:** nada novo é gravado. A miniatura da foto anexada é `URL.createObjectURL` em memória, revogada ao remover ou desmontar. `test/server/privacidade-guardrail.test.ts` passa sem mudar a lista dele.
- **Textarea a 16 px**, para o iOS não dar zoom. O guard testa o literal `16px`, porque o teste não resolve `var(--fs-ui)`.
- **Comentários em português**, explicando o porquê (`CLAUDE.md`). Dados fictícios nos testes («Apartamento 12», «Banheiro», «Chuveiro»).
- **Sem commit:** cada tarefa aprovada vai para o índice (`git add`; arquivo novo com `git add -N` antes da revisão). A revisão lê `git diff`.
- **Validação:** `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json` (o `pnpm typecheck` quebra neste ambiente). Não rodar e2e: ele grava no banco de produção.

## Review Focus

1. **O prazo vence com a tela aberta.**
   - A contagem muda a cada minuto e nunca mostra «Faltam 0» nem número negativo.
   - No instante do prazo, a vistoria (ou a lista) é buscada de novo, e o botão de resposta some porque o servidor manda `podeResponder: false`.
   - Task 1 testa `msAtePrazo`; Task 3 cuida do timer.
2. **409 durante o envio.**
   - No 409 do prazo, a folha fecha e a página mostra o desfecho.
   - No 409 de conflito, «Recarregar a vistoria» busca de novo sem F5 e mantém o texto do rascunho.
   - No 503, a folha continua aberta com a mensagem do servidor, e o rascunho fica.
   - Task 1 testa `falhaDaResposta`; Task 4 liga as saídas.
3. **Foto da contestação que falhou.**
   - «Tentar de novo» reenvia com o mesmo `id`, e o servidor responde `jaConfirmada` em vez de reservar outra.
   - O envio fica travado enquanto uma foto sobe ou falhou (`itensParaEnviar`, que já existe).
   - Coberto na Task 4.
4. **O fiador abre a URL direta** da lista, do detalhe ou de problemas: vê a frase, nada pisca e nenhum 404 aparece (Tasks 2, 3 e 5).
5. **Fonte em 200 % e tela de 360 px.**
   - A barra com dois botões de mesmo peso quebra sem estourar a largura.
   - O prazo quebra em linhas e «Faltam N dias» fica numa linha própria.
   - O guard de textarea a 16 px vem na Task 4.

---

### Task 1: Lógica pura das vistorias

**Files:**
- Modify: `shared/utils/portal-vistoria.ts`, `shared/utils/portal-falha.ts` (só exportar `statusDe` e `textoDoServidor`, que hoje são internas)
- Test: `test/app/portal-vistorias.test.ts`

**Interfaces:**
- Consumes:
  - `contagemDoPrazo`, `frasePrazo`, `dataDaVistoria` e `rotuloSituacao` (já existem);
  - `compararLaudos` (`layers/gestao/domain/vistoria-laudo.ts`);
  - `MSG_PRAZO_ENCERRADO` (`layers/gestao/domain/vistoria-estados.ts`).
- Produces:
  ```ts
  export const TEXTO_VISTORIA: {
    semPrazo, ciencia, folhaContestacao, contestada, tituloAceite, folhaAceite,        // jurídicos (spec)
    silencio, fiador, aceitaDetalhe, decursoDetalhe, substituidaDetalhe,
    nadaContestada, nadaProprietario, encerradaPodeResponder, privacidadeProblema,
  }  // todos string, `as const`
  export function simboloDaSituacao(estado: EstadoVistoria, prazoAte: string | null): '↑' | '✓' | '→' | 'i' | ''
  export function fraseAte(prazoAte: string): string   // 'Até 15/12 às 18:00 (horário de Mato Grosso do Sul)'
  export function ordenarParaLista<T extends Pick<ResumoVistoriaPortal, 'estado'>>(itens: readonly T[]): T[]
  export function itensQueMudaram(entrada: LaudoVigente | undefined, laudo: LaudoVistoria): Set<string>
  export function rotuloDoAmbiente(
    a: { itens: readonly { id: string }[] },
    midias: readonly Pick<MidiaVistoriaPortal, 'alvoTipo' | 'alvoId' | 'tipo'>[],
    mudaram: ReadonlySet<string> | null,   // null na vistoria de entrada: sem a parte «mudou»
  ): string
  export function ambienteParaContestar(laudo: LaudoVistoria, mudaram: ReadonlySet<string>): string | null
  export function msAtePrazo(prazoAte: string | null, agora: Date): number | null
  export type SaidaResposta = 'reenviar' | 'prazo' | 'recarregar'
  export function falhaDaResposta(e: unknown): { mensagem: string; saida: SaidaResposta }
  export function resumoDosRelatos(lista: readonly Pick<OcorrenciaPortal, 'vistaEm'>[]): string
  export const contadorDeCaracteres: (n: number, max: number) => string  // '79 de 2000 caracteres'
  ```

Os valores de `TEXTO_VISTORIA`:

| Chave | Texto |
|---|---|
| `semPrazo` | Publicada. O prazo de 5 dias não está correndo. Você já pode conferir e responder. |
| `ciencia` | Registramos a data e a hora em que você abriu este laudo pela primeira vez. O prazo de 5 dias conta do envio do aviso por e-mail, não da abertura. |
| `folhaContestacao` | Depois de enviada, a contestação não pode ser editada nem retirada. A imobiliária analisa e pode corrigir o laudo por adendo ou por nova vistoria; se corrigir, você recebe um e-mail e um novo prazo para responder. |
| `contestada` | Contestada: a imobiliária está analisando. Se ela corrigir o laudo, você recebe um e-mail. |
| `tituloAceite` | Aceitar o laudo como está? |
| `folhaAceite` | Depois do aceite, este laudo não pode mais ser contestado pela Área do Cliente. Defeito que não dava para ver na vistoria pode ser informado à imobiliária a qualquer momento. |
| `silencio` | Sem resposta no prazo, a vistoria vale como aceita. |
| `fiador` | Vistorias não ficam disponíveis para fiador. |
| `aceitaDetalhe` | Você aceitou o laudo como está. |
| `decursoDetalhe` | O prazo terminou sem resposta, e a vistoria vale como aceita. |
| `substituidaDetalhe` | Este laudo e a sua resposta ficam no histórico. A nova aparece em Vistorias quando for publicada, e você recebe um e-mail. |
| `nadaContestada` | Nada a fazer agora: a imobiliária está analisando. |
| `nadaProprietario` | Nada a fazer aqui: quem responde é o inquilino. |
| `encerradaPodeResponder` | A vistoria de saída ainda pode ser aceita ou contestada até o fim do prazo. |
| `privacidadeProblema` | Só você e a imobiliária veem: nem o proprietário, nem quem aluga com você, nem o vistoriador. |

Regras que os testes fixam:

- **`simboloDaSituacao`:**
  - publicada com prazo → «↑»; publicada sem prazo → «i»;
  - aceita e aprovada por decurso → «✓»;
  - contestada → «↑»; substituída → «→»;
  - rascunho e revisão → `''`.
- **`ordenarParaLista`:** as `publicada` primeiro. A ordem do servidor (por data) se mantém dentro de cada grupo, então a ordenação é estável. Não altera a entrada.
- **`itensQueMudaram`:** ids dos itens da SAÍDA com `tipo === 'mudou'` em `compararLaudos`. Sem entrada, devolve um conjunto vazio.
- **`rotuloDoAmbiente`:**
  - Formato: `«N itens · N fotos · N vídeos · <mudança>»`.
  - Fotos e vídeos contam só mídias de `alvoTipo === 'item'` cujos `alvoId` estão no ambiente.
  - A parte com zero some (sem «0 fotos»), e o singular vale nas três partes: «1 item», «1 foto», «1 vídeo».
  - `<mudança>`: «nada mudou», «1 mudou» ou «N mudaram». Só existe com `mudaram !== null`.
  - Exemplo: `'12 itens · 8 fotos · 1 vídeo · 1 mudou'`.
- **`ambienteParaContestar`:** o id do ambiente do primeiro item (na ordem do laudo) que está em `mudaram`. Sem nenhum, o primeiro ambiente; com o laudo vazio, `null`.
- **`msAtePrazo`:**
  - `null` sem prazo, ou com o prazo no instante atual ou já passado.
  - Senão, os ms até o prazo, limitados a `2_147_483_647`: acima disso o `setTimeout` dispara na hora.
- **`falhaDaResposta`:**
  - **409** com texto igual a `MSG_PRAZO_ENCERRADO` → `{ mensagem: MSG_PRAZO_ENCERRADO, saida: 'prazo' }`.
  - **Outro 409** → `saida: 'recarregar'`, com o texto do servidor. Sem texto: «A vistoria mudou enquanto você respondia. Recarregue a página.»
  - **422 e 503** → `saida: 'reenviar'`, com o texto do servidor. Sem texto: «Não foi possível registrar sua resposta agora. Nada foi gravado: envie de novo.»
  - **Qualquer outro** (rede, 404, 500) → `saida: 'reenviar'`, mensagem «Não foi possível registrar sua resposta agora. Verifique sua conexão e tente de novo.»
- **`resumoDosRelatos`:**
  - `[]` → «Nenhum relato ainda».
  - Todos vistos → «1 relato» ou «N relatos».
  - Com algum não visto → «2 relatos · 1 ainda não visto» («N ainda não vistos» no plural).

- [ ] **Step 1: Escrever os testes que falham**, um `describe` por função, com os exemplos acima. Inclua estes três:
  - **Textos jurídicos:** `TEXTO_VISTORIA.semPrazo`, `ciencia`, `folhaContestacao`, `contestada`, `tituloAceite` e `folhaAceite` iguais às frases da tabela «Textos jurídicos» da spec, digitadas no teste.
  - **Prazo:** `msAtePrazo` de um prazo a 1 ms no futuro é `1`, e de um prazo a 30 dias é `2_147_483_647`.
  - **409 de prazo:** `falhaDaResposta({ statusCode: 409, data: { statusMessage: 'O prazo para responder terminou.' } })`.
- [ ] **Step 2: Rodar e ver falhar.** `pnpm vitest run test/app/portal-vistorias.test.ts`. Expected: FAIL, export ausente.
- [ ] **Step 3: Implementar** em `shared/utils/portal-vistoria.ts`. Cada função leva comentário do porquê.
  - `ordenarParaLista`: o servidor ordena por data, e a tela sobe a pendente porque o prazo dela corre sozinho.
  - `msAtePrazo`: explica o teto do `setTimeout`.
  - `fraseAte`: é `frasePrazo` com a primeira letra maiúscula.
- [ ] **Step 4: Rodar e ver passar**, a suíte inteira: `pnpm test`. Expected: PASS.
- [ ] **Step 5: Deixar no índice, sem commit.**

---

### Task 2: Lista de vistorias e fiador

**Files:**
- Modify: `app/pages/area-cliente/vistorias/index.vue`

**Interfaces:**
- Consumes (Task 1): `ordenarParaLista`, `simboloDaSituacao`, `fraseAte`, `TEXTO_VISTORIA`, `resumoDosRelatos`, `msAtePrazo`. Também `contagemDoPrazo`, `rotuloSituacao` e `PortalBarraAcao`.
- Produces: o link para `/area-cliente/vistorias/problemas` (página da Task 5), com a `query` da seleção (`route.query`).

**Fiador** (`selecionada.papel === 'fiador'`):
- Só um parágrafo neutro, `«i» + TEXTO_VISTORIA.fiador` (o «i» com `aria-hidden`).
- Nada de `carregar()`, nem `PortalOcorrencias`, nem barra.
- O `watch` atual chama `carregar` para qualquer papel; passa a pular o fiador.

**Cada vistoria, na ordem de `ordenarParaLista`:**
1. `ROTULO_TIPO_VISTORIA[tipo]`, em negrito.
2. A linha da situação, `‹símbolo› ‹texto›`:
   - publicada com prazo: «Aguardando sua resposta» (inquilino) ou «Aguardando a resposta do inquilino» (proprietário);
   - publicada sem prazo: «Publicada»;
   - os demais estados: `rotuloSituacao`, como hoje.
3. Só na publicada com prazo, duas linhas:
   - `fraseAte(prazoAte)`;
   - a contagem (`contagemDoPrazo`), em linha própria.
4. «Publicada em dd/mm/aaaa».

**Destaque e barra:**
- O cartão publicado ganha borda de 2 px em `--ink`, sem amarelo.
- **Barra**, só para o inquilino com uma vistoria publicada: a primeira da lista ordenada.
  - Vai em `<PortalBarraAcao :rotulo="ROTULO_TIPO_VISTORIA[tipo]">`.
  - Dentro, um `NuxtLink` amarelo «Conferir e responder» para o detalhe, com `route.query`.

**Relógio:**
- `agora` é um `ref(new Date())`, renovado por `setInterval` de 60 s.
- Um `setTimeout` de `msAtePrazo` do menor prazo chama `carregar()` de novo.
- Os dois são limpos no `onBeforeUnmount` e a cada nova carga.

**Problemas no imóvel** (inquilino):
- Sai o `<PortalOcorrencias>` desta página.
- A página busca `GET /api/portal/locacoes/:id/ocorrencias`. Se a busca falhar (404 com o módulo desligado), a seção não aparece, a mesma regra de hoje.
- Com a lista, uma seção com:
  - título «Problemas no imóvel»;
  - o texto de hoje («Apareceu um problema durante a locação, como uma goteira? Avise a imobiliária por aqui, com fotos.»);
  - uma linha-link «Ver e registrar problemas», com `resumoDosRelatos(lista)` embaixo e seta.

**Vazio:** igual a hoje, mas só para inquilino e proprietário.

- [ ] **Step 1: Implementar** o fiador, a ordem, os cartões, a barra, o relógio e a seção de problemas.
- [ ] **Step 2: Validar.** `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json`. Expected: PASS, exit 0.
- [ ] **Step 3: Deixar no índice, sem commit.**

---

### Task 3: Detalhe — cabeçalho, prazo, desfechos e ambientes recolhidos

**Files:**
- Modify: `app/pages/area-cliente/vistorias/[vistoriaId]/index.vue`
- Test: `test/shared/portal-mobile.test.ts` (guard novo)

**Interfaces:**
- Consumes (Task 1): `TEXTO_VISTORIA`, `simboloDaSituacao`, `itensQueMudaram`, `rotuloDoAmbiente`, `ambienteParaContestar`, `msAtePrazo`, `contagemDoPrazo`, `frasePrazo`.
- Produces, para a Task 4:
  - `abertos: Ref<Set<string>>`: ids dos ambientes abertos;
  - `abrirAmbiente(id: string): void`: abre, carrega as URLs e rola até o `<summary>` com foco;
  - `comparacaoAberta: Ref<boolean>`;
  - o ponto onde a barra é montada (`<PortalBarraAcao>` no fim do template).
  - A Task 4 troca o conteúdo da barra e o rascunho dentro do item. Esta tarefa NÃO mexe no fluxo de contestar nem no de aceitar: os botões e o rascunho de hoje continuam funcionando, só mudam de lugar.

**Estados da página** (o primeiro que valer):
1. **Fiador** (`selecionada.papel === 'fiador'` com `?l=`): o mesmo parágrafo da Task 2, sem `buscar`.
2. **Carregando** (sem `v`, sem erro, sem «não encontrada»): esqueleto com `aria-busy="true"` e um `<span class="sr">Carregando a vistoria</span>`.
   - Blocos cinza na forma da tela: título, caixa do prazo, comparação, 3 ambientes e barra.
   - Sem animação sob `prefers-reduced-motion`.
3. **Não encontrada:** o `PortalVazio` de hoje, mais um `NuxtLink` «Ir para Vistorias» para `/area-cliente/vistorias` com `route.query`.
4. **Erro:** a frase de hoje com «!» na frente e o botão contornado «Tentar de novo», que chama `carregar()`.

**Cabeçalho**, com `v` carregada:
- `PortalPagina` com título `ROTULO_TIPO_VISTORIA[tipo]` e subtítulo `imovel.endereco`.
- O link «Laudo para impressão» (troca «Baixar PDF»; mesmo destino) fica como link de texto no topo, não como botão.
- «Publicada em dd/mm» e, só para o inquilino, `TEXTO_VISTORIA.ciencia` em texto menor.
- **Locação encerrada** (`selecionada.encerrada`): uma caixa neutra com «Locação encerrada: boleto e comprovante ficam só para consulta.» e, se `inquilino.podeResponder`, `TEXTO_VISTORIA.encerradaPodeResponder` embaixo.

**Caixa da situação** (`role="status"` não: ela é conteúdo, não aviso):

| Caso | Linha 1 | Linha 2 / 3 |
|---|---|---|
| publicada com prazo, inquilino | «↑ Aguardando sua resposta» | contagem em linha própria; «Responda ‹frasePrazo›. ‹silencio›», e com adendo «Novo prazo de 5 dias.» no fim |
| publicada com prazo, proprietário | «↑ Aguardando a resposta do inquilino ‹frasePrazo sem o fuso›», ou seja, `rotuloSituacao` | «Horário de Mato Grosso do Sul. Quem responde é o inquilino. ‹silencio›» |
| publicada sem prazo, inquilino | «i ‹semPrazo›» | — |
| publicada sem prazo, proprietário | «i Publicada» | — |
| contestada, inquilino | «↑ ‹contestada›» | — |
| contestada, proprietário | «↑ Contestada: a imobiliária está analisando» | — |
| aceita | «✓ ‹rotuloSituacao›» | inquilino: `aceitaDetalhe` |
| aprovada por decurso | «✓ ‹rotuloSituacao›» | `decursoDetalhe` |
| substituída | «→ ‹rotuloSituacao›» | inquilino: `substituidaDetalhe` |

**Relógio:** o mesmo da Task 2.
- `agora` renova a cada 60 s.
- O `setTimeout(msAtePrazo)` chama `recarregarSemPerderRascunho()`.
- Com o tempo esgotado e a busca ainda em curso, a contagem não aparece (`contagemDoPrazo` devolve `null`).

**Ordem dos blocos depois da caixa:**
1. Sua contestação: a de hoje, só inquilino. As fotos viram miniaturas de 44 px, carregadas ao montar o bloco, no lugar do «Ver N foto(s) enviada(s)».
2. «O laudo foi corrigido»: adendos, como hoje.
3. **Comparação**, só na saída: `<details>` cujo `<summary>` diz «O que mudou desde a entrada: N itens» (N = mudou + novo + removido). O conteúdo é o de hoje. `comparacaoAberta` controla o `open`.
4. **Ambientes:** antes, a linha «‹A› ambientes · ‹I› itens».
   - Cada ambiente é um `<details>` com o `<summary>` «‹número› · ‹nome›» e `rotuloDoAmbiente(a, v.midias, v.entrada ? mudaram : null)` embaixo.
   - Ao abrir (`@toggle`), carrega as URLs de 60 s das mídias dos itens do ambiente. A regra vale para o ambiente, não para o item.
   - Todos começam fechados.

**Item, dentro do ambiente:**
- A linha de hoje (`linhaDoItem`), a «Na entrada:», o «corrigido» e o «Ver original», como hoje.
- Item em `mudaram` ganha borda esquerda de 3 px em `--ink` e a etiqueta «mudou».
- **Mídias:** miniaturas de 44 × 44 px (`object-fit: cover`) no lugar do «Ver N fotos». Cada miniatura é um botão de 44 px com `aria-label="Abrir ‹legenda›"` e abre o `GestaoVisualizadorMidia`, como hoje.
  - O vídeo é um botão de 44 px com «▶» e `aria-label="Abrir vídeo ‹legenda›"`.
  - Sai o link «Baixar vídeo» ao lado: o visualizador já mostra «Baixar vídeo» quando o navegador não toca o formato.

**Barra** (`<PortalBarraAcao>`, rótulo `ROTULO_TIPO_VISTORIA[tipo]`):

| Situação | Conteúdo |
|---|---|
| inquilino `podeResponder` | `<p>` «Leu tudo? Responda ‹frasePrazo›.» (sem prazo: «Leu tudo? Você já pode responder.»), depois dois botões contornados de mesmo tamanho: «Contestar itens» e «Aceitar vistoria» |
| inquilino contestada com contestação | `<p>` `nadaContestada` |
| proprietário publicada | `<p>` `nadaProprietario` |
| demais | sem barra |

- **«Contestar itens»** chama `abrirAmbiente(ambienteParaContestar(laudo, mudaram))`.
- **«Aceitar vistoria»** chama o que o botão de hoje chama. A Task 4 troca pela folha.
- Sai a `.vi-barra` sticky de hoje.

**Guard** em `test/shared/portal-mobile.test.ts`: nenhum arquivo em `app/pages/area-cliente/vistorias/**` contém `confirm(` nem `window.confirm`.

- [ ] **Step 1: Escrever o guard e vê-lo passar.** Hoje não há `confirm(` nessas páginas; o guard protege a regra daqui em diante.
- [ ] **Step 2: Implementar** os estados, o cabeçalho, a caixa, o relógio, os blocos, os ambientes, as miniaturas e a barra.
- [ ] **Step 3: Validar.** `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json`. Expected: PASS, exit 0.
- [ ] **Step 4: Deixar no índice, sem commit.**

---

### Task 4: Detalhe — contestar e aceitar em folha

**Files:**
- Create: `app/components/portal/PortalVistoriaAceite.vue`, `app/components/portal/PortalVistoriaEnvio.vue`
- Modify: `app/pages/area-cliente/vistorias/[vistoriaId]/index.vue`
- Test: `test/shared/portal-mobile.test.ts` (guard novo)

**Interfaces:**
- Consumes (Task 1): `TEXTO_VISTORIA`, `falhaDaResposta`, `SaidaResposta`, `contadorDeCaracteres`, `itensParaEnviar` (já existe). Da Task 3: `abrirAmbiente`, `comparacaoAberta`, a barra.
- Produces: os dois componentes. Os dois usam `GestaoFolha`, e o pai faz o `portalFetch`:
  ```ts
  // PortalVistoriaAceite.vue
  props: { aberta: boolean; registrando: boolean; erro: string; diferencas: number | null }
  emits: { fechar: []; confirmar: []; verComparacao: [] }
  // PortalVistoriaEnvio.vue
  props: {
    aberta: boolean; enviando: boolean; erro: string; saida: SaidaResposta | null
    itens: { itemId: string; numero: string; nome: string; ambiente: string; texto: string; fotos: number }[]
  }
  emits: { fechar: []; confirmar: []; recarregar: [] }
  ```

**Rascunho no item** (o mesmo `rascunho` de hoje):
- `<textarea maxlength="2000">` com `font-size: 16px` e `aria-describedby` apontando para o contador `contadorDeCaracteres(texto.length, 2000)`.
- **Fotos anexadas**, em grade de miniaturas de 56 px vindas do blob reduzido (`URL.createObjectURL`). Cada uma tem um botão «×» com `aria-label="Remover foto N"`. Por estado:
  - **enviando:** sobreposição «↻» e `<span class="sr">Enviando foto…</span>`;
  - **falhou:** borda `--danger`, «! A foto não subiu» e o botão «Tentar de novo».
- **«Tentar de novo»** reenvia a MESMA foto com o MESMO `id`, sem novo `crypto.randomUUID()`. Por isso a página guarda, por `id`, o blob reduzido e o `contentType` num `Map` em memória.
- O `Map` e as URLs de objeto são limpos ao remover a foto, ao desistir do item, depois do envio e no `onBeforeUnmount`.
- O botão «+ Anexar foto» vem com «N de 10 fotos» ao lado (`MAX_FOTOS_POR_ITEM`), e «Não contestar este item» fica como hoje.

**Barra com item marcado** (`contestando.length > 0`): ocupa o lugar da barra da Task 3.
- `<p>` «N item marcado / N itens marcados para contestar».
- Botão amarelo «Enviar contestação».
- O «Aceitar vistoria» e o «Contestar itens» saem até desmarcar todos.
- O toque roda `itensParaEnviar`:
  - com `ok: false`, o erro dele aparece na barra com «!» e `role="alert"`, e a folha não abre;
  - com `ok: true`, abre a folha de envio.

**Folha de envio** (`PortalVistoriaEnvio`):
- Título «Enviar a contestação?».
- Lista dos itens: «‹numero› ‹nome›», «‹fotos› foto(s)», o ambiente e o texto entre « ».
- `TEXTO_VISTORIA.folhaContestacao`.
- Ações:
  - «Voltar», contornado;
  - «Enviar contestação», escuro, não amarelo. Enquanto envia, diz «Enviando…» e fica com `aria-disabled`.
- O erro aparece no topo da folha, com «!» e `role="alert"`. Saídas da falha:
  - **`reenviar`:** a folha fica aberta e o rascunho também. O 503 ainda chama `recarregarSemPerderRascunho()`, como hoje.
  - **`prazo`:** a folha fecha, a página busca de novo e mostra o desfecho, e o rascunho é descartado.
  - **`recarregar`:** a folha mostra o botão «Recarregar a vistoria», que emite `recarregar`. O pai chama `recarregarSemPerderRascunho()` e fecha a folha; os textos do rascunho ficam.
- Com sucesso, a folha fecha e o comportamento é o de hoje: limpa o rascunho e recarrega a lista.
- `fechar` é recusado enquanto `enviando`.

**Folha do aceite** (`PortalVistoriaAceite`):
- Título `TEXTO_VISTORIA.tituloAceite` e texto `folhaAceite`.
- Só na saída: a linha «O que mudou desde a entrada: N itens» com o botão de texto «Ver». Ele emite `verComparacao`, e o pai fecha a folha, põe `comparacaoAberta = true` e rola até o `<summary>` com foco.
- Ações: «Voltar», contornado, e «Sim, aceitar», escuro.
- **Registrando:** o botão diz «Registrando…» com `aria-disabled`, e `<p role="status">` diz «Aguarde: o aceite está sendo registrado.».
- **Erro:** `falhaDaResposta(e).mensagem` com «!» e `role="alert"`. Na saída `prazo` a folha fecha e a página busca de novo; na `recarregar`, o mesmo de lá.
- Sai o bloco `.vi-confirma` de hoje.

**Foco:** ao fechar qualquer das duas folhas, o foco volta ao botão que a abriu: «Enviar contestação» ou «Aceitar vistoria» da barra. `GestaoFolha` já cuida de Esc e do voltar do sistema.

**Guard** em `test/shared/portal-mobile.test.ts`: o seletor `textarea` no `<style>` de `vistorias/[vistoriaId]/index.vue` tem `font-size: 16px`. Use o helper `estilos()` que o arquivo já tem. A Task 5 estende a lista de arquivos para `PortalOcorrencias.vue`.

- [ ] **Step 1: Escrever o guard da textarea e vê-lo falhar**, porque hoje é `var(--fs-ui)`.
- [ ] **Step 2: Implementar** os componentes e a página.
- [ ] **Step 3: Validar.** `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json`. Expected: PASS, exit 0.
- [ ] **Step 4: Deixar no índice, sem commit.**

---

### Task 5: Problemas no imóvel, tela própria

**Files:**
- Create: `app/pages/area-cliente/vistorias/problemas.vue`
- Modify: `app/components/portal/PortalOcorrencias.vue`
- Test: `test/shared/portal-mobile.test.ts` (o guard da Task 4 passa a cobrir `PortalOcorrencias.vue`)

**Interfaces:**
- Consumes (Task 1): `TEXTO_VISTORIA.privacidadeProblema`, `TEXTO_VISTORIA.fiador`, `contadorDeCaracteres`. Também `PortalBarraAcao`, `GestaoFolha` e `OCORRENCIA_FOTOS_MAX`.
- Produces: a rota `/area-cliente/vistorias/problemas`, que a lista (Task 2) já aponta.
  - A rota estática ganha da dinâmica `[vistoriaId]`.
  - `portal-navegacao.ts` já marca «Mais» para tudo sob `/area-cliente/vistorias`.

**Página** (`layout: 'portal'`, `middleware: 'portal'`, `noindex`, título «Problemas no imóvel · Área do Cliente»):
- `PortalPagina` com título «Problemas no imóvel» e subtítulo «Apareceu um problema durante a locação, como uma goteira? Avise a imobiliária por aqui, com fotos.».
- Um link de texto «‹ Vistorias» para a lista, com `route.query`.
- **Fiador:** `TEXTO_VISTORIA.fiador`, como na Task 2.
- **Proprietário**, ou lista que falha ao carregar: o `PortalVazio` «Problemas no imóvel ficam com quem aluga.» com o link «Ir para Vistorias».
- **Inquilino:** `<PortalOcorrencias :locacao-id :encerrada="selecionada.encerrada">`.

**`PortalOcorrencias`**, com a nova prop `encerrada: boolean`:

- **Topo da lista:**
  - `TEXTO_VISTORIA.privacidadeProblema`, em caixa neutra;
  - na encerrada, a caixa «Locação encerrada: boleto e comprovante ficam só para consulta.».
- **«Seus relatos · N»**, cada um com:
  - a data;
  - o texto;
  - o estado com símbolo: «↑ Ainda não visto pela imobiliária» ou «✓ Visto pela imobiliária em dd/mm/aaaa»;
  - «N foto(s)», só contadas, como hoje.
  - Lista vazia: «Nenhum problema registrado.».
- **Barra:** fora da encerrada, `<PortalBarraAcao rotulo="Problemas no imóvel">` com o botão escuro «Registrar problema», que abre a folha.
- **Folha «Registrar problema»** (`GestaoFolha`):
  - Campo «O que aconteceu e onde»: `textarea` de 16 px, `maxlength="4000"`, com `contadorDeCaracteres(n, 4000)`.
  - Miniaturas das fotos escolhidas (`URL.createObjectURL` do arquivo; «Foto N ×» com `aria-label="Remover foto N"`), revogadas ao remover, cancelar, enviar e desmontar.
  - «+ Anexar foto» com «N de 10 fotos».
  - `TEXTO_VISTORIA.privacidadeProblema`.
  - Ações: «Cancelar», contornado, e «Enviar à imobiliária», amarelo. Enquanto envia, diz «Enviando…» com `aria-disabled`, e o `fechar` é recusado.
  - O envio é o de hoje: primeiro o texto, depois as fotos, uma a uma.
- **Erros na folha**, com «!» e `role="alert"`:
  - **429:** o texto do servidor e um link «Falar com a imobiliária» para `/area-cliente/ajuda` com `route.query`.
  - **409 e 422:** o texto do servidor.
  - **Os demais:** a frase de hoje.
- **Depois do envio:** a folha fecha, e o aviso de hoje aparece no topo da lista com `role="status"`: «✓ Problema enviado. A imobiliária foi avisada.», ou «! Problema enviado à imobiliária, mas …».
- **Sai:** o `<form>` em linha, a frase «Até 10 fotos. Só a imobiliária vê o relato: o proprietário não.» (a da política entra no lugar) e o `v-if="lista"` que escondia a seção inteira. A página decide o que mostrar quando a lista falha: o componente emite `falhou` e a página mostra o vazio.

- [ ] **Step 1: Estender o guard da Task 4** para `PortalOcorrencias.vue` e vê-lo falhar.
- [ ] **Step 2: Implementar** a página e o componente.
- [ ] **Step 3: Validar.** `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json`. Expected: PASS, exit 0.
- [ ] **Step 4: Deixar no índice, sem commit.**

---

## Fora deste plano, por decisão

| Item | Motivo |
|---|---|
| Linha fixa compacta do prazo ao rolar dentro de um ambiente (quadro b) | A barra do pé já diz «Leu tudo? Responda até …» o tempo todo; uma segunda faixa fixa tiraria altura do laudo no celular |
| Estado do item com símbolo («! Ruim») | `linhaDoItem` é o formato do laudo impresso e do gestão; mudar só no portal faria os dois discordarem. Fica a borda e a etiqueta «mudou» |
| Faixa «Sem conexão» e botões com `aria-disabled` por falta de rede | Fatia «Estados» (spec, seção 7) |
| «Disponível até» na locação encerrada (B3), andamento do problema (B8), vídeo enviado pelo cliente (D7) | Exigem backend ou revisão da política; fora do escopo na spec |
| Reabrir a foto enviada num problema | A Área do Cliente não reabre a foto enviada (`OcorrenciaPortal` só conta); seria rota nova |
| `laudo.vue` | Já tem «← Voltar à vistoria», «Imprimir ou salvar em PDF» e «Carregando fotos…» como o canvas pede |
| Início | O cartão «Conferir a vistoria» é da fatia 2 e não muda |
