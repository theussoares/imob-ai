import { describe, expect, test, vi } from 'vitest'
import { abrirLocacao } from '~~/layers/gestao/domain/acoes-locacao'
import { matrizPadrao } from '~~/layers/gestao/domain/permissions'
import type { Locacao, Perfil } from '~~/layers/gestao/domain/types'
import type { PortalUser } from '~~/shared/models/portal'
import { toLocacaoRow } from '~~/server/mappers/gestao-locacao'
import { papelDaPessoa } from '~~/server/mappers/gestao-portal-vinculo'
import { listarAcessos, liberarAcesso, revogarAcesso, type DepsPortal } from '~~/server/utils/gestao-portal-acesso'
import { fakeSupabase, hadEq, type RecordedCall } from '../helpers/fake-supabase'

/**
 * Sem rede: `convidarClientePortal` e o envio do aviso entram por `DepsPortal`. O que se
 * afirma aqui é a regra de quem pode ganhar acesso, a que token/convite isso leva e que
 * nada do portal escapa do tenant da sessão.
 */

const T = 'tenant-1'
const IMOVEL = '22222222-2222-4222-8222-222222222222'
const BROKER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const PU = 'pppppppp-pppp-4ppp-8ppp-pppppppppppp'
const VINC = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const MSG_SEM_EMAIL = 'Cadastre o e-mail para liberar o acesso.'

function locacao(extra: Partial<Locacao> = {}): Locacao {
  const r = abrirLocacao({ processos: [], documentos: [], locacoes: [] }, { locador: 'Ana', locatario: 'Bruno', imovelId: IMOVEL, imovel: 'Casa 1', corretorId: BROKER }, { nome: 'C' }, '17/11/2026 10:00')
  if (!r.ok) throw new Error(r.erro)
  // Id fixo: `abrirLocacao` numera pelo ano corrente, e a suíte inteira caiu na virada para 2027.
  return { ...r.estado.locacoes[0]!, id: 'L-2026-0001', ...extra }
}

const comEmail = (l: Locacao): Locacao => ({
  ...l,
  locatario: { nome: 'Bruno Lima', cpf: '111.111.111-11', telefone: '11999990000', email: 'Bruno@Ex.com' },
  locador: { nome: 'Ana Souza', cpf: '222.222.222-22', email: 'ana@ex.com' },
})

const linhaLoc = (l: Locacao) => ({ ...toLocacaoRow(l, T), versao: 1, updated_at: '2026-11-17T10:00:00Z' })

const linhaVinc = (o: Partial<Record<string, string>> = {}) => ({
  id: VINC, tenant_id: T, locacao_id: 'L-2026-0001', papel: 'inquilino', pessoa_ref: 'locatario', portal_user_id: PU, criado_por: 'u1', created_at: '2026-11-25T10:00:00Z', ...o,
})

const linhaPU = (o: Record<string, unknown> = {}) => ({
  id: PU, tenant_id: T, user_id: 'auth-1', name: 'Bruno Lima', email: 'bruno@ex.com', doc: '111.111.111-11', phone: '11999990000', active: true, access_confirmed_at: null, first_login_at: null, created_at: '2026-11-01T10:00:00Z', ...o,
})

function ctx(results: Parameters<typeof fakeSupabase>[0], perfil: Perfil = 'dono') {
  const { client, calls } = fakeSupabase(results)
  const c = {
    membro: { id: 'm1', userId: 'u1', tenantId: T, nome: 'Fulano', perfil, brokerId: null },
    tenant: { id: T, slug: 't', name: 'Imob', email: 'contato@imob.com' },
    sessao: { perfil, nome: 'Fulano', corretorId: null },
    matriz: matrizPadrao(),
    db: client,
  } as never
  return { c, calls }
}

/** Entitlement `portal` injetado: o teste não consulta `tenant_features`. */
const LIGADO = { portalAtivo: async () => true }
const DESLIGADO = { portalAtivo: async () => false }

function deps(over: Partial<DepsPortal> = {}) {
  const convidar = vi.fn(async () => ({ cliente: { id: PU, name: 'Bruno Lima', email: 'bruno@ex.com' } as PortalUser, emailEnviado: true, motivoFalha: null as 'nao_configurado' | 'provedor' | null }))
  const avisarAcesso = vi.fn(async () => true)
  return { d: { convidar, avisarAcesso, portalAtivo: LIGADO.portalAtivo, ...over } as DepsPortal, convidar, avisarAcesso }
}

const status = async (p: Promise<unknown>) => ((await p.then(() => null, (e) => e)) as { statusCode?: number; statusMessage?: string } | null)
const em = (calls: RecordedCall[], table: string, method: string) => calls.filter((x) => x.table === table && x.method === method)

describe('listar: bloqueio e recorte', () => {
  test('pessoa sem e-mail aparece bloqueada com a frase do brief', async () => {
    const { c } = ctx({ gestao_locacoes: { data: linhaLoc(locacao()), error: null }, gestao_portal_vinculos: { data: [], error: null } })
    const acessos = await listarAcessos(c, 'L-2026-0001', LIGADO)
    expect(acessos.map((a) => [a.pessoaRef, a.papel, a.motivoBloqueio])).toEqual([
      ['locatario', 'inquilino', MSG_SEM_EMAIL],
      ['locador', 'proprietario', MSG_SEM_EMAIL],
    ])
  })

  test('trocar o e-mail da locação depois de liberar não muda o acesso mostrado', async () => {
    const l = comEmail(locacao())
    l.locatario = { ...l.locatario, email: 'novo@ex.com' }
    const { c } = ctx({
      gestao_locacoes: { data: linhaLoc(l), error: null },
      gestao_portal_vinculos: { data: [linhaVinc()], error: null },
      portal_users: { data: [linhaPU()], error: null },
    })
    const loc = (await listarAcessos(c, 'L-2026-0001', LIGADO)).find((a) => a.pessoaRef === 'locatario')!
    expect(loc).toMatchObject({ vinculoId: VINC, email: 'bruno@ex.com', motivoBloqueio: null })
  })

  test('fiadores entram como fiador:n, na ordem da garantia', async () => {
    const l = comEmail(locacao({ garantia: { tipo: 'Fiador', detalhe: '', fiadores: [{ nome: 'F0', cpf: '1', email: 'f0@ex.com' }, { nome: 'F1', cpf: '2' }] } }))
    const { c } = ctx({ gestao_locacoes: { data: linhaLoc(l), error: null }, gestao_portal_vinculos: { data: [], error: null } })
    const a = await listarAcessos(c, 'L-2026-0001', LIGADO)
    expect(a.filter((x) => x.papel === 'fiador').map((x) => [x.pessoaRef, x.motivoBloqueio])).toEqual([['fiador:0', null], ['fiador:1', MSG_SEM_EMAIL]])
  })
})

describe('listar: vínculos órfãos', () => {
  const vincFiador = linhaVinc({ papel: 'fiador', pessoa_ref: 'fiador:0' })
  const ORFAO = 'Esta pessoa não está mais na locação.'
  const listar = (l: Locacao) => {
    const { c } = ctx({ gestao_locacoes: { data: linhaLoc(l), error: null }, gestao_portal_vinculos: { data: [vincFiador], error: null }, portal_users: { data: [linhaPU()], error: null } })
    return listarAcessos(c, 'L-2026-0001', LIGADO)
  }

  test('fiador removido depois de liberado aparece como órfão revogável', async () => {
    const a = await listar(comEmail(locacao()))
    expect(a.find((x) => x.vinculoId === VINC)).toMatchObject({ pessoaRef: 'fiador:0', papel: 'fiador', nome: 'Bruno Lima', email: 'bruno@ex.com', motivoBloqueio: ORFAO })
  })

  test('garantia trocada para Caução: o fiador liberado aparece como órfão revogável', async () => {
    const a = await listar(comEmail(locacao({ garantia: { tipo: 'Caução', detalhe: '' } })))
    expect(a.find((x) => x.vinculoId === VINC)?.motivoBloqueio).toBe(ORFAO)
  })

  test('reordenação: o vínculo antigo não aparece na linha da pessoa nova, que fica livre', async () => {
    const a = await listar(comEmail(locacao({ garantia: { tipo: 'Fiador', detalhe: '', fiadores: [{ nome: 'Novo', cpf: '9', email: 'novo@ex.com' }] } })))
    const nova = a.find((x) => x.pessoaRef === 'fiador:0' && x.vinculoId === null)
    expect(nova).toMatchObject({ nome: 'Novo', motivoBloqueio: null })
    expect(a.find((x) => x.vinculoId === VINC)?.motivoBloqueio).toBe(ORFAO)
  })

  test('fiador que continua na posição (mesmo e-mail) não é órfão', async () => {
    const a = await listar(comEmail(locacao({ garantia: { tipo: 'Fiador', detalhe: '', fiadores: [{ nome: 'Bruno', cpf: '1', email: 'BRUNO@ex.com' }] } })))
    expect(a.filter((x) => x.vinculoId === VINC)).toHaveLength(1)
    expect(a.find((x) => x.vinculoId === VINC)?.motivoBloqueio).toBeNull()
  })
})

describe('liberar', () => {
  test('sem e-mail: 422 com a mesma frase, sem convite nem vínculo', async () => {
    const { c, calls } = ctx({ gestao_locacoes: { data: linhaLoc(locacao()), error: null }, gestao_portal_vinculos: { data: [], error: null } })
    const { d, convidar } = deps()
    const e = await status(liberarAcesso(c, 'L-2026-0001', 'locatario', d))
    expect(e).toMatchObject({ statusCode: 422, statusMessage: MSG_SEM_EMAIL })
    expect(convidar).not.toHaveBeenCalled()
    expect(em(calls, 'gestao_portal_vinculos', 'insert')).toHaveLength(0)
  })

  test('e-mail sem portal_user: convida com os dados da pessoa e grava o vínculo com papel derivado', async () => {
    const { c, calls } = ctx({
      gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null },
      gestao_portal_vinculos: [{ data: [], error: null }, { data: linhaVinc(), error: null }, { data: [linhaVinc()], error: null }],
      portal_users: [{ data: null, error: null }, { data: [linhaPU()], error: null }],
    })
    const { d, convidar, avisarAcesso } = deps()
    const r = await liberarAcesso(c, 'L-2026-0001', 'locatario', d)
    expect(convidar).toHaveBeenCalledWith({ name: 'Bruno Lima', email: 'bruno@ex.com', doc: '111.111.111-11', phone: '11999990000' }, { locacaoId: 'L-2026-0001', papel: 'inquilino' })
    expect(avisarAcesso).not.toHaveBeenCalled()
    expect(em(calls, 'gestao_portal_vinculos', 'insert')[0]!.args[0]).toEqual({
      tenant_id: T, locacao_id: 'L-2026-0001', papel: 'inquilino', pessoa_ref: 'locatario', portal_user_id: PU, criado_por: 'u1',
    })
    expect(r.acessos.find((a) => a.pessoaRef === 'locatario')!.vinculoId).toBe(VINC)
  })

  test('e-mail que já é portal_user com conta: não convida, só avisa, e grava o vínculo', async () => {
    const { c, calls } = ctx({
      gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null },
      gestao_portal_vinculos: [{ data: [], error: null }, { data: linhaVinc({ papel: 'proprietario', pessoa_ref: 'locador' }), error: null }, { data: [], error: null }],
      portal_users: { data: linhaPU({ name: 'Ana Souza', email: 'ana@ex.com' }), error: null },
    })
    const { d, convidar, avisarAcesso } = deps()
    await liberarAcesso(c, 'L-2026-0001', 'locador', d)
    expect(convidar).not.toHaveBeenCalled()
    expect(avisarAcesso).toHaveBeenCalledWith({ nome: 'Ana Souza', email: 'ana@ex.com', locacaoId: 'L-2026-0001', papel: 'proprietario' })
    expect(em(calls, 'gestao_portal_vinculos', 'insert')[0]!.args[0]).toMatchObject({ papel: 'proprietario', pessoa_ref: 'locador', portal_user_id: PU })
  })

  test('o fiador da segunda posição é avisado com papel fiador', async () => {
    const l = locacao({ garantia: { tipo: 'Fiador', detalhe: '', fiadores: [{ nome: 'Um', cpf: '1', email: 'um@ex.com' }, { nome: 'Carla Dois', cpf: '2', email: 'carla@ex.com' }] } })
    const { c } = ctx({
      gestao_locacoes: { data: linhaLoc(l), error: null },
      gestao_portal_vinculos: [{ data: [], error: null }, { data: linhaVinc({ papel: 'fiador', pessoa_ref: 'fiador:1' }), error: null }, { data: [], error: null }],
      portal_users: { data: linhaPU({ name: 'Carla Dois', email: 'carla@ex.com' }), error: null },
    })
    const { d, avisarAcesso } = deps()
    await liberarAcesso(c, 'L-2026-0001', 'fiador:1', d)
    expect(avisarAcesso).toHaveBeenCalledWith({ nome: 'Carla Dois', email: 'carla@ex.com', locacaoId: 'L-2026-0001', papel: 'fiador' })
  })

  test('o convite leva a locação e o papel', async () => {
    const { c } = ctx({
      gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null },
      gestao_portal_vinculos: [{ data: [], error: null }, { data: linhaVinc({ papel: 'proprietario', pessoa_ref: 'locador' }), error: null }, { data: [], error: null }],
      portal_users: [{ data: null, error: null }, { data: [linhaPU()], error: null }],
    })
    const { d, convidar } = deps()
    await liberarAcesso(c, 'L-2026-0001', 'locador', d)
    expect(convidar).toHaveBeenCalledWith(expect.anything(), { locacaoId: 'L-2026-0001', papel: 'proprietario' })
  })

  test('mesma pessoa em outra locação, como fiador: reaproveita o portal_user, novo vínculo', async () => {
    const l = locacao({ id: 'L-2026-0002', garantia: { tipo: 'Fiador', detalhe: '', fiadores: [{ nome: 'Bruno Lima', cpf: '1', email: 'bruno@ex.com' }] } })
    const { c, calls } = ctx({
      gestao_locacoes: { data: linhaLoc(l), error: null },
      gestao_portal_vinculos: [{ data: [], error: null }, { data: linhaVinc({ locacao_id: 'L-2026-0002', papel: 'fiador', pessoa_ref: 'fiador:0' }), error: null }, { data: [], error: null }],
      portal_users: { data: linhaPU(), error: null },
    })
    const { d, convidar } = deps()
    await liberarAcesso(c, 'L-2026-0002', 'fiador:0', d)
    expect(convidar).not.toHaveBeenCalled()
    expect(em(calls, 'portal_users', 'insert')).toHaveLength(0)
    expect(em(calls, 'gestao_portal_vinculos', 'insert')[0]!.args[0]).toMatchObject({ locacao_id: 'L-2026-0002', papel: 'fiador', pessoa_ref: 'fiador:0', portal_user_id: PU })
  })

  test('convite recusado com 409 (e-mail de membro do painel): a frase sobe e nada é gravado', async () => {
    const { c, calls } = ctx({
      gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null },
      gestao_portal_vinculos: { data: [], error: null },
      portal_users: { data: null, error: null },
    })
    const frase = 'Este e-mail não pode receber acesso de cliente. Peça ao cliente um endereço pessoal.'
    const { d } = deps({ convidar: async () => { throw Object.assign(new Error(frase), { statusCode: 409, statusMessage: frase }) } })
    const e = await status(liberarAcesso(c, 'L-2026-0001', 'locatario', d))
    expect(e).toMatchObject({ statusCode: 409, statusMessage: frase })
    expect(em(calls, 'gestao_portal_vinculos', 'insert')).toHaveLength(0)
  })

  test('pessoa que já tem vínculo: 409 antes de convidar ou avisar', async () => {
    const { c } = ctx({
      gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null },
      gestao_portal_vinculos: { data: [linhaVinc()], error: null },
      portal_users: { data: [linhaPU()], error: null },
    })
    const { d, convidar, avisarAcesso } = deps()
    expect((await status(liberarAcesso(c, 'L-2026-0001', 'locatario', d)))?.statusCode).toBe(409)
    expect(convidar).not.toHaveBeenCalled()
    expect(avisarAcesso).not.toHaveBeenCalled()
  })

  test('corrida: unique violado no insert vira 409, não 500', async () => {
    const { c } = ctx({
      gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null },
      gestao_portal_vinculos: [{ data: [], error: null }, { data: null, error: { code: '23505', message: 'dup' } }],
      portal_users: { data: linhaPU(), error: null },
    })
    const { d } = deps()
    expect((await status(liberarAcesso(c, 'L-2026-0001', 'locatario', d)))?.statusCode).toBe(409)
  })

  test('fiador que não existe na garantia: 404', async () => {
    const { c } = ctx({ gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null }, gestao_portal_vinculos: { data: [], error: null } })
    const { d, convidar } = deps()
    expect((await status(liberarAcesso(c, 'L-2026-0001', 'fiador:2', d)))?.statusCode).toBe(404)
    expect(convidar).not.toHaveBeenCalled()
  })

  test('falha no envio do aviso não desfaz o vínculo', async () => {
    const { c, calls } = ctx({
      gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null },
      gestao_portal_vinculos: [{ data: [], error: null }, { data: linhaVinc(), error: null }, { data: [linhaVinc()], error: null }],
      portal_users: [{ data: linhaPU(), error: null }, { data: [linhaPU()], error: null }],
    })
    const { d } = deps({ avisarAcesso: async () => { throw new Error('smtp') } })
    const r = await liberarAcesso(c, 'L-2026-0001', 'locatario', d)
    expect(em(calls, 'gestao_portal_vinculos', 'insert')).toHaveLength(1)
    expect(r).toMatchObject({ emailEnviado: false, motivoFalha: 'O acesso foi liberado, mas o e-mail não foi enviado.' })
  })

  const cenarioAviso = () => ctx({
    gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null },
    gestao_portal_vinculos: [{ data: [], error: null }, { data: linhaVinc(), error: null }, { data: [linhaVinc()], error: null }],
    portal_users: [{ data: linhaPU(), error: null }, { data: [linhaPU()], error: null }],
  })

  test('aviso que devolve enviado=false sem lançar também vira emailEnviado=false com motivo', async () => {
    const { c } = cenarioAviso()
    const r = await liberarAcesso(c, 'L-2026-0001', 'locatario', deps({ avisarAcesso: async () => false }).d)
    expect(r).toMatchObject({ emailEnviado: false, motivoFalha: 'O acesso foi liberado, mas o e-mail não foi enviado.' })
  })

  test('aviso enviado: emailEnviado=true e sem motivo', async () => {
    const { c } = cenarioAviso()
    const r = await liberarAcesso(c, 'L-2026-0001', 'locatario', deps().d)
    expect(r).toMatchObject({ emailEnviado: true, motivoFalha: null })
  })

  test('convite com emailEnviado=false propaga o resultado, e o vínculo continua gravado', async () => {
    const { c, calls } = ctx({
      gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null },
      gestao_portal_vinculos: [{ data: [], error: null }, { data: linhaVinc(), error: null }, { data: [linhaVinc()], error: null }],
      portal_users: [{ data: null, error: null }, { data: [linhaPU()], error: null }],
    })
    const { d } = deps({ convidar: async () => ({ cliente: { id: PU, name: 'Bruno Lima', email: 'bruno@ex.com' } as PortalUser, emailEnviado: false, motivoFalha: 'nao_configurado' }) })
    const r = await liberarAcesso(c, 'L-2026-0001', 'locatario', d)
    expect(r.emailEnviado).toBe(false)
    expect(r.motivoFalha).toMatch(/e-mail/)
    expect(em(calls, 'gestao_portal_vinculos', 'insert')).toHaveLength(1)
  })

  test('fiador:0 com vínculo órfão (outra pessoa ocupa a posição): 409 mandando revogar o antigo, sem convite', async () => {
    const l = comEmail(locacao({ garantia: { tipo: 'Fiador', detalhe: '', fiadores: [{ nome: 'Novo', cpf: '9', email: 'novo@ex.com' }] } }))
    const { c } = ctx({
      gestao_locacoes: { data: linhaLoc(l), error: null },
      gestao_portal_vinculos: { data: [linhaVinc({ papel: 'fiador', pessoa_ref: 'fiador:0' })], error: null },
      portal_users: { data: [linhaPU()], error: null },
    })
    const { d, convidar } = deps()
    const e = await status(liberarAcesso(c, 'L-2026-0001', 'fiador:0', d))
    expect(e?.statusCode).toBe(409)
    expect(e?.statusMessage).toMatch(/Revogue o acesso antigo/)
    expect(convidar).not.toHaveBeenCalled()
  })
})

describe('revogar', () => {
  test('apaga só o vínculo, escopado por tenant e locação; o portal_user continua', async () => {
    const { c, calls } = ctx({
      gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null },
      gestao_portal_vinculos: [{ data: [{ id: VINC }], error: null }, { data: [], error: null }],
    })
    await revogarAcesso(c, 'L-2026-0001', VINC, LIGADO)
    const del = calls.filter((x) => x.method === 'delete')
    expect(del.map((x) => x.table)).toEqual(['gestao_portal_vinculos'])
    const eqs = calls.filter((x) => x.table === 'gestao_portal_vinculos' && x.method === 'eq').map((x) => x.args)
    expect(eqs).toEqual(expect.arrayContaining([['tenant_id', T], ['locacao_id', 'L-2026-0001'], ['id', VINC]]))
  })

  test('vínculo de outra locação ou inexistente: 404', async () => {
    const { c } = ctx({ gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null }, gestao_portal_vinculos: { data: [], error: null } })
    expect((await status(revogarAcesso(c, 'L-2026-0001', VINC, LIGADO)))?.statusCode).toBe(404)
  })

  test('id de vínculo que não é uuid: 404 sem tocar no banco', async () => {
    const { c, calls } = ctx({})
    expect((await status(revogarAcesso(c, 'L-2026-0001', "x'; drop", LIGADO)))?.statusCode).toBe(404)
    expect(calls).toHaveLength(0)
  })
})

describe('permissão e escopo', () => {
  test('perfil sem `convidar` recebe 403 em tudo, sem tocar no banco', async () => {
    const { c, calls } = ctx({}, 'corretor')
    const { d } = deps()
    expect((await status(listarAcessos(c, 'L-2026-0001', LIGADO)))?.statusCode).toBe(403)
    expect((await status(liberarAcesso(c, 'L-2026-0001', 'locatario', d)))?.statusCode).toBe(403)
    expect((await status(revogarAcesso(c, 'L-2026-0001', VINC, LIGADO)))?.statusCode).toBe(403)
    expect(calls).toHaveLength(0)
  })

  test('locação que não existe no tenant: 404', async () => {
    const { c } = ctx({ gestao_locacoes: { data: null, error: null } })
    expect((await status(listarAcessos(c, 'L-2026-0009', LIGADO)))?.statusCode).toBe(404)
  })

  test('toda leitura/escrita em gestao_portal_vinculos e portal_users leva tenant_id no where', async () => {
    const { c, calls } = ctx({
      gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null },
      gestao_portal_vinculos: [{ data: [], error: null }, { data: linhaVinc(), error: null }, { data: [linhaVinc()], error: null }],
      portal_users: [{ data: linhaPU(), error: null }, { data: [linhaPU()], error: null }],
    })
    await liberarAcesso(c, 'L-2026-0001', 'locatario', deps().d)
    expect(hadEq(calls, 'gestao_portal_vinculos', 'tenant_id')).toBe(true)
    expect(hadEq(calls, 'portal_users', 'tenant_id')).toBe(true)
    const porTabela = (t: string) => calls.filter((x) => x.table === t && x.method === 'select').length
    const comTenant = (t: string) => calls.filter((x) => x.table === t && x.method === 'eq' && x.args[0] === 'tenant_id').length
    expect(comTenant('gestao_portal_vinculos')).toBeGreaterThanOrEqual(porTabela('gestao_portal_vinculos') - 1) // o select do insert não tem where
    expect(comTenant('portal_users')).toBeGreaterThanOrEqual(porTabela('portal_users'))
  })
})

test('papelDaPessoa', () => {
  expect([papelDaPessoa('locatario'), papelDaPessoa('locador'), papelDaPessoa('fiador:1')]).toEqual(['inquilino', 'proprietario', 'fiador'])
})

describe('Área do Cliente sem entitlement `portal`', () => {
  const MSG = 'A Área do Cliente não está ativa para esta imobiliária.'
  const resultados = () => ({ gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null }, gestao_portal_vinculos: { data: [linhaVinc()], error: null } })

  test('GET devolve lista vazia, sem ler locação nem vínculo', async () => {
    const { c, calls } = ctx(resultados())
    expect(await listarAcessos(c, 'L-2026-0001', DESLIGADO)).toEqual([])
    expect(calls).toHaveLength(0)
  })

  test('POST é recusado com 403 antes de convidar, gravar vínculo ou mandar e-mail', async () => {
    const { c, calls } = ctx(resultados())
    const { d, convidar, avisarAcesso } = deps(DESLIGADO)
    const e = await status(liberarAcesso(c, 'L-2026-0001', 'locatario', d))
    expect(e).toMatchObject({ statusCode: 403, statusMessage: MSG })
    expect(convidar).not.toHaveBeenCalled()
    expect(avisarAcesso).not.toHaveBeenCalled()
    expect(em(calls, 'gestao_portal_vinculos', 'insert')).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  test('DELETE é recusado com 403, sem delete', async () => {
    const { c, calls } = ctx(resultados())
    expect(await status(revogarAcesso(c, 'L-2026-0001', VINC, DESLIGADO))).toMatchObject({ statusCode: 403, statusMessage: MSG })
    expect(em(calls, 'gestao_portal_vinculos', 'delete')).toHaveLength(0)
    expect(calls).toHaveLength(0)
  })

  test('sem a permissão convidar continua sendo 403 de permissão, antes do entitlement', async () => {
    const { c } = ctx(resultados(), 'corretor')
    const e = await status(liberarAcesso(c, 'L-2026-0001', 'locatario', deps(DESLIGADO).d))
    expect(e?.statusCode).toBe(403)
    expect(e?.statusMessage).not.toBe(MSG)
  })

  test('o interruptor do LINK no site (tenant.portalEnabled) desligado NÃO bloqueia: vale o entitlement', async () => {
    const { c } = ctx({
      gestao_locacoes: { data: linhaLoc(comEmail(locacao())), error: null },
      gestao_portal_vinculos: [{ data: [], error: null }, { data: linhaVinc(), error: null }, { data: [linhaVinc()], error: null }],
      portal_users: [{ data: null, error: null }, { data: [linhaPU()], error: null }],
    })
    ;(c as { tenant: { portalEnabled: boolean } }).tenant.portalEnabled = false
    const { d, convidar } = deps()
    const r = await liberarAcesso(c, 'L-2026-0001', 'locatario', d)
    expect(r.acessos.length).toBeGreaterThan(0)
    expect(convidar).toHaveBeenCalledTimes(1)
  })
})
