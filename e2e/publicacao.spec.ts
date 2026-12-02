import { expect, test } from '@playwright/test'
import { apagarAmbiente, criarAmbiente, type Ambiente } from './support/tenant'
import { service } from './support/supabase'
import { apiDoPortal, entrarNoPortal } from './support/portal'
import { DOCUMENTOS, LOCACAO_A } from './support/dados'

/**
 * A chave «visível ao cliente» do /gestao, vista do lado do portal: ligar faz o
 * documento aparecer e ser baixável; desligar o tira das duas coisas.
 *
 * A chave é trocada direto no banco, e não pelo painel: o login do /gestao pede
 * o segundo fator por e-mail. O que se mede aqui é que o portal lê a chave a
 * cada pedido — se alguém pôr cache no detalhe, o documento recém-escondido
 * continua baixável, e é isso que este teste pega.
 */
let amb: Ambiente

test.beforeAll(async () => {
  amb = await criarAmbiente()
})

test.afterAll(async () => {
  // Guarda: se `criarAmbiente()` lançar no `beforeAll`, `amb` nunca foi atribuído.
  if (amb) await apagarAmbiente(amb.slug)
})

async function marcar(docId: string, visivel: boolean) {
  // `tenant_id` junto do `id`: é `service()`, sem RLS, num banco de clientes reais.
  const { error } = await service()
    .from('gestao_documentos')
    .update({ visivel_cliente: visivel })
    .eq('id', docId)
    .eq('tenant_id', amb.tenantId)
  if (error) throw new Error(`não troquei a chave de ${docId}: ${error.message}`)
}

test('ligar a chave libera o documento, desligar tira de novo', async ({ page }) => {
  const nome = DOCUMENTOS.garantia.nome
  const download = `/api/portal/locacoes/${LOCACAO_A}/documentos/${amb.documentos.garantia}?papel=proprietario`
  await entrarNoPortal(page, amb.slug, amb.proprietario)

  await page.goto('/area-cliente/documentos')
  await expect(page.getByText(nome, { exact: true })).toHaveCount(0)

  await marcar(amb.documentos.garantia, true)
  try {
    await page.reload()
    await expect(page.getByText(nome, { exact: true })).toBeVisible()
    expect((await apiDoPortal(page, download, { method: 'POST' })).status).toBe(200)
  } finally {
    // No `finally`: se a asserção falhar, o ambiente não pode ficar com o
    // documento pessoal do fiador liberado para quem for depurar.
    await marcar(amb.documentos.garantia, false)
  }

  await page.reload()
  await expect(page.getByText(nome, { exact: true })).toHaveCount(0)
  expect((await apiDoPortal(page, download, { method: 'POST' })).status).toBe(404)
})
