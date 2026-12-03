import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { abrirLocacao } from '~~/layers/gestao/domain/acoes-locacao'
import { matrizPadrao } from '~~/layers/gestao/domain/permissions'
import type { Locacao, Perfil, VistoriaModulo } from '~~/layers/gestao/domain/types'
import { laudoPadrao } from '~~/layers/gestao/domain/vistoria-modelo'
import { toLocacaoRow } from '~~/server/mappers/gestao-locacao'
import { toVistoriaRow } from '~~/server/mappers/gestao-vistoria'
import { MSG_LOCACAO_NAO_ENCONTRADA, type CtxPortal } from '~~/server/utils/portal-gestao'
import { memoriaSupabase } from '../helpers/memoria-supabase'

/**
 * Problema relatado pelo inquilino (a goteira), dos dois lados: Área do Cliente (registra e manda foto) e
 * gestão (fila, «visto», foto, e a lista na comparação da saída). As ameaças:
 * - o proprietário ou o fiador lerem o relato, que traz foto de dentro de casa habitada (a spec os exclui);
 * - um inquilino ver ou completar o relato de outro, mesmo do mesmo contrato;
 * - o vistoriador (às vezes terceiro contratado) ler o relato pela fila ou pela saída;
 * - foto sem teto: cada reserva é uma URL de 50 MB no bucket;
 * - um segundo «visto» apagar quem viu primeiro, que é a prova de quando a imobiliária soube.
 *
 * Banco em memória que filtra de verdade (um `where` de tenant esquecido aparece). Dublês só nas fronteiras:
 * a flag (`tenant_features` pela service_role real) e o e-mail.
 */
const fronteira = vi.hoisted(() => ({ flag: true }))
vi.mock('~~/server/utils/entitlement', async (original) => ({
  ...(await original<typeof import('~~/server/utils/entitlement')>()),
  vistoriasAtiva: async () => fronteira.flag,
}))
const avisos = vi.hoisted(() => ({ chamadas: [] as { tenant: string; aviso: unknown }[] }))
vi.mock('~~/server/utils/vistoria-avisos', () => ({
  avisarImobiliaria: async (tenant: { id: string }, aviso: unknown) => void avisos.chamadas.push({ tenant: tenant.id, aviso }),
  avisarPublicacao: async () => ({ enviado: true }),
}))

import { urlDaMidiaOcorrencia } from '~~/server/utils/gestao-vistoria-midias'
import { listarOcorrenciasDaSessao, marcarOcorrenciaVistaDaSessao, obterParaSessao } from '~~/server/utils/gestao-vistorias'
import {
  confirmarMidiaOcorrencia,
  iniciarMidiaOcorrencia,
  iniciarMidiaPortal,
  listarOcorrenciasPortal,
  registrarOcorrencia,
} from '~~/server/utils/portal-vistorias'
import { OCORRENCIA_FOTOS_MAX, OCORRENCIAS_POR_DIA } from '~~/shared/models/portal-vistoria'

const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OUTRO_TENANT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const INQ = '50000000-0000-4000-8000-000000000001'
const PROP = '50000000-0000-4000-8000-000000000002'
const FIADOR = '50000000-0000-4000-8000-000000000003'
const COINQ = '50000000-0000-4000-8000-000000000004'
const DE_OUTRO_TENANT = '50000000-0000-4000-8000-000000000005'
const GESTOR = '10000000-0000-4000-8000-000000000001'
const VIST = '20000000-0000-4000-8000-000000000001'
const CORRETOR = '30000000-0000-4000-8000-000000000001'
const LOC = 'L-2026-0001'
const ENCERRADA = 'L-2026-0002'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 2, 3, 4, 5])

let seq = 0
const gerarId = () => `90000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`
const midiaId = (n: number) => `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`

function locacao(id: string, o: Partial<Locacao> = {}): Locacao {
  const r = abrirLocacao(
    { processos: [], documentos: [], locacoes: [] },
    { locador: 'Pessoa Locadora Ficticia', locatario: 'Pessoa Locataria Ficticia', imovelId: 'x', imovel: 'Rua Exemplo, 100 - Apto 12', corretorId: 'c' },
    { nome: 'Teste' },
    '17/11/2026 10:00',
  )
  if (!r.ok) throw new Error(r.erro)
  return { ...r.estado.locacoes[0]!, id, status: 'Ativa', etapa: 8, concluidas: [true, true, true, true, true, true, true, false], ...o }
}
const linhaLocacao = (l: Locacao, tenant = T) => ({ ...toLocacaoRow(l, tenant), versao: 1, updated_at: '2026-11-17T10:00:00Z' })
const vinculo = (portalUserId: string, papel: string, locacaoId = LOC, tenant = T) => ({
  tenant_id: tenant, id: gerarId(), locacao_id: locacaoId, papel, pessoa_ref: papel === 'fiador' ? 'fiador:0' : papel === 'inquilino' ? 'locatario' : 'locador',
  portal_user_id: portalUserId, criado_por: 'x', created_at: '2026-11-01T00:00:00Z',
})
const cliente = (id: string, name: string) => ({
  tenant_id: T, id, user_id: `u-${id}`, name, email: `${id.slice(-4)}@exemplo.test`, doc: null, phone: null, active: true,
  access_confirmed_at: '2026-11-01T00:00:00Z', first_login_at: '2026-11-02T00:00:00Z', last_recovery_at: null,
  created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z',
})
const membro = (id: string, perfil: Perfil, nome: string) => ({
  tenant_id: T, id, user_id: `u-${id}`, email: `${perfil}@exemplo.test`, nome, perfil, broker_id: null,
  invite_token_hash: null, invite_expires_at: null, convidado_por: 'x', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z',
})
const ocorrencia = (o: Record<string, unknown> = {}) => ({
  tenant_id: T, id: gerarId(), locacao_id: LOC, texto: 'Goteira no teto do banheiro depois da chuva.', portal_user_id: INQ,
  criado_em: '2026-11-20T10:00:00.000Z', visto_por_member: null, visto_em: null, ...o,
})
const midiaDaOcorrencia = (id: string, ocorrenciaId: string, o: Record<string, unknown> = {}) => ({
  tenant_id: T, id, vistoria_id: null, locacao_id: LOC, alvo_tipo: 'ocorrencia', alvo_id: ocorrenciaId, tipo: 'foto',
  storage_path: `${T}/ocorrencias/${ocorrenciaId}/${id}.jpg`, mime: 'image/jpeg', tamanho: 16, sha256: 'a'.repeat(64), capturada_em: null,
  recebida_em: '2026-11-20T10:01:00Z', enviado_por_member: null, enviado_por_portal_user: INQ, confirmada: true, created_at: '2026-11-20T10:01:00Z', ...o,
})

let m: ReturnType<typeof memoriaSupabase>
/** Relatos já gravados: do INQ, do co-inquilino, um já visto e um de outro tenant. */
let doInq: ReturnType<typeof ocorrencia>
let doCoinq: ReturnType<typeof ocorrencia>
let jaVista: ReturnType<typeof ocorrencia>
let deOutroTenant: ReturnType<typeof ocorrencia>

beforeEach(() => {
  seq = 0
  fronteira.flag = true
  avisos.chamadas = []
  doInq = ocorrencia()
  doCoinq = ocorrencia({ portal_user_id: COINQ, texto: 'Infiltração na parede da sala.', criado_em: '2026-11-21T10:00:00.000Z' })
  jaVista = ocorrencia({ texto: 'Torneira pingando.', visto_por_member: GESTOR, visto_em: '2026-11-19T10:00:00.000Z', criado_em: '2026-11-18T10:00:00.000Z' })
  deOutroTenant = ocorrencia({ tenant_id: OUTRO_TENANT, portal_user_id: DE_OUTRO_TENANT })
  m = memoriaSupabase({
    gestao_locacoes: [
      linhaLocacao(locacao(LOC)),
      linhaLocacao(locacao(ENCERRADA, { status: 'Encerrada', encerradaEm: new Date().toISOString().slice(0, 10) })),
      linhaLocacao(locacao(LOC), OUTRO_TENANT),
    ],
    gestao_portal_vinculos: [
      vinculo(INQ, 'inquilino'),
      vinculo(INQ, 'inquilino', ENCERRADA),
      vinculo(PROP, 'proprietario'),
      vinculo(FIADOR, 'fiador'),
      vinculo(COINQ, 'inquilino'),
      vinculo(DE_OUTRO_TENANT, 'inquilino', LOC, OUTRO_TENANT),
    ],
    portal_users: [cliente(INQ, 'Cliente Ficticio'), cliente(COINQ, 'Outro Cliente Ficticio')],
    gestao_members: [membro(GESTOR, 'dono', 'Gestora Teste'), membro(VIST, 'vistoriador', 'Vistoriador Um'), membro(CORRETOR, 'corretor', 'Corretor Teste')],
    gestao_vistorias: [],
    gestao_vistoria_ocorrencias: [doInq, doCoinq, jaVista, deOutroTenant],
    gestao_vistoria_midias: [
      midiaDaOcorrencia(midiaId(1), doInq.id),
      // Pendente: upload que pode nunca ter chegado. Não conta como foto do relato.
      midiaDaOcorrencia(midiaId(2), doInq.id, { confirmada: false, sha256: null, recebida_em: null }),
    ],
    gestao_vistoria_eventos: [],
    gestao_eventos: [],
  })
})

const portal = (portalUserId = INQ, nome = 'Cliente Ficticio'): CtxPortal =>
  ({ db: m.db, tenant: { id: T, slug: 't', name: 'Imobiliaria Exemplo', email: 'contato@exemplo.test' }, portalUserId, nome, temGestao: true }) as never

function gestao(id: string, perfil: Perfil, matriz = matrizPadrao()) {
  return {
    membro: { id, userId: `u-${id}`, tenantId: T, nome: `Membro ${perfil}`, perfil, brokerId: null },
    tenant: { id: T },
    sessao: { perfil, nome: `Membro ${perfil}`, corretorId: null },
    matriz,
    db: m.db,
  } as never
}
const gestor = () => gestao(GESTOR, 'dono')

const falha = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as { statusCode?: number; statusMessage?: string } | null
const NAO_ENCONTRADA = { statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA }
const ocorrencias = () => m.tabelas.gestao_vistoria_ocorrencias!
const eventos = (tipo?: string) => m.tabelas.gestao_vistoria_eventos!.filter((e) => !tipo || e.tipo === tipo)
const pedidoFoto = (n: number) => ({ id: midiaId(n), tipo: 'foto', mime: 'image/jpeg', tamanho: 16, capturadaEm: null })

async function fotoConfirmada(ocorrenciaId: string, n: number, quem = INQ) {
  await iniciarMidiaOcorrencia(portal(quem), LOC, ocorrenciaId, pedidoFoto(n))
  m.objetos.set(`${T}/ocorrencias/${ocorrenciaId}/${midiaId(n)}.jpg`, new Blob([JPEG]))
  return confirmarMidiaOcorrencia(portal(quem), LOC, ocorrenciaId, midiaId(n))
}

// ---- Área do Cliente ---------------------------------------------------------

describe('registrar problema (Área do Cliente)', () => {
  test('só o inquilino registra; autor, tenant e locação saem da sessão e do vínculo, nunca do corpo', async () => {
    const r = await registrarOcorrencia(portal(), LOC, {
      texto: '  Vazamento embaixo da pia da cozinha.  ',
      portalUserId: COINQ,
      tenantId: OUTRO_TENANT,
      locacaoId: 'L-2026-0009',
    })
    const linha = ocorrencias().find((o) => o.id === r.id)!
    expect(linha).toMatchObject({ tenant_id: T, locacao_id: LOC, portal_user_id: INQ, texto: 'Vazamento embaixo da pia da cozinha.' })
    expect(linha.visto_em ?? null).toBeNull()
    expect(r).toMatchObject({ texto: 'Vazamento embaixo da pia da cozinha.', fotos: 0, vistaEm: null })
    // Evento da locação (sem vistoria), sem o texto: o relato mora na tabela dele, e o evento é a data e o autor.
    expect(eventos('ocorrencia_registrada')).toEqual([
      expect.objectContaining({ tenant_id: T, vistoria_id: null, locacao_id: LOC, ator_portal_user_id: INQ, dados: { ocorrenciaId: r.id } }),
    ])
    // O imóvel do aviso vem do banco pelo vínculo: o texto do corpo não chega ao assunto do e-mail.
    expect(avisos.chamadas).toEqual([{ tenant: T, aviso: { tipo: 'ocorrencia', locacaoId: LOC, imovel: 'Rua Exemplo, 100 - Apto 12' } }])
  })

  test('texto obrigatório e com teto; recusa não grava nem avisa', async () => {
    const antes = ocorrencias().length
    for (const texto of ['', '   ', undefined, 'x'.repeat(4001)]) {
      expect(await falha(registrarOcorrencia(portal(), LOC, { texto }))).toMatchObject({ statusCode: 422 })
    }
    expect(ocorrencias()).toHaveLength(antes)
    expect(avisos.chamadas).toEqual([])
  })

  test('proprietário, fiador e cliente de outro tenant: o mesmo 404 de locação inexistente', async () => {
    for (const quem of [PROP, FIADOR, DE_OUTRO_TENANT]) {
      expect(await falha(registrarOcorrencia(portal(quem), LOC, { texto: 'Goteira.' }))).toMatchObject(NAO_ENCONTRADA)
      expect(await falha(listarOcorrenciasPortal(portal(quem), LOC))).toMatchObject(NAO_ENCONTRADA)
    }
  })

  test('flag desligada: 404, como módulo que não existe', async () => {
    fronteira.flag = false
    expect(await falha(registrarOcorrencia(portal(), LOC, { texto: 'Goteira.' }))).toMatchObject(NAO_ENCONTRADA)
    expect(await falha(listarOcorrenciasPortal(portal(), LOC))).toMatchObject(NAO_ENCONTRADA)
  })

  test('locação encerrada não recebe relato novo: a goteira depois da entrega das chaves é assunto da saída', async () => {
    expect(await falha(registrarOcorrencia(portal(), ENCERRADA, { texto: 'Goteira.' }))).toMatchObject({ statusCode: 409 })
  })

  test(`teto de ${OCORRENCIAS_POR_DIA} relatos por dia por inquilino: cada um é um e-mail para a imobiliária`, async () => {
    // O banco em memória carimba `criado_em` num relógio próprio (17/11/2026); o servidor conta as 24 h pelo
    // relógio dele. Alinhados aqui, como o `now()` do Postgres e o `Date.now()` da função estão na vida real.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-17T13:00:00Z'))
    onTestFinished(() => void vi.useRealTimers())
    for (const o of ocorrencias()) o.criado_em = '2026-10-01T10:00:00.000Z'
    for (let n = 0; n < OCORRENCIAS_POR_DIA; n++) await registrarOcorrencia(portal(), LOC, { texto: `Problema ${n}` })
    expect(await falha(registrarOcorrencia(portal(), LOC, { texto: 'Mais um.' }))).toMatchObject({ statusCode: 429 })
    // O teto é de cada um: o co-inquilino continua relatando.
    expect(await registrarOcorrencia(portal(COINQ), LOC, { texto: 'Outro.' })).toMatchObject({ texto: 'Outro.' })
  })

  test('a lista traz só os relatos de quem pergunta, com as fotos confirmadas contadas e sem quem viu', async () => {
    const lista = await listarOcorrenciasPortal(portal(), LOC)
    expect(lista.map((o) => o.id).sort()).toEqual([doInq.id, jaVista.id].sort())
    expect(lista.find((o) => o.id === doInq.id)).toEqual({ id: doInq.id, texto: doInq.texto, criadaEm: doInq.criado_em, vistaEm: null, fotos: 1 })
    // Lista fechada de chaves: o membro que marcou visto e o id do autor ficam no gestão.
    for (const o of lista) expect(Object.keys(o).sort()).toEqual(['criadaEm', 'fotos', 'id', 'texto', 'vistaEm'])
    expect((await listarOcorrenciasPortal(portal(COINQ), LOC)).map((o) => o.id)).toEqual([doCoinq.id])
  })
})

describe('fotos do problema (Área do Cliente)', () => {
  test('o servidor define alvo e caminho: vistoria nula, alvo `ocorrencia`, objeto sob o tenant e o relato', async () => {
    const r = await iniciarMidiaOcorrencia(portal(), LOC, doInq.id, { ...pedidoFoto(9), alvoTipo: 'item', alvoId: 'x', vistoriaId: gerarId() })
    expect(r).toMatchObject({ jaConfirmada: false })
    expect(m.tabelas.gestao_vistoria_midias!.find((x) => x.id === midiaId(9))).toMatchObject({
      tenant_id: T, vistoria_id: null, locacao_id: LOC, alvo_tipo: 'ocorrencia', alvo_id: doInq.id,
      storage_path: `${T}/ocorrencias/${doInq.id}/${midiaId(9)}.jpg`, enviado_por_portal_user: INQ, enviado_por_member: null, confirmada: false,
    })
  })

  test(`até ${OCORRENCIA_FOTOS_MAX} fotos por relato`, async () => {
    const novo = await registrarOcorrencia(portal(), LOC, { texto: 'Goteira.' })
    for (let n = 1; n <= OCORRENCIA_FOTOS_MAX; n++) await fotoConfirmada(novo.id, 100 + n)
    expect(await falha(iniciarMidiaOcorrencia(portal(), LOC, novo.id, pedidoFoto(999)))).toMatchObject({ statusCode: 422 })
    expect((await listarOcorrenciasPortal(portal(), LOC)).find((o) => o.id === novo.id)?.fotos).toBe(OCORRENCIA_FOTOS_MAX)
  })

  test('relato de outro inquilino, de outra locação ou id malformado: 404; relato já visto: 409', async () => {
    expect(await falha(iniciarMidiaOcorrencia(portal(), LOC, doCoinq.id, pedidoFoto(9)))).toMatchObject(NAO_ENCONTRADA)
    expect(await falha(iniciarMidiaOcorrencia(portal(), ENCERRADA, doInq.id, pedidoFoto(9)))).toMatchObject(NAO_ENCONTRADA)
    expect(await falha(iniciarMidiaOcorrencia(portal(), LOC, 'nao-e-uuid', pedidoFoto(9)))).toMatchObject(NAO_ENCONTRADA)
    expect(await falha(iniciarMidiaOcorrencia(portal(PROP), LOC, doInq.id, pedidoFoto(9)))).toMatchObject(NAO_ENCONTRADA)
    expect(await falha(iniciarMidiaOcorrencia(portal(), LOC, jaVista.id, pedidoFoto(9)))).toMatchObject({ statusCode: 409 })
    expect(m.tabelas.gestao_vistoria_midias!.some((x) => x.id === midiaId(9))).toBe(false)
  })

  test('o id de uma foto da contestação não vira foto do relato', async () => {
    m.tabelas.gestao_vistoria_midias!.push(midiaDaOcorrencia(midiaId(50), doInq.id, { alvo_tipo: 'contestacao', vistoria_id: gerarId(), confirmada: false }))
    expect(await falha(iniciarMidiaOcorrencia(portal(), LOC, doInq.id, pedidoFoto(50)))).toMatchObject({ statusCode: 409 })
    expect(await falha(confirmarMidiaOcorrencia(portal(), LOC, doInq.id, midiaId(50)))).toMatchObject(NAO_ENCONTRADA)
  })

  test('a rota de fotos da vistoria continua recusando `ocorrencia`: o relato tem rota própria', async () => {
    const v: VistoriaModulo = {
      id: gerarId(), locacaoId: LOC, tipo: 'entrada', estado: 'publicada', vistoriadorId: VIST, publicadaEm: '2026-11-30T10:00:00.000Z',
      emailEnviadoEm: '2026-11-30T10:00:00.000Z', prazoAte: new Date(Date.now() + 86_400_000).toISOString(), origemId: null, entradaId: null,
      laudo: laudoPadrao(gerarId), adendos: [], criadaEm: '2026-11-29T10:00:00.000Z',
    }
    m.tabelas.gestao_vistorias!.push({ ...toVistoriaRow(v, T), versao: 1, created_at: v.criadaEm, created_by: 'x' })
    const pedido = { ...pedidoFoto(9), alvoTipo: 'ocorrencia', alvoId: doInq.id }
    expect(await falha(iniciarMidiaPortal(portal(), LOC, v.id, pedido))).toMatchObject({ statusCode: 422 })
  })
})

// ---- Gestão ------------------------------------------------------------------

describe('fila «Problemas não vistos» (gestão)', () => {
  test('a gestão lista os relatos do tenant com imóvel, autor e só as fotos confirmadas', async () => {
    const lista = await listarOcorrenciasDaSessao(gestor(), {})
    expect(lista.map((o) => o.id).sort()).toEqual([doInq.id, doCoinq.id, jaVista.id].sort())
    expect(lista.find((o) => o.id === doInq.id)).toMatchObject({
      locacaoId: LOC, imovel: { endereco: 'Rua Exemplo, 100 - Apto 12' }, autorNome: 'Cliente Ficticio', vistoEm: null, vistoPorNome: null,
      midias: [{ id: midiaId(1), tipo: 'foto', capturadaEm: null }],
    })
    expect(lista.find((o) => o.id === jaVista.id)).toMatchObject({ vistoPorNome: 'Gestora Teste' })
  })

  test('`naoVistas` e `locacaoId` filtram', async () => {
    expect((await listarOcorrenciasDaSessao(gestor(), { naoVistas: '1' })).map((o) => o.id).sort()).toEqual([doInq.id, doCoinq.id].sort())
    expect(await listarOcorrenciasDaSessao(gestor(), { locacaoId: ENCERRADA })).toEqual([])
  })

  test('sem `vistorias` na matriz (vistoriador, corretor) não lista: 403', async () => {
    expect(await falha(listarOcorrenciasDaSessao(gestao(VIST, 'vistoriador'), {}))).toMatchObject({ statusCode: 403 })
    expect(await falha(listarOcorrenciasDaSessao(gestao(CORRETOR, 'corretor'), {}))).toMatchObject({ statusCode: 403 })
  })

  test('com `vistorias` mas sem ver todas as locações, o escopo do corretor recorta a fila', async () => {
    const matriz = matrizPadrao()
    matriz.vistorias = { ...matriz.vistorias, corretor: 'sim' }
    matriz.verTodos = { ...matriz.verTodos, corretor: 'nao' }
    const c = gestao(CORRETOR, 'corretor', matriz)
    expect(await listarOcorrenciasDaSessao(c, {})).toEqual([])
    expect(await falha(marcarOcorrenciaVistaDaSessao(c, doInq.id))).toMatchObject({ statusCode: 404 })
  })
})

describe('marcar como visto (gestão)', () => {
  test('`marcarVisto` exige `vistorias`: o vistoriador recebe 403 e a linha não muda', async () => {
    expect(await falha(marcarOcorrenciaVistaDaSessao(gestao(VIST, 'vistoriador'), doInq.id))).toMatchObject({ statusCode: 403 })
    expect(ocorrencias().find((o) => o.id === doInq.id)).toMatchObject({ visto_em: null, visto_por_member: null })
  })

  test('grava quem viu e quando, com evento e auditoria; o segundo clique não troca a prova', async () => {
    const r = await marcarOcorrenciaVistaDaSessao(gestor(), doInq.id)
    expect(r).toMatchObject({ id: doInq.id, vistoPorNome: 'Gestora Teste' })
    expect(r.vistoEm).toBeTruthy()
    expect(eventos('ocorrencia_vista')).toEqual([expect.objectContaining({ vistoria_id: null, locacao_id: LOC, ator_member_id: GESTOR, dados: { ocorrenciaId: doInq.id } })])
    expect(m.tabelas.gestao_eventos!.length).toBeGreaterThan(0)

    const antes = { ...ocorrencias().find((o) => o.id === jaVista.id)! }
    const outra = await marcarOcorrenciaVistaDaSessao(gestao(CORRETOR, 'dono'), jaVista.id)
    expect(outra).toMatchObject({ vistoEm: antes.visto_em, vistoPorNome: 'Gestora Teste' })
    expect(ocorrencias().find((o) => o.id === jaVista.id)).toEqual(antes)
    expect(eventos('ocorrencia_vista')).toHaveLength(1)
  })

  test('relato de outro tenant ou id malformado: 404', async () => {
    expect(await falha(marcarOcorrenciaVistaDaSessao(gestor(), deOutroTenant.id))).toMatchObject({ statusCode: 404 })
    expect(await falha(marcarOcorrenciaVistaDaSessao(gestor(), 'x'))).toMatchObject({ statusCode: 404 })
    expect(ocorrencias().find((o) => o.id === deOutroTenant.id)).toMatchObject({ visto_em: null })
  })
})

describe('foto do relato no gestão', () => {
  test('a gestão abre a foto confirmada por URL de 60 s; o vistoriador não', async () => {
    expect(await urlDaMidiaOcorrencia(gestor(), doInq.id, midiaId(1))).toMatchObject({ expiraEmSegundos: 60 })
    expect(await falha(urlDaMidiaOcorrencia(gestao(VIST, 'vistoriador'), doInq.id, midiaId(1)))).toMatchObject({ statusCode: 404 })
  })

  test('pendente, de outro relato ou de outro alvo: 404', async () => {
    expect(await falha(urlDaMidiaOcorrencia(gestor(), doInq.id, midiaId(2)))).toMatchObject({ statusCode: 404 })
    expect(await falha(urlDaMidiaOcorrencia(gestor(), doCoinq.id, midiaId(1)))).toMatchObject({ statusCode: 404 })
    m.tabelas.gestao_vistoria_midias!.push(midiaDaOcorrencia(midiaId(3), doInq.id, { alvo_tipo: 'contestacao', vistoria_id: gerarId() }))
    expect(await falha(urlDaMidiaOcorrencia(gestor(), doInq.id, midiaId(3)))).toMatchObject({ statusCode: 404 })
  })
})

describe('saída: problemas relatados como referência', () => {
  function saida(): VistoriaModulo {
    const v: VistoriaModulo = {
      id: gerarId(), locacaoId: LOC, tipo: 'saida', estado: 'rascunho', vistoriadorId: VIST, publicadaEm: null, emailEnviadoEm: null,
      prazoAte: null, origemId: null, entradaId: null, laudo: laudoPadrao(gerarId), adendos: [], criadaEm: '2026-12-01T10:00:00.000Z',
    }
    m.tabelas.gestao_vistorias!.push({ ...toVistoriaRow(v, T), versao: 1, created_at: v.criadaEm, created_by: GESTOR })
    return v
  }

  test('a gestão recebe na saída os relatos da locação, do mais antigo ao mais novo', async () => {
    const r = (await obterParaSessao(gestor(), saida().id)) as { ocorrencias?: { id: string }[] }
    expect(r.ocorrencias?.map((o) => o.id)).toEqual([jaVista.id, doInq.id, doCoinq.id])
  })

  test('o vistoriador da saída não recebe os relatos: trazem foto de dentro de casa e o nome de quem relatou', async () => {
    const r = await obterParaSessao(gestao(VIST, 'vistoriador'), saida().id)
    expect(r).not.toHaveProperty('ocorrencias')
  })
})
