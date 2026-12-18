import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fakeSupabaseWithAuth } from '../helpers/fake-supabase'
import { memoriaSupabase } from '../helpers/memoria-supabase'

/**
 * Ameaças cobertas:
 *  - enumeração de conta: e-mail já registrado (inclusive cliente da Área do Cliente) tem de receber a MESMA
 *    resposta que e-mail novo, e nada pode ser criado para ele;
 *  - a exclusão de conta apagar o usuário do Auth de quem também é do painel ou do portal (o pool de Auth é
 *    compartilhado entre o /admin, a Área do Cliente e os classificados);
 *  - a exclusão deixar foto de anúncio para trás (o cascade do banco não alcança o Storage).
 */
const T = 't-classificados'
const OUTRO_T = 't-outra'
const SLUG = 'classificados'
const tenant = { id: T, slug: SLUG, name: 'Classificados', email: null }

const h = vi.hoisted(() => ({
  db: null as unknown,
  auth: null as unknown,
  corpo: null as unknown,
  emails: [] as { para: string; assunto: string; texto: string }[],
  ip: 'hash-ip' as string | null,
}))

vi.mock('~~/server/utils/request-ip-hash', () => ({ requestIpHash: () => h.ip }))

vi.mock('~~/server/utils/portal-origin', () => ({ portalOrigin: async () => 'https://classificados.exemplo' }))
vi.mock('~~/server/utils/mail-sender', () => ({ remetenteDoTenant: async () => 'no-reply@exemplo' }))
vi.mock('~~/server/utils/mailer', () => ({
  enviarEmail: async (m: { para: string; assunto: string; texto: string }) => {
    h.emails.push(m)
    return { enviado: true, provedor: 'teste' }
  },
}))
vi.mock('~~/server/utils/classificados-auth', () => ({
  requireAnunciante: async () => h.auth,
  requireUsuarioClassificados: async () => h.auth,
}))

const VALIDO = { nome: 'Maria Souza', email: 'maria@exemplo.com', whatsapp: '(67) 99999-9999', senha: 'senha-forte-123', aceiteTermos: true }
let exigido: string[]

beforeEach(() => {
  h.emails = []
  h.ip = 'hash-ip'
  exigido = []
  vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
  vi.stubGlobal('readBody', async () => h.corpo)
  vi.stubGlobal('useTenantContext', () => tenant)
  vi.stubGlobal('serviceSupabase', () => h.db)
  vi.stubGlobal('exigirClassificados', async (id: string) => { exigido.push(id) })
  vi.stubGlobal('setResponseStatus', () => {})
})

/* eslint-disable @typescript-eslint/no-explicit-any */
const cadastro = async () => (await import('~~/server/api/classificados/cadastro.post')).default as (e: unknown) => Promise<any>
const linhaAnunciante = { id: 'an1', tenant_id: T, user_id: 'novo-user', nome: 'Maria Souza', email: 'maria@exemplo.com', whatsapp: '5567999999999', termos_aceitos_em: '2026-12-17T00:00:00Z', criado_por: null, consentimento_verbal_em: null }

/** Banco em memória (o insert grava de verdade) com as tabelas que `temOutroPapel` consulta. */
function cenarioAuth(extra: Record<string, Record<string, unknown>[]> = {}) {
  const m = memoriaSupabase({ classificados_anunciantes: [], classificados_tentativas: [], tenant_members: [], gestao_members: [], portal_users: [], ...extra })
  h.db = m.db
  return m
}

/**
 * `generateLink` como o GoTrue: para e-mail novo, cria e devolve o usuário com `created_at` de agora; para e-mail
 * existente e NÃO confirmado, devolve sucesso com o usuário DELE (`criadoEm` antigo).
 */
function comAuth(
  m: ReturnType<typeof cenarioAuth>,
  o: { userId?: string; criadoEm?: string | null; erro?: unknown; deleteErro?: unknown; confirmadoEm?: string | null } = {},
) {
  const generateLink = vi.fn(async (p: { type: string }) =>
    o.erro
      ? { data: { user: null, properties: null }, error: o.erro }
      : {
          data: {
            user: { id: o.userId ?? 'novo-user', created_at: o.criadoEm === undefined ? new Date().toISOString() : o.criadoEm },
            properties: { hashed_token: 'tok123', verification_type: p.type },
          },
          error: null,
        })
  const deleteUser = vi.fn(async (_id: string) => ({ error: o.deleteErro ?? null }))
  const getUserById = vi.fn(async (id: string) => ({ data: { user: { id, email_confirmed_at: o.confirmadoEm ?? null } }, error: null }))
  m.db.auth = { admin: { generateLink, deleteUser, getUserById } }
  return { generateLink, deleteUser, getUserById }
}

function falharInsertDoAnunciante(m: ReturnType<typeof cenarioAuth>, erro: { code?: string; message: string }) {
  const from = m.db.from
  m.db.from = (t: string) => {
    const c = from(t)
    if (t === 'classificados_anunciantes') {
      c.insert = () => ({ select: () => ({ single: async () => ({ data: null, error: erro }) }) })
    }
    return c
  }
}

describe('POST /api/classificados/cadastro', () => {
  test('e-mail novo: 202, generateLink signup, anunciante gravado no tenant do host e e-mail com o link', async () => {
    const f = fakeSupabaseWithAuth({ results: { classificados_anunciantes: { data: linhaAnunciante, error: null } }, hashedToken: 'tok123' })
    h.db = f.client
    h.corpo = { ...VALIDO, tenantId: OUTRO_T }
    const r = await (await cadastro())({})
    expect(r).toEqual({ ok: true })

    const gl = f.authCalls.find((c) => c.method === 'generateLink')!.args[0] as any
    expect(gl.type).toBe('signup')
    expect(gl.email).toBe('maria@exemplo.com')
    expect(gl.password).toBe('senha-forte-123')

    const ins = f.calls.find((c) => c.table === 'classificados_anunciantes' && c.method === 'insert')!.args[0] as any
    expect(ins.tenant_id).toBe(T) // nunca o do corpo
    expect(ins.whatsapp).toBe('5567999999999')
    expect(ins.user_id).toBe('novo-user')
    expect(ins.termos_aceitos_em).toBeTruthy()
    expect(exigido).toEqual([T])

    expect(h.emails).toHaveLength(1)
    expect(h.emails[0]!.para).toBe('maria@exemplo.com')
    expect(h.emails[0]!.texto).toContain('https://classificados.exemplo/anunciar/confirmar?token_hash=tok123')
  })

  test('e-mail já registrado: o MESMO 202, nada inserido, e-mail "você já tem conta" sem token', async () => {
    const f = fakeSupabaseWithAuth({ users: [{ id: 'u-portal', email: 'maria@exemplo.com' }] })
    h.db = f.client
    h.corpo = VALIDO
    const r = await (await cadastro())({})
    expect(r).toEqual({ ok: true })
    // A pré-checagem LÊ a tabela (convite pendente da equipe); escrever, nunca.
    expect(f.calls.some((c) => c.table === 'classificados_anunciantes' && c.method === 'insert')).toBe(false)
    expect(f.authCalls.some((c) => c.method === 'deleteUser')).toBe(false)
    expect(h.emails).toHaveLength(1)
    expect(h.emails[0]!.texto).toContain('https://classificados.exemplo/anunciar/entrar')
    expect(h.emails[0]!.texto).not.toContain('token')
  })

  test('falha ao gravar o anunciante desfaz o usuário recém-criado', async () => {
    const m = cenarioAuth()
    const a = comAuth(m)
    falharInsertDoAnunciante(m, { message: 'boom' })
    h.corpo = VALIDO
    await expect((await cadastro())({})).rejects.toMatchObject({ statusCode: 500 })
    expect(a.deleteUser).toHaveBeenCalledWith('novo-user')
    expect(h.emails).toHaveLength(0)
  })

  test('senha que o Auth recusa por fraca: o MESMO 202, e o dono do e-mail recebe o motivo', async () => {
    const f = fakeSupabaseWithAuth({})
    ;(f.client.auth.admin as any).generateLink = async () => ({ data: { user: null, properties: null }, error: { code: 'weak_password', message: 'Password is known to be weak' } })
    h.db = f.client
    h.corpo = VALIDO
    expect(await (await cadastro())({})).toEqual({ ok: true })
    // A pré-checagem LÊ a tabela (convite pendente da equipe); escrever, nunca.
    expect(f.calls.some((c) => c.table === 'classificados_anunciantes' && c.method === 'insert')).toBe(false)
    expect(h.emails).toHaveLength(1)
    expect(h.emails[0]!.texto).toContain('senha é fraca demais')
  })

  describe.each([['e-mail novo', []], ['e-mail já registrado', [{ id: 'u-x', email: 'maria@exemplo.com' }]]])('limite por IP (%s)', (_n, users) => {
    test('a 4a tentativa válida do mesmo IP é 429, sem criar nem enviar nada', async () => {
      // A contagem inclui a linha que ESTA chamada acabou de gravar: 4 = esta é a quarta.
      const f = fakeSupabaseWithAuth({ users, results: { classificados_tentativas: [{ data: null, error: null }, { data: null, error: null, count: 4 }] } })
      h.db = f.client
      h.corpo = VALIDO
      await expect((await cadastro())({})).rejects.toMatchObject({ statusCode: 429 })
      expect(f.authCalls).toEqual([])
      expect(h.emails).toHaveLength(0)
      const filtros = f.calls.filter((c) => c.table === 'classificados_tentativas' && c.method === 'eq').map((c) => c.args)
      expect(filtros).toContainEqual(['tenant_id', T])
      expect(filtros).toContainEqual(['ip_hash', 'hash-ip'])
      expect(filtros).toContainEqual(['acao', 'cadastro'])
    })

    test('abaixo do limite grava a tentativa (só tenant, ação e hash) e segue', async () => {
      const f = fakeSupabaseWithAuth({ users, results: { classificados_anunciantes: { data: linhaAnunciante, error: null } } })
      h.db = f.client
      h.corpo = VALIDO
      expect(await (await cadastro())({})).toEqual({ ok: true })
      const ins = f.calls.find((c) => c.table === 'classificados_tentativas' && c.method === 'insert')!.args[0]
      expect(ins).toEqual({ tenant_id: T, acao: 'cadastro', ip_hash: 'hash-ip' })
    })
  })

  /**
   * M1 da auditoria: "contar e depois gravar" deixava uma rajada paralela inteira ver `count = 0` (cada requisição
   * numa instância da Vercel) e mandar ~200 e-mails "você já tem conta" à vítima, queimando a cota e a reputação do
   * remetente do tenant. E a falha de leitura deixava passar. Agora grava antes, conta incluindo a própria linha e,
   * como este caminho manda e-mail, fecha quando o banco falha.
   */
  describe('limite grava antes de contar e falha fechado', () => {
    test('a tentativa é gravada ANTES da contagem; a 3a (contando a própria) ainda passa', async () => {
      const f = fakeSupabaseWithAuth({ results: { classificados_tentativas: [{ data: null, error: null }, { data: null, error: null, count: 3 }], classificados_anunciantes: { data: linhaAnunciante, error: null } } })
      h.db = f.client
      h.corpo = VALIDO
      expect(await (await cadastro())({})).toEqual({ ok: true })
      const daTabela = f.calls.filter((c) => c.table === 'classificados_tentativas')
      const iInsert = daTabela.findIndex((c) => c.method === 'insert')
      const iContagem = daTabela.findIndex((c) => c.method === 'select')
      expect(iInsert).toBeGreaterThanOrEqual(0)
      expect(iInsert).toBeLessThan(iContagem)
    })

    test.each([
      ['a gravação da tentativa falha', [{ data: null, error: { message: 'insert caiu' } }]],
      ['a contagem falha', [{ data: null, error: null }, { data: null, error: { message: 'select caiu' } }]],
    ])('%s: 503, sem chamar o Auth e sem e-mail', async (_n, tentativas) => {
      const f = fakeSupabaseWithAuth({ results: { classificados_tentativas: tentativas } })
      h.db = f.client
      h.corpo = VALIDO
      await expect((await cadastro())({})).rejects.toMatchObject({ statusCode: 503 })
      expect(f.authCalls).toEqual([])
      expect(h.emails).toHaveLength(0)
    })
  })

  test('corpo inválido não gasta tentativa', async () => {
    const f = fakeSupabaseWithAuth({})
    h.db = f.client
    h.corpo = { ...VALIDO, whatsapp: '1' }
    await expect((await cadastro())({})).rejects.toMatchObject({ statusCode: 400 })
    expect(f.calls.some((c) => c.table === 'classificados_tentativas')).toBe(false)
  })

  test('sem IP identificável o limite não roda e o cadastro segue', async () => {
    const f = fakeSupabaseWithAuth({ results: { classificados_anunciantes: { data: linhaAnunciante, error: null } } })
    h.db = f.client
    h.ip = null
    h.corpo = VALIDO
    expect(await (await cadastro())({})).toEqual({ ok: true })
    expect(f.calls.some((c) => c.table === 'classificados_tentativas')).toBe(false)
  })

  /**
   * Ameaça: o GoTrue NÃO recusa signup de e-mail existente e não confirmado; devolve sucesso com o id DELE. O
   * rollback antigo chamava `deleteUser` nesse id sem olhar de quem era. Um visitante anônimo, com o e-mail de um
   * proprietário cadastrado pela equipe (convite pendente) ou de quem se cadastrou e ainda não clicou no link,
   * apagava a conta e, em cascata, os anúncios, deixando o imóvel público órfão. E a diferença 500 x 202 dizia
   * de fora quais e-mails tinham conta não confirmada.
   */
  describe('nunca apaga nem se apropria de usuário que esta chamada não criou', () => {
    const ANTIGO = '2026-12-01T00:00:00.000Z'

    test('usuário não confirmado de outro papel (o GoTrue devolve o id dele): o MESMO 202, nada inserido, sem deleteUser', async () => {
      const m = cenarioAuth({ portal_users: [{ user_id: 'u-portal', tenant_id: OUTRO_T }] })
      const a = comAuth(m, { userId: 'u-portal', criadoEm: ANTIGO })
      h.corpo = VALIDO
      expect(await (await cadastro())({})).toEqual({ ok: true })
      expect(m.tabelas.classificados_anunciantes).toHaveLength(0)
      expect(a.deleteUser).not.toHaveBeenCalled()
      expect(h.emails).toHaveLength(1)
      expect(h.emails[0]!.texto).toContain('/anunciar/entrar')
      expect(h.emails[0]!.texto).not.toContain('tok123')
    })

    // A senha do segundo formulário não vale para a conta que já existia: o link de signup confirmava a conta com a
    // senha antiga (a pessoa não entrava) ou, se o Auth trocasse, com a senha de quem digitou o e-mail alheio.
    test('cadastro em dobro antes de confirmar: nem chama o signup; o dono do e-mail recebe link para confirmar e criar a senha', async () => {
      const m = cenarioAuth({ classificados_anunciantes: [{ ...linhaAnunciante, id: 'an1', user_id: 'u-primeiro' }] })
      const a = comAuth(m, { userId: 'u-primeiro', criadoEm: ANTIGO })
      h.corpo = { ...VALIDO, nome: 'Outro Nome', whatsapp: '(11) 98888-7777' }
      expect(await (await cadastro())({})).toEqual({ ok: true })
      expect(a.generateLink).toHaveBeenCalledTimes(1)
      expect(a.generateLink.mock.calls[0]![0]).toMatchObject({ type: 'recovery', email: 'maria@exemplo.com' })
      expect(a.generateLink.mock.calls[0]![0]).not.toHaveProperty('password')
      expect(a.getUserById).toHaveBeenCalledWith('u-primeiro')
      expect(m.tabelas.classificados_anunciantes).toHaveLength(1)
      expect(m.tabelas.classificados_anunciantes![0]).toMatchObject({ nome: 'Maria Souza', whatsapp: '5567999999999' })
      expect(a.deleteUser).not.toHaveBeenCalled()
      expect(h.emails).toHaveLength(1)
      expect(h.emails[0]!.para).toBe('maria@exemplo.com')
      expect(h.emails[0]!.texto).toContain('/anunciar/recuperar-senha?token_hash=tok123&type=recovery')
    })

    test('cadastro de quem já é anunciante confirmado: "você já tem conta", sem link nem chamada de signup', async () => {
      const m = cenarioAuth({ classificados_anunciantes: [{ ...linhaAnunciante, id: 'an1', user_id: 'u-primeiro' }] })
      const a = comAuth(m, { userId: 'u-primeiro', criadoEm: ANTIGO, confirmadoEm: ANTIGO })
      h.corpo = VALIDO
      expect(await (await cadastro())({})).toEqual({ ok: true })
      expect(a.generateLink).not.toHaveBeenCalled()
      expect(h.emails).toHaveLength(1)
      expect(h.emails[0]!.texto).toContain('/anunciar/entrar')
      expect(h.emails[0]!.texto).not.toContain('tok123')
    })

    test('anunciante gravado por chamada concorrente (o Auth devolve usuário antigo): "você já tem conta", sem o link gerado', async () => {
      const m = cenarioAuth()
      const a = comAuth(m, { userId: 'u-concorrente', criadoEm: ANTIGO })
      h.corpo = VALIDO
      expect(await (await cadastro())({})).toEqual({ ok: true })
      expect(a.generateLink.mock.calls[0]![0]).toMatchObject({ type: 'signup' })
      expect(m.tabelas.classificados_anunciantes).toHaveLength(0)
      expect(h.emails).toHaveLength(1)
      expect(h.emails[0]!.texto).not.toContain('tok123')
    })

    test('proprietário cadastrado pela equipe (convite pendente): nem chama o Auth, que invalidaria o convite; o MESMO 202', async () => {
      const m = cenarioAuth({ classificados_anunciantes: [{ ...linhaAnunciante, id: 'an1', user_id: 'u-convidado', criado_por: 'user-moderador', termos_aceitos_em: null }] })
      const a = comAuth(m, { userId: 'u-convidado', criadoEm: ANTIGO })
      h.corpo = VALIDO
      expect(await (await cadastro())({})).toEqual({ ok: true })
      expect(a.generateLink).not.toHaveBeenCalled()
      expect(a.deleteUser).not.toHaveBeenCalled()
      expect(m.tabelas.classificados_anunciantes).toHaveLength(1)
      expect(h.emails).toHaveLength(1)
      expect(h.emails[0]!.texto).not.toContain('token')
    })

    /**
     * A busca acima é o que protege o convite pendente. Tratar erro de leitura como "não existe anunciante" mandava ao
     * signup justamente a conta que ela protege (falha aberta), e o signup trocava o token do convite.
     */
    test('leitura do anunciante que falha: 503, sem chamar o Auth nem enviar e-mail', async () => {
      const m = cenarioAuth({ classificados_anunciantes: [{ ...linhaAnunciante, id: 'an1', user_id: 'u-convidado', criado_por: 'user-moderador', termos_aceitos_em: null }] })
      const a = comAuth(m, { userId: 'u-convidado', criadoEm: ANTIGO })
      const from = m.db.from
      m.db.from = (t: string) => {
        const c = from(t)
        if (t === 'classificados_anunciantes') c.select = () => { throw new Error('postgrest caiu') }
        return c
      }
      h.corpo = VALIDO
      await expect((await cadastro())({})).rejects.toMatchObject({ statusCode: 503 })
      expect(a.generateLink).not.toHaveBeenCalled()
      expect(h.emails).toHaveLength(0)
    })

    test('usuário sem created_at é tratado como de outra pessoa (na dúvida, não é meu)', async () => {
      const m = cenarioAuth()
      const a = comAuth(m, { criadoEm: null })
      h.corpo = VALIDO
      expect(await (await cadastro())({})).toEqual({ ok: true })
      expect(m.tabelas.classificados_anunciantes).toHaveLength(0)
      expect(a.deleteUser).not.toHaveBeenCalled()
    })

    test('insert duplicado (23505: outra chamada gravou a linha antes): o MESMO 202 e nenhum deleteUser', async () => {
      const m = cenarioAuth()
      const a = comAuth(m)
      falharInsertDoAnunciante(m, { code: '23505', message: 'duplicate key value violates unique constraint' })
      h.corpo = VALIDO
      expect(await (await cadastro())({})).toEqual({ ok: true })
      expect(a.deleteUser).not.toHaveBeenCalled()
    })

    test('usuário recém-criado que, por corrida, já é anunciante deste tenant ou tem outro papel: não é apagado', async () => {
      for (const extra of [
        // E-mail diferente: a linha aparece DEPOIS da busca por e-mail (corrida), não antes, quando nem chegaria ao signup.
        { classificados_anunciantes: [{ ...linhaAnunciante, id: 'an-corrida', user_id: 'novo-user', email: 'gravado-na-corrida@exemplo.com' }] },
        { gestao_members: [{ user_id: 'novo-user', tenant_id: OUTRO_T }] },
      ]) {
        const m = cenarioAuth(extra)
        const a = comAuth(m)
        falharInsertDoAnunciante(m, { message: 'timeout' })
        h.corpo = VALIDO
        await expect((await cadastro())({})).rejects.toMatchObject({ statusCode: 500 })
        expect(a.deleteUser).not.toHaveBeenCalled()
      }
    })

    test('deleteUser que falha: a resposta segue 500 e o log não leva o e-mail', async () => {
      const m = cenarioAuth()
      const a = comAuth(m, { deleteErro: { message: 'auth fora maria@exemplo.com' } })
      falharInsertDoAnunciante(m, { message: 'boom' })
      const erros: unknown[][] = []
      vi.stubGlobal('logError', (...x: unknown[]) => erros.push(x))
      h.corpo = VALIDO
      await expect((await cadastro())({})).rejects.toMatchObject({ statusCode: 500 })
      expect(a.deleteUser).toHaveBeenCalledWith('novo-user')
      expect(erros.some((e) => String(e[0]).includes('desfazer_usuario_falhou'))).toBe(true)
      expect(JSON.stringify(erros)).not.toContain('maria@exemplo.com')
    })

    test.each([
      ['code email_exists', { code: 'email_exists', message: 'A user with this email address has already been registered' }],
      ['só a mensagem (GoTrue antigo)', { message: 'User already registered' }],
    ])('e-mail confirmado recusado pelo Auth (%s): o MESMO 202 e "você já tem conta"', async (_n, erro) => {
      const m = cenarioAuth()
      const a = comAuth(m, { erro })
      h.corpo = VALIDO
      expect(await (await cadastro())({})).toEqual({ ok: true })
      expect(a.deleteUser).not.toHaveBeenCalled()
      expect(h.emails[0]!.texto).toContain('/anunciar/recuperar-senha')
    })
  })

  test.each([
    ['whatsapp curto', { ...VALIDO, whatsapp: '9999' }],
    ['sem aceite dos termos', { ...VALIDO, aceiteTermos: undefined }],
    ['aceite diferente de true', { ...VALIDO, aceiteTermos: 'true' }],
    ['e-mail inválido', { ...VALIDO, email: 'maria' }],
    ['senha curta', { ...VALIDO, senha: '123' }],
    ['sem nome', { ...VALIDO, nome: '  ' }],
  ])('corpo inválido (%s): 400 e nada é criado', async (_n, corpo) => {
    const f = fakeSupabaseWithAuth({})
    h.db = f.client
    h.corpo = corpo
    await expect((await cadastro())({})).rejects.toMatchObject({ statusCode: 400 })
    expect(f.authCalls).toEqual([])
    expect(f.calls).toEqual([])
  })
})

describe('POST /api/classificados/conta/assumir', () => {
  const assumir = async () => (await import('~~/server/api/classificados/conta/assumir.post')).default as (e: unknown) => Promise<any>

  test('grava termos_aceitos_em só onde está nulo, escopado por tenant e anunciante', async () => {
    const m = memoriaSupabase({ classificados_anunciantes: [
      { ...linhaAnunciante, id: 'an1', termos_aceitos_em: null },
      { ...linhaAnunciante, id: 'an2', user_id: 'u2', termos_aceitos_em: null },
    ] })
    h.db = m.db
    h.auth = { user: { id: 'novo-user' }, tenant, anunciante: { id: 'an1' } }
    h.corpo = { aceiteTermos: true }
    const r = await (await assumir())({})
    expect(r).toEqual({ ok: true })
    expect(m.tabelas.classificados_anunciantes!.find((x) => x.id === 'an1')!.termos_aceitos_em).toBeTruthy()
    expect(m.tabelas.classificados_anunciantes!.find((x) => x.id === 'an2')!.termos_aceitos_em).toBeNull()
  })

  test('idempotente: segunda chamada não troca a data do primeiro aceite', async () => {
    const m = memoriaSupabase({ classificados_anunciantes: [{ ...linhaAnunciante, id: 'an1', termos_aceitos_em: '2026-01-01T00:00:00Z' }] })
    h.db = m.db
    h.auth = { user: { id: 'novo-user' }, tenant, anunciante: { id: 'an1' } }
    h.corpo = { aceiteTermos: true }
    expect(await (await assumir())({})).toEqual({ ok: true })
    expect(m.tabelas.classificados_anunciantes![0]!.termos_aceitos_em).toBe('2026-01-01T00:00:00Z')
  })

  test('sem aceiteTermos: 400', async () => {
    h.db = memoriaSupabase({ classificados_anunciantes: [] }).db
    h.auth = { user: { id: 'u' }, tenant, anunciante: { id: 'an1' } }
    h.corpo = {}
    await expect((await assumir())({})).rejects.toMatchObject({ statusCode: 400 })
  })
})

describe('GET /api/classificados/conta', () => {
  test('devolve o anunciante e se o e-mail foi confirmado', async () => {
    const get = (await import('~~/server/api/classificados/conta.get')).default as (e: unknown) => Promise<any>
    const anunciante = { id: 'an1', nome: 'Maria', email: 'm@x.com', whatsapp: '5567999999999', termosAceitosEm: null, criadoPor: null, consentimentoVerbalEm: null }
    h.auth = { user: { id: 'u', email_confirmed_at: '2026-12-17T00:00:00Z' }, tenant, anunciante }
    expect(await get({})).toEqual({ anunciante, emailConfirmado: true })
    h.auth = { user: { id: 'u', email_confirmed_at: null }, tenant, anunciante }
    expect((await get({})).emailConfirmado).toBe(false)
  })
})

describe('DELETE /api/classificados/conta', () => {
  const apagar = async () => (await import('~~/server/api/classificados/conta.delete')).default as (e: unknown) => Promise<any>
  const P1 = 'p1'
  const P2 = 'p2'

  function cenario(extra: Record<string, any[]> = {}) {
    const m = memoriaSupabase({
      classificados_anunciantes: [
        { id: 'an1', tenant_id: T, user_id: 'u1' },
        { id: 'an2', tenant_id: T, user_id: 'u2' },
      ],
      classificados_anuncios: [
        { property_id: P1, tenant_id: T, anunciante_id: 'an1', fotos_pendentes: [`${SLUG}/${P1}/pend-1.jpg`] },
        { property_id: P2, tenant_id: T, anunciante_id: 'an1', fotos_pendentes: [] },
        { property_id: 'p-outro', tenant_id: T, anunciante_id: 'an2', fotos_pendentes: [] },
      ],
      properties: [{ id: P1, tenant_id: T }, { id: P2, tenant_id: T }, { id: 'p-outro', tenant_id: T }],
      property_images: [
        { id: 'i1', property_id: P1, url: `https://s.exemplo/storage/v1/object/public/property-images/${SLUG}/a.jpg`, url_sm: `https://s.exemplo/storage/v1/object/public/property-images/${SLUG}/a@sm.jpg` },
        { id: 'i2', property_id: 'p-outro', url: `https://s.exemplo/storage/v1/object/public/property-images/${SLUG}/b.jpg`, url_sm: null },
      ],
      tenant_members: [], gestao_members: [], portal_users: [],
      ...extra,
    })
    return m
  }
  const deleteUser = vi.fn(async () => ({ error: null }))
  const usar = async (m: ReturnType<typeof cenario>) => {
    deleteUser.mockClear()
    // Arquivos que existem no storage.
    for (const [bucket, caminho] of [
      ['property-images', `${SLUG}/a.jpg`], ['property-images', `${SLUG}/a@sm.jpg`], ['property-images', `${SLUG}/b.jpg`],
      ['classificados-pendentes', `${SLUG}/${P1}/pend-1.jpg`],
      // Solta: enviada ao bucket mas ainda não citada em fotos_pendentes.
      ['classificados-pendentes', `${SLUG}/${P2}/solta.jpg`],
    ] as const) await m.db.storage.from(bucket).upload(caminho, Buffer.from([1]))
    m.db.auth = { admin: { deleteUser } }
    h.db = m.db
    h.auth = { user: { id: 'u1' }, tenant, anunciante: { id: 'an1' } }
    return (await apagar())({})
  }

  test('apaga imóveis, fotos públicas e pendentes (inclusive as soltas) só do anunciante, e o usuário do Auth', async () => {
    const m = cenario()
    const r = await usar(m)
    expect(r).toEqual({ ok: true })
    expect(m.tabelas.properties!.map((p) => p.id)).toEqual(['p-outro'])
    expect(m.noBucket('property-images')).toEqual([`${SLUG}/b.jpg`])
    expect(m.noBucket('classificados-pendentes')).toEqual([])
    expect(m.tabelas.classificados_anunciantes!.map((a) => a.id)).toEqual(['an2'])
    expect(deleteUser).toHaveBeenCalledWith('u1')
    // Toda query de delete do imóvel levou o tenant.
    expect(m.consultas.filter((c) => c.table === 'properties' && c.op === 'delete').every((c) => c.eq.tenant_id === T)).toBe(true)
  })

  test.each([['tenant_members'], ['gestao_members'], ['portal_users']])('também é %s: apaga o papel de anunciante e MANTÉM o usuário do Auth', async (tabela) => {
    const m = cenario({ [tabela]: [{ user_id: 'u1', tenant_id: OUTRO_T }] })
    const r = await usar(m)
    expect(r).toEqual({ ok: true })
    expect(deleteUser).not.toHaveBeenCalled()
    expect(m.tabelas.classificados_anunciantes!.map((a) => a.id)).toEqual(['an2'])
    expect(m.tabelas.properties!.map((p) => p.id)).toEqual(['p-outro'])
  })

  test('também é anunciante em OUTRO tenant: MANTÉM o usuário do Auth', async () => {
    const m = cenario({ classificados_anunciantes: [
      { id: 'an1', tenant_id: T, user_id: 'u1' },
      { id: 'an2', tenant_id: T, user_id: 'u2' },
      { id: 'an-fora', tenant_id: OUTRO_T, user_id: 'u1' },
    ] })
    const r = await usar(m)
    expect(r).toEqual({ ok: true })
    expect(deleteUser).not.toHaveBeenCalled()
    expect(m.tabelas.classificados_anunciantes!.map((a) => a.id).sort()).toEqual(['an-fora', 'an2'])
    expect(m.tabelas.properties!.map((p) => p.id)).toEqual(['p-outro'])
  })

  test('falha ao apagar arquivo não aborta a exclusão das linhas', async () => {
    const m = cenario()
    const original = m.db.storage.from
    m.db.storage.from = (b: string) => ({ ...original(b), remove: async () => ({ data: null, error: { message: 'storage fora' } }) })
    const r = await usar(m)
    expect(r).toEqual({ ok: true })
    expect(m.tabelas.properties!.map((p) => p.id)).toEqual(['p-outro'])
    expect(deleteUser).toHaveBeenCalledWith('u1')
  })
})
