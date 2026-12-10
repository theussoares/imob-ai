# Área do Cliente, fatia 3: Financeiro — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refazer o Financeiro (`app/pages/area-cliente/financeiro.vue`) como aprovado no canvas: o boleto do mês mais antigo na barra do pé, a linha digitável acima do boleto (D8), os rótulos novos, o envio do comprovante em folha com passos visíveis e foto reduzida no aparelho, os estados de texto novos e o mesmo esqueleto para proprietário e fiador.

**Architecture:** O que decide (qual cobrança vai para a barra, qual aviso o boleto leva, o símbolo de cada situação, a ação depois de uma falha de envio, o percentual da subida) vira função pura em `shared/utils/` e `app/utils/`, testada em Node. Os componentes só montam o template. A casca da fatia 1 entra pronta: `PortalBarraAcao` para a barra do pé e `GestaoFolha` para as folhas. Nada muda no servidor.

**Tech Stack:** Nuxt 4, Vue 3.5, Vitest em Node puro.

**Spec:** `docs/superpowers/specs/2026-12-10-area-cliente-ui-design.md`, seção «3. Financeiro», e os quadros `FinInquilino` e `FinProprietarioFiador` do canvas https://claude.ai/artifact/7eHyXkZYePxNva3Rc7wZX7. Os textos do canvas estão copiados abaixo; quem quiser o quadro inteiro tem a extração em `side-session-notes/…/area-cliente-ui-financeiro-canvas.md` (não é preciso abrir).

## Global Constraints

- Corte do celular: `max-width: 767px`. Nunca `min-width` em `app/pages/area-cliente/**` (`test/shared/portal-mobile.test.ts`).
- Amarelo da marca (`--gestao-amarelo`/`--brand` como fundo) só no botão da barra do pé (`PortalBarraAcao`) e no «Enviar» da folha do comprovante. Todo o resto dos cartões é contornado. Selo nenhum é amarelo («A repassar» deixa de ser).
- Toda situação leva símbolo e texto: «! Em atraso», «○ Em aberto», «◐ Parcial», «↑ Em conferência», «✓ Paga», «× Recusado»; repasse «↑ A repassar» e «✓ Repassado em dd/mm». O símbolo vai num `<span aria-hidden="true">`; o texto continua lido.
- Mês no título do cartão: «Novembro de 2026» (só a primeira letra maiúscula). Sai o `text-transform: capitalize`.
- Nada novo gravado no navegador; nenhum script, cookie ou serviço novo. `test/server/privacidade-guardrail.test.ts` passa sem mudar a lista dele.
- A mensagem de segunda via no WhatsApp **não muda** (`shared/utils/segunda-via.ts` fica intocado).
- O fiador continua sem boleto e sem cobranças: só o que `resumoFiador` devolve.
- Comentários em português explicando o porquê (ver `CLAUDE.md`). Dados fictícios em testes (ex.: «Apartamento 12», R$ 1.800,00).
- **Sem commit**: cada tarefa aprovada vai para o índice (`git add`; arquivo novo com `git add -N` antes da revisão). A revisão lê `git diff`.
- Validação: `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json` (o `pnpm typecheck` quebra neste ambiente). Não rodar e2e.

## Review Focus

1. Foto de câmera com mais de 15 MB: tem de ser reduzida **antes** da checagem de tamanho, senão a pessoa recebe «O arquivo passa de 15 MB» por uma foto que, reduzida, teria uns 500 KB (Task 3, teste de ordem em `prepararArquivoComprovante`).
2. Cobrança mais antiga «em conferência» e uma mais nova em atraso: não há barra (o canvas: a barra serve só `emAberto[0]`), e o boleto da mais nova fica contornado no cartão dela (Task 1, `cobrancaDaBarra`).
3. Boleto sem linha digitável: some o bloco da linha e o «Copiar», aparece «Este boleto veio só em PDF, sem a linha digitável. Baixe para pagar.», e a barra continua (Task 1, `avisoDoBoleto`).
4. Falha no meio do envio: o arquivo continua escolhido e a ação certa aparece («Enviar de novo» recomeça do passo 1; o 422 do início leva a «Voltar ao Financeiro», que não reenvia) (Task 1, `saidaDaFalha`).
5. Locação encerrada: nenhum botão de boleto, comprovante ou segunda via, nem barra; a caixa «Locação encerrada: boleto e comprovante ficam só para consulta.» aparece (Task 1 e Task 2).

---

### Task 1: Lógica pura do Financeiro

**Files:**
- Modify: `shared/utils/portal-financeiro.ts`, `shared/utils/portal-falha.ts`, `shared/utils/upload-assinado.ts`, `app/utils/portal-format.ts`
- Test: `test/shared/portal-financeiro.test.ts`, `test/shared/portal-falha.test.ts`, `test/app/portal-format.test.ts`, `test/shared/upload-assinado.test.ts` (novo, se não existir)

**Interfaces:**
- Consumes: `acoesDaCobranca`, `separarCobrancas` (já em `portal-financeiro.ts`); `falhaDaAcao`, `textoDoServidor`, `statusDe` (internos de `portal-falha.ts`).
- Produces:
  ```ts
  // app/utils/portal-format.ts
  export function nomeDoMes(competencia: string): string        // '2026-11-01' → 'novembro'
  export function tituloDoMes(competencia: string): string      // '2026-11-01' → 'Novembro de 2026'
  // shared/utils/portal-financeiro.ts
  export const SIMBOLO_SITUACAO_CLIENTE: Record<SituacaoCliente, string>
  export const SIMBOLO_SITUACAO_PROPRIETARIO: Record<'paga' | 'aberta' | 'atrasada', string>
  export function cobrancaDaBarra(emAberto: readonly CobrancaInquilino[], ctx: { encerrada: boolean; hoje: string }): CobrancaInquilino | null
  export const TEXTO_SEM_BOLETO: string
  export const TEXTO_SO_PDF: string
  export function avisoDoBoleto(c: CobrancaInquilino, ctx: { encerrada: boolean }): string | null
  // shared/utils/portal-falha.ts
  export type EtapaEnvio = 'arquivo' | 'enviar' | 'subir' | 'confirmar'
  export type SaidaFalha = 'escolher' | 'reenviar' | 'voltar'
  export const ROTULO_SAIDA: Record<SaidaFalha, string>
  export function saidaDaFalha(e: unknown, etapa: EtapaEnvio): { mensagem: string; saida: SaidaFalha }
  // shared/utils/upload-assinado.ts
  export function percentualEnviado(enviados: number, total: number): number
  export type Subir = (uploadUrl: string, arquivo: Blob, mime: string, aoProgredir?: (pct: number) => void) => Promise<void>
  ```

Valores fixos:
- `SIMBOLO_SITUACAO_CLIENTE` = `{ atrasada: '!', aberta: '○', parcial: '◐', 'em-conferencia': '↑', paga: '✓' }`; `SIMBOLO_SITUACAO_PROPRIETARIO` = `{ paga: '✓', aberta: '○', atrasada: '!' }`.
- `TEXTO_SEM_BOLETO` = `'A imobiliária ainda não anexou o boleto deste mês. Você recebe um e-mail quando anexar.'`
- `TEXTO_SO_PDF` = `'Este boleto veio só em PDF, sem a linha digitável. Baixe para pagar.'`
- `ROTULO_SAIDA` = `{ escolher: 'Escolher outro arquivo', reenviar: 'Enviar de novo', voltar: 'Voltar ao Financeiro' }`.

- [ ] **Step 1: Escrever os testes que falham**

```ts
// test/app/portal-format.test.ts
it('nomeDoMes e tituloDoMes: minúsculo no meio da frase, só a primeira maiúscula no título', () => {
  expect(nomeDoMes('2026-11-01')).toBe('novembro')
  expect(tituloDoMes('2026-12-01')).toBe('Dezembro de 2026')
  expect(tituloDoMes('2026-03-01')).toBe('Março de 2026')
})

// test/shared/portal-financeiro.test.ts  (fábrica `cobranca(over)` que o arquivo já tem; o arquivo usa `test`, não `it`)
describe('cobrancaDaBarra', () => {
  it('serve só a mais antiga em aberto, se ela tiver boleto', () => {
    const nov = cobranca({ competencia: '2026-11-01', vencimento: '2026-11-07', situacao: 'atrasada' })
    const dez = cobranca({ competencia: '2026-12-01', vencimento: '2026-12-07', situacao: 'atrasada' })
    expect(cobrancaDaBarra([nov, dez], { encerrada: false, hoje: '2026-12-10' })?.competencia).toBe('2026-11-01')
  })
  it('a mais antiga em conferência: não há barra, mesmo com outra em atraso', () => {
    const nov = cobranca({ situacao: 'em-conferencia', vencimento: '2026-11-07' })
    const dez = cobranca({ situacao: 'atrasada', vencimento: '2026-12-07' })
    expect(cobrancaDaBarra([nov, dez], { encerrada: false, hoje: '2026-12-10' })).toBeNull()
  })
  it('sem boleto, lista vazia ou locação encerrada: null', () => {
    expect(cobrancaDaBarra([cobranca({ boleto: null })], { encerrada: false, hoje: '2026-12-10' })).toBeNull()
    expect(cobrancaDaBarra([], { encerrada: false, hoje: '2026-12-10' })).toBeNull()
    expect(cobrancaDaBarra([cobranca({})], { encerrada: true, hoje: '2026-12-10' })).toBeNull()
  })
  it('recusado continua na barra (o comprovante novo é outra ação, no cartão)', () => {
    const c = cobranca({ situacao: 'atrasada', comprovantes: [{ id: 'k1', nome: 'a.pdf', valor: 1800, data: '2026-12-08', estado: 'recusado', motivo: 'o valor não confere com o boleto' }] })
    expect(cobrancaDaBarra([c], { encerrada: false, hoje: '2026-12-10' })).toBe(c)
  })
})

describe('avisoDoBoleto', () => {
  it('sem boleto, em aberto: avisa que a imobiliária ainda não anexou', () => {
    expect(avisoDoBoleto(cobranca({ boleto: null, situacao: 'aberta' }), { encerrada: false })).toBe(TEXTO_SEM_BOLETO)
  })
  it('boleto sem linha digitável: só PDF', () => {
    expect(avisoDoBoleto(cobranca({ boleto: { nome: 'b.pdf', linhaDigitavel: null } }), { encerrada: false })).toBe(TEXTO_SO_PDF)
  })
  it('paga, encerrada ou boleto com linha: nada', () => {
    expect(avisoDoBoleto(cobranca({ boleto: null, situacao: 'paga' }), { encerrada: false })).toBeNull()
    expect(avisoDoBoleto(cobranca({ boleto: null }), { encerrada: true })).toBeNull()
    expect(avisoDoBoleto(cobranca({ boleto: { nome: 'b.pdf', linhaDigitavel: '34191.79001 01043.510047 91020.150008 1 96610000180000' } }), { encerrada: false })).toBeNull()
  })
})

it('símbolo de toda situação, nunca vazio', () => {
  for (const s of ['paga', 'parcial', 'atrasada', 'aberta', 'em-conferencia'] as const) expect(SIMBOLO_SITUACAO_CLIENTE[s]).toMatch(/\S/)
  expect(SIMBOLO_SITUACAO_PROPRIETARIO).toEqual({ paga: '✓', aberta: '○', atrasada: '!' })
})

// test/shared/portal-falha.test.ts
describe('saidaDaFalha', () => {
  it('erro de arquivo checado no aparelho: escolher outro', () => {
    expect(saidaDaFalha(new Error('Use um arquivo PDF, JPG, PNG ou WEBP.'), 'arquivo')).toEqual({ mensagem: 'Use um arquivo PDF, JPG, PNG ou WEBP.', saida: 'escolher' })
  })
  it('subida que caiu: frase do canvas e reenviar', () => {
    expect(saidaDaFalha(new TypeError('Failed to fetch'), 'subir')).toEqual({ mensagem: 'A conexão caiu e o envio não foi concluído. Envie o arquivo de novo.', saida: 'reenviar' })
  })
  it('429 do início: a frase do servidor e reenviar', () => {
    const e = { statusCode: 429, data: { message: 'Muitos envios iniciados em pouco tempo. Aguarde alguns minutos e tente de novo.' } }
    expect(saidaDaFalha(e, 'enviar')).toEqual({ mensagem: 'Muitos envios iniciados em pouco tempo. Aguarde alguns minutos e tente de novo.', saida: 'reenviar' })
  })
  it('422 do início (já há comprovante em conferência, cobrança paga): voltar, sem reenviar', () => {
    const e = { statusCode: 422, data: { statusMessage: 'Já há um comprovante em conferência para este mês.' } }
    expect(saidaDaFalha(e, 'enviar')).toEqual({ mensagem: 'Já há um comprovante em conferência para este mês.', saida: 'voltar' })
  })
  it('409 do confirmar: a frase de falhaDaAcao e reenviar', () => {
    expect(saidaDaFalha({ statusCode: 409 }, 'confirmar')).toEqual({ mensagem: 'O comprovante não foi registrado porque a cobrança mudou nesse meio-tempo. Envie o arquivo de novo.', saida: 'reenviar' })
  })
})

// test/shared/upload-assinado.test.ts
it('percentualEnviado: inteiro para baixo, entre 0 e 100, total desconhecido dá 0', () => {
  expect(percentualEnviado(0, 1000)).toBe(0)
  expect(percentualEnviado(599, 1000)).toBe(59)
  expect(percentualEnviado(1000, 1000)).toBe(100)
  expect(percentualEnviado(1200, 1000)).toBe(100)
  expect(percentualEnviado(10, 0)).toBe(0)
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm vitest run test/shared/portal-financeiro.test.ts test/shared/portal-falha.test.ts test/app/portal-format.test.ts test/shared/upload-assinado.test.ts`
Expected: FAIL (funções não exportadas).

- [ ] **Step 3: Implementar**

- `nomeDoMes`/`tituloDoMes` ao lado de `mesPorExtenso`, sobre o mesmo `MESES`.
- `cobrancaDaBarra`: `emAberto[0]` se `acoesDaCobranca(c, ctx).boleto` e `c.situacao !== 'em-conferencia'`; senão `null`. Não procura a segunda: o canvas manda a barra servir só a mais antiga (comentário: a atrasada mais antiga é a que corre multa; pular para a seguinte faria pagar dezembro antes de novembro).
- `avisoDoBoleto`: `null` se encerrada ou paga; `TEXTO_SEM_BOLETO` sem boleto; `TEXTO_SO_PDF` com boleto e `linhaDigitavel` nula.
- `saidaDaFalha`: `'arquivo'` → `{ mensagem: e.message, saida: 'escolher' }`; `'subir'` → frase fixa da subida e `'reenviar'`; `'enviar'` com 422 → texto do servidor e `'voltar'`; `'enviar'` com 429 → texto do servidor (`data.message`) se houver, senão o de `falhaDaAcao`, e `'reenviar'`; o resto → `falhaDaAcao(e, etapa).mensagem` e `'reenviar'`.
- `subirParaUrlAssinada` ganha o 4º parâmetro opcional. Com `aoProgredir` e `XMLHttpRequest` disponível, sobe por XHR (`upload.onprogress` → `aoProgredir(percentualEnviado(loaded, total))`), mesmo corpo e cabeçalho do `fetch`; sem ele, fica o `fetch` de hoje (o painel não muda). Comentário: `fetch` não informa progresso de envio.

- [ ] **Step 4: Rodar e ver passar**

Run: o mesmo comando do Step 2, depois `pnpm test`.
Expected: PASS.

- [ ] **Step 5: Deixar no índice, sem commit**

`git add -N` nos arquivos novos; o controlador faz o `git add` depois da revisão aprovada.

---

### Task 2: Cartão do mês e página do inquilino

**Files:**
- Modify: `app/components/portal/PortalCobrancaInquilino.vue`, `app/pages/area-cliente/financeiro.vue`

**Interfaces:**
- Consumes (Task 1): `tituloDoMes`, `nomeDoMes`, `SIMBOLO_SITUACAO_CLIENTE`, `cobrancaDaBarra`, `avisoDoBoleto`.
- Produces: `PortalCobrancaInquilino` ganha a prop `naBarra?: boolean` (esta cobrança é a da barra do pé) e mantém o `emit('comprovante', c)`. Task 3 troca o modal que esse evento abre.

Template do cartão em aberto, nesta ordem (textos do canvas):
1. Cabeçalho: `tituloDoMes(c.competencia)` · «Vencimento dd/mm/aaaa» · selo `‹símbolo› ‹rótulo›`.
2. «Aluguel» / «A pagar hoje» e a nota de multa ou desconto, como hoje.
3. Estado do comprovante (como hoje), com «× Comprovante recusado: ‹motivo›». Em conferência, acrescenta o link «Mandou o arquivo errado? Fale com a imobiliária» para `/area-cliente/ajuda` com a `query` da seleção (`{ l, p }`, como em `index.vue`).
4. `avisoDoBoleto(...)`, se houver, num `<p>` comum.
5. Bloco «Linha digitável» + `<code>` + botão contornado «Copiar» com `aria-label="Copiar a linha digitável de ‹nomeDoMes›"`. Depois de copiar, o botão diz «Copiada» por 2,5 s e um `<span class="sr" role="status">` diz «Linha digitável de ‹nomeDoMes› copiada». O erro de cópia não muda.
6. Boleto: se `naBarra`, dentro de `<PortalBarraAcao :rotulo="`Pagar ${mesPorExtenso(c.competencia)}`">` um botão amarelo «Baixar boleto de ‹nomeDoMes›»; senão, botão contornado com o mesmo texto. Em conferência o boleto vira link de texto (`cob-link`) com o mesmo texto.
7. Botão contornado «Já paguei: enviar comprovante» (`aria-label="Já paguei: enviar comprovante de ‹nomeDoMes›"`); com comprovante recusado, «Enviar outro comprovante».
8. Segunda via como link de texto «Boleto vencido? Pedir segunda via» (`aria-label` com «de ‹nomeDoMes›»), mesmo `href`, mesmo `@click` e mesmas notas de hoje.

Linha do histórico (`compacta`): título, vencimento, valor e selo «✓ Paga», sem ações, altura mínima 56 px.

Página (`financeiro.vue`), inquilino:
- Calcula `barra = cobrancaDaBarra(cobrancas.emAberto, { encerrada, hoje })` e passa `:na-barra="c.id === barra?.id"`.
- Locação encerrada: antes das seções, `<p role="status">Locação encerrada: boleto e comprovante ficam só para consulta.</p>` (caixa neutra, sem amarelo).
- «Em aberto» vazia: cartão com ícone ✓, «Tudo em dia» em negrito e «Nenhum aluguel em aberto.»; na encerrada, acrescenta «‹N› aluguéis pagos, em «Pagos», só para consulta.» (N = `cobrancas.historico.length`; 1 → «1 aluguel pago»).
- O aviso «Comprovante enviado. A imobiliária confere e você vê o resultado aqui.» ganha o «✓» no início.

- [ ] **Step 1: Implementar o cartão** com a ordem e os textos acima. Tira `text-transform: capitalize` de `.cob-mes b`. Selo sem `white-space: nowrap` (com fonte 200% ele quebra). `.cob-pri` só aparece dentro da barra.
- [ ] **Step 2: Implementar a página** com `barra`, a caixa da encerrada e o vazio.
- [ ] **Step 3: Validar** — `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json`. Expected: PASS, exit 0.
- [ ] **Step 4: Deixar no índice, sem commit**

---

### Task 3: Folha do comprovante em passos

**Files:**
- Create: `app/components/portal/PortalComprovanteFolha.vue` (substitui `PortalComprovanteModal.vue`, que é apagado)
- Create: `app/utils/comprovante-arquivo.ts`
- Modify: `app/pages/area-cliente/financeiro.vue` (troca o modal pela folha)
- Test: `test/app/comprovante-arquivo.test.ts` (novo), `test/shared/portal-mobile.test.ts` (guarda de fonte)

**Interfaces:**
- Consumes (Task 1): `saidaDaFalha`, `ROTULO_SAIDA`, `percentualEnviado` via `subirParaUrlAssinada(url, blob, mime, aoProgredir)`. Já existentes: `conferirArquivoComprovante`, `mimeDoArquivo`, `preencherComprovante`, `hojeNoFuso`, `validarPagamento`, `resizeForUpload`, `isResizableImage` (`app/utils/image.ts`), `GestaoFolha` (`aberta`, `titulo`, `descricao`, slot `acoes`, evento `fechar`).
- Produces: `PortalComprovanteFolha` com a mesma API do modal: `defineExpose({ abrir(c: CobrancaInquilino) })`, prop `locacaoId`, evento `enviado(locacao)`.
  ```ts
  // app/utils/comprovante-arquivo.ts
  export type Reduzir = (f: File) => Promise<{ blob: Blob; ext: string; contentType: string }>
  export async function prepararArquivoComprovante(f: File, reduzir: Reduzir): Promise<{ arquivo: Blob; nome: string; mime: string }>
  ```

`prepararArquivoComprovante`: imagem que `isResizableImage` aceita passa por `reduzir` (no componente, `(f) => resizeForUpload(f, 1920, 'image/jpeg')`, o mesmo das fotos de problema), e o nome troca a extensão pela de `ext`; PDF e o resto seguem como vieram. **Depois** disso roda `conferirArquivoComprovante({ nome, tamanho: arquivo.size })` e, se der erro, lança `Error(mensagem)`. Comentário: reduzir tira a localização que a câmera grava (a política já afirma isso para as fotos da vistoria e do problema) e faz a foto de 20 MB caber no limite de 15.

Textos da folha (canvas, quadro b e c):
- Título «Enviar comprovante»; descrição «Aluguel de ‹mesPorExtenso›. A imobiliária confere e dá baixa; até lá a cobrança fica «em conferência».»
- `<fieldset>` com `<legend>Arquivo</legend>` e ajuda «PDF, JPG, PNG ou WEBP, até 15 MB». Dois botões contornados lado a lado: «Tirar foto» (input escondido `accept="image/*" capture="environment"`) e «Escolher arquivo» (input escondido com o `accept` de hoje). Com arquivo escolhido, no lugar dos botões: nome, tamanho (KB ou MB, vírgula decimal) e o botão de texto «Trocar», que reabre «Escolher arquivo».
- «Valor pago (R$)» com ajuda «Já vem com o valor de hoje, multa e juros incluídos. Mude se pagou outro valor.»; «Data do pagamento» com ajuda «Até hoje, ‹dd/mm/aaaa›. Data futura não vale.» Ajudas ligadas por `aria-describedby`.
- Erro de arquivo sem escolha: «Escolha o arquivo do comprovante.», ligado ao fieldset por `aria-describedby`.
- Ações (slot `acoes`): «Cancelar» contornado e «Enviar» amarelo.
- Durante o envio, um `<ol aria-label="Envio do comprovante">` com dois passos: «Enviando o arquivo… ‹pct›%» com `<progress>`/`role="progressbar"` (`aria-label="Enviando o arquivo"`, 0 a 100) e, depois, «✓ Arquivo enviado»; o passo 2 «Registrando…». O «Enviar» vira «Enviando…» com `aria-disabled="true"` (não `disabled`) e `aria-describedby` para «Aguarde o envio terminar para tocar de novo.»; o clique nele não faz nada.
- Falha: `<p role="alert">` com `saidaDaFalha(...).mensagem` e um botão contornado com `ROTULO_SAIDA[saida]`: `escolher` abre «Escolher arquivo»; `reenviar` recomeça do passo 1 com o arquivo escolhido; `voltar` fecha a folha.
- Sucesso: fecha a folha e emite `enviado`; o aviso da página já cobre o «✓ Comprovante enviado…».
- Esc, toque fora e «Cancelar» fecham, exceto durante o envio. O foco volta ao botão que abriu (comportamento do `<dialog>` nativo; confirmar no navegador).

- [ ] **Step 1: Escrever os testes que falham**

```ts
// test/app/comprovante-arquivo.test.ts
const arquivo = (nome: string, type: string, bytes: number) => new File([new Uint8Array(bytes)], nome, { type })

it('foto de câmera acima de 15 MB é reduzida antes da checagem de tamanho', async () => {
  const reduzir = vi.fn(async () => ({ blob: new Blob([new Uint8Array(500_000)], { type: 'image/jpeg' }), ext: 'jpg', contentType: 'image/jpeg' }))
  const r = await prepararArquivoComprovante(arquivo('IMG_0001.jpeg', 'image/jpeg', 20 * 1024 * 1024), reduzir)
  expect(reduzir).toHaveBeenCalledOnce()
  expect(r).toMatchObject({ nome: 'IMG_0001.jpg', mime: 'image/jpeg' })
  expect(r.arquivo.size).toBe(500_000)
})
it('PDF segue como veio, sem passar pela redução', async () => {
  const reduzir = vi.fn()
  const r = await prepararArquivoComprovante(arquivo('comprovante.pdf', 'application/pdf', 300_000), reduzir)
  expect(reduzir).not.toHaveBeenCalled()
  expect(r).toMatchObject({ nome: 'comprovante.pdf', mime: 'application/pdf' })
})
it('PDF acima de 15 MB: a mensagem de sempre', async () => {
  await expect(prepararArquivoComprovante(arquivo('a.pdf', 'application/pdf', 16 * 1024 * 1024), vi.fn())).rejects.toThrow('O arquivo passa de 15 MB. Envie uma foto ou um PDF menor.')
})

// test/shared/portal-mobile.test.ts (guarda de fonte, no estilo das que já estão lá)
it('a folha do comprovante reduz a foto antes de subir (a localização da câmera não pode chegar ao servidor)', () => {
  const src = readFileSync('app/components/portal/PortalComprovanteFolha.vue', 'utf8')
  expect(src).toMatch(/prepararArquivoComprovante\(/)
  expect(src).toMatch(/resizeForUpload\(/)
  expect(src).toMatch(/capture="environment"/)
  expect(existsSync('app/components/portal/PortalComprovanteModal.vue')).toBe(false)
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `pnpm vitest run test/app/comprovante-arquivo.test.ts test/shared/portal-mobile.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `prepararArquivoComprovante`** e rodar `test/app/comprovante-arquivo.test.ts` até passar.
- [ ] **Step 4: Implementar `PortalComprovanteFolha.vue`** sobre `GestaoFolha`, com o fluxo de três idas ao servidor de hoje (o comentário do topo do modal sobre recomeçar do passo 1 vem junto, atualizado), e apagar o modal. Trocar o uso na página.
- [ ] **Step 5: Validar** — `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json`. Expected: PASS, exit 0.
- [ ] **Step 6: Deixar no índice, sem commit** (`git add -N` no componente novo e no util; o `git rm` do modal fica para o controlador).

---

### Task 4: Proprietário e fiador

**Files:**
- Modify: `app/components/portal/PortalExtratoRepasses.vue`, `app/components/portal/PortalSituacaoFiador.vue`, `app/pages/area-cliente/financeiro.vue`

**Interfaces:**
- Consumes: `proximoRepasse`, `valorDoRepasse`, `extratoRepasses`, `mesesDoProprietario`, `ROTULO_SITUACAO_PROPRIETARIO` (já existem); `tituloDoMes`, `SIMBOLO_SITUACAO_PROPRIETARIO` (Task 1); `PortalContato`, `GestaoFolha`.
- Produces: nada que outra tarefa use.

Proprietário (canvas, FinProprietarioFiador a):
1. Cartão no topo com `h2` «Próximo repasse», selo «↑ A repassar» (pendente) ou «✓ Repassado em dd/mm» (o último feito, quando não há pendente), o valor grande (`valorDoRepasse`), «Aluguel de ‹mesPorExtenso›» e «Aluguel ‹R$› − taxa de administração ‹taxaPct›% (‹R$ taxa›)». Sem repasse nenhum, o cartão não aparece.
2. Seção «Repasses» e seção «Aluguel do inquilino» como hoje, com `tituloDoMes`, selos com símbolo e «Repassado em dd/mm» (dia/mês, sem ano). Nenhum selo amarelo: «A repassar» usa o fundo neutro.
3. Sem barra de ação.

Fiador (canvas, FinProprietarioFiador b e c):
- Na página, o `h1` do fiador é «Situação» (subtítulo continua «A situação da locação que você garante.»); o `useHead` segue «Financeiro · Área do Cliente» para o inquilino e o proprietário e passa a «Situação · Área do Cliente» para o fiador.
- No cartão, o `h2` leva o símbolo («! Em atraso», «✓ Em dia»). «Para entender a situação, fale com a imobiliária.» continua só no atraso.
- Botão contornado «Falar com a imobiliária» (ícone `wa`, `aria-haspopup="dialog"`) nos dois casos, que abre uma `GestaoFolha` titulada «Falar com a imobiliária» com `<PortalContato />` e um botão «Fechar» no slot `acoes`.
- Abaixo do cartão: «Você vê só a situação. Os valores de cada mês e o boleto são do inquilino.»

- [ ] **Step 1: Implementar o proprietário.** Tira `text-transform: capitalize` (`PortalExtratoRepasses.vue:113`).
- [ ] **Step 2: Implementar o fiador e o título da página.**
- [ ] **Step 3: Validar** — `pnpm test` e `pnpm exec vue-tsc --noEmit -p .superpowers/sdd/tc.json`. Expected: PASS, exit 0. Conferir que `grep -rn "capitalize" app/components/portal` não acha mais nada.
- [ ] **Step 4: Deixar no índice, sem commit**

---

## Fora deste plano, por decisão

| Item | Motivo |
|---|---|
| Faixa «Sem conexão» e botões com `aria-disabled` por falta de rede | Fatia «Estados» (spec, seção 7) |
| Faixa de locação encerrada em todas as abas, com a frase da vistoria de saída | Fatia «Estados»; aqui fica só a caixa do Financeiro, porque a frase da vistoria não é do Financeiro |
| PIX, informe de rendimentos, e-mail ao proprietário e ao fiador | B11, B6, B10: exigem backend |
| Folha em tela cheia desenhada à mão | `GestaoFolha` (90 % da altura, sobe com o teclado) já resolve o que o canvas pedia da tela cheia: o teclado não cobre as ações. Uma segunda folha só para isto duplicaria foco, Esc e teclado |
