import { expect, test, type Page } from '@playwright/test'
import { apagarAmbiente, criarAmbiente, type Ambiente, type Cliente } from './support/tenant'
import { apiDoPortal, entrarNoPortal } from './support/portal'
import { DOCUMENTOS, LOCACAO_A, visiveisNaLocacaoA, type ChaveDoc } from './support/dados'

/**
 * O recorte por papel, ponta a ponta: o servidor monta um JSON diferente para
 * cada papel (`server/mappers/portal-gestao.ts`), e a tela Documentos mostra o
 * que a imobiliária liberou.
 *
 * A asserção sobre o JSON, e não só sobre a tela, é deliberada: o que a tela
 * esconde mas o JSON entrega está a um devtools de distância. A taxa da
 * imobiliária para o inquilino, ou o boleto para o fiador, vazariam sem nenhuma
 * mudança visível.
 */
let amb: Ambiente

test.beforeAll(async () => {
  amb = await criarAmbiente()
})

test.afterAll(async () => {
  // Guarda: se `criarAmbiente()` lançar no `beforeAll`, o Playwright roda o
  // `afterAll` do mesmo jeito, e `amb` nunca foi atribuído.
  if (amb) await apagarAmbiente(amb.slug)
})

const ESCONDIDOS: ChaveDoc[] = ['garantia', 'boleto', 'outraLocacao']

async function conferirDocumentos(page: Page, papel: 'inquilino' | 'proprietario' | 'fiador'): Promise<void> {
  await page.goto('/area-cliente/documentos')
  const visiveis = visiveisNaLocacaoA(papel)
  for (const k of visiveis) {
    await expect(page.getByText(DOCUMENTOS[k].nome, { exact: true })).toBeVisible()
  }
  // O laudo de vistoria que o fiador não recebe entra nos escondidos dele, para a tela provar a ausência.
  const escondidos = [...ESCONDIDOS, ...(['vistoria'] as ChaveDoc[]).filter((k) => !visiveis.includes(k))]
  for (const k of escondidos) {
    await expect(page.getByText(DOCUMENTOS[k].nome, { exact: true })).toHaveCount(0)
  }
}

async function detalheComo(page: Page, papel: string): Promise<Record<string, unknown>> {
  const r = await apiDoPortal(page, `/api/portal/locacoes/${LOCACAO_A}?papel=${papel}`)
  expect(r.status).toBe(200)
  return r.corpo as Record<string, unknown>
}

async function entrar(page: Page, cliente: Cliente) {
  await entrarNoPortal(page, amb.slug, cliente)
}

test('o inquilino vê cobranças com boleto e valor atualizado, sem a taxa', async ({ page }) => {
  await entrar(page, amb.inquilino)
  const d = await detalheComo(page, 'inquilino')

  expect(d.papel).toBe('inquilino')
  expect(d).not.toHaveProperty('taxaPct')
  expect(d).not.toHaveProperty('repasses')
  const cobrancas = d.cobrancas as { boleto: unknown; atualizado: number }[]
  expect(cobrancas.some((c) => c.boleto !== null)).toBe(true)
  expect(cobrancas.every((c) => typeof c.atualizado === 'number')).toBe(true)

  await conferirDocumentos(page, 'inquilino')
})

test('o proprietário vê repasses e a taxa, sem os detalhes de cobrança do inquilino', async ({ page }) => {
  await entrar(page, amb.proprietario)
  const d = await detalheComo(page, 'proprietario')

  expect(d.papel).toBe('proprietario')
  expect(d.taxaPct).toBe(10)
  expect((d.repasses as unknown[]).length).toBeGreaterThan(0)
  // Valor atualizado, boleto e comprovante são a relação do inquilino com a imobiliária.
  for (const c of d.cobrancas as Record<string, unknown>[]) {
    expect(c).not.toHaveProperty('atualizado')
    expect(c).not.toHaveProperty('boleto')
    expect(c).not.toHaveProperty('comprovantes')
  }

  await conferirDocumentos(page, 'proprietario')
})

test('o fiador vê só a situação, sem cobrança, taxa nem boleto', async ({ page }) => {
  await entrar(page, amb.fiador)
  const d = await detalheComo(page, 'fiador')

  expect(d.papel).toBe('fiador')
  expect(d).not.toHaveProperty('cobrancas')
  expect(d).not.toHaveProperty('taxaPct')
  expect(d).not.toHaveProperty('repasses')
  const situacao = d.situacao as { emDia: boolean; mesesEmAtraso: number }
  expect(situacao.emDia).toBe(false)
  expect(situacao.mesesEmAtraso).toBeGreaterThan(0)
  // O nome do arquivo do boleto não pode aparecer em lugar nenhum do JSON dele, nem o do laudo de vistoria.
  expect(JSON.stringify(d)).not.toContain(DOCUMENTOS.boleto.nome)
  expect(JSON.stringify(d)).not.toContain(DOCUMENTOS.vistoria.nome)

  await conferirDocumentos(page, 'fiador')
})

test('papel sem vínculo dá 404, mesmo na locação certa', async ({ page }) => {
  // O fiador pedindo o recorte do inquilino: o papel da query só escolhe entre
  // os vínculos que o banco confirma.
  await entrar(page, amb.fiador)
  const r = await apiDoPortal(page, `/api/portal/locacoes/${LOCACAO_A}?papel=inquilino`)
  expect(r.status).toBe(404)
})
