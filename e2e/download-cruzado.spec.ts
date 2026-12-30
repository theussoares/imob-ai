import { expect, test } from '@playwright/test'
import { apagarAmbiente, criarAmbiente, type Ambiente } from './support/tenant'
import { apiDoPortal, entrarNoPortal } from './support/portal'
import { COBRANCA_ATRASADA, LOCACAO_A, LOCACAO_B } from './support/dados'

/**
 * Esconder o documento da lista não basta: o id viaja no pedido e quem trocou o
 * id na mão não passa pela tela.
 *
 * Todas as recusas são **404, não 403**, e a diferença é o ponto. Um 403
 * confirmaria que aquele documento (ou aquela locação) existe — é a decisão
 * registrada em `portal-arquivos.ts` (`naoEncontrada`), e é exatamente o tipo de
 * coisa que alguém «corrige» para 403 por achar mais semântico.
 *
 * As chamadas saem do contexto da página logada: levam o token do cliente, que é
 * o cenário real. Um `request.post` fora do navegador não levaria sessão e
 * devolveria 401, provando outra coisa.
 */
let amb: Ambiente

test.beforeAll(async () => {
  amb = await criarAmbiente()
})

test.afterAll(async () => {
  // Guarda: se `criarAmbiente()` lançar no `beforeAll`, o Playwright roda o
  // `afterAll` do mesmo jeito, e `amb` nunca foi atribuído. Sem o `if`, o
  // `TypeError` de `amb.slug` undefined entra no relatório como uma SEGUNDA
  // falha, na frente do erro de provisionamento — que é o real — escondendo-o.
  if (amb) await apagarAmbiente(amb.slug)
})

const doc = (locacao: string, docId: string, papel = 'inquilino') =>
  `/api/portal/locacoes/${locacao}/documentos/${docId}?papel=${papel}`

test('o inquilino baixa o documento liberado da locação dele', async ({ page }) => {
  // O controle positivo: sem ele, todos os 404 abaixo passariam também com o
  // download quebrado para todo mundo.
  await entrarNoPortal(page, amb.slug, amb.inquilino)
  const r = await apiDoPortal(page, doc(LOCACAO_A, amb.documentos.contrato), { method: 'POST' })
  expect(r.status).toBe(200)
  // O esquema não entra: na homologação o Storage é http. O que importa é ser URL assinada do bucket certo.
  expect((r.corpo as { url?: string }).url).toMatch(/^https?:\/\/[^/]+\/storage\/v1\/object\/sign\/gestao-docs\/.+[?&]token=/)
})

test('documento de outra locação dá 404, pela locação dele ou pela alheia', async ({ page }) => {
  await entrarNoPortal(page, amb.slug, amb.inquilino)

  // O documento da B está «visível ao cliente»: a chave sozinha não abre, o
  // vínculo com a locação é que decide.
  const pelaMinha = await apiDoPortal(page, doc(LOCACAO_A, amb.documentos.outraLocacao), { method: 'POST' })
  expect(pelaMinha.status).toBe(404)

  // E pela rota da B, onde ele não tem vínculo nenhum: o mesmo 404 de uma locação que não existe.
  const pelaAlheia = await apiDoPortal(page, doc(LOCACAO_B, amb.documentos.outraLocacao), { method: 'POST' })
  expect(pelaAlheia.status).toBe(404)
})

test('documento não liberado e boleto pela rota de documentos dão 404', async ({ page }) => {
  await entrarNoPortal(page, amb.slug, amb.inquilino)

  // A garantia é da locação dele, mas a imobiliária não a liberou.
  const garantia = await apiDoPortal(page, doc(LOCACAO_A, amb.documentos.garantia), { method: 'POST' })
  expect(garantia.status).toBe(404)

  // O boleto é dele, mas é financeiro: só sai pela cobrança. Pela rota de
  // documentos, um fiador que soubesse o id baixaria o boleto do inquilino.
  const boleto = await apiDoPortal(page, doc(LOCACAO_A, amb.documentos.boleto), { method: 'POST' })
  expect(boleto.status).toBe(404)
})

test('o boleto sai para o inquilino e não para o fiador da mesma locação', async ({ page, browser }) => {
  await entrarNoPortal(page, amb.slug, amb.inquilino)
  const doInquilino = await apiDoPortal(page, `/api/portal/locacoes/${LOCACAO_A}/boleto`, {
    method: 'POST',
    body: { cobrancaId: COBRANCA_ATRASADA },
  })
  expect(doInquilino.status).toBe(200)

  // Contexto novo: a sessão do portal mora no `localStorage`, e reaproveitar a
  // página misturaria as duas contas.
  const ctx = await browser.newContext()
  try {
    const p = await ctx.newPage()
    await entrarNoPortal(p, amb.slug, amb.fiador)
    const doFiador = await apiDoPortal(p, `/api/portal/locacoes/${LOCACAO_A}/boleto`, {
      method: 'POST',
      body: { cobrancaId: COBRANCA_ATRASADA },
    })
    expect(doFiador.status).toBe(404)
  } finally {
    await ctx.close()
  }
})
