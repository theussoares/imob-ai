# Área do Cliente, fatia 4: Imóvel e Documentos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refazer «Meu imóvel» (`app/pages/area-cliente/imovel.vue`) e «Documentos» (`app/pages/area-cliente/documentos.vue`) como aprovado no quadro `ImovelDocs` do canvas: o imóvel aparece uma vez só, com a foto (ou um bloco «Imóvel sem foto»); o contrato ganha selo de situação; os documentos viram linhas de 56 px com o tipo do arquivo, um aviso de que o arquivo abre fora do app, a espera explicada e o erro na própria linha.

**Architecture:** O que decide (o endereço repete o título?, o tipo e a linha do arquivo, o selo do contrato, a saída de um download que falhou) vira função pura em `shared/utils/`, testada em Node. As duas páginas só montam o template. Nada muda no servidor nem no modelo: a data do documento e os termos de reajuste, garantia, condomínio e IPTU são «exige backend» (B7 e B9) e ficam fora.

**Tech Stack:** Nuxt 4, Vue 3.5, Vitest em Node puro.

**Spec:** `docs/superpowers/specs/2026-12-10-area-cliente-ui-design.md`, seção «4. Imóvel e Documentos», e o quadro `ImovelDocs` do canvas https://claude.ai/artifact/7eHyXkZYePxNva3Rc7wZX7#artboard-ImovelDocs. Os textos do quadro estão copiados abaixo; não é preciso abrir o canvas.

## Global Constraints

- Corte do celular: `max-width: 767px`. Nunca `min-width` em `app/pages/area-cliente/**` (`test/shared/portal-mobile.test.ts`).
- Amarelo da marca não aparece nestas duas telas: nada de `--brand`/`--brand-ghost` como fundo (o contorno de foco com `--brand` pode ficar). Estas telas não têm ação na barra do pé.
- Toda situação leva símbolo e texto, com o símbolo num `<span aria-hidden="true">`: contrato «✓ Ativo» e «i Encerrado».
- Linha sem dado some, como hoje (tipo, bairro, cidade vazios não aparecem).
- «Taxa de administração» só para o proprietário (`detalhe.papel === 'proprietario'`, `taxaPct`).
- Grupos de documentos em ordem alfabética do rótulo e, dentro do grupo, por nome (`documentosDoPortal`, que não muda). Boleto e comprovante seguem fora (categoria `financeiro`).
- O `id` do título de cada grupo continua `doc-<categoria>`: o atalho «Vistoria» do Início aponta para `#doc-vistoria` (`test/shared/portal-visao.test.ts:112`).
- O download continua igual: `POST …/documentos/<id>?papel=` e `window.location.assign(url)`, nunca janela nova (o iOS bloqueia depois do `await`).
- Nada novo gravado no navegador; nenhum script, cookie ou serviço novo. «Cada link vale 1 minuto» é o que a política já diz (links assinados de 1 minuto); a política não muda.
- Comentários em português explicando o porquê (ver `CLAUDE.md`). Dados fictícios em testes (ex.: «Apto 12 · Ed. Aurora», «Contrato de locação assinado.pdf»).
- **Sem commit**: cada tarefa aprovada vai para o índice (`git add`; arquivo novo com `git add -N` antes da revisão). A revisão lê `git diff`.
- Validação: `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json` (o `pnpm typecheck` quebra neste ambiente). Não rodar e2e.

## Review Focus

1. Nome de arquivo sem extensão, com ponto no meio ou com extensão em maiúscula («Laudo v2.final», «FOTO.JPG», «.pdf»): o nome mostrado nunca fica vazio, e o tipo sai «ARQUIVO» quando não há extensão (Task 1, `tipoDoArquivo` e `nomeSemExtensao`).
2. Título e endereço iguais a menos de espaço ou maiúsculas: o endereço não se repete embaixo (Task 1, `enderecoAbaixoDoTitulo`).
3. Clique em outro «Baixar» enquanto um abre: não sai segundo pedido, o botão continua focável e diz por quê («Espere o outro arquivo terminar de abrir.») (Task 3, guarda de fonte sem `:disabled=`).
4. 404 no download: a frase pede «Atualize a lista» e o botão «Atualizar a lista» recarrega a locação; o 429 e a falha de rede não oferecem esse botão (Task 1, `falhaDoDocumento`).
5. A 188 px (fonte a 200% num celular de 375): nada rola para o lado; o «Baixar» desce para baixo do nome, e o nome quebra palavra longa (Task 3 e Task 2, guarda de fonte).

---

### Task 1: Lógica pura de Imóvel e Documentos

**Files:**
- Modify: `shared/utils/portal-visao.ts`, `shared/utils/portal-falha.ts`
- Test: `test/shared/portal-visao.test.ts`, `test/shared/portal-falha.test.ts`

**Interfaces:**
- Consumes: `falhaDaAcao` e `statusDe` (já em `portal-falha.ts`); `ImovelPortal`, `DocumentoPortal` (`shared/models/portal-gestao.ts`).
- Produces:
  ```ts
  // shared/utils/portal-visao.ts
  export function enderecoAbaixoDoTitulo(imovel: Pick<ImovelPortal, 'titulo' | 'endereco'>): string | null
  export function tipoDoArquivo(nome: string): string          // 'Contrato.pdf' → 'PDF'; sem extensão → 'ARQUIVO'
  export function nomeSemExtensao(nome: string): string        // 'Contrato.pdf' → 'Contrato'
  export function linhaDoArquivo(d: Pick<DocumentoPortal, 'nome' | 'tamanho'>): string   // 'PDF · 793 KB'
  export const SELO_CONTRATO: Record<'ativo' | 'encerrado', { simbolo: string; texto: string }>
  // shared/utils/portal-falha.ts
  export const TEXTO_DOC_SUMIU: string
  export function falhaDoDocumento(e: unknown): { mensagem: string; atualizar: boolean }
  ```

Valores fixos:
- `SELO_CONTRATO` = `{ ativo: { simbolo: '✓', texto: 'Ativo' }, encerrado: { simbolo: 'i', texto: 'Encerrado' } }`.
- `TEXTO_DOC_SUMIU` = `'Este arquivo não está mais disponível. Atualize a lista.'`
- `tipoDoArquivo`: a extensão depois do último ponto, em maiúsculas, se tiver de 1 a 5 letras ou dígitos e houver nome antes do ponto; `'JPEG'` vira `'JPG'`; senão `'ARQUIVO'`.
- `nomeSemExtensao`: tira a extensão só quando `tipoDoArquivo` a reconheceu; nunca devolve texto vazio (sem nome antes do ponto, devolve o nome inteiro).
- `linhaDoArquivo`: `tipoDoArquivo` e `tamanhoArquivo` unidos por `' · '`, pulando o tamanho vazio.
- `enderecoAbaixoDoTitulo`: `null` se o endereço for vazio ou igual ao título depois de `trim`, espaços seguidos virarem um e sem diferença de maiúsculas (`toLocaleLowerCase('pt-BR')`); senão o endereço com `trim`.
- `falhaDoDocumento`: status 404 → `{ mensagem: TEXTO_DOC_SUMIU, atualizar: true }`; qualquer outro → `{ mensagem: falhaDaAcao(e, 'baixar').mensagem, atualizar: false }`. `falhaDaAcao` **não muda**: o Financeiro continua com «Atualize a página.» no boleto.

- [ ] **Step 1: Escrever os testes que falham**

```ts
// test/shared/portal-visao.test.ts (estilo `test(...)`, como o arquivo)
test('o endereço igual ao título não aparece de novo', () => {
  expect(enderecoAbaixoDoTitulo({ titulo: 'Apto 12 · Ed. Aurora', endereco: 'Apto 12 · Ed. Aurora' })).toBeNull()
  expect(enderecoAbaixoDoTitulo({ titulo: 'Apto 12 · Ed. Aurora', endereco: '  apto 12 ·  Ed. Aurora ' })).toBeNull()
  expect(enderecoAbaixoDoTitulo({ titulo: 'Casa', endereco: '' })).toBeNull()
  expect(enderecoAbaixoDoTitulo({ titulo: 'Casa', endereco: ' Rua dos Ipês, 45 ' })).toBe('Rua dos Ipês, 45')
})
test('o tipo do arquivo sai da extensão', () => {
  expect(tipoDoArquivo('Contrato de locação assinado.pdf')).toBe('PDF')
  expect(tipoDoArquivo('FOTO.JPEG')).toBe('JPG')
  expect(tipoDoArquivo('Laudo v2.final')).toBe('FINAL')
  expect(tipoDoArquivo('Ficha cadastral')).toBe('ARQUIVO')
  expect(tipoDoArquivo('.pdf')).toBe('ARQUIVO')
  expect(tipoDoArquivo('Contrato.')).toBe('ARQUIVO')
  expect(tipoDoArquivo('Contrato.backup-antigo')).toBe('ARQUIVO')
})
test('o nome perde a extensão e nunca fica vazio', () => {
  expect(nomeSemExtensao('Contrato de locação assinado.pdf')).toBe('Contrato de locação assinado')
  expect(nomeSemExtensao('Ficha cadastral')).toBe('Ficha cadastral')
  expect(nomeSemExtensao('.pdf')).toBe('.pdf')
  expect(nomeSemExtensao('Contrato.backup-antigo')).toBe('Contrato.backup-antigo')
})
test('a linha do arquivo junta tipo e tamanho', () => {
  expect(linhaDoArquivo({ nome: 'Contrato.pdf', tamanho: 812_032 })).toBe('PDF · 793 KB')
  expect(linhaDoArquivo({ nome: 'Contrato.pdf', tamanho: 0 })).toBe('PDF')
})
test('o selo do contrato tem símbolo e texto', () => {
  expect(SELO_CONTRATO.ativo).toEqual({ simbolo: '✓', texto: 'Ativo' })
  expect(SELO_CONTRATO.encerrado).toEqual({ simbolo: 'i', texto: 'Encerrado' })
})

// test/shared/portal-falha.test.ts
test('documento que sumiu pede para atualizar a lista; os outros erros não', () => {
  expect(falhaDoDocumento({ statusCode: 404 })).toEqual({ mensagem: 'Este arquivo não está mais disponível. Atualize a lista.', atualizar: true })
  expect(falhaDoDocumento({ statusCode: 429 })).toEqual({ mensagem: 'Muitos downloads em pouco tempo. Tente de novo daqui a pouco.', atualizar: false })
  expect(falhaDoDocumento(new TypeError('Failed to fetch')).atualizar).toBe(false)
  // O boleto do Financeiro continua com a frase de antes.
  expect(falhaDaAcao({ statusCode: 404 }, 'baixar').mensagem).toBe('Este arquivo não está mais disponível. Atualize a página.')
})
```

Use o mesmo formato de erro com status que os testes vizinhos de `portal-falha.test.ts` já usam (se eles montam o erro de outro jeito, siga o deles).

- [ ] **Step 2: Rodar e ver falhar** — `pnpm vitest run test/shared/portal-visao.test.ts test/shared/portal-falha.test.ts` → FAIL (funções não exportadas).
- [ ] **Step 3: Implementar** as assinaturas acima, com comentário de porquê onde a regra não é óbvia (por que «JPEG» vira «JPG»; por que o 404 do documento tem frase própria e o do boleto não).
- [ ] **Step 4: Rodar e ver passar** — o mesmo comando → PASS; depois `pnpm test`.
- [ ] **Step 5: Snapshot** — `git add` dos arquivos tocados (sem commit).

---

### Task 2: «Meu imóvel»

**Files:**
- Modify: `app/pages/area-cliente/imovel.vue`
- Test: `test/shared/portal-mobile.test.ts` (guardas de fonte)

**Interfaces:**
- Consumes: `enderecoAbaixoDoTitulo`, `SELO_CONTRATO` (Task 1); `usePortalLocacao().detalhe`; `PortalPagina`; `AppIcon` (`home`).

Desenho (quadro `ImovelDocs`, «Depois · a)» e «b)»):
- `PortalPagina` com `titulo="Meu imóvel"` e **sem subtítulo** (o canvas tirou «O imóvel e os termos do seu contrato.»).
- Bloco do imóvel, sem cartão em volta:
  - com foto: a `<img>` de hoje (`alt` «Foto do imóvel {titulo}»), `border-radius: 14px`, `object-fit: cover`, `aspect-ratio: 16 / 10` como hoje;
  - sem foto: um bloco `role="img"` com `aria-label="Imóvel sem foto"`, contornado (`1px solid var(--line-2)`, fundo `var(--surface)`), `min-height: 120px`, com o ícone `home` (aria-hidden), o tipo em negrito quando houver e «Imóvel sem foto» em texto secundário. Não estica a página: altura mínima, não proporção.
  - `<h2>` com o `titulo` no tamanho de título (`var(--fs-title)`), `overflow-wrap: anywhere`.
  - `<p>` com `enderecoAbaixoDoTitulo(detalhe.imovel)` só quando não for `null`.
  - `<dl>` Tipo / Bairro / Cidade como hoje (linha sem dado some).
- Cartão «Contrato de locação» (`<section aria-labelledby>`):
  - cabeçalho com o `<h2>` e, à direita, o selo `SELO_CONTRATO[detalhe.encerrada ? 'encerrado' : 'ativo']`: símbolo em `<span aria-hidden="true">`, texto lido. Selo contornado, nunca amarelo; o «Ativo» pode usar a cor de sucesso do tema se ela já existir como variável (`--ok`/`--success`), senão contorno neutro. O cabeçalho quebra a linha (`flex-wrap: wrap`).
  - a linha «Situação» do `<dl>` sai (virou o selo). Ficam Início, Fim, Aluguel, Vencimento («Todo dia N») e, só para o proprietário, «Taxa de administração».
  - sem contrato: o mesmo cartão com o `<h2>` e «Os dados do contrato ainda não foram cadastrados pela imobiliária.» (sem selo).
- Desktop (≥ 768 px): a grade de duas colunas de hoje fica.

- [ ] **Step 1: Escrever as guardas que falham** em `test/shared/portal-mobile.test.ts`, num `test(...)` novo:
  - `imovel.vue` usa `enderecoAbaixoDoTitulo(` e `SELO_CONTRATO`;
  - não tem mais `<dt>Situação</dt>`;
  - tem `aria-label="Imóvel sem foto"`;
  - o estilo (`estilos(...)`) não tem `--brand` nem `white-space: nowrap`.
- [ ] **Step 2: Rodar e ver falhar** — `pnpm vitest run test/shared/portal-mobile.test.ts` → FAIL.
- [ ] **Step 3: Implementar** o template e o estilo.
- [ ] **Step 4: Rodar e ver passar**; depois `pnpm test` e o vue-tsc.
- [ ] **Step 5: Snapshot** — `git add` (sem commit).

---

### Task 3: «Documentos»

**Files:**
- Modify: `app/pages/area-cliente/documentos.vue`
- Test: `test/shared/portal-mobile.test.ts` (guardas de fonte)

**Interfaces:**
- Consumes: `documentosDoPortal`, `nomeSemExtensao`, `tipoDoArquivo`, `linhaDoArquivo` (Task 1 e já existentes); `falhaDoDocumento` (Task 1); `usePortalLocacao().{selecionada, detalhe, recarregar}`; `PortalPagina`, `PortalVazio`, `AppIcon` (`external`, `download`, `refresh`).

Desenho (quadro `ImovelDocs`, «Depois · c)» e os encartes):
- `PortalPagina` com título «Documentos» e o subtítulo de hoje («Contrato, vistoria e outros arquivos da sua locação.»).
- Aviso fixo logo abaixo, contornado, com o ícone `external` (aria-hidden): «O arquivo baixa para o aparelho e abre fora do app. Cada link vale 1 minuto.» Só aparece quando há documento.
- Enquanto um arquivo abre, um parágrafo visível com `id="doc-motivo"`: «Espere o outro arquivo terminar de abrir.» Some quando nada está abrindo.
- Um grupo por categoria: `<section aria-labelledby="doc-<categoria>">` com o `<h2 id="doc-<categoria>">` (o mesmo estilo de título de seção do Financeiro, `font-size: var(--fs-body); font-weight: 800`) e um `<ul>` que é o cartão (borda `var(--line)`, raio 14 px, fundo `var(--paper)`), em vez de um cartão inteiro em volta do grupo.
- Cada `<li>` é uma linha com `min-height: 56px`, `flex-wrap: wrap`, separadas por borda:
  - caixa de 40 × 40 px com `tipoDoArquivo(d.nome)` em texto (aria-hidden), contornada, fundo `var(--surface)`;
  - nome em negrito: `nomeSemExtensao(d.nome)`, `overflow-wrap: anywhere`; abaixo, `linhaDoArquivo(d)` em texto secundário;
  - botão «Baixar» com o ícone `download`, `aria-label="Baixar {d.nome}"`, `min-height: 44px`, `min-width: 112px`, contornado (hover com `var(--surface)`, nunca `--brand-ghost`).
  - Com fonte 200% o botão desce para baixo do nome (`flex: 1 1 160px` no nome basta).
- Abrindo (`baixando === d.id`): o botão diz «Abrindo…» com o ícone `refresh` girando (a animação para com `prefers-reduced-motion: reduce`) e `aria-busy="true"`. Um `<p role="status">` escondido visualmente (classe local como o `.sr` de `PortalCobrancaInquilino.vue`) diz «Abrindo {nomeSemExtensao}…» enquanto abre e fica vazio fora disso.
- Os outros botões, enquanto um abre: `aria-disabled="true"` e `aria-describedby="doc-motivo"`, **sem** `:disabled` (o foco não pode sair do botão); o clique não faz nada (o `if (baixando.value) return` de hoje).
- Erro na linha (`erro.id === d.id`): logo abaixo da linha, um bloco `role="alert"` com `id="doc-erro-<id>"`, o «!» num círculo (aria-hidden, cor de perigo) e `erro.mensagem`; o «Baixar» daquela linha ganha `aria-describedby="doc-erro-<id>"`. Quando `falhaDoDocumento(e).atualizar`, o bloco traz o botão contornado «Atualizar a lista», que chama `recarregar()`, limpa o erro e, ao terminar, leva o foco para `#portal-titulo` (a linha pode ter sumido).
- Lista vazia: o `PortalVazio` de hoje, com os mesmos textos.
- Sai `:disabled` do botão e o `.doc-btn:hover { background: var(--brand-ghost) }`.

- [ ] **Step 1: Escrever as guardas que falham** em `test/shared/portal-mobile.test.ts`, num `test(...)` novo:
  - `documentos.vue` não tem `:disabled=` e tem `:aria-disabled=` e `aria-describedby`;
  - tem o texto «O arquivo baixa para o aparelho e abre fora do app. Cada link vale 1 minuto.» e «Espere o outro arquivo terminar de abrir.»;
  - usa `falhaDoDocumento(` e tem «Atualizar a lista»;
  - tem `role="status"` e `prefers-reduced-motion`;
  - o `<h2>` do grupo continua com `` :id="`doc-${g.categoria}`" ``;
  - o estilo não tem `--brand` (fora de `outline`) nem `white-space: nowrap`, e `.doc-nome b` (ou o seletor do nome) tem `overflow-wrap: anywhere`.
  - Inclua `documentos.vue` e `imovel.vue` na lista de arquivos do teste «o Financeiro não pinta fundo com a cor da marca» só se isso não quebrar o propósito do nome do teste; senão, escreva a regra no teste novo.
- [ ] **Step 2: Rodar e ver falhar** — `pnpm vitest run test/shared/portal-mobile.test.ts` → FAIL.
- [ ] **Step 3: Implementar** o template, o estado e o estilo.
- [ ] **Step 4: Rodar e ver passar**; depois `pnpm test` e o vue-tsc.
- [ ] **Step 5: Snapshot** — `git add` (sem commit).

---

## Fora deste plano, por decisão

| Item | Por quê |
|---|---|
| Data do documento e «Ver» sem baixar (B7) | `DocumentoPortal` não tem data e não há pré-visualização |
| Reajuste, garantia, condomínio e IPTU (B9) | `ContratoPortal` só tem início, fim, dia e valor |
| Laudo de vistoria para o fiador | Já resolvido pelos PRs 176 e 177 |
| Mudança no texto de 404 do boleto | O Financeiro manda atualizar a página; a frase «Atualize a lista» é só dos Documentos |
