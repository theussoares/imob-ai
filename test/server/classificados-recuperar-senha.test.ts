import { beforeEach, describe, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fakeSupabaseWithAuth } from '../helpers/fake-supabase'

/**
 * Ameaças cobertas:
 *  - oráculo de conta: e-mail desconhecido, de outro tenant ou malformado recebe o MESMO 202 do e-mail real;
 *  - o pool do Auth é compartilhado (painel, Área do Cliente, classificados): só quem é anunciante DESTE tenant recebe
 *    link, senão o endpoint viraria disparador de e-mail de recuperação para qualquer conta da plataforma;
 *  - máquina de mandar e-mail: o limite por IP vale mesmo para e-mail que não existe.
 */
const T = 't-classificados'
const tenant = { id: T, slug: 'classificados', name: 'Classificados', email: null }
const h = vi.hoisted(() => ({ db: null as unknown, corpo: null as unknown, ip: 'hash-ip' as string | null, emails: [] as { para: string; texto: string; assunto: string }[] }))

vi.mock('~~/server/utils/request-ip-hash', () => ({ requestIpHash: () => h.ip }))
vi.mock('~~/server/utils/portal-origin', () => ({ portalOrigin: async () => 'https://classificados.exemplo' }))
vi.mock('~~/server/utils/mail-sender', () => ({ remetenteDoTenant: async () => 'no-reply@exemplo' }))
vi.mock('~~/server/utils/mailer', () => ({ enviarEmail: async (m: { para: string; texto: string; assunto: string }) => { h.emails.push(m); return { enviado: true, provedor: 'teste' } } }))

beforeEach(() => {
  h.emails = []
  h.ip = 'hash-ip'
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('readBody', async () => h.corpo)
  vi.stubGlobal('useTenantContext', () => tenant)
  vi.stubGlobal('serviceSupabase', () => h.db)
  vi.stubGlobal('exigirClassificados', async () => {})
  vi.stubGlobal('setResponseStatus', vi.fn())
})

/* eslint-disable @typescript-eslint/no-explicit-any */
const chamar = async () => (await import('~~/server/api/classificados/recuperar-senha.post')).default as (e: unknown) => Promise<any>
const anunciante = { id: 'an1', tenant_id: T, user_id: 'u1', nome: 'Maria', email: 'maria@exemplo.com', whatsapp: '5567999999999', termos_aceitos_em: null, criado_por: null, consentimento_verbal_em: null }
const users = [{ id: 'u1', email: 'maria@exemplo.com' }]

describe('POST /api/classificados/recuperar-senha', () => {
  test('anunciante deste tenant: 202, link recovery para a NOSSA página e e-mail com o nome do site', async () => {
    const f = fakeSupabaseWithAuth({ users, hashedToken: 'tok9', results: { classificados_anunciantes: { data: [anunciante], error: null } } })
    h.db = f.client
    h.corpo = { email: ' Maria@Exemplo.com ' }
    const setStatus = (globalThis as any).setResponseStatus
    expect(await (await chamar())({})).toEqual({ ok: true })
    expect(setStatus).toHaveBeenCalledWith(expect.anything(), 202)
    const gl = f.authCalls.find((c) => c.method === 'generateLink')!.args[0] as any
    expect(gl.type).toBe('recovery')
    expect(gl.email).toBe('maria@exemplo.com')
    expect(h.emails).toHaveLength(1)
    expect(h.emails[0]!.para).toBe('maria@exemplo.com')
    expect(h.emails[0]!.texto).toContain('https://classificados.exemplo/anunciar/recuperar-senha?token_hash=tok9&type=recovery')
    expect(h.emails[0]!.assunto).toContain('Classificados')
    const filtro = f.calls.filter((c) => c.table === 'classificados_anunciantes' && c.method === 'eq').map((c) => c.args)
    expect(filtro).toContainEqual(['tenant_id', T])
  })

  test.each([
    ['e-mail desconhecido (ou anunciante de OUTRO tenant: a busca é por tenant)', { email: 'ninguem@exemplo.com' }, []],
    ['e-mail malformado', { email: 'isto-nao-e-email' }, []],
    ['sem corpo', null, []],
  ])('%s: o mesmo 202, sem link e sem e-mail', async (_n, corpo, linhas) => {
    const f = fakeSupabaseWithAuth({ users, results: { classificados_anunciantes: { data: linhas, error: null } } })
    h.db = f.client
    h.corpo = corpo
    expect(await (await chamar())({})).toEqual({ ok: true })
    expect(f.authCalls.some((c) => c.method === 'generateLink')).toBe(false)
    expect(h.emails).toHaveLength(0)
  })

  /**
   * Conta criada pela equipe e ainda não assumida. O link de recuperação confirmava o e-mail e definia a senha sem
   * passar pela tela de assumir: a conta passava a ser usada sem aceite dos termos, e o "reenviar convite" da fila
   * respondia "já assumida". Ela recebe o convite de assumir.
   */
  test('conta da equipe não assumida: recebe o convite de ASSUMIR, nunca o link de recuperação', async () => {
    const daEquipe = { ...anunciante, criado_por: 'user-moderador', termos_aceitos_em: null }
    const f = fakeSupabaseWithAuth({
      users: [{ id: 'u1', email: 'maria@exemplo.com', email_confirmed_at: null }],
      naoConfirmadoDevolveUsuario: true,
      hashedToken: 'tok7',
      // 1ª: a busca por e-mail; 2ª: o `user_id` que confere que o convite é do usuário deste anunciante.
      results: { classificados_anunciantes: [{ data: [daEquipe], error: null }, { data: { user_id: 'u1' }, error: null }] },
    })
    h.db = f.client
    h.corpo = { email: 'maria@exemplo.com' }
    expect(await (await chamar())({})).toEqual({ ok: true })
    const tipos = f.authCalls.filter((c) => c.method === 'generateLink').map((c) => (c.args[0] as any).type)
    expect(tipos).toEqual(['invite'])
    expect(h.emails).toHaveLength(1)
    expect(h.emails[0]!.texto).toContain('https://classificados.exemplo/anunciar/assumir?token_hash=tok7&type=invite')
    expect(h.emails[0]!.texto).not.toContain('recuperar-senha')
  })

  test('conta da equipe cujo e-mail já está confirmado: não há convite a dar, segue a recuperação', async () => {
    const daEquipe = { ...anunciante, criado_por: 'user-moderador', termos_aceitos_em: null }
    const f = fakeSupabaseWithAuth({
      users: [{ id: 'u1', email: 'maria@exemplo.com', email_confirmed_at: '2026-12-01T00:00:00Z' }],
      naoConfirmadoDevolveUsuario: true,
      hashedToken: 'tok8',
      results: { classificados_anunciantes: { data: [daEquipe], error: null } },
    })
    h.db = f.client
    h.corpo = { email: 'maria@exemplo.com' }
    expect(await (await chamar())({})).toEqual({ ok: true })
    const tipos = f.authCalls.filter((c) => c.method === 'generateLink').map((c) => (c.args[0] as any).type)
    expect(tipos).toEqual(['invite', 'recovery'])
    expect(h.emails[0]!.texto).toContain('/anunciar/recuperar-senha?token_hash=tok8&type=recovery')
  })

  test('falha ao gerar o link ou enviar não muda a resposta', async () => {
    const f = fakeSupabaseWithAuth({ users, results: { classificados_anunciantes: { data: [anunciante], error: null } } })
    ;(f.client.auth.admin as any).generateLink = async () => ({ data: null, error: { message: 'boom' } })
    h.db = f.client
    h.corpo = { email: 'maria@exemplo.com' }
    expect(await (await chamar())({})).toEqual({ ok: true })
    expect(h.emails).toHaveLength(0)
  })

  test('limite por IP: a 4a tentativa é 429, sem consultar conta nem enviar, mesmo para e-mail inexistente', async () => {
    // A contagem inclui a linha que ESTA chamada acabou de gravar: 4 = esta é a quarta.
    const f = fakeSupabaseWithAuth({ users, results: { classificados_tentativas: [{ data: null, error: null }, { data: null, error: null, count: 4 }] } })
    h.db = f.client
    h.corpo = { email: 'ninguem@exemplo.com' }
    await expect((await chamar())({})).rejects.toMatchObject({ statusCode: 429 })
    expect(f.calls.some((c) => c.table === 'classificados_anunciantes')).toBe(false)
    const filtros = f.calls.filter((c) => c.table === 'classificados_tentativas' && c.method === 'eq').map((c) => c.args)
    expect(filtros).toContainEqual(['acao', 'recuperacao'])
    expect(filtros).toContainEqual(['ip_hash', 'hash-ip'])
    expect(h.emails).toHaveLength(0)
  })

  /**
   * M1 da auditoria: com "contar e depois gravar", 200 pedidos paralelos com o e-mail de um anunciante viravam 200
   * e-mails "redefinir senha" do domínio do tenant, e a leitura que falhava deixava passar.
   */
  test('a tentativa é gravada ANTES da contagem; a 3a (contando a própria) ainda passa', async () => {
    const f = fakeSupabaseWithAuth({ users, results: { classificados_tentativas: [{ data: null, error: null }, { data: null, error: null, count: 3 }], classificados_anunciantes: { data: [anunciante], error: null } } })
    h.db = f.client
    h.corpo = { email: 'maria@exemplo.com' }
    expect(await (await chamar())({})).toEqual({ ok: true })
    expect(h.emails).toHaveLength(1)
    const daTabela = f.calls.filter((c) => c.table === 'classificados_tentativas')
    expect(daTabela.findIndex((c) => c.method === 'insert')).toBeLessThan(daTabela.findIndex((c) => c.method === 'select'))
  })

  test.each([
    ['a gravação da tentativa falha', [{ data: null, error: { message: 'insert caiu' } }]],
    ['a contagem falha', [{ data: null, error: null }, { data: null, error: { message: 'select caiu' } }]],
  ])('%s: 503, sem consultar conta e sem e-mail (falha fechada)', async (_n, tentativas) => {
    const f = fakeSupabaseWithAuth({ users, results: { classificados_tentativas: tentativas, classificados_anunciantes: { data: [anunciante], error: null } } })
    h.db = f.client
    h.corpo = { email: 'maria@exemplo.com' }
    await expect((await chamar())({})).rejects.toMatchObject({ statusCode: 503 })
    expect(f.calls.some((c) => c.table === 'classificados_anunciantes')).toBe(false)
    expect(h.emails).toHaveLength(0)
  })

  test('abaixo do limite grava a tentativa só com tenant, ação e hash', async () => {
    const f = fakeSupabaseWithAuth({ users, results: { classificados_anunciantes: { data: [], error: null } } })
    h.db = f.client
    h.corpo = { email: 'ninguem@exemplo.com' }
    await (await chamar())({})
    const ins = f.calls.find((c) => c.table === 'classificados_tentativas' && c.method === 'insert')!.args[0]
    expect(ins).toEqual({ tenant_id: T, acao: 'recuperacao', ip_hash: 'hash-ip' })
  })

  test('nunca registra o e-mail em log', () => {
    const fonte = readFileSync('server/api/classificados/recuperar-senha.post.ts', 'utf8')
    for (const l of fonte.match(/log(Warn|Error)\([^)]*\)/g) ?? []) expect(l).not.toMatch(/email/i)
  })
})
