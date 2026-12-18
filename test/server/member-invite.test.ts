import { describe, expect, test } from 'vitest'
import { inviteMember, listMembers, removeMember } from '~~/server/repositories/member.repository'
import { fakeSupabaseWithAuth, hadEq, touched } from '../helpers/fake-supabase'

const TENANT = 't1'
const REDIRECT = 'https://painel.exemplo.com.br/admin/definir-senha'

describe('inviteMember', () => {
  test('cria o vínculo e devolve o link quando o e-mail não tem conta', async () => {
    const { client } = fakeSupabaseWithAuth({
      results: {
        tenant_members: [
          { data: null, error: null },
          { data: null, error: null },
        ],
      },
      users: [],
      link: 'https://exemplo/convite-abc',
    })

    const r = await inviteMember(client, TENANT, 'nova@imob.com', REDIRECT)

    expect(r.inviteLink).toBe('https://exemplo/convite-abc')
    expect(r.alreadyRegistered).toBe(false)
  })

  test('NÃO devolve link quando o e-mail já tem conta', async () => {
    // Invariante de segurança: se esse e-mail é de alguém de OUTRA imobiliária,
    // devolver um link de acesso deixaria quem convidou entrar como aquela
    // pessoa e ver os dados do outro cliente.
    const { client } = fakeSupabaseWithAuth({
      results: {
        tenant_members: [
          { data: null, error: null },
          { data: null, error: null },
        ],
      },
      users: [{ id: 'u-outro-tenant', email: 'ja@existe.com' }],
    })

    const r = await inviteMember(client, TENANT, 'ja@existe.com', REDIRECT)

    expect(r.inviteLink).toBeNull()
    expect(r.alreadyRegistered).toBe(true)
  })

  test('vincula o usuário existente ao tenant mesmo sem gerar link', async () => {
    const { client, calls } = fakeSupabaseWithAuth({
      results: {
        tenant_members: [
          { data: null, error: null },
          { data: null, error: null },
        ],
      },
      users: [{ id: 'u-existente', email: 'ja@existe.com' }],
    })

    await inviteMember(client, TENANT, 'ja@existe.com', REDIRECT)

    const insert = calls.find((c) => c.table === 'tenant_members' && c.method === 'insert')
    expect(insert?.args[0]).toMatchObject({ tenant_id: TENANT, user_id: 'u-existente' })
  })

  test('não duplica quando a pessoa já é membro', async () => {
    const { client, calls } = fakeSupabaseWithAuth({
      // Primeira consulta: já existe vínculo deste usuário neste tenant.
      results: { tenant_members: [{ data: { id: 'm1' }, error: null }] },
      users: [{ id: 'u-existente', email: 'ja@existe.com' }],
    })

    const r = await inviteMember(client, TENANT, 'ja@existe.com', REDIRECT)

    expect(r.alreadyMember).toBe(true)
    expect(calls.some((c) => c.table === 'tenant_members' && c.method === 'insert')).toBe(false)
  })

  describe('e-mail existente e NÃO confirmado (o GoTrue devolve sucesso com o usuário dele)', () => {
    // Auditoria de 17/12 (A1): o anunciante dos classificados que ainda não clicou na confirmação, ou a conta que a
    // equipe criou em nome do proprietário, não está confirmado. Para esse e-mail o `generateLink` de convite NÃO
    // recusa: devolve o usuário existente. O /admin tratava isso como conta nova e entregava o link a quem convidou,
    // que abria a sessão como a vítima, definia a senha e entrava no /anunciar de outro tenant.
    const ANTIGO = '2026-11-01T12:00:00Z'

    test('responde 409 sem link e sem gravar vínculo', async () => {
      const { client, calls } = fakeSupabaseWithAuth({
        results: { tenant_members: [{ data: null, error: null }] },
        users: [{ id: 'u-anunciante', email: 'dono@proprietario.com', email_confirmed_at: null, created_at: ANTIGO }],
        naoConfirmadoDevolveUsuario: true,
        hashedToken: 'tok-da-vitima',
      })

      const err = await inviteMember(client, TENANT, 'dono@proprietario.com', REDIRECT).catch((e) => e)

      expect(err).toMatchObject({ statusCode: 409 })
      expect(JSON.stringify(err)).not.toContain('tok-da-vitima')
      expect(calls.some((c) => c.table === 'tenant_members' && c.method === 'insert')).toBe(false)
    })

    test('sem created_at, na dúvida, o usuário é de outra pessoa', async () => {
      const { client, calls } = fakeSupabaseWithAuth({
        results: { tenant_members: [{ data: null, error: null }] },
        users: [{ id: 'u-anunciante', email: 'dono@proprietario.com', email_confirmed_at: null }],
        naoConfirmadoDevolveUsuario: true,
      })

      await expect(inviteMember(client, TENANT, 'dono@proprietario.com', REDIRECT)).rejects.toMatchObject({ statusCode: 409 })
      expect(calls.some((c) => c.table === 'tenant_members' && c.method === 'insert')).toBe(false)
    })

    test('convite repetido para quem já é membro pendente deste tenant continua "já tem acesso", sem link', async () => {
      const { client, calls } = fakeSupabaseWithAuth({
        results: { tenant_members: [{ data: { id: 'm1' }, error: null }] },
        users: [{ id: 'u-pendente', email: 'pendente@imob.com', email_confirmed_at: null, created_at: ANTIGO }],
        naoConfirmadoDevolveUsuario: true,
      })

      const r = await inviteMember(client, TENANT, 'pendente@imob.com', REDIRECT)

      expect(r).toMatchObject({ inviteLink: null, alreadyMember: true })
      expect(calls.some((c) => c.table === 'tenant_members' && c.method === 'insert')).toBe(false)
    })

    test('e-mail realmente novo segue recebendo o link, com o GoTrue no comportamento real', async () => {
      const { client } = fakeSupabaseWithAuth({
        results: { tenant_members: [{ data: null, error: null }, { data: null, error: null }] },
        users: [],
        naoConfirmadoDevolveUsuario: true,
        link: 'https://exemplo/convite-novo',
      })

      const r = await inviteMember(client, TENANT, 'nova@imob.com', REDIRECT)

      expect(r).toMatchObject({ inviteLink: 'https://exemplo/convite-novo', alreadyRegistered: false, alreadyMember: false })
    })
  })

  test('recusa e-mail inválido antes de criar qualquer coisa', async () => {
    const { client, calls, authCalls } = fakeSupabaseWithAuth({ users: [] })

    await expect(inviteMember(client, TENANT, 'não é e-mail', REDIRECT)).rejects.toMatchObject({
      statusCode: 422,
    })

    expect(touched(calls, 'tenant_members')).toBe(false)
    expect(authCalls).toHaveLength(0)
  })
})

describe('removeMember', () => {
  const DONO = { userId: 'eu', role: 'owner' }

  // BUG-SEG-04 (27/09): o admin removia o owner, que ficava trancado fora e
  // levava junto a única pessoa que conecta a conta do Asaas.
  test('admin não remove ninguém', async () => {
    const { client, calls } = fakeSupabaseWithAuth({ results: {} })
    await expect(removeMember(client, TENANT, 'm-dono', { userId: 'eu', role: 'admin' })).rejects.toMatchObject({ statusCode: 403 })
    expect(calls.some((c) => c.method === 'delete')).toBe(false)
  })

  test('o owner nunca é removido pelo painel', async () => {
    const { client, calls } = fakeSupabaseWithAuth({
      results: { tenant_members: [{ data: { id: 'm2', user_id: 'outro', role: 'owner' }, error: null }] },
    })
    await expect(removeMember(client, TENANT, 'm2', DONO)).rejects.toMatchObject({ statusCode: 409 })
    expect(calls.some((c) => c.method === 'delete')).toBe(false)
  })

  test('recusa remover a si mesmo', async () => {
    const { client } = fakeSupabaseWithAuth({
      results: { tenant_members: [{ data: { id: 'm1', user_id: 'eu' }, error: null }] },
    })

    await expect(removeMember(client, TENANT, 'm1', DONO)).rejects.toMatchObject({
      statusCode: 400,
    })
  })

  test('recusa remover o último membro', async () => {
    // Sem esta guarda um clique errado tranca a imobiliária fora do painel, e só
    // um SQL manual destrava.
    const { client } = fakeSupabaseWithAuth({
      results: {
        tenant_members: [
          { data: { id: 'm1', user_id: 'outro' }, error: null },
          { data: [{ id: 'm1' }], error: null }, // só um membro no tenant
        ],
      },
    })

    await expect(removeMember(client, TENANT, 'm1', DONO)).rejects.toMatchObject({
      statusCode: 409,
    })
  })

  test('remove quando não é você e há outros membros', async () => {
    const { client, calls } = fakeSupabaseWithAuth({
      results: {
        tenant_members: [
          { data: { id: 'm2', user_id: 'outro' }, error: null },
          { data: [{ id: 'm1' }, { id: 'm2' }], error: null },
          { data: null, error: null },
        ],
      },
    })

    await removeMember(client, TENANT, 'm2', DONO)

    expect(calls.some((c) => c.table === 'tenant_members' && c.method === 'delete')).toBe(true)
  })

  test('recusa remover membro de outro tenant', async () => {
    // O id do vínculo vem da URL. Sem filtrar por tenant, quem descobrisse um id
    // alheio removeria o acesso de outro cliente.
    const { client } = fakeSupabaseWithAuth({
      results: { tenant_members: [{ data: null, error: null }] },
    })

    await expect(removeMember(client, TENANT, 'm-de-outro', DONO)).rejects.toMatchObject({
      statusCode: 404,
    })
  })
})

describe('listMembers', () => {
  test('mostra o e-mail de cada membro', async () => {
    // `tenant_members` guarda só o user_id; sem o e-mail a tela listaria UUIDs.
    const { client } = fakeSupabaseWithAuth({
      results: {
        tenant_members: [
          { data: [{ id: 'm1', user_id: 'u1', role: 'admin', created_at: '2026-08-18T00:00:00Z' }], error: null },
        ],
      },
      users: [{ id: 'u1', email: 'ana@imob.com', email_confirmed_at: '2026-08-18T00:00:00Z' }],
    })

    const list = await listMembers(client, TENANT)

    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ email: 'ana@imob.com', pending: false })
  })

  test('marca como pendente quem ainda não confirmou o convite', async () => {
    const { client } = fakeSupabaseWithAuth({
      results: {
        tenant_members: [
          { data: [{ id: 'm2', user_id: 'u2', role: 'admin', created_at: '2026-08-18T00:00:00Z' }], error: null },
        ],
      },
      users: [{ id: 'u2', email: 'novo@imob.com', email_confirmed_at: null }],
    })

    const list = await listMembers(client, TENANT)

    expect(list[0]).toMatchObject({ email: 'novo@imob.com', pending: true })
  })

  test('filtra por tenant — a listagem usa service role e ignoraria a RLS', async () => {
    const { client, calls } = fakeSupabaseWithAuth({
      results: { tenant_members: [{ data: [], error: null }] },
      users: [],
    })

    await listMembers(client, TENANT)

    expect(hadEq(calls, 'tenant_members', 'tenant_id')).toBe(true)
  })
})
