import { beforeEach, describe, expect, test, vi } from 'vitest'

/**
 * B9: o aviso de DENÚNCIA levava à fila de moderação, onde a denúncia não aparece (ela tem tela própria). Quem
 * abria o e-mail via a fila vazia e achava que não havia nada a fazer, com um golpe possivelmente no ar.
 */
const h = vi.hoisted(() => ({ emails: [] as any[] }))
vi.mock('~~/server/repositories/lead-alert.repository', () => ({ destinatariosDoAviso: async () => ['equipe@exemplo.com'] }))
vi.mock('~~/server/utils/mailer', () => ({ enviarEmail: async (m: unknown) => { h.emails.push(m); return { enviado: true } } }))
vi.mock('~~/server/utils/mail-sender', () => ({ remetenteDoTenant: async () => 'no-reply@exemplo.com' }))
vi.mock('~~/server/utils/portal-origin', () => ({ portalOrigin: async () => 'https://classificados.exemplo' }))

const tenant = { id: 't1', slug: 'classificados', name: 'Classificados', email: 'equipe@exemplo.com' } as any

beforeEach(() => {
  h.emails = []
  vi.stubGlobal('serviceSupabase', () => ({}))
})

describe('avisarModeracao: o link leva à tela onde o item está', () => {
  test.each([
    ['anuncio', '/gestao/classificados/fila'],
    ['edicao', '/gestao/classificados/fila'],
    ['denuncia', '/gestao/classificados/denuncias'],
  ] as const)('%s → %s', async (tipo, caminho) => {
    const { avisarModeracao } = await import('~~/server/utils/classificados-aviso')
    await avisarModeracao(tenant, tipo, '11111111-1111-4111-8111-111111111111')
    expect(h.emails).toHaveLength(1)
    expect(h.emails[0].texto).toContain(`https://classificados.exemplo${caminho}`)
    expect(h.emails[0].html).toContain(`https://classificados.exemplo${caminho}`)
  })
})
