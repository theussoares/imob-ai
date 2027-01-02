import { beforeEach, describe, expect, test, vi } from 'vitest'
import { abrirLocacao } from '~~/layers/gestao/domain/acoes-locacao'
import type { Locacao } from '~~/layers/gestao/domain/types'
import { toLocacaoRow } from '~~/server/mappers/gestao-locacao'
import { MSG_LOCACAO_NAO_ENCONTRADA, detalhe, minhasLocacoes, type CtxPortal } from '~~/server/utils/portal-gestao'
import { fakeSupabase, hadEq, touched, type RecordedCall } from '../helpers/fake-supabase'

/**
 * A ameaça: o portal é público e o servidor lê `gestao_locacoes` por service_role, sem RLS. A única coisa
 * entre um cliente logado e a locação de outro é o vínculo. Cada teste abaixo fecha uma forma de furar isso:
 * vínculo alheio, papel trocado, id forjado, tenant sem o recurso. Em todas o 404 tem a MESMA frase.
 */

/** Fronteiras: a flag `vistorias` (tenant_features) e o log. O banco é o `fakeSupabase`. */
const fronteira = vi.hoisted(() => ({ flag: true, chamadas: 0, log: [] as unknown[][] }))
vi.mock('~~/server/utils/entitlement', async (original) => ({
  ...(await original<typeof import('~~/server/utils/entitlement')>()),
  vistoriasAtiva: async () => {
    fronteira.chamadas++
    return fronteira.flag
  },
}))
vi.mock('~~/server/utils/log', async (original) => ({
  ...(await original<typeof import('~~/server/utils/log')>()),
  logError: (...a: unknown[]) => void fronteira.log.push(a),
}))

const T = 'tenant-1'
const PU = 'pppppppp-pppp-4ppp-8ppp-pppppppppppp'
const IMOVEL = '22222222-2222-4222-8222-222222222222'
const BROKER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ID = 'L-2026-0001'

function locacao(): Locacao {
  const r = abrirLocacao({ processos: [], documentos: [], locacoes: [] }, { locador: 'Ana', locatario: 'Bruno', imovelId: IMOVEL, imovel: 'Rua das Flores, 10', corretorId: BROKER }, { nome: 'C' }, '17/11/2026 10:00')
  if (!r.ok) throw new Error(r.erro)
  // Id fixo: `abrirLocacao` numera pelo ano corrente, e a suíte inteira caiu na virada para 2027.
  return { ...r.estado.locacoes[0]!, id: 'L-2026-0001' }
}

const linhaLoc = (l: Locacao = locacao()) => ({ ...toLocacaoRow(l, T), versao: 1, updated_at: '2026-11-17T10:00:00Z' })
const linhaVinc = (o: Record<string, string> = {}) => ({
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', tenant_id: T, locacao_id: ID, papel: 'inquilino', pessoa_ref: 'locatario', portal_user_id: PU, criado_por: 'u1', created_at: '2026-11-25T10:00:00Z', ...o,
})
const linhaDoc = (o: Record<string, unknown> = {}) => ({
  id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', tenant_id: T, alvo_tipo: 'locacao', alvo_id: ID, requisito: null, nome: 'contrato.pdf', categoria: 'contrato', estado: 'confirmado', tamanho: 1234, versao: 1, enviado_por: 'Paulo', apagado_por: null, apagado_em: null, visivel_cliente: true, created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z', ...o,
})
const imovelRow = {
  title: 'Casa 3 quartos', type: 'casa', neighborhood: 'Centro', city: 'Três Lagoas',
  property_images: [{ url_sm: 'https://x/b-sm.jpg', url: 'https://x/b.jpg', is_cover: false, position: 0 }, { url_sm: 'https://x/capa-sm.jpg', url: 'https://x/capa.jpg', is_cover: true, position: 1 }],
}

function ctx(results: Parameters<typeof fakeSupabase>[0], over: Partial<CtxPortal> = {}) {
  const { client, calls } = fakeSupabase(results)
  const c: CtxPortal = { db: client, tenant: { id: T, slug: 't', name: 'Imob' } as never, portalUserId: PU, nome: 'Bruno Lima', temGestao: true, ...over }
  return { c, calls }
}

const erro = async (p: Promise<unknown>) => ((await p.then(() => null, (e) => e)) as { statusCode?: number; statusMessage?: string } | null)
const eqs = (calls: RecordedCall[], table: string) => calls.filter((x) => x.table === table && x.method === 'eq').map((x) => [x.args[0], x.args[1]])

describe('minhasLocacoes', () => {
  test('sem a feature gestao devolve [] sem tocar gestao_locacoes nem os vínculos', async () => {
    const { c, calls } = ctx({ gestao_portal_vinculos: { data: [linhaVinc()], error: null }, gestao_locacoes: { data: [linhaLoc()], error: null } }, { temGestao: false })
    expect(await minhasLocacoes(c)).toEqual([])
    expect(calls).toEqual([])
  })

  test('uma linha por vínculo, só com id, papel, imóvel, encerrada e prazo', async () => {
    const { c } = ctx({
      gestao_portal_vinculos: { data: [linhaVinc(), linhaVinc({ id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', papel: 'fiador', pessoa_ref: 'fiador:0' })], error: null },
      gestao_locacoes: { data: [linhaLoc()], error: null },
    })
    const lista = await minhasLocacoes(c)
    expect(lista).toEqual([
      { id: ID, papel: 'inquilino', imovel: 'Rua das Flores, 10', encerrada: false, disponivelAte: null, pendencia: null },
      { id: ID, papel: 'fiador', imovel: 'Rua das Flores, 10', encerrada: false, disponivelAte: null, pendencia: null },
    ])
  })

  test('o fiador de uma locação com cobrança vencida recebe a pendência de atraso', async () => {
    const vencida = { ...locacao(), cobrancas: [{ id: 'cb-2020-01', competencia: '2020-01', valor: 2500, vencimento: '2020-01-10' }] }
    const { c } = ctx({
      gestao_portal_vinculos: { data: [linhaVinc({ papel: 'fiador', pessoa_ref: 'fiador:0' })], error: null },
      gestao_locacoes: { data: [linhaLoc(vencida)], error: null },
    })
    expect((await minhasLocacoes(c)).map((l) => l.pendencia)).toEqual(['atraso'])
  })

  test('toda query leva o tenant_id e a lista filtra pelo cliente da sessão', async () => {
    const { c, calls } = ctx({ gestao_portal_vinculos: { data: [linhaVinc()], error: null }, gestao_locacoes: { data: [linhaLoc()], error: null } })
    await minhasLocacoes(c)
    expect(eqs(calls, 'gestao_portal_vinculos')).toEqual(expect.arrayContaining([['tenant_id', T], ['portal_user_id', PU]]))
    expect(eqs(calls, 'gestao_locacoes')).toEqual(expect.arrayContaining([['tenant_id', T]]))
  })

  test('sem vínculo não lê gestao_locacoes', async () => {
    const { c, calls } = ctx({ gestao_portal_vinculos: { data: [], error: null } })
    expect(await minhasLocacoes(c)).toEqual([])
    expect(touched(calls, 'gestao_locacoes')).toBe(false)
  })
})

describe('detalhe: tudo que não é do cliente é o mesmo 404', () => {
  test.each([
    ['vínculo de outro portal_user (o banco não devolve linha)', ID, 'inquilino', { gestao_portal_vinculos: { data: null, error: null } }],
    ['papel diferente do vínculo (o banco não devolve linha)', ID, 'proprietario', { gestao_portal_vinculos: { data: null, error: null } }],
    ['vínculo existe mas a locação não', ID, 'inquilino', { gestao_portal_vinculos: { data: linhaVinc(), error: null }, gestao_locacoes: { data: null, error: null } }],
  ])('%s', async (_nome, id, papel, results) => {
    const { c } = ctx(results as never)
    const e = await erro(detalhe(c, id, papel))
    expect(e).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
  })

  test('o vínculo é buscado com tenant, cliente, locação e papel no where', async () => {
    const { c, calls } = ctx({ gestao_portal_vinculos: { data: null, error: null } })
    await erro(detalhe(c, ID, 'fiador'))
    expect(eqs(calls, 'gestao_portal_vinculos')).toEqual(expect.arrayContaining([['tenant_id', T], ['portal_user_id', PU], ['locacao_id', ID], ['papel', 'fiador']]))
    // sem vínculo, a locação nem é lida
    expect(touched(calls, 'gestao_locacoes')).toBe(false)
  })

  test.each([['abc'], ['../x'], [''], ['L-2026-1'], ['l-2026-0001'], [`${ID}' or 1=1`], ['11111111-1111-4111-8111-111111111111']])('id malformado %j: 404 e nenhuma query', async (id) => {
    const { c, calls } = ctx({ gestao_portal_vinculos: { data: linhaVinc(), error: null } })
    expect(await erro(detalhe(c, id, 'inquilino'))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(calls).toEqual([])
  })

  test.each([[undefined], [null], [''], ['admin'], ['Inquilino'], [42], [['inquilino']], [{ toString: () => 'inquilino' }]])('papel inválido %j: 404 e nenhuma query', async (papel) => {
    const { c, calls } = ctx({ gestao_portal_vinculos: { data: linhaVinc(), error: null } })
    expect(await erro(detalhe(c, ID, papel))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(calls).toEqual([])
  })

  test('tenant sem a feature gestao: 404 igual, sem query', async () => {
    const { c, calls } = ctx({ gestao_portal_vinculos: { data: linhaVinc(), error: null }, gestao_locacoes: { data: linhaLoc(), error: null } }, { temGestao: false })
    expect(await erro(detalhe(c, ID, 'inquilino'))).toMatchObject({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })
    expect(calls).toEqual([])
  })
})

describe('detalhe: o que sai', () => {
  const feliz = (extra: Record<string, unknown> = {}) => ctx({
    gestao_portal_vinculos: { data: linhaVinc(), error: null },
    gestao_locacoes: { data: linhaLoc(), error: null },
    properties: { data: imovelRow, error: null },
    gestao_documentos: { data: [linhaDoc()], error: null },
    gestao_settings: { data: null, error: null },
    ...extra,
  } as never)

  test('toda tabela consultada leva tenant_id no where', async () => {
    const { c, calls } = feliz()
    await detalhe(c, ID, 'inquilino')
    const tabelas = [...new Set(calls.map((x) => x.table))]
    expect(tabelas.sort()).toEqual(['gestao_documentos', 'gestao_locacoes', 'gestao_portal_vinculos', 'gestao_settings', 'properties'])
    for (const t of tabelas) expect(eqs(calls, t), t).toEqual(expect.arrayContaining([['tenant_id', T]]))
    expect(hadEq(calls, 'properties', 'id')).toBe(true)
  })

  test('imóvel do catálogo: título e capa do catálogo, endereço é o texto do painel', async () => {
    const { c } = feliz()
    const r = await detalhe(c, ID, 'inquilino')
    expect(r.imovel).toEqual({ titulo: 'Casa 3 quartos', endereco: 'Rua das Flores, 10', tipo: 'casa', bairro: 'Centro', cidade: 'Três Lagoas', foto: 'https://x/capa-sm.jpg' })
  })

  test('a consulta do imóvel lista colunas e nenhuma coluna interna', async () => {
    const { c, calls } = feliz()
    await detalhe(c, ID, 'inquilino')
    const sel = String(calls.find((x) => x.table === 'properties' && x.method === 'select')!.args[0])
    expect(sel).not.toContain('*')
    for (const interna of ['location', 'broker_id', 'owner_name', 'owner_phone', 'updated_by', 'address_']) expect(sel, interna).not.toContain(interna)
  })

  test('imóvel apagado do catálogo: título vira o texto da locação e foto null', async () => {
    const { c } = feliz({ properties: { data: null, error: null } })
    const r = await detalhe(c, ID, 'inquilino')
    expect(r.imovel).toEqual({ titulo: 'Rua das Flores, 10', endereco: 'Rua das Flores, 10', tipo: null, bairro: null, cidade: null, foto: null })
  })

  test('documentos: só o recorte (id, nome, categoria, tamanho), sem caminho do bucket', async () => {
    const { c, calls } = feliz()
    const r = await detalhe(c, ID, 'inquilino')
    expect(r.documentos).toEqual([{ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', nome: 'contrato.pdf', categoria: 'contrato', tamanho: 1234 }])
    // a visibilidade e a exclusão de `financeiro` vêm do SQL de listarVisiveisAoCliente
    expect(eqs(calls, 'gestao_documentos')).toEqual(expect.arrayContaining([['alvo_id', ID], ['visivel_cliente', true]]))
  })

  test('o recorte segue o papel do vínculo achado no banco', async () => {
    const { c } = feliz({ gestao_portal_vinculos: { data: linhaVinc({ papel: 'fiador', pessoa_ref: 'fiador:0' }), error: null } })
    const r = await detalhe(c, ID, 'fiador')
    expect(r.papel).toBe('fiador')
    expect(JSON.stringify(r)).not.toMatch(/cpf|telefone|email|taxaPct/i)
  })
})

describe('detalhe: o laudo de vistoria não chega ao fiador', () => {
  // A política diz «o fiador não vê a vistoria», e o laudo nasce visível ao cliente. A query não sabe o papel
  // (lista o que a imobiliária liberou para a locação), então o recorte por papel tem de tirar o laudo depois.
  const VISTORIA = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
  const como = (papel: string, pessoaRef: string) => ctx({
    gestao_portal_vinculos: { data: linhaVinc({ papel, pessoa_ref: pessoaRef }), error: null },
    gestao_locacoes: { data: linhaLoc(), error: null },
    properties: { data: imovelRow, error: null },
    gestao_documentos: { data: [linhaDoc(), linhaDoc({ id: VISTORIA, nome: 'laudo-entrada.pdf', categoria: 'vistoria' })], error: null },
    gestao_settings: { data: null, error: null },
  } as never)

  test('fiador: recebe o contrato, e o laudo não aparece em lugar nenhum do JSON', async () => {
    const r = await detalhe(como('fiador', 'fiador:0').c, ID, 'fiador')
    expect(r.documentos.map((d) => d.categoria)).toEqual(['contrato'])
    expect(JSON.stringify(r)).not.toContain(VISTORIA)
    expect(JSON.stringify(r)).not.toContain('laudo-entrada.pdf')
  })

  test.each([['inquilino', 'locatario'], ['proprietario', 'locador']])('%s continua recebendo o laudo', async (papel, ref) => {
    const r = await detalhe(como(papel, ref).c, ID, papel)
    expect(r.documentos.map((d) => d.categoria)).toEqual(['contrato', 'vistoria'])
  })
})

describe('mesmo cliente em duas posições de fiador (fiador:0 e fiador:1)', () => {
  const dois = [linhaVinc({ papel: 'fiador', pessoa_ref: 'fiador:0' }), linhaVinc({ id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', papel: 'fiador', pessoa_ref: 'fiador:1' })]

  test('a lista traz uma entrada só por locação e papel', async () => {
    const { c } = ctx({ gestao_portal_vinculos: { data: dois, error: null }, gestao_locacoes: { data: [linhaLoc()], error: null } })
    expect(await minhasLocacoes(c)).toEqual([{ id: ID, papel: 'fiador', imovel: 'Rua das Flores, 10', encerrada: false, disponivelAte: null, pendencia: null }])
  })

  test('a busca do vínculo limita a 1 linha, senão maybeSingle() recebe 2 e vira 500', async () => {
    const { c, calls } = ctx({ gestao_portal_vinculos: { data: dois[0], error: null }, gestao_locacoes: { data: linhaLoc(), error: null }, properties: { data: null, error: null }, gestao_documentos: { data: [], error: null }, gestao_settings: { data: null, error: null } })
    const r = await detalhe(c, ID, 'fiador')
    expect(r.papel).toBe('fiador')
    expect(calls.some((x) => x.table === 'gestao_portal_vinculos' && x.method === 'limit' && x.args[0] === 1)).toBe(true)
  })

  test('erro do banco no vínculo não leva o texto do PostgREST à statusMessage', async () => {
    const { c } = ctx({ gestao_portal_vinculos: { data: null, error: { message: 'relation "gestao_portal_vinculos" does not exist' } } })
    const e = await erro(detalhe(c, ID, 'fiador'))
    expect(e?.statusCode).toBe(500)
    expect(e?.statusMessage).not.toMatch(/relation|gestao_portal_vinculos|does not exist/)
  })
})


describe('minhasLocacoes: marca de vistoria para conferir', () => {
  beforeEach(() => {
    fronteira.flag = true
    fronteira.chamadas = 0
    fronteira.log = []
  })
  const AGORA = Date.now()
  const linhaVist = (o: Record<string, unknown> = {}) => ({
    tenant_id: T, id: '20000000-0000-4000-8000-000000000001', locacao_id: ID, tipo: 'entrada', estado: 'publicada', vistoriador_member_id: null,
    origem_id: null, entrada_id: null, publicada_em: new Date(AGORA - 24 * 3600_000).toISOString(), email_enviado_em: new Date(AGORA - 24 * 3600_000).toISOString(),
    prazo_ate: new Date(AGORA + 3 * 24 * 3600_000).toISOString(), laudo: { ambientes: [] }, adendos: [], versao: 1, created_at: '2026-12-02T12:00:00.000Z', ...o,
  })
  const base = (papel: string, vist: { data: unknown; error: unknown } = { data: [linhaVist()], error: null }) =>
    ctx({ gestao_portal_vinculos: { data: [linhaVinc({ papel })], error: null }, gestao_locacoes: { data: [linhaLoc()], error: null }, gestao_vistorias: vist as never })
  const pendencias = async (c: CtxPortal) => (await minhasLocacoes(c)).map((l) => l.pendencia)

  test.each(['proprietario', 'fiador'])('só vínculo de %s: não consulta gestao_vistorias nem a flag', async (papel) => {
    const { c, calls } = base(papel)
    expect(await pendencias(c)).toEqual([null])
    expect(touched(calls, 'gestao_vistorias')).toBe(false)
    expect(fronteira.chamadas).toBe(0)
  })

  test('inquilino com a flag desligada: não consulta gestao_vistorias', async () => {
    fronteira.flag = false
    const { c, calls } = base('inquilino')
    expect(await pendencias(c)).toEqual([null])
    expect(touched(calls, 'gestao_vistorias')).toBe(false)
  })

  test('inquilino com vistoria publicada, publicadaEm e prazo futuro: pendência vistoria, consulta escopada por tenant', async () => {
    const { c, calls } = base('inquilino')
    expect(await pendencias(c)).toEqual(['vistoria'])
    expect(eqs(calls, 'gestao_vistorias')).toContainEqual(['tenant_id', T])
    // Sem o filtro o resultado continua certo, mas o LIMITE_LISTA_VISTORIAS pode cortar linhas que importam.
    expect(eqs(calls, 'gestao_vistorias')).toContainEqual(['estado', 'publicada'])
    expect(calls).toContainEqual({ table: 'gestao_vistorias', method: 'in', args: ['locacao_id', [ID]] })
  })

  test('prazo vencido (aprovada por decurso): sem a marca de vistoria', async () => {
    const { c } = base('inquilino', { data: [linhaVist({ prazo_ate: new Date(AGORA - 3 * 24 * 3600_000).toISOString() })], error: null })
    expect(await pendencias(c)).toEqual([null])
  })

  test('vistoria de outra locação do mesmo tenant não marca esta', async () => {
    const { c } = base('inquilino', { data: [linhaVist({ locacao_id: 'L-2026-0002' })], error: null })
    expect(await pendencias(c)).toEqual([null])
  })

  test('a consulta de vistorias falha: a lista volta igual, sem vistoria, e o erro vai para o log', async () => {
    const { c } = base('inquilino', { data: null, error: { message: 'boom' } })
    expect(await pendencias(c)).toEqual([null])
    expect(fronteira.log[0]?.[0]).toBe('portal.locacoes.vistoria_falhou')
  })
})
