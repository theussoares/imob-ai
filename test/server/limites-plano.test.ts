import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createContract, updateContract } from '~~/server/repositories/contract.repository'
import { inviteMember, podeJaContar } from '~~/server/repositories/member.repository'
import { gravarConvite } from '~~/server/repositories/gestao-member.repository'
import { createProperty, updateProperty, updatePropertyStatus } from '~~/server/repositories/property.repository'
import { recursoEsgotado, recusarPorLimite, usoDoPlano } from '~~/server/utils/limites-plano'
import { fakeSupabase, fakeSupabaseWithAuth, hadEq } from '../helpers/fake-supabase'

/**
 * A tradução da recusa do banco e a leitura do uso. Ameaças: a recusa virar 500
 * ("tente novamente") ou 409 (nova tentativa de código); o uso de uma imobiliária
 * aparecer em outra; e quem não tem plano ser barrado.
 */
const A = 'tenant-a'
const B = 'tenant-b'
const erro = (recurso: string, limite = 30, uso = 30) => ({
  code: 'LP001',
  message: 'limite do plano atingido',
  details: JSON.stringify({ recurso, plano: 'corretor', limite, uso }),
})
const recusa = (texto: RegExp) => ({
  statusCode: 422,
  statusMessage: expect.stringMatching(texto),
  data: { motivo: 'limite_plano' },
})
const ligada = { data: [{ feature: 'limites', enabled: true, grace_until: null }], error: null }
const linha = (recurso: string, limite: number | null, uso: number, plano = 'corretor') => ({ recurso, plano, limite, uso })

function servico(flag: unknown, uso: unknown) {
  const f = fakeSupabase({ tenant_features: flag as never }, { uso_do_plano: uso as never })
  vi.stubGlobal('serviceSupabase', () => f.client)
  return f.calls
}

beforeEach(() => vi.stubGlobal('logError', vi.fn()))
afterEach(() => vi.unstubAllGlobals())

describe('recusa do trigger vira 422 com a frase do plano', () => {
  const imovel = { data: null, error: erro('imoveis') }
  const contrato = { data: null, error: erro('contratos', 0, 0) }

  test('publicar imóvel novo', async () => {
    const { client } = fakeSupabase({ properties: imovel })
    await expect(createProperty(client, A, { title: 'Casa', code: '1', status: 'active' } as never)).rejects.toMatchObject(recusa(/30 imóveis ativos/))
  })

  test('reativar pela edição e pela troca de status', async () => {
    const { client } = fakeSupabase({ properties: imovel })
    await expect(updateProperty(client, A, 'p1', { title: 'Casa', code: '1', status: 'active' } as never)).rejects.toMatchObject(recusa(/30 imóveis/))
    await expect(updatePropertyStatus(client, A, 'p1', 'active', 'u1')).rejects.toMatchObject(recusa(/30 imóveis/))
  })

  test('criar e reativar contrato', async () => {
    const { client } = fakeSupabase({ contracts: contrato })
    const input = { code: 'C1', status: 'ativo' } as never
    await expect(createContract(client, A, input)).rejects.toMatchObject(recusa(/não inclui contratos/))
    await expect(updateContract(client, A, 'c1', input)).rejects.toMatchObject(recusa(/não inclui contratos/))
  })

  test('adicionar usuário no /admin e convidar no /gestao', async () => {
    const usuario = { data: null, error: erro('usuarios', 1, 1) }
    const { client } = fakeSupabaseWithAuth({ results: { tenant_members: [{ data: null, error: null }, usuario] } })
    await expect(inviteMember(client, A, 'nova@exemplo.test', 'https://x.test/admin/definir-senha')).rejects.toMatchObject(recusa(/permite 1 usuário/))

    const g = fakeSupabase({ gestao_members: [{ data: null, error: null }, usuario] })
    const convite = { nome: '', email: 'nova@exemplo.test', perfil: 'recepcao', perfilConvidante: 'dono', brokerId: null, tokenHash: 'h', expiraEm: 'x', convidadoPor: 'u1' }
    await expect(gravarConvite(g.client, A, convite as never)).rejects.toMatchObject(recusa(/permite 1 usuário/))
  })

  test('detalhe ilegível continua recusando, sem "undefined" na frase', () => {
    for (const details of [undefined, 'x', '{"recurso":"outro"}']) {
      expect(() => recusarPorLimite({ code: 'LP001', details })).toThrow(expect.objectContaining({ statusCode: 422, statusMessage: expect.not.stringContaining('undefined') }))
    }
  })

  test('outro erro, ou nenhum, passa direto', () => {
    expect(() => recusarPorLimite(null)).not.toThrow()
    expect(() => recusarPorLimite({ code: '23505' })).not.toThrow()
  })
})

describe('leitura do uso', () => {
  test('sem a flag não consulta uso nenhum: não avisa nem bloqueia', async () => {
    const calls = servico({ data: [], error: null }, { data: [linha('imoveis', 30, 99)], error: null })
    expect(await usoDoPlano(A)).toEqual([])
    expect(calls.some((c) => c.table === 'rpc:uso_do_plano')).toBe(false)
  })

  test('com a flag e sem plano registrado: livre', async () => {
    servico(ligada, { data: [], error: null })
    expect(await usoDoPlano(A)).toEqual([])
    expect(await recursoEsgotado(A, 'imoveis')).toBeNull()
  })

  test('com a flag e Sob medida sem número: livre em tudo, qualquer que seja o uso', async () => {
    servico(ligada, { data: ['imoveis', 'usuarios', 'contratos'].map((r) => linha(r, null, 9_999, 'sob_medida')), error: null })
    for (const r of ['imoveis', 'usuarios', 'contratos'] as const) expect(await recursoEsgotado(A, r)).toBeNull()
  })

  test('esgotado só no recurso que chegou ao limite', async () => {
    servico(ligada, { data: [linha('imoveis', 30, 29), linha('usuarios', 1, 1)], error: null })
    expect(await recursoEsgotado(A, 'imoveis')).toBeNull()
    expect(await recursoEsgotado(A, 'usuarios')).toMatchObject({ uso: 1, limite: 1 })
  })

  test('isolamento: flag e contagem são pedidas para a imobiliária da vez', async () => {
    for (const t of [A, B]) {
      const calls = servico(ligada, { data: [linha('imoveis', 30, 5)], error: null })
      await usoDoPlano(t)
      expect(calls.filter((c) => c.table === 'rpc:uso_do_plano').map((c) => c.args[0])).toEqual([{ p_tenant_id: t }])
      expect(calls.find((c) => c.table === 'tenant_features' && c.method === 'eq')?.args).toEqual(['tenant_id', t])
    }
  })

  test('falha de leitura não bloqueia, e fica no log', async () => {
    servico(ligada, { data: null, error: { message: 'fora do ar' } })
    expect(await recursoEsgotado(A, 'imoveis')).toBeNull()
    expect(logError).toHaveBeenCalledWith('limites.leitura_falhou', expect.objectContaining({ tenant: A }))
  })
})

describe('GET /plano dos dois painéis', () => {
  test.each([
    ['admin', () => import('~~/server/api/admin/plano.get')],
    ['gestao', () => import('~~/server/api/gestao/plano.get')],
  ])('%s: o tenant é o da sessão, e tenantId da requisição é ignorado', async (_, carregar) => {
    vi.resetModules()
    vi.stubGlobal('defineEventHandler', (h: unknown) => h)
    vi.stubGlobal('requireTenantMember', async () => ({ tenant: { id: A } }))
    vi.doMock('~~/server/utils/gestao-auth', () => ({ requireGestaoMember: async () => ({ tenant: { id: A } }) }))
    const calls = servico(ligada, { data: [linha('imoveis', 30, 5)], error: null })
    const handler = (await carregar()).default as unknown as (e: unknown) => Promise<{ uso: unknown[] }>
    const r = await handler({ body: { tenantId: B }, query: { tenantId: B } })
    expect(r.uso).toHaveLength(1)
    expect(JSON.stringify(calls)).toContain(A)
    expect(JSON.stringify(calls)).not.toContain(B)
    vi.doUnmock('~~/server/utils/gestao-auth')
  })
})

test('convite pendente no /gestao conta só se for desta imobiliária', async () => {
  const { client, calls } = fakeSupabaseWithAuth({ results: { gestao_members: { data: { id: 'g1' }, error: null } } })
  expect(await podeJaContar(client, A, ' Pessoa@Exemplo.test ')).toBe(true)
  expect(hadEq(calls, 'gestao_members', 'tenant_id')).toBe(true)
  const vazio = fakeSupabaseWithAuth({})
  expect(await podeJaContar(vazio.client, A, 'nova@exemplo.test')).toBe(false)
})

test('convite vencido chega à tela com «Cancelar»: ele conta no plano, e escondido prenderia a vaga', () => {
  const ler = (...p: string[]) => readFileSync(join(process.cwd(), 'layers/gestao/app', ...p), 'utf8')
  expect(ler('composables', 'useGestaoAuth.ts')).toContain(".filter((m) => m.status !== 'ativo')")
  expect(ler('pages', 'gestao', 'usuarios.vue')).toMatch(/v-for="c in vencidos"[\s\S]*?@click="revogar\(c\)"/)
})
