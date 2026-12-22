import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoriaSupabase } from '../helpers/memoria-supabase'
import { desfazerUsuarioCriado } from '~~/server/utils/classificados-conta'

/**
 * N3 da re-revisão de 17/12: quando `desfazerUsuarioCriado` decide NÃO apagar, o usuário do Auth pode ficar sem linha
 * de anunciante. Essa pessoa não se recadastra ("você já tem conta") nem recupera a senha (que só vale para
 * anunciante), e o código devolvia `false` sem log nenhum: o caso ficava sem rastro para o suporte achar. O log leva o
 * motivo e ids, nunca o e-mail.
 */
const T = { id: 't-classificados', slug: 'classificados' }
const USER = 'uuuuuuuu-uuuu-4uuu-8uuu-uuuuuuuuuuuu'
const EMAIL = 'pessoa@exemplo.com'

let avisos: unknown[][]
let erros: unknown[][]
beforeEach(() => {
  avisos = []
  erros = []
  vi.stubGlobal('logWarn', (...a: unknown[]) => avisos.push(a))
  vi.stubGlobal('logError', (...a: unknown[]) => erros.push(a))
})

function banco(tabelas: Record<string, Record<string, unknown>[]> = {}) {
  const m = memoriaSupabase({ classificados_anunciantes: [], tenant_members: [], gestao_members: [], portal_users: [], ...tabelas })
  const deleteUser = vi.fn(async (_id: string) => ({ error: null }))
  m.db.auth = { admin: { deleteUser } }
  return { m, deleteUser }
}

const mantido = () => avisos.filter((a) => a[0] === 'classificados.cadastro.desfazer_usuario_mantido')

describe('desfazerUsuarioCriado registra quando decide não apagar', () => {
  test('23505 (outra chamada gravou a linha antes): não apaga e registra o motivo', async () => {
    const { m, deleteUser } = banco()
    expect(await desfazerUsuarioCriado(m.db, T, USER, { code: '23505' }, 'classificados.cadastro')).toBe(false)
    expect(deleteUser).not.toHaveBeenCalled()
    expect(mantido()).toEqual([['classificados.cadastro.desfazer_usuario_mantido', { tenant: T.slug, userId: USER, motivo: 'duplicidade' }]])
  })

  test('já é anunciante deste tenant: não apaga e registra o motivo', async () => {
    const { m, deleteUser } = banco({ classificados_anunciantes: [{ id: 'a1', tenant_id: T.id, user_id: USER, email: EMAIL }] })
    expect(await desfazerUsuarioCriado(m.db, T, USER, null, 'classificados.cadastro')).toBe(false)
    expect(deleteUser).not.toHaveBeenCalled()
    expect(mantido()[0]![1]).toMatchObject({ motivo: 'anunciante_do_tenant' })
  })

  test('tem outro papel na plataforma: não apaga e registra o motivo', async () => {
    const { m, deleteUser } = banco({ tenant_members: [{ tenant_id: 'outra', user_id: USER }] })
    expect(await desfazerUsuarioCriado(m.db, T, USER, null, 'classificados.cadastro')).toBe(false)
    expect(deleteUser).not.toHaveBeenCalled()
    expect(mantido()[0]![1]).toMatchObject({ motivo: 'outro_papel' })
  })

  test('leitura falhou: não apaga, registra o motivo, e nada do log traz o e-mail (nem pela mensagem do erro)', async () => {
    const { m, deleteUser } = banco()
    const from = m.db.from
    m.db.from = (t: string) => {
      const c = from(t)
      if (t === 'classificados_anunciantes') c.then = (ok: (r: unknown) => unknown) => Promise.resolve({ data: null, error: { message: `falhou para ${EMAIL}` } }).then(ok)
      return c
    }
    expect(await desfazerUsuarioCriado(m.db, T, USER, null, 'classificados.cadastro')).toBe(false)
    expect(deleteUser).not.toHaveBeenCalled()
    expect(mantido()[0]![1]).toMatchObject({ tenant: T.slug, userId: USER, motivo: 'leitura_falhou' })
    expect(JSON.stringify(avisos)).not.toContain(EMAIL)
  })

  test('nada impede: apaga e não registra "mantido"', async () => {
    const { m, deleteUser } = banco()
    expect(await desfazerUsuarioCriado(m.db, T, USER, null, 'classificados.cadastro')).toBe(true)
    expect(deleteUser).toHaveBeenCalledWith(USER)
    expect(mantido()).toHaveLength(0)
  })
})
