import { expect, test } from '@playwright/test'
import { apagarAmbiente, criarAmbiente } from './support/tenant'
import { service } from './support/supabase'
import { DOCUMENTOS, LOCACAO_A, LOCACAO_B } from './support/dados'

/**
 * A suíte inteira depende deste ciclo, e ele escreve no banco dos clientes
 * reais. Um teardown quebrado não aparece como falha em lugar nenhum — aparece
 * como lixo acumulando. Por isso ele é testado explicitamente, antes de
 * qualquer asserção de produto.
 *
 * Nenhum `data ?? []` aqui, de propósito: uma consulta que falha devolve
 * `{ data: null, error }`, e `?? []` faria o teste afirmar «apagou tudo» sem
 * nunca ter conseguido olhar.
 */
test('o ambiente nasce completo e some por inteiro', async () => {
  const amb = await criarAmbiente()
  const sb = service()

  try {
    const { data: locacoes, error: e1 } = await sb.from('gestao_locacoes').select('id').eq('tenant_id', amb.tenantId)
    expect(e1).toBeNull()
    expect(locacoes?.map((l) => l.id).sort()).toEqual([LOCACAO_A, LOCACAO_B])

    const { data: vinculos, error: e2 } = await sb
      .from('gestao_portal_vinculos')
      .select('papel')
      .eq('tenant_id', amb.tenantId)
      .eq('locacao_id', LOCACAO_A)
    expect(e2).toBeNull()
    expect(vinculos?.map((v) => v.papel).sort()).toEqual(['fiador', 'inquilino', 'proprietario'])

    const { data: docs, error: e3 } = await sb.from('gestao_documentos').select('id').eq('tenant_id', amb.tenantId)
    expect(e3).toBeNull()
    expect(docs).toHaveLength(Object.keys(DOCUMENTOS).length)

    const { data: arquivos, error: e4 } = await sb.storage.from('gestao-docs').list(`${amb.tenantId}/e2e`)
    expect(e4).toBeNull()
    expect(arquivos).toHaveLength(Object.keys(DOCUMENTOS).length)
  } finally {
    await apagarAmbiente(amb.slug)
  }

  const { data: depois, error: e5 } = await sb.from('tenants').select('id').eq('slug', amb.slug)
  expect(e5).toBeNull()
  expect(depois).toHaveLength(0)

  // Os arquivos também: o cascade não os leva, e esquecer disso só apareceria
  // meses depois, como bucket crescendo sem motivo.
  const { data: sobrou, error: e6 } = await sb.storage.from('gestao-docs').list(amb.tenantId)
  expect(e6).toBeNull()
  expect(sobrou).toHaveLength(0)

  // E as contas do Auth, que não penduram em `tenant_id` nenhum.
  for (const c of [amb.inquilino, amb.proprietario, amb.fiador]) {
    const { data } = await sb.auth.admin.getUserById(c.userId)
    expect(data.user).toBeNull()
  }
})

test('a varredura recusa apagar tenant que não é de teste', async () => {
  // A guarda que separa "limpa o lixo" de "apaga um cliente".
  await expect(apagarAmbiente('demo')).rejects.toThrow(/não é tenant de teste/)
})
