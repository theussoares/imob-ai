import { describe, expect, it } from 'vitest'
import { fakeSupabase, touched } from '../helpers/fake-supabase'
import {
  desfazerAvisoFimAcesso,
  reservarAvisoFimAcesso,
  vinculosSemAvisoFimAcesso,
} from '~~/server/repositories/gestao-portal-vinculo.repository'
import { encerradasNaJanela } from '~~/server/repositories/gestao-locacao.repository'

const T = 'tenant-a'

describe('reservarAvisoFimAcesso', () => {
  it('só marca o que ainda não foi marcado: a guarda contra duas execuções do cron', async () => {
    // Duas execuções simultâneas leem a mesma lista; sem `is null` na escrita as duas
    // marcariam e as duas enviariam. Com ele, a segunda recebe de volta menos ids (ou nenhum).
    const { client, calls } = fakeSupabase({ gestao_portal_vinculos: { data: [{ id: 'v1' }], error: null } })
    const marcados = await reservarAvisoFimAcesso(client, T, ['v1', 'v2'])

    expect(marcados).toEqual(['v1'])
    expect(calls).toContainEqual({ table: 'gestao_portal_vinculos', method: 'eq', args: ['tenant_id', T] })
    expect(calls).toContainEqual({ table: 'gestao_portal_vinculos', method: 'is', args: ['aviso_fim_acesso_em', null] })
    expect(calls).toContainEqual({ table: 'gestao_portal_vinculos', method: 'in', args: ['id', ['v1', 'v2']] })
    const update = calls.find((c) => c.method === 'update')!
    expect(typeof (update.args[0] as { aviso_fim_acesso_em: string }).aviso_fim_acesso_em).toBe('string')
  })

  it('lista vazia não vai ao banco', async () => {
    const { client, calls } = fakeSupabase({})
    expect(await reservarAvisoFimAcesso(client, T, [])).toEqual([])
    expect(touched(calls, 'gestao_portal_vinculos')).toBe(false)
  })
})

describe('desfazerAvisoFimAcesso', () => {
  it('volta a marca para null só dentro do tenant', async () => {
    const { client, calls } = fakeSupabase({ gestao_portal_vinculos: { data: null, error: null } })
    await desfazerAvisoFimAcesso(client, T, ['v1'])

    expect(calls).toContainEqual({ table: 'gestao_portal_vinculos', method: 'update', args: [{ aviso_fim_acesso_em: null }] })
    expect(calls).toContainEqual({ table: 'gestao_portal_vinculos', method: 'eq', args: ['tenant_id', T] })
  })

  it('lista vazia não vai ao banco', async () => {
    const { client, calls } = fakeSupabase({})
    await desfazerAvisoFimAcesso(client, T, [])
    expect(touched(calls, 'gestao_portal_vinculos')).toBe(false)
  })
})

describe('encerradasNaJanela', () => {
  it('filtra por tenant e pela janela de encerrada_em, e devolve o modelo', async () => {
    const { client, calls } = fakeSupabase({ gestao_locacoes: { data: [{ id: 'l1', encerrada_em: '2026-09-20' }], error: null } })
    const r = await encerradasNaJanela(client, T, ['l1', 'l2'], '2026-09-18', '2026-09-26')

    expect(r).toEqual([{ id: 'l1', encerradaEm: '2026-09-20' }])
    expect(calls).toContainEqual({ table: 'gestao_locacoes', method: 'eq', args: ['tenant_id', T] })
    expect(calls).toContainEqual({ table: 'gestao_locacoes', method: 'gte', args: ['encerrada_em', '2026-09-18'] })
    expect(calls).toContainEqual({ table: 'gestao_locacoes', method: 'lte', args: ['encerrada_em', '2026-09-26'] })
  })

  it('lista vazia não vai ao banco', async () => {
    const { client, calls } = fakeSupabase({})
    expect(await encerradasNaJanela(client, T, [], 'a', 'b')).toEqual([])
    expect(touched(calls, 'gestao_locacoes')).toBe(false)
  })
})

describe('vinculosSemAvisoFimAcesso', () => {
  it('lê só vínculos sem marca e mapeia para o modelo', async () => {
    const { client, calls } = fakeSupabase({
      gestao_portal_vinculos: { data: [{ id: 'v1', tenant_id: T, locacao_id: 'l1', papel: 'inquilino', portal_user_id: 'u1' }], error: null },
    })
    const r = await vinculosSemAvisoFimAcesso(client, null, 100)

    expect(r).toEqual([{ id: 'v1', tenantId: T, locacaoId: 'l1', papel: 'inquilino', portalUserId: 'u1' }])
    expect(calls).toContainEqual({ table: 'gestao_portal_vinculos', method: 'is', args: ['aviso_fim_acesso_em', null] })
  })
})
