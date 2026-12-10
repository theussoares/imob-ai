import { beforeEach, describe, expect, test, vi } from 'vitest'
import { abrirLocacao } from '~~/layers/gestao/domain/acoes-locacao'
import { matrizPadrao } from '~~/layers/gestao/domain/permissions'
import type { LaudoVistoria, Locacao, Perfil, VistoriaModulo } from '~~/layers/gestao/domain/types'
import { laudoPadrao } from '~~/layers/gestao/domain/vistoria-modelo'
import { MSG_CONTESTACAO_FORA_DO_PRAZO } from '~~/layers/gestao/domain/vistoria-estados'
import { MSG_FIM_DO_ACESSO } from '~~/layers/gestao/domain/vistoria-respostas'
import { toLocacaoRow } from '~~/server/mappers/gestao-locacao'
import { toVistoriaRow } from '~~/server/mappers/gestao-vistoria'
import { idDeRota } from '~~/server/utils/validate'
import { memoriaSupabase } from '../helpers/memoria-supabase'

/**
 * Serviço de vistorias do gestão sobre o banco em memória (filtra de verdade por tenant e por vistoriador:
 * um serviço que esquecesse o `where` passaria num fake roteirizado). As ameaças são as do perfil novo: o
 * vistoriador pode ser terceiro contratado, então ver só as dele e nada das partes não é detalhe de tela.
 *
 * Os únicos dublês são a sessão (`requireGestaoMember` resolve JWT no Supabase Auth) e a flag
 * (`vistoriasAtiva` lê `tenant_features` pela service_role real) — fronteiras externas.
 */
const fronteira = vi.hoisted(() => ({ ctx: null as unknown, flag: true }))

vi.mock('~~/server/utils/gestao-auth', async (original) => ({
  ...(await original<typeof import('~~/server/utils/gestao-auth')>()),
  requireGestaoMember: async () => fronteira.ctx,
}))
vi.mock('~~/server/utils/entitlement', async (original) => ({
  ...(await original<typeof import('~~/server/utils/entitlement')>()),
  vistoriasAtiva: async () => fronteira.flag,
}))

// O e-mail tem teste próprio (vistoria-avisos.test.ts); aqui só importa QUANDO o serviço chama e o que faz com o resultado.
const aviso = vi.hoisted(() => ({ chamadas: [] as { id: string; estado: string }[], enviado: true }))
vi.mock('~~/server/utils/vistoria-avisos', () => ({
  avisarPublicacao: async (_ctx: unknown, v: { id: string; estado: string }) => {
    aviso.chamadas.push({ id: v.id, estado: v.estado })
    return { enviado: aviso.enviado }
  },
}))

import { agirNaVistoria, criarVistoria, gravarLaudo, listarParaSessao, listarVistoriadores, obterParaSessao } from '~~/server/utils/gestao-vistorias'
import { iniciarEnvio } from '~~/server/utils/gestao-documentos'
import { agir as agirNaLocacao } from '~~/server/utils/gestao-locacao-servico'

const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OUTRO_TENANT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const GESTOR = '10000000-0000-4000-8000-000000000001'
const V1 = '20000000-0000-4000-8000-000000000001'
const V2 = '20000000-0000-4000-8000-000000000002'
const CORRETOR = '30000000-0000-4000-8000-000000000001'
const V_OUTRO_TENANT = '40000000-0000-4000-8000-000000000001'
const INQUILINO = '50000000-0000-4000-8000-000000000001'
const COM_CONTRATO = 'L-2026-0001'
const SEM_CONTRATO = 'L-2026-0002'

let seq = 0
const gerarId = () => `90000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`

function locacao(id: string, contrato: boolean): Locacao {
  const r = abrirLocacao(
    { processos: [], documentos: [], locacoes: [] },
    { locador: 'Pessoa Locadora Ficticia', locatario: 'Pessoa Locataria Ficticia', imovelId: 'x', imovel: 'Rua Exemplo, 100 - Apto 12', corretorId: 'c' },
    { nome: 'Teste' },
    '17/11/2026 10:00',
  )
  if (!r.ok) throw new Error(r.erro)
  const l = { ...r.estado.locacoes[0]!, id }
  return contrato
    ? {
        ...l,
        status: 'Ativa',
        etapa: 8,
        concluidas: [true, true, true, true, true, true, true, false],
        contrato: { valor: 3200, diaVencimento: 10, inicio: '2026-01-01', fim: '2027-01-01', reajuste: 'IGP-M', taxaPct: 8 },
      }
    : { ...l, etapa: 6, concluidas: [true, true, true, true, true, false, false, false] }
}

const linhaLocacao = (l: Locacao, tenant = T) => ({ ...toLocacaoRow(l, tenant), versao: 1, updated_at: '2026-11-17T10:00:00Z' })

function vistoria(o: Partial<VistoriaModulo> = {}): VistoriaModulo {
  return {
    id: gerarId(),
    locacaoId: COM_CONTRATO,
    tipo: 'entrada',
    estado: 'rascunho',
    vistoriadorId: V1,
    publicadaEm: null,
    emailEnviadoEm: null,
    prazoAte: null,
    origemId: null,
    entradaId: null,
    laudo: laudoPadrao(gerarId),
    adendos: [],
    criadaEm: '2026-12-01T10:00:00.000Z',
    ...o,
  }
}
const linhaVistoria = (v: VistoriaModulo, versao = 1, tenant = T) => ({ ...toVistoriaRow(v, tenant), versao, created_at: v.criadaEm, created_by: GESTOR })

const membro = (id: string, perfil: Perfil, nome: string, tenant = T) => ({
  tenant_id: tenant, id, user_id: `u-${id}`, email: `${perfil}@exemplo.test`, nome, perfil, broker_id: null,
  invite_token_hash: null, invite_expires_at: null, convidado_por: 'x', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z',
})

const clientePortal = (o: Record<string, unknown> = {}) => ({
  tenant_id: T, id: INQUILINO, user_id: 'u-inq', name: 'Cliente Ficticio', email: 'cliente@exemplo.test', doc: null, phone: null,
  active: true, access_confirmed_at: '2026-11-01T00:00:00Z', first_login_at: '2026-11-02T00:00:00Z', last_recovery_at: null,
  created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', ...o,
})
const vinculoInquilino = (locacaoId = COM_CONTRATO) => ({
  tenant_id: T, id: gerarId(), locacao_id: locacaoId, papel: 'inquilino', pessoa_ref: 'locatario', portal_user_id: INQUILINO, criado_por: 'x', created_at: '2026-11-01T00:00:00Z',
})

let m: ReturnType<typeof memoriaSupabase>

function semear(extra: Record<string, Record<string, unknown>[]> = {}) {
  m = memoriaSupabase({
    gestao_members: [
      membro(GESTOR, 'dono', 'Gestora Teste'),
      membro(V1, 'vistoriador', 'Vistoriador Um'),
      membro(V2, 'vistoriador', 'Vistoriador Dois'),
      membro(CORRETOR, 'corretor', 'Corretor Teste'),
      membro(V_OUTRO_TENANT, 'vistoriador', 'De Outra Imobiliaria', OUTRO_TENANT),
    ],
    gestao_locacoes: [linhaLocacao(locacao(COM_CONTRATO, true)), linhaLocacao(locacao(SEM_CONTRATO, false)), linhaLocacao(locacao('L-2026-0009', true), OUTRO_TENANT)],
    ...extra,
  })
}

function ctx(id: string, perfil: Perfil, db = m.db) {
  return {
    membro: { id, userId: `u-${id}`, tenantId: T, nome: `Membro ${perfil}`, perfil, brokerId: null },
    tenant: { id: T },
    sessao: { perfil, nome: `Membro ${perfil}`, corretorId: null },
    matriz: matrizPadrao(),
    db,
  } as never
}
const gestor = () => ctx(GESTOR, 'dono')
const vist = (id = V1) => ctx(id, 'vistoriador')

/** O hash do laudo (e dos adendos) que a 0069 põe em todo evento de transição: o banco em memória o calcula de verdade. */
const HASH = expect.stringMatching(/^[0-9a-f]{64}$/)
const falha = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as { statusCode?: number; statusMessage?: string; data?: unknown } | null
const linhaDe = (id: string) => m.tabelas.gestao_vistorias!.find((r) => r.id === id)!
const eventos = (tipo?: string) => (m.tabelas.gestao_vistoria_eventos ?? []).filter((e) => !tipo || e.tipo === tipo)
const auditoria = () => m.tabelas.gestao_eventos ?? []

/** Chaves que nunca podem chegar ao vistoriador, em qualquer profundidade da resposta. */
const PROIBIDAS = ['locatario', 'locador', 'contrato', 'cobrancas', 'garantia']
function chavesProibidas(v: unknown, caminho = '$'): string[] {
  if (Array.isArray(v)) return v.flatMap((x, i) => chavesProibidas(x, `${caminho}[${i}]`))
  if (v && typeof v === 'object') {
    return Object.entries(v).flatMap(([k, x]) => [...(PROIBIDAS.includes(k) ? [`${caminho}.${k}`] : []), ...chavesProibidas(x, `${caminho}.${k}`)])
  }
  return []
}

beforeEach(() => {
  seq = 0
  semear()
})

describe('criar', () => {
  test('entrada nasce em rascunho com a lista padrão, atribuída, com evento e auditoria na locação', async () => {
    const r = await criarVistoria(gestor(), { locacaoId: SEM_CONTRATO, tipo: 'entrada', vistoriadorId: V1 })
    expect(r).toMatchObject({ tipo: 'entrada', estado: 'rascunho', locacaoId: SEM_CONTRATO, vistoriadorId: V1, versao: 1 })
    expect(r.laudo.ambientes.length).toBeGreaterThan(0)
    expect(linhaDe(r.id)).toMatchObject({ tenant_id: T, vistoriador_member_id: V1, created_by: GESTOR })
    expect(eventos('criada')).toHaveLength(1)
    expect(eventos('criada')[0]).toMatchObject({ tenant_id: T, vistoria_id: r.id, locacao_id: SEM_CONTRATO, ator_member_id: GESTOR })
    expect(auditoria()).toEqual([expect.objectContaining({ tenant_id: T, alvo_tipo: 'locacao', alvo_id: SEM_CONTRATO, ator_user_id: `u-${GESTOR}` })])
  })

  test('o gestor pode atribuir a si mesmo', async () => {
    expect((await criarVistoria(gestor(), { locacaoId: SEM_CONTRATO, tipo: 'entrada', vistoriadorId: GESTOR })).vistoriadorId).toBe(GESTOR)
  })

  test('vistoriador não cria: 403 antes de tocar no banco', async () => {
    expect((await falha(criarVistoria(vist(), { locacaoId: SEM_CONTRATO, tipo: 'entrada', vistoriadorId: V1 })))?.statusCode).toBe(403)
    expect(m.consultas).toHaveLength(0)
  })

  test('saída só com contrato, como o registro antigo', async () => {
    const e = await falha(criarVistoria(gestor(), { locacaoId: SEM_CONTRATO, tipo: 'saida', vistoriadorId: V1 }))
    expect(e).toMatchObject({ statusCode: 422, statusMessage: 'A vistoria de saída só vale depois do contrato.' })
    expect(m.tabelas.gestao_vistorias ?? []).toHaveLength(0)
  })

  test('saída nasce da entrada publicada: mesmos itens, estado em branco, referência à entrada', async () => {
    const entrada = vistoria({ estado: 'aceita', publicadaEm: '2026-01-02T10:00:00.000Z' })
    entrada.laudo.ambientes[0]!.itens[0]!.estado = 'bom'
    semear({ gestao_vistorias: [linhaVistoria(entrada)] })
    const r = await criarVistoria(gestor(), { locacaoId: COM_CONTRATO, tipo: 'saida', vistoriadorId: V1 })
    expect(linhaDe(r.id).entrada_id).toBe(entrada.id)
    const item = r.laudo.ambientes[0]!.itens[0]!
    expect(item.refEntradaId).toBe(entrada.laudo.ambientes[0]!.itens[0]!.id)
    expect(item.estado).toBeUndefined()
  })

  test('vistoriador inválido: corretor, de outra imobiliária ou inexistente → 422', async () => {
    for (const id of [CORRETOR, V_OUTRO_TENANT, '60000000-0000-4000-8000-000000000001']) {
      const e = await falha(criarVistoria(gestor(), { locacaoId: SEM_CONTRATO, tipo: 'entrada', vistoriadorId: id }))
      expect(e, id).toMatchObject({ statusCode: 422, statusMessage: 'Escolha um vistoriador desta imobiliária.' })
    }
  })

  test('locação de outra imobiliária é 404, igual a uma que não existe', async () => {
    expect((await falha(criarVistoria(gestor(), { locacaoId: 'L-2026-0009', tipo: 'entrada', vistoriadorId: V1 })))?.statusCode).toBe(404)
  })

  test('corpo sem forma é 422', async () => {
    expect((await falha(criarVistoria(gestor(), { locacaoId: SEM_CONTRATO, tipo: 'vistoria', vistoriadorId: V1 })))?.statusCode).toBe(422)
  })
})

describe('o que o vistoriador vê', () => {
  test('lista só as atribuídas a ele, sem nenhum dado das partes', async () => {
    const minha = vistoria()
    const alheia = vistoria({ vistoriadorId: V2 })
    semear({ gestao_vistorias: [linhaVistoria(minha), linhaVistoria(alheia)] })
    const lista = await listarParaSessao(vist(), {})
    expect(lista.map((v) => v.id)).toEqual([minha.id])
    expect(lista[0]).toMatchObject({ tipo: 'entrada', estado: 'rascunho', locacaoId: COM_CONTRATO, imovel: { endereco: 'Rua Exemplo, 100 - Apto 12' } })
    expect(chavesProibidas(lista)).toEqual([])
    expect(JSON.stringify(lista)).not.toContain('Pessoa Loca')
  })

  test('a lista traz só a contagem de itens avaliados, sem o laudo', async () => {
    const minha = vistoria()
    minha.laudo.ambientes[0]!.itens[0]!.estado = 'bom'
    semear({ gestao_vistorias: [linhaVistoria(minha)] })
    const lista = await listarParaSessao(vist(), {})
    const total = minha.laudo.ambientes.reduce((s, a) => s + a.itens.length, 0)
    expect(lista[0]!.progresso).toEqual({ avaliados: 1, total })
    expect(chavesProibidas(lista)).toEqual([])
    expect(lista[0]).not.toHaveProperty('laudo')
  })

  test('abre a dele com o laudo; a de outro vistoriador é 404', async () => {
    const minha = vistoria()
    const alheia = vistoria({ vistoriadorId: V2 })
    semear({ gestao_vistorias: [linhaVistoria(minha), linhaVistoria(alheia)] })
    const r = await obterParaSessao(vist(), minha.id)
    // `acoes` e `podeEditar` são derivados da sessão dele (botões), não dado da locação.
    expect(Object.keys(r).sort()).toEqual(['acoes', 'estado', 'id', 'imovel', 'laudo', 'locacaoId', 'podeEditar', 'tipo', 'versao'])
    expect(chavesProibidas(r)).toEqual([])
    expect((await falha(obterParaSessao(vist(), alheia.id)))?.statusCode).toBe(404)
  })

  test('na saída recebe também o laudo vigente da entrada', async () => {
    const entrada = vistoria({ estado: 'aceita', publicadaEm: '2026-01-02T10:00:00.000Z', vistoriadorId: V2 })
    const saida = vistoria({ tipo: 'saida', entradaId: entrada.id })
    semear({ gestao_vistorias: [linhaVistoria(entrada), linhaVistoria(saida)] })
    const r = await obterParaSessao(vist(), saida.id)
    expect(r.entradaVigente?.ambientes.length).toBe(entrada.laudo.ambientes.length)
    expect(chavesProibidas(r)).toEqual([])
  })

  test('devolvida mostra o motivo ao vistoriador', async () => {
    const v = vistoria({ estado: 'em_revisao' })
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    await agirNaVistoria(gestor(), v.id, { acao: 'devolver', versao: 1, dados: { motivo: 'Faltou a foto do banheiro.' } })
    expect(await obterParaSessao(vist(), v.id)).toMatchObject({ estado: 'devolvida', motivoDevolucao: 'Faltou a foto do banheiro.' })
  })

  test('corretor (sem a permissão e sem atribuição) não vê nenhuma', async () => {
    semear({ gestao_vistorias: [linhaVistoria(vistoria())] })
    expect(await listarParaSessao(ctx(CORRETOR, 'corretor'), {})).toEqual([])
  })

  test('a gestão vê todas do tenant, com o nome do vistoriador', async () => {
    semear({ gestao_vistorias: [linhaVistoria(vistoria()), linhaVistoria(vistoria({ vistoriadorId: V2 })), linhaVistoria(vistoria(), 1, OUTRO_TENANT)] })
    const lista = await listarParaSessao(gestor(), {})
    expect(lista).toHaveLength(2)
    expect(lista.map((v) => v.vistoriadorNome).sort()).toEqual(['Vistoriador Dois', 'Vistoriador Um'])
  })

  // O link «Abrir no campo» da lista sai daqui. A tela decidia pelo perfil: quem gere e atribuía a vistoria a si
  // mesmo («ou a si mesmo», spec) ficava com ela e sem caminho para preenchê-la.
  test('a lista diz a cada um se pode preencher no campo: só o atribuído, só antes da revisão', async () => {
    const doGestor = vistoria({ vistoriadorId: GESTOR })
    const doV1 = vistoria({ vistoriadorId: V1, locacaoId: SEM_CONTRATO })
    const emRevisao = vistoria({ vistoriadorId: GESTOR, tipo: 'saida', estado: 'em_revisao' })
    semear({ gestao_vistorias: [linhaVistoria(doGestor), linhaVistoria(doV1), linhaVistoria(emRevisao)] })
    const doGestorNaLista = Object.fromEntries((await listarParaSessao(gestor(), {})).map((v) => [v.id, v.podeEditar]))
    expect(doGestorNaLista).toEqual({ [doGestor.id]: true, [doV1.id]: false, [emRevisao.id]: false })
    expect((await listarParaSessao(vist(), {})).map((v) => [v.id, v.podeEditar])).toEqual([[doV1.id, true]])
  })

  test('vistoriadores para atribuir: só perfil vistoriador e gestores do tenant, sem e-mail', async () => {
    const r = await listarVistoriadores(gestor())
    expect(r.map((x) => x.id).sort()).toEqual([GESTOR, V1, V2].sort())
    expect(JSON.stringify(r)).not.toContain('@')
    expect((await falha(listarVistoriadores(vist())))?.statusCode).toBe(403)
  })
})

describe('gravar o laudo', () => {
  const laudo = (): LaudoVistoria => ({ ambientes: [{ id: 'a1', nome: 'Sala', itens: [{ id: 'i1', nome: 'Porta', campos: ['estado'], estado: 'bom', observacao: '' }] }] })

  test('reatribuir com laudo ainda na fila do aparelho antigo: o PUT volta 403 sem_direito, não 404', async () => {
    // A ameaça é a fila do aparelho: ela só retém (e oferece «Baixar») o que volta com `data.motivo`. Um 404
    // sem motivo é tratado como falha passageira, e o laudo de A ficaria tentando de 5 em 5 minutos para
    // sempre, com o contador de pendências sem zerar e sem como recuperar o texto. As mídias já davam
    // `sem_direito` (gestao-vistoria-midias.test.ts); o laudo, não.
    const v = vistoria()
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    await agirNaVistoria(gestor(), v.id, { acao: 'reatribuir', versao: 1, dados: { vistoriadorId: V2 } })
    expect(await falha(gravarLaudo(vist(V1), v.id, laudo(), 2))).toMatchObject({ statusCode: 403, data: { motivo: 'sem_direito' } })
    // Quem nunca teve a vistoria continua sem saber que ela existe, mesmo com o histórico dela cheio de outro
    // vistoriador: a conferência é pelo id de quem pede, não pela existência de eventos.
    semear()
    const alheia = await criarVistoria(gestor(), { locacaoId: COM_CONTRATO, tipo: 'entrada', vistoriadorId: V1 })
    expect(eventos('criada')).toHaveLength(1)
    expect((await falha(gravarLaudo(vist(V2), alheia.id, laudo(), 1)))?.statusCode).toBe(404)
  })

  test('o vistoriador atribuído grava o rascunho e a versão sobe', async () => {
    const v = vistoria()
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    const r = await gravarLaudo(vist(), v.id, laudo(), 1)
    expect(r.versao).toBe(2)
    expect(linhaDe(v.id).laudo).toEqual(laudo())
  })

  test('escritor errado → 403 (a gestão no rascunho; o vistoriador na revisão)', async () => {
    const rascunho = vistoria()
    const revisao = vistoria({ estado: 'em_revisao' })
    semear({ gestao_vistorias: [linhaVistoria(rascunho), linhaVistoria(revisao)] })
    expect((await falha(gravarLaudo(gestor(), rascunho.id, laudo(), 1)))?.statusCode).toBe(403)
    expect((await falha(gravarLaudo(vist(), revisao.id, laudo(), 1)))?.statusCode).toBe(403)
    expect(linhaDe(rascunho.id).versao).toBe(1)
  })

  test('versão velha → 409', async () => {
    const v = vistoria()
    semear({ gestao_vistorias: [linhaVistoria(v, 3)] })
    expect((await falha(gravarLaudo(vist(), v.id, laudo(), 2)))?.statusCode).toBe(409)
  })

  test('publicada (ou depois) → 409 com a mensagem própria', async () => {
    for (const estado of ['publicada', 'aceita', 'contestada', 'aprovada_por_decurso'] as const) {
      const v = vistoria({ estado, publicadaEm: '2026-12-01T10:00:00.000Z' })
      semear({ gestao_vistorias: [linhaVistoria(v)] })
      expect(await falha(gravarLaudo(gestor(), v.id, laudo(), 1)), estado).toMatchObject({ statusCode: 409, statusMessage: 'Vistoria publicada não pode ser editada.' })
    }
  })

  // A fila do aparelho reenvia o laudo até ouvir uma resposta e trata 409 sem motivo como conflito de versão
  // (a tela pergunta «manter a minha / usar a do servidor»). Publicada, locação encerrada e escritor errado
  // não se resolvem com essa escolha: sem o motivo, o vistoriador escolheria «manter a minha» e voltaria ao
  // mesmo 409, para sempre.
  test('recusas definitivas do laudo levam data.motivo; a de versão não', async () => {
    const pub = vistoria({ estado: 'publicada', publicadaEm: '2026-12-01T10:00:00.000Z' })
    const revisao = vistoria({ estado: 'em_revisao' })
    const velha = vistoria()
    semear({ gestao_vistorias: [linhaVistoria(pub), linhaVistoria(revisao), linhaVistoria(velha, 3)] })
    expect((await falha(gravarLaudo(vist(), pub.id, laudo(), 1)))?.data).toEqual({ motivo: 'publicada' })
    expect((await falha(gravarLaudo(vist(), revisao.id, laudo(), 1)))?.data).toEqual({ motivo: 'sem_direito' })
    expect((await falha(gravarLaudo(vist(), velha.id, laudo(), 2)))?.data).toBeUndefined()
  })

  test('laudo fora do formato → 422 sem gravar', async () => {
    const v = vistoria()
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    expect((await falha(gravarLaudo(vist(), v.id, { ambientes: 'x' }, 1)))?.statusCode).toBe(422)
    expect(linhaDe(v.id).versao).toBe(1)
  })
})

describe('ações', () => {
  test('enviar para revisão: só o atribuído; vira em_revisao com evento e auditoria', async () => {
    const v = vistoria()
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    expect((await falha(agirNaVistoria(gestor(), v.id, { acao: 'enviarRevisao', versao: 1 })))?.statusCode).toBe(403)
    const r = await agirNaVistoria(vist(), v.id, { acao: 'enviarRevisao', versao: 1 })
    expect(r).toMatchObject({ estado: 'em_revisao', versao: 2 })
    expect(eventos('enviada_revisao')).toHaveLength(1)
    expect(auditoria()).toEqual([expect.objectContaining({ alvo_tipo: 'locacao', alvo_id: COM_CONTRATO })])
  })

  test('devolver exige motivo', async () => {
    const v = vistoria({ estado: 'em_revisao' })
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    expect((await falha(agirNaVistoria(gestor(), v.id, { acao: 'devolver', versao: 1, dados: { motivo: '  ' } })))?.statusCode).toBe(422)
    expect(linhaDe(v.id).estado).toBe('em_revisao')
  })

  test('versão velha na ação → 409', async () => {
    const v = vistoria({ estado: 'em_revisao' })
    semear({ gestao_vistorias: [linhaVistoria(v, 2)] })
    expect((await falha(agirNaVistoria(gestor(), v.id, { acao: 'devolver', versao: 1, dados: { motivo: 'x' } })))?.statusCode).toBe(409)
  })

  test('ação desconhecida → 422', async () => {
    const v = vistoria()
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    expect((await falha(agirNaVistoria(gestor(), v.id, { acao: '__proto__', versao: 1 })))?.statusCode).toBe(422)
  })

  test('reatribuir: o antigo perde o acesso, o novo passa a ver', async () => {
    const v = vistoria()
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    expect((await falha(agirNaVistoria(vist(), v.id, { acao: 'reatribuir', versao: 1, dados: { vistoriadorId: V2 } })))?.statusCode).toBe(403)
    await agirNaVistoria(gestor(), v.id, { acao: 'reatribuir', versao: 1, dados: { vistoriadorId: V2 } })
    expect((await falha(obterParaSessao(vist(V1), v.id)))?.statusCode).toBe(404)
    expect((await obterParaSessao(vist(V2), v.id)).id).toBe(v.id)
    expect(eventos('reatribuida')[0]!.dados).toEqual({ de: V1, para: V2, laudoSha256: HASH })
  })

  test('reatribuir para quem não é vistoriador do tenant → 422', async () => {
    const v = vistoria()
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    const e = await falha(agirNaVistoria(gestor(), v.id, { acao: 'reatribuir', versao: 1, dados: { vistoriadorId: V_OUTRO_TENANT } }))
    expect(e?.statusCode).toBe(422)
  })
})

describe('publicar', () => {
  const MSG = 'O inquilino precisa ativar a Área do Cliente antes da publicação.'

  test.each([
    ['sem vínculo de inquilino', {}],
    ['cliente que nunca entrou', { portal_users: [clientePortal({ first_login_at: null })], gestao_portal_vinculos: [vinculoInquilino()] }],
    ['cliente desativado', { portal_users: [clientePortal({ active: false })], gestao_portal_vinculos: [vinculoInquilino()] }],
    ['vínculo de inquilino de outra locação', { portal_users: [clientePortal()], gestao_portal_vinculos: [vinculoInquilino(SEM_CONTRATO)] }],
  ])('%s → 409 e nada muda', async (_nome, extra) => {
    const v = vistoria({ estado: 'em_revisao' })
    semear({ gestao_vistorias: [linhaVistoria(v)], ...(extra as Record<string, Record<string, unknown>[]>) })
    expect(await falha(agirNaVistoria(gestor(), v.id, { acao: 'publicar', versao: 1 }))).toMatchObject({ statusCode: 409, statusMessage: MSG })
    expect(linhaDe(v.id)).toMatchObject({ estado: 'em_revisao', versao: 1 })
  })

  test('quem não pode publicar recebe 403 antes de saber do inquilino', async () => {
    const v = vistoria()
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    // vistoriador sem `publicarVistoria` (padrão) tentando publicar direto do rascunho
    expect((await falha(agirNaVistoria(vist(), v.id, { acao: 'publicar', versao: 1 })))?.statusCode).toBe(403)
  })

  test('entrada publicada marca a locação (etapa 6) e audita', async () => {
    const v = vistoria({ estado: 'em_revisao' })
    semear({ gestao_vistorias: [linhaVistoria(v)], portal_users: [clientePortal()], gestao_portal_vinculos: [vinculoInquilino()] })
    const r = await agirNaVistoria(gestor(), v.id, { acao: 'publicar', versao: 1 })
    expect(r.estado).toBe('publicada')
    const loc = m.tabelas.gestao_locacoes!.find((l) => l.id === COM_CONTRATO && l.tenant_id === T)!
    expect((loc.dados as Locacao).vistoriaEntradaPublicada).toEqual({ vistoriaId: v.id, publicadaEm: linhaDe(v.id).publicada_em })
    expect(loc.versao).toBe(2)
    expect(eventos('publicada')).toHaveLength(1)
  })

  test('conflito de versão da locação: tenta de novo uma vez e marca', async () => {
    const v = vistoria({ estado: 'em_revisao' })
    semear({ gestao_vistorias: [linhaVistoria(v)], portal_users: [clientePortal()], gestao_portal_vinculos: [vinculoInquilino()] })
    let conflitos = 1
    const db = {
      ...m.db,
      from: (t: string) => {
        const q = m.db.from(t)
        if (t !== 'gestao_locacoes') return q
        const update = q.update
        q.update = (patch: Record<string, unknown>) => {
          // Outra pessoa grava a locação entre a leitura e a escrita: a primeira tentativa não acha a versão.
          if (conflitos-- > 0) {
            const linha = m.tabelas.gestao_locacoes!.find((l) => l.id === COM_CONTRATO && l.tenant_id === T)!
            linha.versao = (linha.versao as number) + 1
          }
          return update(patch)
        }
        return q
      },
    }
    await agirNaVistoria(ctx(GESTOR, 'dono', db), v.id, { acao: 'publicar', versao: 1 })
    const loc = m.tabelas.gestao_locacoes!.find((l) => l.id === COM_CONTRATO && l.tenant_id === T)!
    expect((loc.dados as Locacao).vistoriaEntradaPublicada?.vistoriaId).toBe(v.id)
    expect(loc.versao).toBe(3)
  })
})

/** Banco cuja escrita em `gestao_locacoes` falha `vezes` vezes (conflito de versão ou erro), depois volta ao normal. */
function locacaoInstavel(vezes: number, modo: 'conflito' | 'erro') {
  let restantes = vezes
  return {
    ...m.db,
    from: (t: string) => {
      const q = m.db.from(t)
      if (t !== 'gestao_locacoes') return q
      const update = q.update
      q.update = (patch: Record<string, unknown>) => {
        if (restantes-- <= 0) return update(patch)
        if (modo === 'erro') return { eq: () => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: null, error: { message: 'banco fora' } }) }) }) }) }
        const linha = m.tabelas.gestao_locacoes!.find((l) => l.id === COM_CONTRATO && l.tenant_id === T)!
        linha.versao = (linha.versao as number) + 1
        return update(patch)
      }
      return q
    },
  }
}
const refEntrada = () => (m.tabelas.gestao_locacoes!.find((l) => l.id === COM_CONTRATO && l.tenant_id === T)!.dados as Locacao).vistoriaEntradaPublicada

describe('achados da revisão', () => {
  // I1: publicada não volta a «publicar»; se a marca na locação não pegou, quem abre a vistoria pela gestão
  // a refaz. Sem isso a etapa 6 (ou o encerramento) ficaria travada para sempre.
  test('marca que falhou duas vezes é refeita quando a gestão abre a vistoria', async () => {
    const v = vistoria({ estado: 'em_revisao' })
    semear({ gestao_vistorias: [linhaVistoria(v)], portal_users: [clientePortal()], gestao_portal_vinculos: [vinculoInquilino()] })
    // Quatro conflitos: as duas tentativas do publicar e as duas da releitura com que o publicar responde.
    await agirNaVistoria(ctx(GESTOR, 'dono', locacaoInstavel(4, 'conflito')), v.id, { acao: 'publicar', versao: 1 })
    expect(refEntrada()).toBeUndefined()
    await obterParaSessao(gestor(), v.id)
    expect(refEntrada()?.vistoriaId).toBe(v.id)
  })

  test('erro do banco ao marcar a locação não transforma a publicação em 500', async () => {
    const v = vistoria({ estado: 'em_revisao' })
    semear({ gestao_vistorias: [linhaVistoria(v)], portal_users: [clientePortal()], gestao_portal_vinculos: [vinculoInquilino()] })
    const r = await agirNaVistoria(ctx(GESTOR, 'dono', locacaoInstavel(5, 'erro')), v.id, { acao: 'publicar', versao: 1 })
    expect(r.estado).toBe('publicada')
  })

  test('a gestão não sobrescreve a marca de outra vistoria ao abrir', async () => {
    const antiga = vistoria({ estado: 'aceita', publicadaEm: '2026-01-02T10:00:00.000Z' })
    const loc = { ...locacao(COM_CONTRATO, true), vistoriaEntradaPublicada: { vistoriaId: '99999999-9999-4999-8999-999999999999', publicadaEm: '2026-01-01T10:00:00.000Z' } }
    semear({ gestao_vistorias: [linhaVistoria(antiga)] })
    m.tabelas.gestao_locacoes = [linhaLocacao(loc)]
    await obterParaSessao(gestor(), antiga.id)
    expect(refEntrada()?.vistoriaId).toBe('99999999-9999-4999-8999-999999999999')
  })

  // M1
  test('locação encerrada ou arquivada trava laudo e ações da vistoria', async () => {
    for (const extra of [{ status: 'Encerrada' as const }, { arquivado: true }]) {
      const v = vistoria()
      semear({ gestao_vistorias: [linhaVistoria(v)] })
      m.tabelas.gestao_locacoes = [linhaLocacao({ ...locacao(COM_CONTRATO, true), ...extra })]
      expect(await falha(gravarLaudo(vist(), v.id, v.laudo, 1))).toMatchObject({ statusCode: 409, data: { motivo: 'locacao_encerrada' } })
      expect((await falha(agirNaVistoria(vist(), v.id, { acao: 'enviarRevisao', versao: 1 })))?.statusCode).toBe(409)
    }
  })

  // M3
  test('gestor «só os meus» enxerga a vistoria atribuída a ele mesmo em locação de outro corretor', async () => {
    const v = vistoria({ vistoriadorId: GESTOR })
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    const recepcao = ctx(GESTOR, 'recepcao') as unknown as { matriz: Record<string, Record<string, string>> }
    recepcao.matriz.verTodos!.recepcao = 'proprio'
    expect((await obterParaSessao(recepcao as never, v.id)).id).toBe(v.id)
    expect((await listarParaSessao(recepcao as never, {})).map((x) => x.id)).toEqual([v.id])
  })

  // M5
  test('convite não aceito não recebe vistoria nem aparece no seletor', async () => {
    const PENDENTE = '20000000-0000-4000-8000-000000000009'
    semear()
    m.tabelas.gestao_members!.push({ ...membro(PENDENTE, 'vistoriador', 'Convite Pendente'), user_id: null, invite_expires_at: '2099-01-01T00:00:00Z' })
    expect((await listarVistoriadores(gestor())).map((x) => x.id)).not.toContain(PENDENTE)
    expect((await falha(criarVistoria(gestor(), { locacaoId: SEM_CONTRATO, tipo: 'entrada', vistoriadorId: PENDENTE })))?.statusCode).toBe(422)
  })

  // M6
  test('segunda vistoria do mesmo tipo na locação é recusada enquanto a primeira vale', async () => {
    await criarVistoria(gestor(), { locacaoId: SEM_CONTRATO, tipo: 'entrada', vistoriadorId: V1 })
    const e = await falha(criarVistoria(gestor(), { locacaoId: SEM_CONTRATO, tipo: 'entrada', vistoriadorId: V2 }))
    expect(e).toMatchObject({ statusCode: 409, statusMessage: 'Esta locação já tem uma vistoria de entrada.' })
  })
})

describe('endpoints', () => {
  let corpo: unknown
  let params: Record<string, string>
  let query: Record<string, unknown>

  beforeEach(() => {
    fronteira.flag = true
    fronteira.ctx = gestor()
    corpo = {}
    params = {}
    query = {}
    vi.stubGlobal('defineEventHandler', (fn: unknown) => fn)
    vi.stubGlobal('readBody', async () => corpo)
    vi.stubGlobal('getQuery', () => query)
    vi.stubGlobal('idDeRota', idDeRota)
    vi.stubGlobal('getRouterParam', (_e: unknown, k: string) => params[k])
  })

  /* eslint-disable @typescript-eslint/no-explicit-any */
  type Handler = (e: unknown) => Promise<any>
  const ROTAS: Record<string, () => Promise<{ default: unknown }>> = {
    'vistorias.get': () => import('~~/server/api/gestao/vistorias.get'),
    'vistorias.post': () => import('~~/server/api/gestao/vistorias.post'),
    'vistoriadores.get': () => import('~~/server/api/gestao/vistorias/vistoriadores.get'),
    '[id].get': () => import('~~/server/api/gestao/vistorias/[id].get'),
    '[id]/laudo.put': () => import('~~/server/api/gestao/vistorias/[id]/laudo.put'),
    '[id]/acoes.post': () => import('~~/server/api/gestao/vistorias/[id]/acoes.post'),
  }
  const rota = async (k: string) => (await ROTAS[k]!()).default as Handler
  const codigo = (p: Promise<unknown>) => p.then(() => 200, (e) => e.statusCode as number)

  test('sem a flag `vistorias`: 404 em todos, sem tocar no banco — inclusive com id malformado', async () => {
    fronteira.flag = false
    for (const id of ['11111111-1111-4111-8111-111111111111', '../x']) {
      params = { id }
      for (const k of Object.keys(ROTAS)) expect(await codigo((await rota(k))({})), `${k} ${id}`).toBe(404)
    }
    expect(m.consultas).toHaveLength(0)
  })

  test('com a flag, o fluxo passa pelo serviço', async () => {
    corpo = { locacaoId: SEM_CONTRATO, tipo: 'entrada', vistoriadorId: V1 }
    const criada = await (await rota('vistorias.post'))({})
    params = { id: criada.id }
    expect((await (await rota('[id].get'))({})).id).toBe(criada.id)
    expect(await (await rota('vistorias.get'))({})).toHaveLength(1)
    fronteira.ctx = vist()
    corpo = { laudo: criada.laudo, versao: 1 }
    expect((await (await rota('[id]/laudo.put'))({})).versao).toBe(2)
    corpo = { acao: 'enviarRevisao', versao: 2 }
    expect((await (await rota('[id]/acoes.post'))({})).estado).toBe('em_revisao')
  })

  test('recursos/vistorias diz à tela se o módulo está ligado, sem cache (o suporte liga e vale na hora)', async () => {
    const headers: Record<string, string> = {}
    vi.stubGlobal('setHeader', (_e: unknown, k: string, v: string) => void (headers[k] = v))
    const h = (await import('~~/server/api/gestao/recursos/vistorias.get')).default as Handler
    expect(await h({})).toEqual({ ativo: true })
    fronteira.flag = false
    expect(await h({})).toEqual({ ativo: false })
    expect(headers['Cache-Control']).toBe('no-store')
  })

  test('id malformado é 400 antes de qualquer consulta', async () => {
    params = { id: '../x' }
    for (const k of ['[id].get', '[id]/laudo.put', '[id]/acoes.post']) expect(await codigo((await rota(k))({})), k).toBe(400)
    expect(m.consultas).toHaveLength(0)
  })
})

describe('e-mail de publicação', () => {
  beforeEach(() => {
    aviso.chamadas = []
    aviso.enviado = true
  })
  const comInquilino = (v: VistoriaModulo) => semear({ gestao_vistorias: [linhaVistoria(v)], portal_users: [clientePortal()], gestao_portal_vinculos: [vinculoInquilino()] })

  test('publicar avisa o inquilino depois de gravar; e-mail que falha não desfaz a publicação', async () => {
    const v = vistoria({ estado: 'em_revisao' })
    comInquilino(v)
    aviso.enviado = false
    const r = await agirNaVistoria(gestor(), v.id, { acao: 'publicar', versao: 1 })
    expect(r.estado).toBe('publicada')
    expect(aviso.chamadas).toEqual([{ id: v.id, estado: 'publicada' }])
  })

  test('reenviarEmail com prazo aberto → 409 e não envia', async () => {
    const v = vistoria({ estado: 'publicada', publicadaEm: '2026-12-02T12:00:00.000Z', emailEnviadoEm: '2026-12-02T12:00:01.000Z', prazoAte: '2026-12-07T12:00:01.000Z' })
    comInquilino(v)
    expect((await falha(agirNaVistoria(gestor(), v.id, { acao: 'reenviarEmail', versao: 1 })))?.statusCode).toBe(409)
    expect(aviso.chamadas).toHaveLength(0)
  })

  test('reenviarEmail com prazo nulo envia; se o provedor falhar de novo, 502', async () => {
    const v = vistoria({ estado: 'publicada', publicadaEm: '2026-12-02T12:00:00.000Z' })
    comInquilino(v)
    await agirNaVistoria(gestor(), v.id, { acao: 'reenviarEmail', versao: 1 })
    expect(aviso.chamadas).toHaveLength(1)
    aviso.enviado = false
    expect((await falha(agirNaVistoria(gestor(), v.id, { acao: 'reenviarEmail', versao: 1 })))?.statusCode).toBe(502)
  })

  test('reenviarEmail: vistoriador sem permissão de publicar → 403; vistoria não publicada → 409', async () => {
    const pub = vistoria({ estado: 'publicada', publicadaEm: '2026-12-02T12:00:00.000Z' })
    const rev = vistoria({ estado: 'em_revisao' })
    semear({ gestao_vistorias: [linhaVistoria(pub), linhaVistoria(rev)] })
    expect((await falha(agirNaVistoria(vist(), pub.id, { acao: 'reenviarEmail', versao: 1 })))?.statusCode).toBe(403)
    expect((await falha(agirNaVistoria(gestor(), rev.id, { acao: 'reenviarEmail', versao: 1 })))?.statusCode).toBe(409)
    expect(aviso.chamadas).toHaveLength(0)
  })
})

describe('botões que a resposta traz', () => {
  // A sessão do painel não tem o id do membro: sem isto a tela não saberia se é a vistoriadora atribuída, e
  // ofereceria «editar» ou «publicar» para quem leva 403 (ou esconderia de quem pode).
  test('o vistoriador atribuído edita e envia o rascunho; a gestão só vê reatribuir', async () => {
    const v = vistoria()
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    expect(await obterParaSessao(vist(), v.id)).toMatchObject({ podeEditar: true, acoes: ['enviarRevisao'] })
    expect(await obterParaSessao(gestor(), v.id)).toMatchObject({ podeEditar: false, acoes: ['reatribuir'] })
    // E o servidor recusa o que a tela não oferece: publicar o rascunho ainda em campo.
    expect((await falha(agirNaVistoria(gestor(), v.id, { acao: 'publicar', versao: 1 })))?.statusCode).toBe(403)
    expect(linhaDe(v.id).estado).toBe('rascunho')
  })

  test('em revisão os papéis se invertem, e a gravação devolve os botões do estado novo', async () => {
    const v = vistoria({ estado: 'em_revisao' })
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    expect(await obterParaSessao(vist(), v.id)).toMatchObject({ podeEditar: false, acoes: [] })
    const r = await agirNaVistoria(gestor(), v.id, { acao: 'devolver', versao: 1, dados: { motivo: 'Refazer a sala.' } })
    expect(r).toMatchObject({ estado: 'devolvida', podeEditar: false, acoes: ['reatribuir'] })
  })

  test('locação encerrada: nenhum botão, como o 409 que o servidor daria', async () => {
    const v = vistoria({ estado: 'em_revisao' })
    semear({ gestao_vistorias: [linhaVistoria(v)], gestao_locacoes: [linhaLocacao({ ...locacao(COM_CONTRATO, true), status: 'Encerrada' })] })
    expect(await obterParaSessao(gestor(), v.id)).toMatchObject({ podeEditar: false, acoes: [] })
  })
})

describe('adendo', () => {
  /**
   * O adendo é a resposta da imobiliária à contestação: corrige campos de itens SEM tocar o laudo publicado, que é
   * a prova do que foi entregue. A ameaça é o adendo virar edição do original (o «ver original» do portal passaria
   * a mostrar o corrigido) ou sair sem nova ciência (o inquilino ficaria preso a uma correção que nunca leu).
   */
  const PUBLICADA_EM = '2026-12-02T10:00:00.000Z'
  function contestada(o: Partial<VistoriaModulo> = {}) {
    return vistoria({ estado: 'contestada', publicadaEm: PUBLICADA_EM, emailEnviadoEm: PUBLICADA_EM, prazoAte: '2026-12-07T10:00:00.000Z', ...o })
  }
  const cenario = (v: VistoriaModulo) =>
    semear({ gestao_vistorias: [linhaVistoria(v)], portal_users: [clientePortal()], gestao_portal_vinculos: [vinculoInquilino()] })
  const itemDe = (v: VistoriaModulo) => v.laudo.ambientes[0]!.itens.find((i) => i.campos.includes('estado'))!
  const correcao = (v: VistoriaModulo, o: Record<string, unknown> = {}) => ({
    itemId: itemDe(v).id,
    campos: { estado: 'regular' },
    justificativa: 'A foto da contestação mostra a mancha que o laudo não registrou.',
    ...o,
  })
  const adendo = (v: VistoriaModulo, correcoes: unknown[], versao = 1, quem = gestor()) =>
    agirNaVistoria(quem, v.id, { acao: 'publicarAdendo', versao, dados: { correcoes } })

  beforeEach(() => {
    aviso.chamadas = []
    aviso.enviado = true
  })

  test('só em vistoria contestada: 409 em qualquer outro estado', async () => {
    for (const estado of ['em_revisao', 'publicada', 'aceita', 'aprovada_por_decurso', 'substituida'] as const) {
      const v = contestada({ estado })
      cenario(v)
      const e = await falha(adendo(v, [correcao(v)]))
      expect(e?.statusCode, estado).toBe(409)
      expect(linhaDe(v.id).adendos, estado).toEqual([])
    }
  })

  test('locação encerrada: o adendo responde à contestação da saída, se o prazo couber no acesso do inquilino', async () => {
    // A contestação da saída decide a caução. Travar o adendo deixava o laudo contestado para sempre. Mas o adendo
    // abre 5 dias de ciência: perto do 90º dia depois do encerramento, o inquilino perderia a Área do Cliente com
    // o prazo correndo, e o decurso valeria sobre uma correção que ele não consegue ler.
    const diasAtras = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    const encerrada = (dias: number) => linhaLocacao({ ...locacao(COM_CONTRATO, true), status: 'Encerrada', encerradaEm: diasAtras(dias) })
    const v = contestada()
    cenario(v)
    m.tabelas.gestao_locacoes = [encerrada(10)]
    expect(await adendo(v, [correcao(v)])).toMatchObject({ estado: 'publicada' })

    const w = contestada()
    cenario(w)
    m.tabelas.gestao_locacoes = [encerrada(88)]
    expect(await obterParaSessao(gestor(), w.id)).toMatchObject({ acoes: [] })
    expect(await falha(adendo(w, [correcao(w)]))).toMatchObject({ statusCode: 409, statusMessage: MSG_FIM_DO_ACESSO })
    expect(linhaDe(w.id)).toMatchObject({ estado: 'contestada', adendos: [] })
  })

  test('vistoriador não publica adendo, nem o da vistoria que fez', async () => {
    const v = contestada()
    cenario(v)
    // Ele enxerga a vistoria (é a dele), então a recusa é 403 da máquina de estados, e nada é gravado.
    expect((await falha(adendo(v, [correcao(v)], 1, vist())))?.statusCode).toBe(403)
    expect(linhaDe(v.id)).toMatchObject({ estado: 'contestada', adendos: [] })
  })

  test('não altera a coluna laudo: o adendo fica à parte e o vigente mostra a correção', async () => {
    const v = contestada()
    cenario(v)
    const antes = structuredClone(linhaDe(v.id).laudo)
    const r = await adendo(v, [correcao(v)])
    expect(linhaDe(v.id).laudo).toEqual(antes)
    expect(r.laudo).toEqual(antes)
    const gravado = linhaDe(v.id).adendos as { numero: number; correcoes: { itemId: string; campos: unknown }[] }[]
    expect(gravado).toEqual([expect.objectContaining({ numero: 1, correcoes: [expect.objectContaining({ itemId: itemDe(v).id, campos: { estado: 'regular' } })] })])
    expect(itemDe(v).estado).not.toBe('regular')
  })

  test('numero é sequencial: o segundo adendo é o 2', async () => {
    const v = contestada({
      adendos: [{ id: gerarId(), numero: 1, publicadoEm: '2026-12-03T10:00:00.000Z', correcoes: [] }],
    })
    cenario(v)
    await adendo(v, [correcao(v)])
    expect((linhaDe(v.id).adendos as { numero: number }[]).map((a) => a.numero)).toEqual([1, 2])
  })

  test('reabre o ciclo: publicada, publicadoEm do adendo, e-mail ao inquilino e prazo novo só pelo e-mail', async () => {
    const v = contestada()
    cenario(v)
    const antes = Date.now()
    await adendo(v, [correcao(v)])
    const l = linhaDe(v.id)
    // A publicação do laudo continua a original; o adendo leva a data dele.
    expect(l).toMatchObject({ estado: 'publicada', publicada_em: PUBLICADA_EM, email_enviado_em: null, prazo_ate: null, versao: 2 })
    const publicadoEm = Date.parse((l.adendos as { publicadoEm: string }[])[0]!.publicadoEm)
    expect(publicadoEm).toBeGreaterThanOrEqual(antes)
    // O e-mail (mockado aqui; o real grava o prazo) é chamado com a vistoria já publicada de novo.
    expect(aviso.chamadas).toEqual([{ id: v.id, estado: 'publicada' }])
    expect(eventos('adendo_publicado')).toEqual([expect.objectContaining({ tenant_id: T, vistoria_id: v.id, ator_member_id: GESTOR, dados: { numero: 1, laudoSha256: HASH, adendosSha256: HASH } })])
    expect(auditoria()).toEqual([expect.objectContaining({ alvo_id: COM_CONTRATO })])
  })

  test('inquilino sem Área do Cliente ativa: 409, como na publicação (o prazo novo não teria quem cumprir)', async () => {
    const v = contestada()
    semear({ gestao_vistorias: [linhaVistoria(v)], portal_users: [clientePortal({ active: false })], gestao_portal_vinculos: [vinculoInquilino()] })
    const e = await falha(adendo(v, [correcao(v)]))
    expect(e).toMatchObject({ statusCode: 409 })
    expect(linhaDe(v.id)).toMatchObject({ estado: 'contestada', adendos: [] })
  })

  test.each([
    ['item fora do laudo', (v: VistoriaModulo) => [correcao(v, { itemId: 'item-que-nao-existe' })]],
    ['item repetido', (v: VistoriaModulo) => [correcao(v), correcao(v)]],
    ['nenhuma correção', () => []],
    ['correção sem campo', (v: VistoriaModulo) => [correcao(v, { campos: {} })]],
    ['sem justificativa', (v: VistoriaModulo) => [correcao(v, { justificativa: '  ' })]],
    ['campo que o item não usa', (v: VistoriaModulo) => [correcao(v, { itemId: v.laudo.ambientes.flatMap((a) => a.itens).find((i) => !i.campos.includes('leitura'))!.id, campos: { leitura: 12 } })]],
    ['valor fora da lista', (v: VistoriaModulo) => [correcao(v, { campos: { estado: 'otimo-demais' } })]],
  ])('%s → 422 e nada gravado', async (_nome, correcoes) => {
    const v = contestada()
    cenario(v)
    const e = await falha(adendo(v, correcoes(v)))
    expect(e?.statusCode).toBe(422)
    // A recusa tem de vir da validação do adendo, não de a ação não existir.
    expect(e?.statusMessage).not.toBe('Ação desconhecida.')
    expect(linhaDe(v.id)).toMatchObject({ estado: 'contestada', adendos: [], versao: 1 })
    expect(aviso.chamadas).toEqual([])
  })

  test('versão velha: 409 e nada gravado', async () => {
    const v = contestada()
    cenario(v)
    expect((await falha(adendo(v, [correcao(v)], 7)))?.statusCode).toBe(409)
    expect(linhaDe(v.id).adendos).toEqual([])
  })

  test('a resposta da gestão traz a ação quando a vistoria está contestada', async () => {
    const v = contestada()
    cenario(v)
    expect((await obterParaSessao(gestor(), v.id)).acoes).toContain('publicarAdendo')
  })
})

describe('nova vistoria vinculada', () => {
  /**
   * A outra resposta à contestação: o laudo é refeito em campo, inteiro, e a original sai de cena só quando a
   * nova é publicada. As ameaças: duas vistorias do mesmo tipo valendo ao mesmo tempo (dois prazos, duas marcas
   * na locação), uma vinculada pendurada em vistoria de outra locação ou imobiliária, e a original corrigida por
   * adendo enquanto a nova está em campo (a nova publicaria por cima de uma correção que o inquilino já aceitou).
   */
  const PUB = '2026-12-02T10:00:00.000Z'
  const contestada = (o: Partial<VistoriaModulo> = {}) =>
    vistoria({ estado: 'contestada', publicadaEm: PUB, emailEnviadoEm: PUB, prazoAte: '2026-12-07T10:00:00.000Z', ...o })
  const comInquilino = (vs: VistoriaModulo[], extra: Record<string, Record<string, unknown>[]> = {}) =>
    semear({ gestao_vistorias: vs.map((v) => linhaVistoria(v)), portal_users: [clientePortal()], gestao_portal_vinculos: [vinculoInquilino()], ...extra })
  const pedido = (origemId: string, o: Record<string, unknown> = {}) => ({ locacaoId: COM_CONTRATO, tipo: 'entrada', vistoriadorId: V1, origemId, ...o })

  beforeEach(() => {
    aviso.chamadas = []
    aviso.enviado = true
  })

  test('só a partir de vistoria contestada: 409 e nada gravado', async () => {
    for (const estado of ['rascunho', 'em_revisao', 'publicada', 'aceita', 'aprovada_por_decurso', 'substituida'] as const) {
      const o = contestada({ estado })
      comInquilino([o])
      const e = await falha(criarVistoria(gestor(), pedido(o.id)))
      expect(e, estado).toMatchObject({ statusCode: 409, statusMessage: 'Só a vistoria contestada pode ser refeita por uma nova vistoria vinculada.' })
      expect(m.tabelas.gestao_vistorias, estado).toHaveLength(1)
    }
  })

  test('origem de outra locação ou de outra imobiliária é 404; de outro tipo, 422', async () => {
    const deOutraLocacao = contestada({ locacaoId: SEM_CONTRATO })
    const deOutroTenant = contestada()
    const saida = contestada({ tipo: 'saida' })
    semear({ gestao_vistorias: [linhaVistoria(deOutraLocacao), linhaVistoria(deOutroTenant, 1, OUTRO_TENANT), linhaVistoria(saida)] })
    expect(await falha(criarVistoria(gestor(), pedido(deOutraLocacao.id)))).toMatchObject({ statusCode: 404, statusMessage: 'Vistoria de origem não encontrada.' })
    expect(await falha(criarVistoria(gestor(), pedido(deOutroTenant.id)))).toMatchObject({ statusCode: 404, statusMessage: 'Vistoria de origem não encontrada.' })
    expect(await falha(criarVistoria(gestor(), pedido(saida.id)))).toMatchObject({ statusCode: 422, statusMessage: 'A nova vistoria vinculada é do mesmo tipo da original.' })
    expect(await falha(criarVistoria(gestor(), pedido('nao-e-uuid')))).toMatchObject({ statusCode: 404 })
    expect(m.tabelas.gestao_vistorias).toHaveLength(3)
  })

  test('nasce do laudo vigente da original, com ids novos, apontando para ela', async () => {
    const o = contestada({ entradaId: null })
    const item = o.laudo.ambientes[0]!.itens.find((i) => i.campos.includes('estado'))!
    item.estado = 'bom'
    o.adendos = [{ id: gerarId(), numero: 1, publicadoEm: '2026-12-03T10:00:00.000Z', correcoes: [{ itemId: item.id, campos: { estado: 'regular' }, justificativa: 'x' }] }]
    comInquilino([o])
    const r = await criarVistoria(gestor(), pedido(o.id))
    expect(r.estado).toBe('rascunho')
    expect(linhaDe(r.id)).toMatchObject({ origem_id: o.id, tipo: 'entrada', tenant_id: T })
    const copia = r.laudo.ambientes[0]!.itens.find((i) => i.nome === item.nome)!
    // O ponto de partida é o que vale hoje (com o adendo), e o vistoriador confere em campo.
    expect(copia.estado).toBe('regular')
    expect(copia.id).not.toBe(item.id)
    expect(r.laudo.ambientes[0]!.id).not.toBe(o.laudo.ambientes[0]!.id)
    expect(eventos('criada').at(-1)!.dados).toMatchObject({ origemId: o.id })
  })

  test('saída vinculada mantém a entrada da original e a referência de cada item', async () => {
    const entrada = vistoria({ estado: 'aceita', publicadaEm: '2026-01-02T10:00:00.000Z' })
    const o = contestada({ tipo: 'saida', entradaId: entrada.id })
    o.laudo.ambientes[0]!.itens[0]!.refEntradaId = entrada.laudo.ambientes[0]!.itens[0]!.id
    comInquilino([entrada, o])
    const r = await criarVistoria(gestor(), pedido(o.id, { tipo: 'saida' }))
    expect(linhaDe(r.id).entrada_id).toBe(entrada.id)
    expect(r.laudo.ambientes[0]!.itens[0]!.refEntradaId).toBe(entrada.laudo.ambientes[0]!.itens[0]!.id)
  })

  test('uma vinculada por vez: a segunda é 409', async () => {
    const o = contestada()
    comInquilino([o])
    await criarVistoria(gestor(), pedido(o.id))
    expect(await falha(criarVistoria(gestor(), pedido(o.id)))).toMatchObject({ statusCode: 409, statusMessage: 'Esta locação já tem uma vistoria de entrada.' })
  })

  test('sem `origemId`, a contestada ainda conta: não nasce uma segunda entrada solta', async () => {
    comInquilino([contestada()])
    expect((await falha(criarVistoria(gestor(), { locacaoId: COM_CONTRATO, tipo: 'entrada', vistoriadorId: V1 })))?.statusCode).toBe(409)
  })

  test('publicada a vinculada, a original vira substituída e a locação aponta para a nova', async () => {
    const o = contestada()
    const nova = vistoria({ estado: 'em_revisao', origemId: o.id, publicadaEm: null })
    comInquilino([o, nova])
    const r = await agirNaVistoria(gestor(), nova.id, { acao: 'publicar', versao: 1 })
    expect(r.estado).toBe('publicada')
    expect(linhaDe(o.id)).toMatchObject({ estado: 'substituida', versao: 2 })
    expect(eventos('substituida')).toEqual([expect.objectContaining({ vistoria_id: o.id, tenant_id: T, dados: { por: nova.id, laudoSha256: HASH } })])
    const loc = m.tabelas.gestao_locacoes!.find((l) => l.id === COM_CONTRATO && l.tenant_id === T)!
    expect((loc.dados as Locacao).vistoriaEntradaPublicada?.vistoriaId).toBe(nova.id)
  })

  test('a original deixou de estar contestada (adendo publicado antes): a vinculada não publica', async () => {
    const o = contestada({ estado: 'publicada' })
    const nova = vistoria({ estado: 'em_revisao', origemId: o.id })
    comInquilino([o, nova])
    const e = await falha(agirNaVistoria(gestor(), nova.id, { acao: 'publicar', versao: 1 }))
    expect(e).toMatchObject({ statusCode: 409, statusMessage: 'A vistoria original não está mais contestada: esta nova vistoria não tem mais o que substituir.' })
    expect(linhaDe(nova.id)).toMatchObject({ estado: 'em_revisao', versao: 1 })
    expect(linhaDe(o.id)).toMatchObject({ estado: 'publicada', versao: 1 })
  })

  test('o vistoriador que publica direto não publica a vinculada: trocar o laudo contestado é da gestão', async () => {
    const o = contestada()
    const nova = vistoria({ origemId: o.id })
    comInquilino([o, nova])
    const v = vist() as unknown as { matriz: Record<string, Record<string, string>> }
    v.matriz.publicarVistoria!.vistoriador = 'sim'
    const e = await falha(agirNaVistoria(v as never, nova.id, { acao: 'publicar', versao: 1 }))
    expect(e).toMatchObject({ statusCode: 403 })
    expect(linhaDe(nova.id)).toMatchObject({ estado: 'rascunho', versao: 1 })
    expect(linhaDe(o.id)).toMatchObject({ estado: 'contestada', versao: 1 })
  })

  test('com a vinculada em campo, a original não recebe adendo', async () => {
    const o = contestada()
    const item = o.laudo.ambientes[0]!.itens.find((i) => i.campos.includes('estado'))!
    comInquilino([o, vistoria({ origemId: o.id })])
    const e = await falha(agirNaVistoria(gestor(), o.id, { acao: 'publicarAdendo', versao: 1, dados: { correcoes: [{ itemId: item.id, campos: { estado: 'ruim' }, justificativa: 'x' }] } }))
    expect(e).toMatchObject({ statusCode: 409, statusMessage: 'Há uma nova vistoria vinculada em andamento para esta vistoria. Publique-a, ou responda pelo adendo antes de criá-la.' })
    expect(linhaDe(o.id)).toMatchObject({ estado: 'contestada', versao: 1 })
  })

  test('a gestão vê a ligação dos dois lados', async () => {
    const o = contestada()
    comInquilino([o])
    const nova = await criarVistoria(gestor(), pedido(o.id))
    expect(await obterParaSessao(gestor(), o.id)).toMatchObject({ origemId: null, vinculadaId: nova.id })
    expect(await obterParaSessao(gestor(), nova.id)).toMatchObject({ origemId: o.id, vinculadaId: null })
  })
})

describe('saída comparada com a entrada', () => {
  const PUB = '2026-01-02T10:00:00.000Z'

  test('nasce do laudo VIGENTE da entrada: a correção do adendo aparece na saída', async () => {
    const entrada = vistoria({ estado: 'aceita', publicadaEm: PUB })
    const item = entrada.laudo.ambientes[0]!.itens.find((i) => i.campos.includes('material'))!
    item.material = 'madeira'
    entrada.adendos = [{ id: gerarId(), numero: 1, publicadoEm: '2026-01-05T10:00:00.000Z', correcoes: [{ itemId: item.id, campos: { material: 'metal' }, justificativa: 'x' }] }]
    semear({ gestao_vistorias: [linhaVistoria(entrada)] })
    const r = await criarVistoria(gestor(), { locacaoId: COM_CONTRATO, tipo: 'saida', vistoriadorId: V1 })
    const naSaida = r.laudo.ambientes.flatMap((a) => a.itens).find((i) => i.refEntradaId === item.id)!
    expect(naSaida.material).toBe('metal')
    // A gestão abre a entrada pela comparação (as fotos dela moram lá); o vistoriador não recebe o id.
    expect(r).toMatchObject({ entradaId: entrada.id })
    expect(await obterParaSessao(vist(), r.id)).not.toHaveProperty('entradaId')
    expect(r.entradaVigente?.ambientes.flatMap((a) => a.itens).find((i) => i.id === item.id)?.material).toBe('metal')
  })

  test('com a entrada do módulo ainda em campo ou em revisão, a saída espera: 409', async () => {
    for (const estado of ['rascunho', 'em_revisao', 'devolvida'] as const) {
      semear({ gestao_vistorias: [linhaVistoria(vistoria({ estado }))] })
      const e = await falha(criarVistoria(gestor(), { locacaoId: COM_CONTRATO, tipo: 'saida', vistoriadorId: V1 }))
      expect(e, estado).toMatchObject({ statusCode: 409, statusMessage: 'Publique a vistoria de entrada antes de criar a de saída: a saída é comparada com ela.' })
      expect(m.tabelas.gestao_vistorias, estado).toHaveLength(1)
    }
  })

  test('sem entrada no módulo: lista padrão, sem comparação, e o laudo antigo entra como documento da locação', async () => {
    const r = await criarVistoria(gestor(), { locacaoId: COM_CONTRATO, tipo: 'saida', vistoriadorId: V1 })
    expect(linhaDe(r.id).entrada_id).toBeNull()
    expect(r.laudo.ambientes.flatMap((a) => a.itens).every((i) => !i.refEntradaId)).toBe(true)
    expect(r.entradaVigente).toBeUndefined()
    // O laudo de entrada de antes do sistema vai em Documentos, categoria «vistoria»: é o que a gestão compara à mão.
    const envio = await iniciarEnvio(ctx(GESTOR, 'dono'), { alvo: `locacao:${COM_CONTRATO}`, nome: 'laudo-entrada-2025.pdf', tamanho: 8, mime: 'application/pdf', categoria: 'vistoria' })
    expect(m.tabelas.gestao_documentos!.find((d) => d.id === envio.documentoId)).toMatchObject({ tenant_id: T, categoria: 'vistoria' })
  })

  test('encerrar a locação: a saída do módulo publicada basta, de ponta a ponta', async () => {
    semear({ portal_users: [clientePortal()], gestao_portal_vinculos: [vinculoInquilino()] })
    const versaoLocacao = () => m.tabelas.gestao_locacoes!.find((l) => l.id === COM_CONTRATO && l.tenant_id === T)!.versao as number
    const encerrar = () => agirNaLocacao(ctx(GESTOR, 'dono'), COM_CONTRATO, { acao: 'encerrarLocacao', dados: {}, versao: versaoLocacao() })

    expect(await falha(encerrar())).toMatchObject({ statusMessage: 'Registre a vistoria de saída antes de encerrar.' })
    const saida = await criarVistoria(gestor(), { locacaoId: COM_CONTRATO, tipo: 'saida', vistoriadorId: V1 })
    await agirNaVistoria(vist(V1), saida.id, { acao: 'enviarRevisao', versao: 1 })
    await agirNaVistoria(gestor(), saida.id, { acao: 'publicar', versao: 2 })
    const r = await encerrar()
    expect(r.locacao.status).toBe('Encerrada')
  })
})

describe('contestação recebida fora da Área do Cliente (L10)', () => {
  /**
   * O inquilino entrega a contestação no balcão ou manda por e-mail à imobiliária, dentro do prazo. Sem este
   * lançamento ela não existia para o sistema, e o decurso aprovava o laudo por cima dela. As ameaças agora:
   * - a gestão lança contestação recebida DEPOIS do prazo, para reabrir um laudo que o decurso já fechou;
   * - quem não gere a vistoria (vistoriador) lança contestação em nome do inquilino;
   * - o anexo aponta para documento de outra locação (ou de outra imobiliária), e vira prova emprestada;
   * - a data de recebimento é inventada no futuro, ou antes de o laudo existir.
   */
  const PUBLICADA_EM = '2026-12-02T10:00:00.000Z'
  const PRAZO = '2026-12-07T10:00:00.000Z'
  const publicada = (o: Partial<VistoriaModulo> = {}) =>
    vistoria({ estado: 'publicada', publicadaEm: PUBLICADA_EM, emailEnviadoEm: PUBLICADA_EM, prazoAte: PRAZO, ...o })
  const doc = (o: Record<string, unknown> = {}) => ({
    tenant_id: T, id: gerarId(), alvo_tipo: 'locacao', alvo_id: COM_CONTRATO, requisito: null, nome: 'contestacao.pdf', categoria: 'Outros',
    estado: 'enviado', tamanho: 10, versao: 1, mime: 'application/pdf', enviado_por: 'Gestora Teste', apagado_por: null, apagado_em: null,
    visivel_cliente: false, created_at: '2026-12-05T10:00:00Z', updated_at: '2026-12-05T10:00:00Z', storage_path: `${T}/x.pdf`, ...o,
  })
  const itemDe = (v: VistoriaModulo) => v.laudo.ambientes[0]!.itens[0]!.id
  const corpo = (v: VistoriaModulo, o: Record<string, unknown> = {}) => ({
    recebidaEm: '2026-12-06T15:00:00.000Z',
    meio: 'presencial',
    itens: [{ itemId: itemDe(v), texto: 'A porta já estava riscada.' }],
    ...o,
  })
  const registrar = (v: VistoriaModulo, dados: Record<string, unknown>, quem = gestor()) =>
    agirNaVistoria(quem, v.id, { acao: 'registrarContestacao', versao: 1, dados })

  test('dentro do prazo: vira contestada, com os itens, o meio e a data de recebimento no evento do membro', async () => {
    const v = publicada()
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    const r = await registrar(v, corpo(v))
    expect(r).toMatchObject({ estado: 'contestada', versao: 2 })
    expect(eventos('contestada')).toEqual([
      expect.objectContaining({
        ator_member_id: GESTOR,
        ator_portal_user_id: null,
        dados: { itens: [{ itemId: itemDe(v), texto: 'A porta já estava riscada.', midiaIds: [] }], meio: 'presencial', recebidaEm: '2026-12-06T15:00:00.000Z', laudoSha256: HASH },
      }),
    ])
    expect(auditoria()).toEqual([expect.objectContaining({ alvo_tipo: 'locacao', alvo_id: COM_CONTRATO })])
  })

  test('recebida no prazo e lançada depois dele, já com o decurso materializado: a contestação vale', async () => {
    const v = publicada({ estado: 'aprovada_por_decurso' })
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    expect(await registrar(v, corpo(v))).toMatchObject({ estado: 'contestada' })
  })

  test('recebida depois do prazo: 409 com a explicação, e nada muda', async () => {
    const v = publicada({ estado: 'aprovada_por_decurso' })
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    expect(await falha(registrar(v, corpo(v, { recebidaEm: '2026-12-08T10:00:00.000Z' })))).toMatchObject({ statusMessage: MSG_CONTESTACAO_FORA_DO_PRAZO })
    expect(linhaDe(v.id)).toMatchObject({ estado: 'aprovada_por_decurso', versao: 1 })
    expect(eventos('contestada')).toEqual([])
  })

  test('aceita pelo inquilino: não há o que contestar por fora', async () => {
    const v = publicada({ estado: 'aceita' })
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    expect((await falha(registrar(v, corpo(v))))?.statusCode).toBe(409)
  })

  test('locação encerrada com o prazo correndo: a carta ainda é lançada; arquivada, não', async () => {
    // A saída é publicada e a locação encerrada no mesmo dia. A contestação entregue no balcão no 3º dia é a que
    // decide a caução: recusá-la por «locação encerrada» perdia justo a prova da L10.
    const v = publicada()
    semear({ gestao_vistorias: [linhaVistoria(v)], gestao_locacoes: [linhaLocacao({ ...locacao(COM_CONTRATO, true), status: 'Encerrada' })] })
    expect(await obterParaSessao(gestor(), v.id)).toMatchObject({ acoes: ['registrarContestacao'] })
    expect(await registrar(v, corpo(v))).toMatchObject({ estado: 'contestada' })
    const w = publicada()
    semear({ gestao_vistorias: [linhaVistoria(w)], gestao_locacoes: [linhaLocacao({ ...locacao(COM_CONTRATO, true), arquivado: true })] })
    expect((await falha(registrar(w, corpo(w))))?.statusCode).toBe(409)
  })

  test('depois de um adendo, a carta recebida antes dele não vale para o ciclo novo', async () => {
    // A `publicadaEm` é a do laudo original. Uma carta anterior ao adendo contestava o laudo antes da correção; aceita,
    // entraria como resposta ao adendo e o inquilino perderia a vez de responder a ele.
    const adendo = { id: gerarId(), numero: 1, publicadoEm: '2026-12-05T10:00:00.000Z', correcoes: [] }
    const v = publicada({ adendos: [adendo], emailEnviadoEm: '2026-12-05T10:00:00.000Z', prazoAte: '2026-12-10T10:00:00.000Z' })
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    expect(await falha(registrar(v, corpo(v, { recebidaEm: '2026-12-04T10:00:00.000Z' })))).toMatchObject({
      statusCode: 422,
      statusMessage: 'A contestação é anterior ao último adendo: ela respondia ao laudo antes da correção.',
    })
    expect(await registrar(v, corpo(v, { recebidaEm: '2026-12-06T10:00:00.000Z' }))).toMatchObject({ estado: 'contestada' })
  })

  test('o vistoriador não lança contestação', async () => {
    const v = publicada()
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    expect((await falha(registrar(v, corpo(v), vist())))?.statusCode).toBe(403)
    expect(linhaDe(v.id).estado).toBe('publicada')
  })

  test.each([
    ['no futuro', { recebidaEm: '2099-01-01T00:00:00.000Z' }],
    ['antes da publicação', { recebidaEm: '2026-12-01T00:00:00.000Z' }],
    ['item fora do laudo', { itens: [{ itemId: 'nao-existe', texto: 'x' }] }],
    ['sem itens', { itens: [] }],
    ['meio desconhecido', { meio: 'pombo' }],
  ])('%s: 422 e nada muda', async (_n, o) => {
    const v = publicada()
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    expect((await falha(registrar(v, corpo(v, o))))?.statusCode).toBe(422)
    expect(linhaDe(v.id)).toMatchObject({ estado: 'publicada', versao: 1 })
  })

  test('item repetido: 422', async () => {
    const v = publicada()
    semear({ gestao_vistorias: [linhaVistoria(v)] })
    const item = { itemId: itemDe(v), texto: 'x' }
    expect((await falha(registrar(v, corpo(v, { itens: [item, item] }))))?.statusCode).toBe(422)
  })

  test('documento desta locação entra no evento', async () => {
    const v = publicada()
    const d = doc()
    semear({ gestao_vistorias: [linhaVistoria(v)], gestao_documentos: [d] })
    await registrar(v, corpo(v, { documentoId: d.id }))
    expect(eventos('contestada')[0]!.dados).toMatchObject({ documentoId: d.id })
  })

  test.each([
    ['de outra locação', { alvo_id: SEM_CONTRATO }],
    ['de outra imobiliária', { tenant_id: OUTRO_TENANT }],
    ['de uma venda', { alvo_tipo: 'venda' }],
    ['que não terminou de subir', { estado: 'pendente' }],
    ['na lixeira', { apagado_em: '2026-12-06T00:00:00Z', apagado_por: 'x' }],
  ])('documento %s: 422, sem contestação', async (_n, o) => {
    const v = publicada()
    const d = doc(o)
    semear({ gestao_vistorias: [linhaVistoria(v)], gestao_documentos: [d] })
    expect((await falha(registrar(v, corpo(v, { documentoId: d.id }))))?.statusCode).toBe(422)
    expect(linhaDe(v.id).estado).toBe('publicada')
  })
})
