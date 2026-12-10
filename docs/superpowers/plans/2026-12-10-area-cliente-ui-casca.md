# Área do Cliente · fatia 1, a casca: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** trocar o burger e os dois `<select>` do portal por barra inferior com 4 abas, folha «Mais», folha de troca de contrato e barra de ação fixa no pé, que as outras fatias vão usar.

**Architecture:** a regra (quais abas, qual está ativa, o que vai na folha «Mais», as opções de contrato) mora em funções puras em `shared/utils/portal-navegacao.ts`, testadas em Node. Três componentes novos desenham: `PortalAbas`, `PortalTrocaContrato` e `PortalBarraAcao`. As folhas usam `GestaoFolha` (`<dialog>` nativo, do PR 178). O layout passa a ter um `.dock` no pé com o alvo da barra de ação e as abas.

**Tech Stack:** Nuxt 4, Vue 3.5 (`<Teleport defer>`), `@vueuse/core` (`useMediaQuery`), Vitest em Node puro.

**Spec:** `docs/superpowers/specs/2026-12-10-area-cliente-ui-design.md` (seção 1, «Casca»). Desenho: quadros «Main» e «Contexto» do canvas.

**Pré-requisito:** PR 178 na main (traz `layers/gestao/app/components/GestaoFolha.vue`). Sem ele, a tarefa 2 em diante não compila.

## Global Constraints

- Corte do celular: `max-width: 767px`, o mesmo do `PortalMenu`. `test/shared/portal-mobile.test.ts` proíbe `min-width` em px e largura fixa maior que 360 px nos arquivos do portal.
- Amarelo da marca (`--brand`) no celular só dentro da barra de ação do `.dock`.
- O `nav` das abas se chama «Seções». O `nav` lateral do desktop também passa a «Seções» (os dois nunca aparecem juntos).
- Rótulo da aba: `font-size: clamp(13px, 1em, 20px)`, até 2 linhas, `hyphens: manual` com `&shy;` em «Docu&shy;mentos» e «Fi&shy;nanceiro».
- Alvo de toque mínimo de 48 px nas abas e nos itens das folhas.
- Links internos levam a seleção junto: `query: { l, p }` (como `PortalMenu` faz hoje).
- Nada novo no `localStorage`, em cookie ou em serviço externo (spec, seção Privacidade).
- Comentários em português, no estilo do repositório: o porquê, com a alternativa descartada.

## Review Focus

- Cliente com um contrato só: o botão de troca de contrato não aparece (hoje os `<select>` também somem).
- Fiador: a segunda aba diz «Situação», e a folha «Mais» não oferece Vistorias (o fiador não tem vistoria, PR 176).
- Página que mora na folha «Mais» (Imóvel, Solicitações, Ajuda, Vistorias): a aba «Mais» fica com `aria-current="page"`, e nenhuma das outras.
- Troca de contrato pela folha com o papel diferente do atual: a URL muda `l` e `p` juntos, e a folha fecha.
- Teclado aberto no celular com a folha aberta: `GestaoFolha` já sobe pela `visualViewport`; nada a fazer aqui além de não envolver a folha num contêiner `overflow: hidden`.

---

### Task 1: regras de navegação em função pura

**Files:**
- Create: `shared/utils/portal-navegacao.ts`
- Test: `test/shared/portal-navegacao.test.ts`

**Interfaces:**
- Produces:
  - `type ChaveAba = 'inicio' | 'financeiro' | 'documentos' | 'mais'`
  - `interface AbaPortal { chave: ChaveAba; rotulo: string; rota: string | null; icone: string }` (`rota` nula só em «mais»; `rotulo` pode trazer `­`)
  - `abasDoPortal(papel: PapelPortal | null): AbaPortal[]`
  - `interface ItemMais { rota: string; rotulo: string; hash?: string; icone: string }`
  - `itensDoMais(papel: PapelPortal | null, temVistorias: boolean): ItemMais[]`
  - `abaAtiva(path: string): ChaveAba | null`
  - `interface OpcaoContrato { chave: string; id: string; papel: PapelPortal; imovel: string; papelRotulo: string; encerrada: boolean }`
  - `opcoesDeContrato(lista: readonly ResumoLocacaoPortal[]): OpcaoContrato[]`

- [ ] **Step 1: Escrever os testes**

```ts
describe('abasDoPortal', () => {
  test('inquilino e proprietário: Início, Financeiro, Documentos, Mais', () => {
    expect(abasDoPortal('inquilino').map((a) => a.chave)).toEqual(['inicio', 'financeiro', 'documentos', 'mais'])
    expect(abasDoPortal('inquilino')[1].rotulo.replace(/­/g, '')).toBe('Financeiro')
  })
  test('fiador: a segunda aba é Situação, na mesma rota', () => {
    const fin = abasDoPortal('fiador')[1]
    expect(fin.rotulo).toBe('Situação')
    expect(fin.rota).toBe('/area-cliente/financeiro')
  })
  test('«Mais» não tem rota', () => expect(abasDoPortal(null)[3].rota).toBeNull())
})

describe('itensDoMais', () => {
  test('ordem com vistorias: Imóvel, Vistorias, Solicitações, Ajuda, Atividades', () => {
    expect(itensDoMais('inquilino', true).map((i) => i.rotulo)).toEqual(['Meu imóvel', 'Vistorias', 'Solicitações', 'Ajuda', 'Atividades'])
  })
  test('fiador nunca recebe Vistorias, mesmo com itens', () => {
    expect(itensDoMais('fiador', true).some((i) => i.rotulo === 'Vistorias')).toBe(false)
  })
  test('Atividades leva à âncora da Visão geral', () => {
    expect(itensDoMais('inquilino', false).at(-1)).toMatchObject({ rota: '/area-cliente', hash: '#vg-ativ' })
  })
})

describe('abaAtiva', () => {
  test.each([
    ['/area-cliente', 'inicio'],
    ['/area-cliente/financeiro', 'financeiro'],
    ['/area-cliente/documentos', 'documentos'],
    ['/area-cliente/imovel', 'mais'],
    ['/area-cliente/vistorias/abc', 'mais'],
    ['/area-cliente/solicitacoes', 'mais'],
    ['/area-cliente/ajuda', 'mais'],
    ['/area-cliente/login', null],
  ])('%s → %s', (path, chave) => expect(abaAtiva(path)).toBe(chave))
})

describe('opcoesDeContrato', () => {
  test('uma opção por vínculo, chave id:papel, papel em rótulo', () => {
    const lista = [
      { id: 'L1', papel: 'inquilino', imovel: 'Apto 12', encerrada: false },
      { id: 'L2', papel: 'proprietario', imovel: 'Casa · Rua dos Ipês, 45', encerrada: false },
      { id: 'L3', papel: 'inquilino', imovel: 'Casa antiga', encerrada: true },
    ] as const
    expect(opcoesDeContrato(lista)).toEqual([
      expect.objectContaining({ chave: 'L1:inquilino', papelRotulo: 'Inquilino', encerrada: false }),
      expect.objectContaining({ chave: 'L2:proprietario', papelRotulo: 'Proprietário' }),
      expect.objectContaining({ chave: 'L3:inquilino', encerrada: true }),
    ])
  })
  test('encerradas vão para o fim, mantendo a ordem do servidor entre as ativas', () => {
    const lista = [
      { id: 'A', papel: 'inquilino', imovel: 'a', encerrada: true },
      { id: 'B', papel: 'inquilino', imovel: 'b', encerrada: false },
    ] as const
    expect(opcoesDeContrato(lista).map((o) => o.id)).toEqual(['B', 'A'])
  })
})
```

- [ ] **Step 2: Rodar e ver falhar** — `pnpm vitest run test/shared/portal-navegacao.test.ts`, falha por módulo inexistente.

- [ ] **Step 3: Implementar `shared/utils/portal-navegacao.ts`**

Ícones: reaproveite os caminhos SVG de `ITENS_BASE` em `app/layouts/portal.vue` (mova-os para cá e importe no layout, para não haver duas cópias). Ícone de «Mais»: `M5 12h.01M12 12h.01M19 12h.01`. Ícone de Ajuda: `M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-11.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14m0 3h.01`. Ícone de Atividades: `M12 8v4l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z`.

- [ ] **Step 4: Rodar e ver passar** — mesmo comando, PASS.

- [ ] **Step 5: Commit** — `feat(area-cliente): regras de navegação das abas e da folha «Mais»`

### Task 2: barra de ação fixa no pé (`PortalBarraAcao`) e o `.dock` do layout

**Files:**
- Create: `app/components/portal/PortalBarraAcao.vue`
- Create: `app/composables/usePortalCelular.ts`
- Modify: `app/layouts/portal.vue` (template e estilo: `.dock` com `<div id="portal-acao">`)

**Interfaces:**
- Produces:
  - `usePortalCelular(): Readonly<Ref<boolean>>` — `useMediaQuery('(max-width: 767px)')`; falso no SSR.
  - `<PortalBarraAcao rotulo="Aluguel de dezembro de 2026"> <button>…</button> </PortalBarraAcao>` — `role="region"` com `aria-label` = `rotulo`. No celular vai por `<Teleport defer to="#portal-acao">`; no desktop fica no lugar (`:disabled="!celular"`).

- [ ] **Step 1: Criar `usePortalCelular` e `PortalBarraAcao`.** O comentário do componente diz por que `Teleport` com `disabled` e não `position: sticky`: sticky prende ao contêiner, e a ação mora dentro do cartão, longe do fim da página.
- [ ] **Step 2: No layout, criar o `.dock`** fixo no pé no celular (`position: fixed; inset: auto 0 0; padding-bottom: env(safe-area-inset-bottom)`), com `#portal-acao` em cima e o lugar das abas embaixo. Fora do celular, `.dock` é `display: contents`. `.portal-main` ganha `padding-bottom` igual à altura do dock (`--portal-dock-h`, medida por `useResizeObserver` no `.dock` e gravada como variável CSS no `.portal`).
- [ ] **Step 3: Verificar** — `pnpm typecheck && pnpm test`, tudo verde (o `portal-mobile.test.ts` confere o CSS novo).
- [ ] **Step 4: Commit** — `feat(area-cliente): barra de ação fixa no pé do celular`

### Task 3: abas e folha «Mais» (`PortalAbas`)

**Files:**
- Create: `app/components/portal/PortalAbas.vue`
- Modify: `app/layouts/portal.vue` (abas dentro do `.dock`; sem burger e sem véu no celular)
- Modify: `app/components/portal/PortalMenu.vue` (só desktop: some a gaveta, o botão «Fechar menu» e o «Área do Cliente» repetido sob o nome quando não há logo; `aria-label="Seções"`)

**Interfaces:**
- Consumes: `abasDoPortal`, `itensDoMais`, `abaAtiva` (Task 1); `GestaoFolha` (`aberta`, `titulo`, `@fechar`, slot padrão).
- Produces: `<PortalAbas :papel="selecionada?.papel ?? null" :tem-vistorias="vistorias.itens.value.length > 0" />`

- [ ] **Step 1: Implementar `PortalAbas`.** `<nav aria-label="Seções">` com 3 `NuxtLink` e o `button` «Mais» (`aria-haspopup="dialog"`, `:aria-expanded="folha"`). `aria-current="page"` na aba de `abaAtiva(route.path)`, inclusive em «Mais». O rótulo é texto puro, sem `v-html`: o hífen opcional vem como o caractere `­`, que a Task 1 já põe no texto. A folha «Mais» (título «Mais») lista `itensDoMais` como links com 48 px e fecha no clique e na troca de rota.
- [ ] **Step 2: Tirar a gaveta do celular** no layout e no `PortalMenu` (o menu lateral fica `display: none` abaixo de 768 px). Some o `watch` de `gaveta` e o `portal-burger`.
- [ ] **Step 3: Verificar no navegador** com `preview_start`, a 375 px: as 4 abas no pé, «Mais» abre a folha, Esc fecha e o foco volta ao botão, `aria-current` certo em `/area-cliente/ajuda`. Com fonte 200% (`document.documentElement.style.fontSize = '200%'`), rótulos em até 2 linhas, nada cortado.
- [ ] **Step 4: `pnpm typecheck && pnpm test`** verdes.
- [ ] **Step 5: Commit** — `feat(area-cliente): abas no pé e folha «Mais» no celular`

### Task 4: troca de contrato numa folha (`PortalTrocaContrato`), no lugar de `PortalSeletores`

**Files:**
- Create: `app/components/portal/PortalTrocaContrato.vue`
- Delete: `app/components/portal/PortalSeletores.vue`
- Modify: `app/layouts/portal.vue` (sai `<PortalSeletores />` do `main`; entra o botão no cabeçalho, entre a trilha e o sino)
- Modify: `shared/utils/portal-selecao.ts` (se `papeisDaLista` e `alvoAoTrocarPapel` ficarem sem uso, remova-os junto com seus testes em `test/shared/portal-selecao.test.ts`)

**Interfaces:**
- Consumes: `opcoesDeContrato` (Task 1); `usePortalLocacao().lista`, `.selecionada`, `.trocar(id, papel)`; `GestaoFolha`.
- Produces: `<PortalTrocaContrato />` sem props.

- [ ] **Step 1: Implementar.** Só aparece com `lista.length > 1`. O botão mostra o imóvel e o papel da seleção («Apto 12 · Inquilino»), com reticências; `aria-haspopup="dialog"`, `aria-expanded`. A folha «Trocar contrato» tem um `fieldset` de `radio` (um por `OpcaoContrato`), com o papel e «Encerrada» como texto secundário; escolher troca na hora (`trocar(id, papel)`) e fecha. O comentário do componente registra a reversão de `PortalSeletores.vue:12-14` (D9) e o custo assumido.
- [ ] **Step 2: Verificar no navegador** com um cliente de vários vínculos da demonstração (`?tenant=` de demonstração): a URL troca `l` e `p` juntos, o detalhe recarrega, a folha fecha e o foco volta ao botão.
- [ ] **Step 3: `pnpm typecheck && pnpm test`** verdes.
- [ ] **Step 4: Commit** — `feat(area-cliente): troca de contrato numa folha só, no lugar dos dois seletores`

### Task 5: sino com selo que aguenta fonte 200%

**Files:**
- Modify: `app/components/portal/PortalSino.vue` (estilo do selo)

- [ ] **Step 1: Trocar o estilo do selo** por: `box-sizing: border-box; font-size: clamp(11px, .75em, 16px); min-width: 1.6em; height: 1.6em; line-height: 1.6em; padding: 0 .3em; top: -.4em; right: -.4em; box-shadow: 0 0 0 2px var(--paper)`, sem `border`.
- [ ] **Step 2: Verificar no navegador** a 200%: o número cabe no selo e o selo não cobre mais que um quinto do sino.
- [ ] **Step 3: Commit** — `fix(area-cliente): selo do sino legível com fonte grande`

## Depois desta fatia

As fatias 2 a 8 da spec ganham plano próprio, cada uma usando `PortalBarraAcao` para a ação principal. A de Vistorias espera o PR 178.
