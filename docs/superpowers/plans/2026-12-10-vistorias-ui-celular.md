# Vistorias no celular — plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development (recomendado) ou
> superpowers:executing-plans. Passos em checkbox (`- [ ]`).

**Objetivo:** a próxima ação à vista, cada foto junto do seu item e nada se perde sem aviso, nas telas de vistoria
do `/gestao` (lista, revisão, campo, contestada) e no visualizador de mídia da Área do Cliente.

**Arquitetura:** a lógica nova (blocos da lista, verbo do campo, resumo de publicar, desfecho do e-mail, filtros
da revisão, foto escura, textos jurídicos) mora num módulo puro do domínio, testado em Node. As telas ganham
componentes pequenos no layer (`GestaoFolha`, `GestaoVisualizadorMidia`, `GestaoMiniaturas`,
`GestaoDesfechoEmail`, `GestaoPublicarFolha`), e o `GestaoLaudoEditor` passa a mostrar miniaturas por item
e a receber os botões de captura por slot. Servidor só ganha `progresso` no resumo da lista.

**Stack:** Nuxt 4 (layer `layers/gestao`, SPA), Vue 3 `<script setup>`, Tailwind v4, Vitest em Node.

**Spec:** `docs/superpowers/specs/2026-12-10-vistorias-ui-celular-design.md` (ler antes de qualquer tarefa).

## Restrições globais

- Nada em `vistoria-estados.ts`, `acaoLiberada`, `permissoesNaVistoria` nem nos endpoints de ação muda. A tela
  mostra uma ação só se ela estiver em `vistoria.acoes` (ou `podeEditar`).
- Textos jurídicos: exatamente os da seção «Textos» da spec, em constantes de `vistoria-tela.ts`. Nunca
  «corrigido» para adendo; nunca «aprovado» em explicação.
- Amarelo `var(--gestao-amarelo)` só como fundo do botão da próxima ação, **um por tela**; texto do botão preto.
- Alvos ≥ 44 px (`min-h-11`) no celular; texto ≥ 13 px.
- Seleção única = `input type=radio` nativo num `fieldset` com `legend`; múltipla = checkbox.
- Toda folha/diálogo é `GestaoFolha` (`<dialog>` com `showModal()`): fundo inerte, Esc fecha, foco no título,
  «Voltar» antes da ação.
- Nenhum dado pessoal real, nome de cliente ou preço em código, mock, teste ou commit.
- Sem migration, sem flag nova (o módulo já está atrás da flag `vistorias`).
- Comentários em português explicando o porquê (ver CLAUDE.md).
- Sem commit nem push sem pedido explícito do usuário: cada tarefa termina em checkpoint
  (`pnpm typecheck && pnpm test`), não em commit.

## Foco da revisão

1. **Laudo com 0 mídias e mídia não confirmada** (`confirmada: false`): miniatura só das confirmadas na revisão;
   no campo, as do aparelho aparecem com «↑ aguardando». → teste em `vistoria-tela.test.ts` (`midiasDoItem`).
2. **URL assinada vencida (60 s)** com o visualizador aberto: `<img>`/`<video>` dá `error`, pede URL nova uma vez;
   na segunda falha mostra «Não foi possível abrir» e não entra em laço. → teste do `useUrlsDeMidia` (Tarefa 3).
3. **Publicada sem evento de falha** (e-mail nunca tentado, dado antigo): desfecho «não chegou» com motivo
   desconhecido, ainda com Reenviar. → teste em `desfechoDoEmail`.
4. **Ciclo novo depois de adendo**: uma falha de e-mail do ciclo anterior não pode aparecer no desfecho atual.
   → teste em `desfechoDoEmail` com `eventosDoCiclo`.
5. **Vídeo `.mov` em navegador que não toca HEVC**: `canPlayType` vazio → mensagem honesta, «Baixar vídeo» por
   último. → teste em `videoToca`.

---

### Task 1: domínio da tela (`vistoria-tela.ts`)

**Arquivos:**
- Criar: `layers/gestao/domain/vistoria-tela.ts`
- Teste: `test/app/vistoria-tela.test.ts`

**Interfaces (produz):**

```ts
export type BlocoDaLista = 'campo' | 'responder' | 'revisar' | 'outras'
export function blocosDaLista(lista: ResumoVistoria[], gere: boolean): Record<BlocoDaLista, ResumoVistoria[]>
export type VerboDoCampo = 'Iniciar no campo' | 'Continuar no campo' | 'Corrigir no campo'
export function verboDoCampo(v: Pick<ResumoVistoria, 'estado' | 'progresso'>): VerboDoCampo
export function emailNaoChegou(v: Pick<ResumoVistoria, 'estado' | 'publicadaEm' | 'prazoAte'>): boolean
export function progressoEmItens(laudo: LaudoVistoria): { avaliados: number; total: number }

export interface ResumoParaPublicar { itens: number; semEstado: number; fotos: number; videos: number; ruim: number; naoFunciona: number }
export function resumoParaPublicar(laudo: LaudoVistoria, midias: Pick<MidiaDaVistoria, 'tipo' | 'confirmada'>[]): ResumoParaPublicar

export type FiltroRevisao = 'ruim' | 'nao_funciona' | 'observacao' | 'sem_estado' | 'mudou'
export function itemPassa(item: ItemVistoria, filtros: ReadonlySet<FiltroRevisao>, mudaram: ReadonlySet<string>): boolean
export function itemEhExcecao(item: ItemVistoria): boolean   // ruim, nao_funciona ou observação não vazia

export type MotivoEmail = 'area_cliente_desligada' | 'sem_destinatario' | 'provedor' | 'erro'
export type DesfechoEmail = { tipo: 'enviado'; prazoAte: string } | { tipo: 'nao_chegou'; motivo: MotivoEmail | null } | { tipo: 'suspenso' }
export function desfechoDoEmail(v: Pick<VistoriaDaGestao, 'estado' | 'publicadaEm' | 'prazoAte' | 'eventos'>): DesfechoEmail | null
export function textoEmailEnviado(prazoAte: string): string
export const TEXTO_PUBLICAR: string, TEXTO_NAO_CHEGOU: string, TEXTO_CONTESTADA_LISTA: string,
  TEXTO_ADENDO: string, TEXTO_SUBSTITUIR: string, TEXTO_DATA_CONTESTACAO: string
export const MOTIVO_EMAIL_NA_TELA: Record<MotivoEmail, { motivo: string; orientacao: string }>
export const ORIENTACAO_EMAIL_DESCONHECIDO: string

export interface MidiaNaTela { id: string; tipo: 'foto' | 'video'; mime: string; legenda: string; noAparelho?: boolean }
export function midiasDoItem(midias: MidiaDaVistoria[], itemId: string, legenda: string): MidiaNaTela[]

export const LIMIAR_FOTO_ESCURA = 0.12
export function luminanciaMedia(rgba: Uint8ClampedArray): number
export const fotoEscura: (luminancia: number) => boolean
export function videoToca(mime: string, canPlayType: (mime: string) => string): boolean
```

Regras que os testes fixam:
- `blocosDaLista`: cada vistoria em um bloco só, nesta precedência: `podeEditar` → `campo`; `gere` e `contestada`
  → `responder`; `gere` e `em_revisao` → `revisar`; senão `outras`. Ordem da entrada preservada.
- `verboDoCampo`: `devolvida` → Corrigir; `progresso.avaliados > 0` → Continuar; senão Iniciar.
- `emailNaoChegou`: `estado === 'publicada' && !!publicadaEm && !prazoAte`.
- `progressoEmItens`: soma de `progressoDoAmbiente` (reusar, não recontar).
- `resumoParaPublicar`: `semEstado = total − avaliados`; `ruim`/`naoFunciona` pelo campo `estado` do item; mídias
  só as `confirmada`.
- `desfechoDoEmail`: `null` fora de `publicada`. `prazoAte` → enviado. Senão olha só `eventosDoCiclo(eventos)`:
  o último entre `email_falhou` e `prazo_suspenso` decide (suspenso / não chegou com `dados.motivo` validado
  contra `MotivoEmail`, outro valor → `null`); nenhum → não chegou com `null`.
- `textoEmailEnviado('2026-12-14T22:00:00.000Z')` ===
  `'Laudo publicado e e-mail enviado. Prazo de ciência até 14/12 às 18:00 (horário de Mato Grosso do Sul).'`
  (fuso `FUSO_GESTAO`).
- `MOTIVO_EMAIL_NA_TELA`: provedor → motivo «o provedor de e-mail recusou», orientação «Confira o endereço e
  reenvie.»; erro → «falha no nosso sistema» / «Reenvie.»; sem_destinatario → «nenhum inquilino com acesso e
  e-mail» / «Nenhum inquilino com acesso à Área do Cliente e e-mail cadastrado. Resolva o acesso e reenvie.»;
  area_cliente_desligada → «a Área do Cliente não está contratada» / «Ative a Área do Cliente e reenvie.».
- `luminanciaMedia`: média de `0.2126 R + 0.7152 G + 0.0722 B` sobre 255, ignorando o alfa; array todo preto → 0,
  todo branco → 1.
- `videoToca('video/quicktime', () => '')` === false; `() => 'maybe'` === true.

- [ ] **Passo 1:** escrever `test/app/vistoria-tela.test.ts` com um `describe` por função acima e os casos do
  «Foco da revisão» 1, 3, 4 e 5. Fixtures montadas com `laudoPadrao` e eventos mínimos; nada de nome real.
- [ ] **Passo 2:** `pnpm vitest run test/app/vistoria-tela.test.ts` → FAIL (módulo não existe).
- [ ] **Passo 3:** implementar `vistoria-tela.ts`. Os textos 1–9 da spec entram literais.
- [ ] **Passo 4:** mesmo comando → PASS.

### Task 2: `progresso` no resumo da lista + tokens de contraste

**Arquivos:**
- Modificar: `layers/gestao/domain/vistoria-respostas.ts` (`ResumoVistoria.progresso?: { avaliados: number; total: number }`)
- Modificar: `server/utils/gestao-vistorias.ts:256` (`listarParaSessao`) — `progresso: progressoEmItens(v.laudo)`
  para gestão e vistoriador (é contagem, não dado da locação).
- Modificar: `layers/gestao/app/services/MockGestaoRepository.ts` (`listarVistorias`, mesmo campo)
- Modificar: `layers/gestao/app/assets/gestao-tema.css`
- Teste: `test/server/gestao-vistorias.test.ts`

- [ ] **Passo 1:** no `describe('o que o vistoriador vê')`, teste novo: laudo com 1 item avaliado de N →
  `lista[0].progresso` igual a `{ avaliados: 1, total: N }`, e `chavesProibidas(lista)` continua `[]`.
- [ ] **Passo 2:** rodar → FAIL. **Passo 3:** implementar. **Passo 4:** rodar → PASS.
- [ ] **Passo 5:** tokens em `gestao-tema.css`: claro `--ink-soft: #3f3f46`, `--danger: #991b1b`, novo
  `--line-controle: #71717a`; escuro `--ink-soft: #d4d4d8`, `--danger: #fecaca`, `--line-controle: #a1a1aa`,
  novo `--line-clicavel: #71717a`. `--line-2` não muda (é borda decorativa em todo o painel); controles novos
  usam `--line-controle`. Rodar `pnpm vitest run test/app/temas-no-css.test.ts` → PASS.

### Task 3: folha, visualizador, miniaturas e URLs

**Arquivos:**
- Criar: `layers/gestao/app/components/GestaoFolha.vue`
- Criar: `layers/gestao/app/components/GestaoVisualizadorMidia.vue`
- Criar: `layers/gestao/app/components/GestaoMiniaturas.vue`
- Criar: `layers/gestao/app/composables/useUrlsDeMidia.ts`
- Criar: `layers/gestao/domain/urls-de-midia.ts` (núcleo puro do composable) + `test/app/urls-de-midia.test.ts`
- Modificar: `layers/gestao/app/services/MockGestaoRepository.ts` (`midiasDaVistoria`, `urlMidiaVistoria`)
- Modificar: `app/pages/area-cliente/vistorias/[vistoriaId]/index.vue` (fotos e «Abrir vídeo» → visualizador)

**Interfaces (produz):**

```ts
// GestaoFolha.vue
props: { aberta: boolean; titulo: string; descricao?: string }
emits: { fechar: [] }
slots: default, acoes
// <dialog> com showModal()/close(); celular (< 768 px) = folha presa embaixo, desktop = diálogo central.
// h2 com tabindex=-1 recebe o foco ao abrir; Esc e clique no fundo emitem `fechar`.

// GestaoVisualizadorMidia.vue
props: { midias: MidiaNaTela[]; inicial: number | null; url: (id: string) => string | null | undefined }
emits: { fechar: []; renovar: [id: string] }
// `inicial === null` = fechado. Setas ‹ ›, contador «3 de 8», legenda, «Clarear» (filter: brightness(1.6)),
// Fechar em cima e embaixo, Esc, setas do teclado. Vídeo: `videoToca(mime, (m) => el.canPlayType(m))`; se não
// toca: «Este vídeo foi gravado num formato que este navegador não toca. Abra no celular ou no Safari.» e
// «Baixar vídeo» por último. Cores fixas (fundo #000, setas rgba(0,0,0,.75) com borda branca 2 px): serve ao
// /gestao e à Área do Cliente, que não tem as variáveis do painel.

// GestaoMiniaturas.vue
props: { midias: MidiaNaTela[]; url: (id: string) => string | null | undefined; max?: number }
emits: { abrir: [indice: number] }
// Botões de 44×44 com `aria-label` = legenda; foto com <img loading="lazy" decoding="async">, vídeo com ▶ sem
// pedir URL; `noAparelho` mostra «↑». Passou de `max` (padrão 6): último botão «+N».

// useUrlsDeMidia.ts
export function useUrlsDeMidia(buscar: (midiaId: string) => Promise<string | null>): {
  url: (id: string) => string | null | undefined   // undefined = ainda não pedida
  pedir: (ids: readonly string[]) => Promise<void> // até 4 por vez; ignora as já pedidas
  renovar: (id: string) => Promise<void>            // uma renovação por id; a segunda falha grava null
}
```

- [ ] **Passo 1:** `test/app/urls-de-midia.test.ts` sobre o núcleo puro (`criarUrlsDeMidia(buscar)` em
  `urls-de-midia.ts`, sem Vue): não pede duas vezes o mesmo id; no máximo 4 buscas simultâneas; `renovar`
  chama `buscar` de novo uma vez e, na segunda chamada para o mesmo id, grava `null` sem buscar (Foco 2).
- [ ] **Passo 2:** rodar → FAIL. **Passo 3:** implementar o núcleo e o composable (o composable só embrulha o
  mapa num `ref`). **Passo 4:** rodar → PASS.
- [ ] **Passo 5:** `GestaoFolha`, `GestaoMiniaturas`, `GestaoVisualizadorMidia`.
- [ ] **Passo 6:** mock da demo: `midiasDaVistoria` devolve 0 a 3 mídias por item avaliado (determinístico pelo
  id do item; 1 vídeo a cada ~10), e `urlMidiaVistoria` devolve um `data:image/svg+xml` gerado — fundo cinza,
  um desenho neutro e o número do item. Nenhuma foto real. Troca o comentário «não finge foto» pelo motivo novo:
  a revisão sem miniatura não mostra a proposta na apresentação.
- [ ] **Passo 7:** Área do Cliente: as miniaturas e «Abrir vídeo» abrem `GestaoVisualizadorMidia` com as URLs já
  pedidas por `abrirFotos`; nenhuma outra mudança na página.
- [ ] **Passo 8:** checkpoint `pnpm typecheck && pnpm test`.

### Task 4: lista

**Arquivos:**
- Modificar: `layers/gestao/app/pages/gestao/vistorias/index.vue`
- Criar: `layers/gestao/app/components/GestaoVistoriaCartao.vue`

**Interfaces:**
- Consome: `blocosDaLista`, `verboDoCampo`, `emailNaoChegou`, `TEXTO_CONTESTADA_LISTA` (Tarefa 1); `GestaoFolha`.
- `GestaoVistoriaCartao` props: `{ vistoria: ResumoVistoria; bloco: BlocoDaLista; principal: boolean }`.
  `principal` = o único cartão com botão amarelo na tela.

- [ ] **Passo 1:** blocos na ordem da spec (Com você no campo → Responder ao inquilino → Para revisar → Outras),
  título com marcador amarelo de 8 px. O amarelo vai para o 1º cartão de `campo`; sem campo, para o 1º de
  `responder`; senão nenhum. Os outros botões: contornados (`border-[var(--line-controle)]`).
- [ ] **Passo 2:** cartão: endereço, código, tipo, estado com ícone (! devolvida/e-mail; ↑; ✓), «34 de 67 itens»
  quando houver `progresso`, verbo do campo ou «Revisar» / «Ver contestação». Devolvida: «o motivo aparece ao
  abrir». `emailNaoChegou`: «! E-mail não chegou» + «Ver o motivo».
- [ ] **Passo 3:** abas viram «Filtrar» → `GestaoFolha` com radio nativo em dois grupos (Em andamento /
  Encerradas) e «Mostrando N de M» com `role=status`. O filtro continua em `?estado=`.
- [ ] **Passo 4:** «Problemas não vistos» vira uma linha discreta («N problemas relatados · Ver») que abre a seção
  atual; `GestaoOcorrenciaCard` não muda.
- [ ] **Passo 5:** sem rede: faixa da spec e cada vistoria do aparelho com botão «Abrir» (44 px). Primeiro uso:
  a frase da spec no cartão com «Iniciar no campo».
- [ ] **Passo 6:** desktop (≥ 1024 px): blocos em grade em cima, tabela embaixo com a coluna «Próximo passo»
  (botão contornado ou «—»).
- [ ] **Passo 7:** checkpoint.

### Task 5: revisão (`em_revisao`, `publicada`)

**Arquivos:**
- Modificar: `layers/gestao/app/components/GestaoLaudoEditor.vue`
- Modificar: `layers/gestao/app/pages/gestao/vistorias/[id]/index.vue`
- Criar: `layers/gestao/app/components/GestaoPublicarFolha.vue`
- Criar: `layers/gestao/app/components/GestaoDesfechoEmail.vue`
- Criar: `layers/gestao/app/components/GestaoContestacaoExterna.vue` (o formulário atual, movido para uma folha,
  validação idêntica)

**Interfaces:**
- `GestaoLaudoEditor` ganha props `midias?: Record<string, MidiaNaTela[]>`, `url?: (id: string) => string | null | undefined`,
  `filtros?: ReadonlySet<FiltroRevisao>`, `mudaram?: ReadonlySet<string>`; emit `abrir-midia: [midias: MidiaNaTela[], indice: number]`;
  slot `item-acoes` com `{ item, ambiente }`; `defineExpose({ abrirAmbiente(id: string): void, proximoNaoAvaliado(): string | null })`.
  Em leitura: item «Bom» sem observação numa linha; `itemEhExcecao` em caixa com borda inteira e «!»; toda
  linha com `GestaoMiniaturas`; cabeçalho do ambiente com «N de M itens» e «Ver fotos do ambiente».
- `GestaoPublicarFolha` props `{ aberta: boolean; resumo: ResumoParaPublicar; ocupado: boolean }`, emits
  `{ fechar: []; confirmar: []; ver: [filtro: FiltroRevisao] }`.
- `GestaoDesfechoEmail` props `{ desfecho: DesfechoEmail; podeReenviar: boolean; locacaoId: string; ocupado: boolean }`,
  emits `{ reenviar: [] }`. Enviado = texto 2; não chegou = texto 3 + motivo + orientação; sem destinatário
  acrescenta «Abrir a locação» (contornado); suspenso = texto 7. Reenviar (amarelo) em todos quando
  `podeReenviar`.

- [ ] **Passo 1:** editor com as props novas; numeração e cópia de trabalho intactas.
- [ ] **Passo 2:** página: fotos por item via `useUrlsDeMidia(store.vistorias.urlMidia)`, pedindo só as do ambiente
  aberto. A seção «Fotos e vídeos» do fim sai; `abrirMidia` com `window.open` sai.
- [ ] **Passo 3:** topo no celular: vistoriador com «Trocar» (se `reatribuir`, numa folha), «⋯» com Histórico e
  Laudo para impressão; comparação de saída recolhida em `<details>` «Comparar com a entrada · N mudaram».
- [ ] **Passo 4:** barra fixa embaixo (celular) / painel «Sua decisão» sticky (desktop): Filtrar (folha com
  checkbox, «Mostrando N de M itens»), Ir para ambiente, Devolver (contornado, se `devolver`), Publicar (amarelo,
  se `publicar`). Folha de Devolver só com o motivo (`textarea`, obrigatório). `confirm()` sai de publicar e
  devolver.
- [ ] **Passo 5:** `SUCESSO.publicarAdendo` vira «Adendo publicado. O inquilino recebe novo e-mail e tem novo
  prazo de 5 dias.»; o toast de erro de e-mail some (o desfecho fica na tela).
- [ ] **Passo 6:** publicada: `GestaoDesfechoEmail` no topo quando `desfechoDoEmail` ≠ `null`; prazo correndo =
  «Agora é com o inquilino, até …» sem botão. «Registrar contestação recebida por outro meio» como link do painel
  sempre que `acoes` a tiver (independe de `temAcaoNaCaixa`), abrindo `GestaoContestacaoExterna` com o texto 8.
- [ ] **Passo 7:** quando `podeEditar` (rascunho/devolvida vistos no detalhe): o amarelo é o verbo do campo;
  «Salvar laudo» fica contornado.
- [ ] **Passo 8:** checkpoint.

### Task 6: campo

**Arquivos:**
- Modificar: `layers/gestao/app/components/GestaoCapturaMidia.vue` (por item, sem select)
- Criar: `layers/gestao/app/composables/useLuminancia.ts` (`medirLuminancia(blob: Blob): Promise<number | null>`,
  canvas de 64 px, `null` se o navegador não decodificar)
- Modificar: `layers/gestao/app/composables/useFilaVistoria.ts` (`midiasNoAparelho` devolve
  `{ midiaId, alvoId, tipo, mime }[]`; novo `blobDaMidia(midiaId: string): Promise<Blob | null>`)
- Modificar: `layers/gestao/app/pages/gestao/vistorias/[id]/campo.vue`

**Interfaces:**
- `GestaoCapturaMidia` props `{ vistoriaId: string; alvoId: string; rotulo: string; bloqueado: boolean; motivoBloqueio?: string }`,
  emits `{ guardada: [] }`. Foto (amarelo) e Vídeo (contornado). Foto: reduzir → `medirLuminancia` →
  `fotoEscura` ? prévia com «Foto escura. Refazer com a lanterna?», «Refazer» (descarta e reabre a câmera) e
  «Usar assim» : `fila.adicionarMidia`. Nada entra na fila antes da escolha.

- [ ] **Passo 1:** fila e luminância. **Passo 2:** captura por item, pelo slot `item-acoes` do editor.
- [ ] **Passo 3:** miniaturas do item = servidor confirmadas + aparelho (`noAparelho`, object URL de
  `blobDaMidia`, revogada ao desmontar); última foto em ~120 px.
- [ ] **Passo 4:** estado do item como radio nativo no editor (modo edição); «⋯» do item com Renomear e Remover;
  remover mostra toast «Item removido: … · Desfazer · ✕» que fica até a próxima ação.
- [ ] **Passo 5:** topo: voltar, selo de envio (Tudo enviado / ↑ N aguardando / ! N recusados) com
  `span.sr role=status aria-atomic` só para mudança de situação, «34 de 67 itens». Devolvida: seção com o motivo
  literal.
- [ ] **Passo 6:** barra de baixo: ‹ ambiente › e «Próximo item não avaliado» (via `defineExpose` do editor);
  em devolvida o amarelo é «Ir ao 1º item por avaliar».
- [ ] **Passo 7:** Enviar para revisão (amarelo) e «Publicar sem revisão» (contornado, se `publicar`) travados só
  por `!podeFinalizar || daCopia`, com cadeado e o motivo dentro do botão; «N itens sem estado. Não impede o
  envio.» como aviso. Publicar abre `GestaoPublicarFolha` com o mesmo resumo da revisão.
- [ ] **Passo 8:** folha de envio (do selo): por arquivo, `MOTIVO[r.motivo]`; recusa definitiva → Baixar /
  Descartar (confirmação numa `GestaoFolha` própria); falha de rede → «Tentando de novo sozinho quando houver
  sinal» + «Tentar agora» (`fila.processar()`). A seção «Recusados pelo servidor» sai da página.
- [ ] **Passo 9:** avisos ao abrir numa seção com h2 (fora do app, armazenamento negado, cópia do aparelho);
  conflito e sessão vencida continuam `role=alert`, um por vez.
- [ ] **Passo 10:** após enviar: «Enviado para revisão. Se voltar para correção, ela aparece como Devolvida na sua
  lista.»
- [ ] **Passo 11:** checkpoint.

### Task 7: contestada

**Arquivos:**
- Modificar: `layers/gestao/app/pages/gestao/vistorias/[id]/index.vue` (seção da contestação)
- Modificar: `layers/gestao/app/components/GestaoAdendoEditor.vue` (texto 5; «Publicar adendo» abre folha)
- Criar: `layers/gestao/app/components/GestaoSubstituirFolha.vue`

**Interfaces:**
- `GestaoSubstituirFolha` props `{ aberta: boolean; vistoriadores: Vistoriador[]; inicial: string; ocupado: boolean }`,
  emits `{ fechar: []; confirmar: [vistoriadorId: string] }`. Texto 6, «Quem vai a campo» em radio, «Voltar»
  com o foco, dois passos «Agora» / «Quando a nova for publicada». Substitui o `confirm()` de `criarVinculada`.

- [ ] **Passo 1:** cabeçalho com o texto 4 e o prazo original; itens contestados primeiro (laudo × inquilino, com
  `GestaoMiniaturas` dos dois lados e o visualizador); laudo inteiro recolhido abaixo.
- [ ] **Passo 2:** barra: «Responder com adendo» (amarelo, se `respondeComAdendo`) e «Substituir por nova
  vistoria» (contornado, texto `--danger`, só se `publicarAdendo` estiver em `acoes` e não houver `vinculadaId`;
  a regra atual de quando a vinculada é oferecida não muda).
- [ ] **Passo 3:** trava da locação: a tela só obedece a `acoes`. Com `acoes` vazio e estado contestada, mostra
  `MSG_FIM_DO_ACESSO` quando o servidor sinalizar fim do acesso — se o detalhe não trouxer a trava, mostrar só
  «Nenhuma ação disponível para esta locação.» e **não** inventar o motivo.
- [ ] **Passo 4:** depois do adendo, o mesmo `GestaoDesfechoEmail`.
- [ ] **Passo 5:** checkpoint.

### Task 8: verificação na demo

- [ ] **Passo 1:** `preview_start` do servidor de dev (`gestao-seed` em `.claude/launch.json`, se existir;
  não editar o launch.json), `http://dev.localhost:3000/gestao`.
- [ ] **Passo 2:** `preview_resize` mobile, claro e escuro: lista (um amarelo), revisão (miniatura → visualizador,
  publicar → folha → desfecho), campo (foto por item, barra de baixo, envio), contestada.
- [ ] **Passo 3:** console sem erro; `preview_screenshot` de cada tela como prova.
- [ ] **Passo 4:** `preview_resize` desktop no fim.
- [ ] **Passo 5:** `pnpm typecheck && pnpm test` final.
