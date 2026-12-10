# Área do Cliente, fatia 7: Estados — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Os estados globais da Área do Cliente como aprovados no canvas.
- **Sem conexão:** faixa no topo, ações que precisam de rede com `aria-disabled` e o motivo, e a barra do pé sai.
- **Sessão expirada (pendência da parte 6):** as ações dentro dos cartões deixam de parecer ativas, como no «Sem conexão».
- **Carregando, falha, nenhum contrato, locação indisponível:** esqueleto com a forma do conteúdo, falha com cara de erro e «Tentar de novo» no pé, contato na própria tela, «Abrir outro contrato».
- **Falha ao recarregar com a tela carregada:** a faixa ganha título, «!» e botão de 44 px.
- **Locação encerrada:** a faixa sai das páginas e vai para o layout, em toda aba.

**Architecture:**
- Regra pura em `shared/utils/portal-estados.ts`, testada em Node: qual faixa o layout mostra, o motivo de uma ação bloqueada e as linhas da faixa de encerrada.
- O estado da rede mora num `useState` (`usePortalConexao`), alimentado por `navigator.onLine` e pelos eventos `online`/`offline`, iniciado no `onMounted` do layout. Sem service worker e sem guardar dado (isso é o B12, fora do escopo).
- «Bloqueada» = sem rede OU sessão expirada. `PortalBarraAcao` deixa de teleportar quando bloqueada: o conteúdo fica no cartão, sem amarelo, e o pé fica só com as abas (ou com «Entrar de novo», na sessão expirada com rede).
- Nada muda no servidor. Não há migration, endpoint nem dado novo.

**Tech Stack:** Nuxt 4, Vue 3.5, Vitest em Node puro.

**Spec:** `docs/superpowers/specs/2026-12-10-area-cliente-ui-design.md`, seção «7. Estados».
- Tela: quadro `Estados` do canvas https://claude.ai/artifact/7eHyXkZYePxNva3Rc7wZX7.
- Os textos do canvas estão copiados abaixo; não é preciso abrir o canvas.
- Já feito em partes anteriores, e fora desta fatia: erro de download em Documentos com «!», `role="alert"` e «Atualizar a lista» (parte 4); «Faltam N dias/horas» arredondado para baixo (parte 5); «Conferir a vistoria» na barra do Início em locação encerrada (parte 2).

## Global Constraints

- **Corte do celular:** `max-width: 767px`. Nunca `min-width` em `@media` nos arquivos que `test/shared/portal-mobile.test.ts` varre.
- **Amarelo (`--gestao-amarelo`):** no celular, só no botão da barra do pé. Uma ação bloqueada nunca é amarela, nem no cartão.
- **Bloqueio por `aria-disabled="true"`, nunca `disabled`:** o botão continua no foco, o motivo vai em `aria-describedby`, e o clique e o Enter não fazem nada (o handler confere o bloqueio antes de agir).
- **Links de navegação não bloqueiam:** abas, atalhos e «Conferir a vistoria» continuam links. Só bloqueia o que chama o servidor.
- **Copiar a linha digitável continua** sem rede: o número já está na tela.
- **Alvos:** botão principal 48 px; botões secundários e o da faixa 44 px.
- **Símbolos** («!» no erro) sempre com `aria-hidden="true"`; o texto sozinho tem que bastar.
- **Nada gravado no navegador e nenhum cookie.** A política de privacidade não muda.
- **Textos:** os desta página, palavra por palavra. Os marcados «(novo)» não estão no canvas; vão para «Decisões para rever» no PR.
- **Comentários em português:** explicam o porquê, com a alternativa descartada (ver `CLAUDE.md`).
- **Testes de tela** são de fonte, em Node puro, como em `test/app/telas-de-acesso.test.ts`. Não há teste de DOM.
- **Validação:** `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json` (o `pnpm typecheck` quebra neste ambiente). O e2e grava no banco de produção e **não roda**.

### Textos

| Onde | Texto |
|---|---|
| Faixa sem conexão | «Sem conexão. Os dados podem estar desatualizados.» |
| Motivo, Financeiro | «Sem conexão: baixar o boleto e enviar o comprovante precisam de internet.» |
| Motivo, Documentos (novo) | «Sem conexão: baixar o arquivo precisa de internet.» |
| Motivo, Vistoria (novo) | «Sem conexão: responder à vistoria precisa de internet.» |
| Motivo, Problemas no imóvel (novo) | «Sem conexão: registrar um problema precisa de internet.» |
| Motivo, «Tentar de novo» (novo) | «Sem conexão: tente de novo quando a internet voltar.» |
| Motivo, sessão expirada (qualquer ação) | `MENSAGEM_DE_FALHA.sessao` («Sua sessão expirou. Entre novamente para continuar.») |
| Falha ao carregar | título «Não foi possível carregar.», texto `erro` ou «Não conseguimos falar com o servidor. Verifique sua conexão e tente de novo.», botões «Tentar de novo» e «Falar com a imobiliária» |
| Falha ao recarregar (faixa) | título «Não foi possível atualizar.», texto `erro`, botão «Tentar de novo» |
| Nenhum contrato | título e texto de hoje, e o bloco `PortalContato` no lugar do link |
| Locação indisponível | título e texto de hoje, botões «Abrir outro contrato» e «Falar com a imobiliária» |
| Encerrada, inquilino | «Locação encerrada: boleto e comprovante ficam só para consulta.» |
| Encerrada, outros papéis | «Locação encerrada: os dados ficam só para consulta.» |
| Encerrada, com vistoria publicada | segunda linha: «A vistoria de saída ainda pode ser aceita ou contestada até o fim do prazo.» |

## Review Focus

1. **Rede caindo no meio de uma ação** (download em curso, folha do comprovante aberta): a ação em curso termina ou falha com a frase de hoje; o que ainda não começou fica bloqueado. Ao voltar a rede, a barra volta ao pé sem recarregar a página. Guarda de fonte na Tarefa 2.
2. **Sem rede e sessão expirada juntas:** a faixa é a de sem conexão (entrar de novo também precisa de rede) e o pé fica só com as abas. Com a rede de volta, aparecem a faixa e a barra «Entrar de novo». Testes na Tarefa 1.
3. **Hidratação:** no servidor `online` é `true`; a leitura de `navigator.onLine` só acontece no `onMounted`. Uma página aberta sem sinal não pode gerar aviso de hidratação novo. Guarda de fonte na Tarefa 1.
4. **Clique em botão `aria-disabled`:** o navegador ainda entrega o clique e o Enter. Todo handler bloqueável confere o bloqueio antes de agir. Guardas de fonte nas Tarefas 2 e 3.
5. **«Abrir outro contrato» sem outro contrato:** o botão só aparece com mais de uma opção na lista (a mesma regra do botão «Trocar contrato»). Guarda de fonte na Tarefa 4.

---

### Task 1: Regras puras, o estado da rede e as faixas do layout

**Files:**
- Create: `shared/utils/portal-estados.ts`, `app/composables/usePortalConexao.ts`, `app/composables/usePortalBloqueio.ts`
- Modify: `app/layouts/portal.vue` (faixas e `.dock`)
- Test: `test/shared/portal-estados.test.ts`, `test/app/portal-estados.test.ts` (novo, de fonte)

**Interfaces:**
- Produces:
  - `TEXTO_SEM_CONEXAO: string`
  - `type AcaoComRede = 'cobranca' | 'documento' | 'vistoria' | 'problema' | 'atualizar'`
  - `MOTIVO_SEM_CONEXAO: Record<AcaoComRede, string>`
  - `motivoDoBloqueio(s: { online: boolean; expirada: boolean }, acao: AcaoComRede): string | null`
  - `type FaixaDoPortal = 'sem-conexao' | 'sessao' | 'recarga' | null`
  - `faixaDoPortal(s: { online: boolean; expirada: boolean; erroComDetalhe: boolean }): FaixaDoPortal`
  - `linhasDaEncerrada(papel: PapelPortal, vistorias: readonly ResumoVistoriaPortal[]): string[]` (usada na Tarefa 5)
  - `usePortalConexao(): { online: Ref<boolean>; iniciar: () => () => void }`: `useState('portal-online', () => true)`; `iniciar` lê `navigator.onLine`, liga os dois eventos e devolve a função que os desliga.
  - `usePortalBloqueio(acao: AcaoComRede): ComputedRef<string | null>`: `motivoDoBloqueio` sobre `usePortalConexao().online` e `usePortalSessionExpired().expired`.
  - `usePortalBloqueada(): ComputedRef<boolean>` (no mesmo arquivo): `!online || expired`.

- [ ] **Step 1: Testes puros** em `test/shared/portal-estados.test.ts`:
  - `motivoDoBloqueio({ online: true, expirada: false }, 'cobranca')` é `null`;
  - sem rede, cada `AcaoComRede` devolve o texto da tabela;
  - sem rede e expirada juntas devolve o de sem rede;
  - só expirada devolve `MENSAGEM_DE_FALHA.sessao` para toda ação;
  - `faixaDoPortal`: sem rede vence sessão e recarga; sessão vence recarga; recarga só com `erroComDetalhe`; tudo certo é `null`;
  - `linhasDaEncerrada('inquilino', [])` é `['Locação encerrada: boleto e comprovante ficam só para consulta.']`; `'proprietario'` e `'fiador'` dão a frase de outros papéis; com uma vistoria `estado: 'publicada'` entra a segunda linha; com vistorias só em outros estados, não.
- [ ] **Step 2:** rodar `pnpm vitest run test/shared/portal-estados.test.ts`; esperado: FAIL (módulo não existe).
- [ ] **Step 3:** implementar `portal-estados.ts` e os dois composables.
- [ ] **Step 4: Layout.**
  - Iniciar a conexão no `onMounted` e desligar no `onBeforeUnmount`.
  - As faixas seguem `faixaDoPortal` (cadeia `v-if`/`v-else-if` única):
    - `sem-conexao`: `role="status"`, só o texto `TEXTO_SEM_CONEXAO`, sem botão;
    - `sessao`: a de hoje, sem mudança;
    - `recarga`: «!» (`aria-hidden`), título «Não foi possível atualizar.» em `<b>` ou `<strong>`, o `erro` embaixo, e «Tentar de novo» com 44 px e contorno (não amarelo, a tela por baixo já tem o seu). Continua `role="alert"`.
  - No `.dock`: `.barra-sessao` só com `faixa === 'sessao'`; `#portal-acao` com `v-show` só quando `!bloqueada` (continua `v-show`, pelo motivo do comentário que está lá).
- [ ] **Step 5: Guardas de fonte** em `test/app/portal-estados.test.ts`: o layout importa `faixaDoPortal`; nenhum `navigator.onLine` fora de `usePortalConexao.ts` em `app/`; em `usePortalConexao.ts` o `navigator` só aparece dentro de `iniciar`; o `v-show` do `#portal-acao` usa a condição de bloqueio; o botão da faixa de recarga não usa a classe amarela.
- [ ] **Step 6:** `pnpm test` e o `vue-tsc`; esperado: tudo passa.
- [ ] **Step 7:** `git add` dos arquivos desta tarefa (sem commit).

### Task 2: Barra do pé bloqueada e o cartão do Financeiro

**Files:**
- Modify: `app/components/portal/PortalBarraAcao.vue`, `app/components/portal/PortalCobrancaInquilino.vue`
- Test: `test/app/portal-estados.test.ts`

**Interfaces:**
- Consumes: `usePortalBloqueada()`, `usePortalBloqueio('cobranca')` da Tarefa 1.
- Produces: `PortalBarraAcao` com o Teleport desligado quando bloqueada (`:disabled="!celular || bloqueada"`) e o slot com a prop `bloqueada: boolean`. Nenhuma prop nova.

- [ ] **Step 1: Guardas de fonte que falham:**
  - `PortalBarraAcao` usa `usePortalBloqueada` e passa `bloqueada` ao slot;
  - no cartão, «Baixar boleto», «Já paguei: enviar comprovante» / «Enviar outro comprovante», «Boleto vencido? Pedir segunda via» (os dois ramos) e «Ver arquivo enviado» têm `:aria-disabled` e `:aria-describedby` ligados ao motivo;
  - `baixar`, `registrarSegundaVia`, `pedirSemWhats` e o `emit('comprovante')` conferem o bloqueio antes de agir;
  - «Copiar» da linha digitável não tem `aria-disabled`;
  - o botão do boleto bloqueado não leva a classe `cob-pri`.
- [ ] **Step 2:** rodar; esperado: FAIL.
- [ ] **Step 3: Implementar.**
  - Um parágrafo de motivo por cartão (`id` único por cobrança), visível, depois dos botões.
  - Bloqueado, o boleto usa o estilo secundário do cartão (o de «Já paguei»), ao lado dele.
  - O link da segunda via bloqueado continua `<a>` com `href`, ganha `aria-disabled`, e o clique faz `preventDefault`: o WhatsApp não abre sem rede, e o link não some do foco.
  - O mesmo bloqueio vale com a sessão expirada (a pendência da parte 6), e o motivo vem de `usePortalBloqueio`.
- [ ] **Step 4:** `pnpm test` e o `vue-tsc`; esperado: tudo passa.
- [ ] **Step 5:** `git add` (sem commit).

### Task 3: As outras ações que precisam de rede

**Files:**
- Modify: `app/pages/area-cliente/documentos.vue`, `app/pages/area-cliente/vistorias/[vistoriaId]/index.vue`, `app/components/portal/PortalVistoriaAceite.vue`, `app/components/portal/PortalVistoriaEnvio.vue`, `app/components/portal/PortalOcorrencias.vue`
- Test: `test/app/portal-estados.test.ts`

**Interfaces:**
- Consumes: `usePortalBloqueio(acao)` da Tarefa 1; `PortalBarraAcao` da Tarefa 2.

Cada tela ganha UM elemento de motivo (`id` estável por tela) e liga a ele todo botão bloqueável. A ação de cada tela:

| Tela | Ação | Botões |
|---|---|---|
| Documentos | `documento` | cada «Baixar» |
| Vistoria (detalhe) | `vistoria` | «Contestar itens», «Aceitar vistoria», «Contestar» de cada item, o baixar do laudo, e o botão que confirma em `PortalVistoriaAceite` e em `PortalVistoriaEnvio` |
| Problemas no imóvel | `problema` | «Registrar problema» e «Enviar» |

- [ ] **Step 1: Guardas de fonte que falham:** em cada arquivo da tabela, `usePortalBloqueio('<ação>')`; os botões da tabela com `:aria-disabled` e `:aria-describedby`; cada handler confere o bloqueio antes de agir. Em Documentos, o `aria-describedby` de hoje (erro do download, «doc-motivo») continua: junte os ids com espaço quando houver mais de um.
- [ ] **Step 2:** rodar; esperado: FAIL.
- [ ] **Step 3:** implementar. Os textos dos botões não mudam.
- [ ] **Step 4:** `pnpm test` e o `vue-tsc`; esperado: tudo passa.
- [ ] **Step 5:** `git add` (sem commit).

### Task 4: Carregando, falha, nenhum contrato e locação indisponível

**Files:**
- Create: `app/composables/usePortalTrocaContrato.ts`
- Modify: `app/components/portal/PortalPagina.vue`, `app/components/portal/PortalVazio.vue`, `app/components/portal/PortalTrocaContrato.vue`
- Test: `test/app/portal-estados.test.ts`

**Interfaces:**
- Consumes: `PortalBarraAcao` (Tarefa 2), `usePortalBloqueio('atualizar')` (Tarefa 1), `PortalContato` (existe).
- Produces: `usePortalTrocaContrato(): { aberta: Ref<boolean>; podeTrocar: ComputedRef<boolean>; abrir: () => void }`, com `useState('portal-troca-aberta', () => false)`. `podeTrocar` é a regra do `mostrar` de hoje em `PortalTrocaContrato` (mais de uma opção e uma selecionada), que passa a ler daqui.

- [ ] **Step 1: Guardas de fonte que falham:**
  - **Carregando:** o esqueleto tem a forma de um cartão com botão e de uma lista (pelo menos três blocos de alturas diferentes, um com a forma de botão) e mantém `aria-busy="true"`, `aria-label="Carregando"` e o `prefers-reduced-motion`.
  - **Falha:** `PortalVazio` com a prop nova `tom: 'vazio' | 'erro'` (padrão `vazio`). No erro: «!» `aria-hidden` no lugar da casinha, borda sólida em tom de erro (não tracejada), sem `role="status"`, e o `h2` com `tabindex="-1"`. «Tentar de novo» fica num `PortalBarraAcao` com rótulo «Não foi possível carregar.», bloqueado por `usePortalBloqueio('atualizar')`. «Falar com a imobiliária» é um link para `/area-cliente/ajuda`.
  - **Foco da falha:** ao entrar no estado `falha` (inclusive depois de um «Tentar de novo» que falhou de novo), o foco vai para o `h2` do erro, depois do `nextTick`.
  - **Nenhum contrato:** `PortalContato` no lugar do link para a Ajuda.
  - **Locação indisponível:** «Abrir outro contrato» (`button`, amarelo, dentro de `PortalBarraAcao`) só com `podeTrocar`, e chama `abrir()`; «Falar com a imobiliária» como link de contorno.
  - `PortalTrocaContrato` lê `aberta` e `podeTrocar` do composable.
- [ ] **Step 2:** rodar; esperado: FAIL.
- [ ] **Step 3:** implementar. O foco ao fechar a folha volta ao botão que a abriu: confira no navegador que o `GestaoFolha` (`<dialog>`) já faz isso também para «Abrir outro contrato»; se não fizer, guarde o elemento ativo em `abrir()` e devolva o foco a ele ao fechar.
- [ ] **Step 4:** `pnpm test` e o `vue-tsc`; esperado: tudo passa.
- [ ] **Step 5:** `git add` (sem commit).

### Task 5: Faixa de locação encerrada no layout

**Files:**
- Modify: `app/layouts/portal.vue`, `app/pages/area-cliente/index.vue`, `app/pages/area-cliente/financeiro.vue`, `app/components/portal/PortalOcorrencias.vue`
- Test: `test/app/portal-estados.test.ts`, e os testes que hoje leem as faixas removidas

**Interfaces:**
- Consumes: `linhasDaEncerrada` (Tarefa 1), `usePortalVistorias().itens`.

- [ ] **Step 1: Guardas de fonte que falham:**
  - o layout mostra a faixa com `detalhe?.encerrada`, uma linha por item de `linhasDaEncerrada(detalhe.papel, vistorias.itens.value)`, `role="status"`, entre as faixas da Tarefa 1 e o `<main>`;
  - nenhuma página nem componente de `app/pages/area-cliente/**` e `app/components/portal/**` contém mais «Locação encerrada:» (a faixa vive só no layout);
  - continua em `index.vue` o resto do que depende de `encerrada` (atalhos, cartão «Contrato encerrado»).
- [ ] **Step 2:** rodar; esperado: FAIL.
- [ ] **Step 3:** implementar. Remova `vg-encerrada`, `fin-encerrada` e o `po-caixa` de encerrada com o CSS deles, e o `vistoriaPendente` do `index.vue` se não sobrar uso. Ajuste os testes existentes que procuravam a faixa nas páginas.
- [ ] **Step 4:** `pnpm test` e o `vue-tsc`; esperado: tudo passa.
- [ ] **Step 5:** `git add` (sem commit).

## Verificação no navegador (depois das tarefas)

Com o demo na porta 3007 e o `matriz.sh` da parte 6, a 188, 375 e 1280 px, claro e escuro:
- Financeiro sem rede (Playwright `context.setOffline(true)` depois da carga): faixa, botões no cartão com o motivo, pé só com as abas; de volta online, a barra volta.
- Sem rede e sessão expirada juntas; só sessão expirada (ações dos cartões bloqueadas no desktop).
- Falha ao carregar (a lista respondida com erro dentro do navegador): foco no título, «Tentar de novo» no pé.
- Nenhum contrato, locação indisponível com «Abrir outro contrato» e foco de volta ao fechar a folha.
- Encerrada em Início, Financeiro, Documentos e Imóvel.
- Nenhuma rolagem lateral, e nenhum erro de console novo além do aviso de hidratação já conhecido.
