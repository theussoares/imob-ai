import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { matrizPadrao } from '~~/layers/gestao/domain/permissions'
import { processosSeed } from '~~/layers/gestao/domain/seed'
import type { Perfil, Processo } from '~~/layers/gestao/domain/types'
import { memoriaSupabase } from '../helpers/memoria-supabase'

/**
 * Consulta cadastral real (Rede Busca). Cada teste documenta uma ameaça de dinheiro ou de
 * dado: pagar duas vezes pelo mesmo documento, consultar sem a chave do cofre e só
 * descobrir depois, ler o histórico de crédito de outra imobiliária, devolver a senha ao
 * navegador, aceitar o tenant do corpo da requisição.
 *
 * `memoriaSupabase` filtra de verdade por tenant: com respostas roteirizadas o teste
 * passaria mesmo sem o `where`. A Rede Busca é falsa (`consultarRedeBusca` mockado), e
 * cada teste conta quantas vezes ela foi chamada — é o número que vira cobrança.
 */

vi.mock('~~/server/utils/gestao-auth', () => ({
  exigirPermissao: (ctx: { matriz: Record<string, Record<string, string>>; membro: { perfil: string } }, chave: string) => {
    if ((ctx.matriz[chave]?.[ctx.membro.perfil] ?? 'nao') === 'nao') throw createError({ statusCode: 403, statusMessage: 'Sem permissão.' })
  },
}))

const redeBusca = vi.hoisted(() => ({ consultar: vi.fn() }))
vi.mock('~~/server/services/consulta/rede-busca', async (original) => ({
  ...(await original<typeof import('~~/server/services/consulta/rede-busca')>()),
  consultarRedeBusca: redeBusca.consultar,
}))

const { consultas, consultar, reutilizarConsulta, contaConsulta, salvarContaConsulta, removerContaConsulta } = await import('~~/server/utils/gestao-leituras')
const { cifrar, hmacDeDocumento } = await import('~~/server/utils/cofre')

const T = '11111111-1111-4111-8111-111111111111'
const OUTRO = '99999999-9999-4999-8999-999999999999'
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const CPF = '529.982.247-25'
const CHAVE = 'k'.repeat(40)

function venda(corretorId: string, tenant = T, id = 'V-2026-0142') {
  const base = processosSeed().find((p) => p.id === 'V-2026-0142')!
  const p: Processo = { ...base, id, corretorId, captadorId: corretorId, status: 'Em negociação', arquivado: false }
  return { id, tenant_id: tenant, corretor_id: corretorId, status: p.status, arquivado: false, etapa: p.etapa, versao: 1, dados: p, updated_at: '2026-11-17T10:00:00Z' }
}

function ctx(perfil: Perfil, brokerId: string | null, db: unknown, matriz = matrizPadrao()) {
  return {
    membro: { id: 'm1', userId: 'u-1', tenantId: T, nome: 'Fulana', perfil, brokerId },
    tenant: { id: T },
    sessao: { perfil, nome: 'Fulana', corretorId: brokerId },
    matriz,
    db,
  } as never
}
const erro = async (p: Promise<unknown>) =>
  (await p.then(() => null, (e) => e)) as { statusCode?: number; statusMessage?: string; data?: Record<string, unknown> } | null

const XML_OK = '<retorno><erro><codigo>0</codigo></erro><consulta><score>720</score></consulta></retorno>'
const concluida = { tipo: 'concluida', codigo: 0, xml: XML_OK, resultado: { situacao: 'sem-restricoes', score: 720, restricoes: [] } }

let mem: ReturnType<typeof memoriaSupabase>
function comConta(tenant = T) {
  mem.tabelas.gestao_rede_busca_conta!.push({
    tenant_id: tenant, login: 'imob', senha_cifrada: cifrar('ab_c', 'consulta'), atualizado_por: 'u-0', atualizado_por_nome: 'Ana', atualizado_em: '2026-11-01T12:00:00Z',
  })
}
/** Consulta concluída já gravada para o documento: o que dispara o aviso «já consultado». */
function jaConsultada(o: { tenant?: string; produto?: number; quando?: string; id?: string } = {}) {
  mem.tabelas.gestao_consultas!.push({
    tenant_id: o.tenant ?? T, id: o.id ?? 'C-0001', documento_mascarado: '529.***.***-25', tipo: 'cpf', finalidade: 'Locação', contrato_id: null,
    ator_user_id: 'u-0', ator_nome: 'Ana', situacao: 'sem-restricoes', score: 700, restricoes: [], simulada: false,
    quando: o.quando ?? '2026-11-02T12:00:00Z', provedor: 'rede-busca', produto: o.produto ?? 28, status: 'concluida',
    codigo_retorno: 0, mensagem_retorno: null, faturavel: 'sim', documento_hmac: hmacDeDocumento(CPF), xml_cifrado: 'v1:x', expurgada_em: null,
  })
}

/**
 * O banco recusa a PRIMEIRA gravação em `gestao_consultas` depois da chamada à Rede Busca (o
 * resultado; score fora da faixa da 0063, por exemplo) e aceita as seguintes normalmente.
 */
function dbQueRecusaOResultado() {
  let gravacoes = 0
  const recusa = { data: null, error: { message: 'new row violates check constraint "gestao_consultas_score_check"' } }
  const cadeia: unknown = new Proxy(() => {}, {
    get: (_a, k) => (k === 'then' ? (ok: (v: unknown) => unknown) => ok(recusa) : () => cadeia),
  })
  return new Proxy(mem.db as object, {
    get(alvo, k) {
      if (k !== 'from') return Reflect.get(alvo, k)
      return (t: string) => {
        if (t === 'gestao_consultas' && redeBusca.consultar.mock.calls.length > 0 && ++gravacoes === 1) return cadeia
        return (alvo as { from: (t: string) => unknown }).from(t)
      }
    },
  })
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-11-17T12:05:00Z'), toFake: ['Date'] })
  vi.stubGlobal('useRuntimeConfig', () => ({ consultaEncryptionKey: CHAVE, paymentsEncryptionKey: '' }))
  redeBusca.consultar.mockReset()
  redeBusca.consultar.mockResolvedValue(concluida)
  mem = memoriaSupabase({
    gestao_vendas: [venda(A), venda(B, T, 'V-2026-0143'), venda(A, OUTRO, 'V-2026-0900')],
    gestao_locacoes: [],
    gestao_eventos: [],
    gestao_consultas: [],
    gestao_rede_busca_conta: [],
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('consultar', () => {
  test('só com `consulta`: corretor 403 no GET e no POST, sem chamar a Rede Busca', async () => {
    comConta()
    expect((await erro(consultas(ctx('corretor', A, mem.db))))?.statusCode).toBe(403)
    expect((await erro(consultar(ctx('corretor', A, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28 })))?.statusCode).toBe(403)
    expect(redeBusca.consultar).not.toHaveBeenCalled()
  })

  test('sem a chave do cofre: 503 antes de gravar ou chamar qualquer coisa', async () => {
    comConta()
    vi.stubGlobal('useRuntimeConfig', () => ({ consultaEncryptionKey: '', paymentsEncryptionKey: CHAVE }))
    expect((await erro(consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28 })))?.statusCode).toBe(503)
    expect(redeBusca.consultar).not.toHaveBeenCalled()
    expect(mem.tabelas.gestao_consultas).toHaveLength(0)
  })

  test('sem login da Rede Busca: 422 mandando configurar, sem chamar', async () => {
    const e = await erro(consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28 }))
    expect(e?.statusCode).toBe(422)
    expect(e?.statusMessage).toBe('Configure o login da Rede Busca em Configurações.')
    expect(redeBusca.consultar).not.toHaveBeenCalled()
  })

  test('produto ausente, documento inválido ou finalidade ausente: 422, nada gravado', async () => {
    comConta()
    expect((await erro(consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda' })))?.statusCode).toBe(422)
    expect((await erro(consultar(ctx('dono', null, mem.db), { documento: '111.111.111-11', finalidade: 'Venda', produto: 28 })))?.statusCode).toBe(422)
    expect((await erro(consultar(ctx('dono', null, mem.db), { documento: CPF, produto: 28 })))?.statusCode).toBe(422)
    expect(mem.tabelas.gestao_consultas).toHaveLength(0)
    expect(redeBusca.consultar).not.toHaveBeenCalled()
  })

  test('código 0: chama uma vez com a credencial da imobiliária, grava faturável e o XML só cifrado', async () => {
    comConta()
    const c = await consultar(ctx('recepcao', null, mem.db), { documento: CPF, finalidade: 'Locação', produto: 28, quem: 'Hacker', tenantId: OUTRO })
    expect(redeBusca.consultar).toHaveBeenCalledTimes(1)
    // `rastro` liga o log de erro da Rede Busca à linha da consulta (diagnóstico do uso real).
    expect(redeBusca.consultar.mock.calls[0]![0]).toEqual({ credencial: { login: 'imob', senha: 'ab_c' }, documento: CPF, produto: 28, rastro: { tenantId: T, consultaId: 'C-0001' } })
    expect(c).toMatchObject({ id: 'C-0001', status: 'concluida', faturavel: 'sim', produto: 28, score: 720, quem: 'Fulana', simulada: false })
    const linha = mem.tabelas.gestao_consultas![0]!
    expect(linha).toMatchObject({ tenant_id: T, ator_user_id: 'u-1', status: 'concluida', faturavel: 'sim', codigo_retorno: 0, documento_hmac: hmacDeDocumento(CPF) })
    expect(String(linha.xml_cifrado)).toMatch(/^v1:/)
    const gravado = JSON.stringify([mem.tabelas.gestao_consultas, mem.tabelas.gestao_eventos, c])
    expect(gravado).not.toContain('52998224725')
    expect(gravado).not.toContain('529.982')
    expect(gravado).not.toContain('<retorno>')
    expect(JSON.stringify(c)).not.toContain(String(linha.documento_hmac))
    expect(mem.tabelas.gestao_eventos).toHaveLength(1)
  })

  test('já consultado em 6 meses e sem confirmarNova: 409 com a consulta existente, sem chamar', async () => {
    comConta()
    jaConsultada()
    const e = await erro(consultar(ctx('dono', null, mem.db), { documento: '52998224725', finalidade: 'Venda', produto: 28 }))
    expect(e?.statusCode).toBe(409)
    expect((e?.data?.consultaExistente as { id: string }).id).toBe('C-0001')
    expect(redeBusca.consultar).not.toHaveBeenCalled()
  })

  test('confirmarNova: chama uma vez e grava uma linha nova', async () => {
    comConta()
    jaConsultada()
    const c = await consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28, confirmarNova: true })
    expect(redeBusca.consultar).toHaveBeenCalledTimes(1)
    expect(c.id).toBe('C-0002')
  })

  test('já consultado em OUTRO produto, há mais de 6 meses ou por OUTRA imobiliária: não pergunta', async () => {
    comConta()
    jaConsultada({ produto: 29, id: 'C-0001' })
    jaConsultada({ quando: '2026-05-16T12:00:00Z', id: 'C-0002' })
    jaConsultada({ tenant: OUTRO, id: 'C-0003' })
    await consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28 })
    expect(redeBusca.consultar).toHaveBeenCalledTimes(1)
  })

  test('concorrente: outra chamada do mesmo documento em andamento há menos de 60 s → 409, sem chamar', async () => {
    comConta()
    jaConsultada({ id: 'C-0001' })
    Object.assign(mem.tabelas.gestao_consultas![0]!, { status: 'em-andamento', quando: '2026-11-17T12:04:30Z', faturavel: null })
    const e = await erro(consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28, confirmarNova: true }))
    expect(e?.statusCode).toBe(409)
    expect(e?.statusMessage).toBe('Já existe uma consulta deste documento em andamento.')
    expect(redeBusca.consultar).not.toHaveBeenCalled()
  })

  test('órfã do mesmo documento (reserva com mais de 60 s) é encerrada e a consulta segue', async () => {
    // O índice único da reserva travaria o documento até o cron; a função que morreu no meio não
    // pode impedir a próxima consulta. A órfã fica «talvez cobrada» para a conferência.
    comConta()
    jaConsultada({ id: 'C-0001' })
    Object.assign(mem.tabelas.gestao_consultas![0]!, { status: 'em-andamento', quando: '2026-11-17T12:00:00Z', faturavel: null })
    const c = await consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28 })
    expect(c.id).toBe('C-0002')
    expect(mem.tabelas.gestao_consultas![0]).toMatchObject({ status: 'nao-concluida', faturavel: 'indefinido' })
    expect(redeBusca.consultar).toHaveBeenCalledTimes(1)
  })

  test('a outra aba termina entre as checagens: ainda assim pergunta «já consultado» antes de pagar', async () => {
    // Intercalação real: a consulta da outra aba está em andamento quando esta começa e termina
    // (código 0) logo depois da primeira checagem. Checar «reaproveitável» antes de «em
    // andamento» deixaria esta passar pelas duas e pagar de novo sem o aviso.
    comConta()
    jaConsultada({ id: 'C-0001' })
    const outra = mem.tabelas.gestao_consultas![0]!
    Object.assign(outra, { status: 'em-andamento', quando: '2026-11-17T12:04:50Z', faturavel: null })
    let leituras = 0
    const db = new Proxy(mem.db as object, {
      get(alvo, k) {
        if (k !== 'from') return Reflect.get(alvo, k)
        return (t: string) => {
          if (t === 'gestao_consultas' && ++leituras === 2) Object.assign(outra, { status: 'concluida', faturavel: 'sim' })
          return (alvo as { from: (t: string) => unknown }).from(t)
        }
      },
    })
    const e = await erro(consultar(ctx('dono', null, db), { documento: CPF, finalidade: 'Venda', produto: 28 }))
    expect(e?.statusCode).toBe(409)
    expect(redeBusca.consultar).not.toHaveBeenCalled()
  })

  test('sem login configurado, documento já consultado: oferece reaproveitar (409), não o 422', async () => {
    // Reaproveitar não precisa da Rede Busca; pedir para configurar o login antes de mostrar que
    // já existe consulta deixaria o «usar a consulta de dd/mm» inalcançável pela tela.
    jaConsultada()
    const e = await erro(consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28 }))
    expect(e?.statusCode).toBe(409)
    expect((e?.data?.consultaExistente as { id: string }).id).toBe('C-0001')
  })

  test('o 409 de «já consultado» não entrega o resultado de crédito (ver é reaproveitar, com auditoria)', async () => {
    // Quem só digita o documento não pode ler score e restrições sem deixar rastro: o resultado sai
    // por `reutilizarConsulta`, que registra quem viu e para quê.
    comConta()
    jaConsultada()
    Object.assign(mem.tabelas.gestao_consultas![0]!, { restricoes: [{ credor: 'Banco X', valor: 100, desde: '2026-01-01' }] })
    const e = await erro(consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28 }))
    expect(e?.data?.consultaExistente).toMatchObject({ id: 'C-0001', quem: 'Ana', produto: 28, situacao: null, score: null, restricoes: [] })
    expect(JSON.stringify(e?.data)).not.toContain('Banco X')
    expect(mem.tabelas.gestao_eventos).toHaveLength(0)
  })

  test('sem contrato vindo da tela («Nenhum» = string vazia): consulta normal', async () => {
    comConta()
    const c = await consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28, contratoId: '' })
    expect(c.contratoId ?? null).toBeNull()
    expect(redeBusca.consultar).toHaveBeenCalledTimes(1)
  })

  test('falha ao gravar depois da chamada: log com a consulta e o desfecho, e a tela avisa que pode ter sido cobrada', async () => {
    // A Rede Busca já respondeu (talvez cobrou) e o banco recusou o resultado — score fora da
    // faixa da 0063, por exemplo. Sem este log o único rastro seria uma órfã «indefinida».
    comConta()
    const logs: unknown[][] = []
    vi.stubGlobal('logError', (...a: unknown[]) => logs.push(a))
    const e = await erro(consultar(ctx('dono', null, dbQueRecusaOResultado()), { documento: CPF, finalidade: 'Venda', produto: 28 }))
    expect(e?.statusCode).toBe(500)
    expect(e?.statusMessage).toMatch(/C-0001[\s\S]*pode ter sido cobrada/)
    const [evento, d] = logs.at(-1) as [string, Record<string, unknown>]
    expect(evento).toBe('gestao.consulta_finalizar_falhou')
    expect(d).toMatchObject({ tenantId: T, consultaId: 'C-0001', produto: 28, status: 'concluida', codigo: 0, faturavel: 'sim' })
    expect(String(d.reason)).toContain('score_check')
    expect(JSON.stringify(logs)).not.toContain('52998224725')
    expect(JSON.stringify(logs)).not.toContain('<retorno>')
  })

  test('falha ao gravar o resultado: a linha ainda guarda a cobrança e o XML cifrado', async () => {
    // Sem isto a reserva virava órfã «indefinida» e o XML — a única coisa que o runbook abre
    // para entender a recusa — se perdia junto com o resultado de uma consulta já cobrada.
    comConta()
    const logs: unknown[][] = []
    vi.stubGlobal('logError', (...a: unknown[]) => logs.push(a))
    await erro(consultar(ctx('dono', null, dbQueRecusaOResultado()), { documento: CPF, finalidade: 'Venda', produto: 28 }))
    const linha = mem.tabelas.gestao_consultas![0]!
    expect(linha).toMatchObject({ status: 'erro', faturavel: 'sim', codigo_retorno: 0, situacao: null, score: null })
    expect(String(linha.xml_cifrado)).toMatch(/^v1:/)
    expect(String(linha.mensagem_retorno)).toMatch(/não pôde ser gravado/)
    expect((logs.at(-1) as [string, Record<string, unknown>])[1]).toMatchObject({ xmlGuardado: true })
  })

  test('timeout: linha não concluída com cobrança indefinida, UMA chamada só', async () => {
    comConta()
    redeBusca.consultar.mockResolvedValue({ tipo: 'nao-concluida', motivo: 'timeout' })
    const c = await consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 29 })
    expect(redeBusca.consultar).toHaveBeenCalledTimes(1)
    expect(c).toMatchObject({ status: 'nao-concluida', faturavel: 'indefinido' })
    expect(mem.tabelas.gestao_consultas![0]).toMatchObject({ status: 'nao-concluida', faturavel: 'indefinido', xml_cifrado: null })
  })

  test('811: «documento não disponível», não faturável', async () => {
    comConta()
    redeBusca.consultar.mockResolvedValue({ tipo: 'sem-dados', codigo: 811, mensagem: 'Documento nao encontrado', xml: '<retorno/>' })
    const c = await consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28 })
    expect(c).toMatchObject({ status: 'sem-dados', faturavel: 'nao', situacao: null })
  })

  test('resposta ilegível (formato que o parser provisório não conhece): cobrança a conferir, não «não cobrada»', async () => {
    // O esquema do XML é PROVISÓRIO até o WS v1.00. Se o formato real for outro, uma consulta
    // concluída — e cobrada — chega aqui como código -1. Gravar `nao` e mostrar só «formato
    // inesperado» convida a repetir e pagar de novo; é o mesmo caso do timeout: talvez cobrou.
    comConta()
    redeBusca.consultar.mockResolvedValue({ tipo: 'erro', codigo: -1, mensagem: 'Resposta da Rede Busca em formato inesperado.', xml: '<html>502</html>' })
    const c = await consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28 })
    expect(c).toMatchObject({ status: 'erro', faturavel: 'indefinido' })
    expect(c.mensagem).toMatch(/pode ter sido cobrada/)
    expect(mem.tabelas.gestao_consultas![0]).toMatchObject({ faturavel: 'indefinido', codigo_retorno: -1 })
    // O XML fica, cifrado: é ele que o runbook abre para ajustar o parser.
    expect(String(mem.tabelas.gestao_consultas![0]!.xml_cifrado)).toMatch(/^v1:/)
  })

  test('erro com código da própria Rede Busca: não faturável (só o código 0 é cobrado)', async () => {
    comConta()
    redeBusca.consultar.mockResolvedValue({ tipo: 'erro', codigo: 123, mensagem: 'Servico temporariamente indisponivel', xml: '<retorno/>' })
    const c = await consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28 })
    expect(c).toMatchObject({ status: 'erro', faturavel: 'nao', mensagem: 'Servico temporariamente indisponivel' })
  })

  test('credencial inválida: não faturável, e a mensagem manda revisar Configurações', async () => {
    comConta()
    redeBusca.consultar.mockResolvedValue({ tipo: 'credencial-invalida', codigo: 100, mensagem: 'Usuario invalido', xml: '<retorno/>' })
    const c = await consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28 })
    expect(c).toMatchObject({ status: 'credencial-invalida', faturavel: 'nao', mensagem: 'Revise o login da Rede Busca em Configurações.' })
  })

  test('contrato citado de outro corretor ou de outro tenant: 404, sem chamar', async () => {
    comConta()
    const m = matrizPadrao()
    m.consulta.corretor = 'sim'
    const c = ctx('corretor', A, mem.db, m)
    expect((await erro(consultar(c, { documento: CPF, finalidade: 'Venda', produto: 28, contratoId: 'V-2026-0143' })))?.statusCode).toBe(404)
    expect((await erro(consultar(c, { documento: CPF, finalidade: 'Venda', produto: 28, contratoId: 'V-2026-0900' })))?.statusCode).toBe(404)
    expect(redeBusca.consultar).not.toHaveBeenCalled()
    expect((await consultar(c, { documento: CPF, finalidade: 'Venda', produto: 28, contratoId: 'V-2026-0142' })).contratoId).toBe('V-2026-0142')
  })

  test('numera por tenant e o histórico lista só o do tenant', async () => {
    comConta()
    jaConsultada({ tenant: OUTRO, id: 'C-0007' })
    const c = await consultar(ctx('dono', null, mem.db), { documento: CPF, finalidade: 'Venda', produto: 28 })
    expect(c.id).toBe('C-0001')
    expect((await consultas(ctx('dono', null, mem.db))).map((x) => x.id)).toEqual(['C-0001'])
  })
})

describe('reutilizarConsulta', () => {
  test('não chama, não cria linha e registra o uso com a finalidade nova', async () => {
    jaConsultada()
    comConta()
    const c = await reutilizarConsulta(ctx('dono', null, mem.db), 'C-0001', { finalidade: 'Venda' })
    expect(c.id).toBe('C-0001')
    expect(redeBusca.consultar).not.toHaveBeenCalled()
    expect(mem.tabelas.gestao_consultas).toHaveLength(1)
    expect(mem.tabelas.gestao_eventos).toHaveLength(1)
    expect(String(mem.tabelas.gestao_eventos![0]!.acao)).toMatch(/C-0001 reutilizada \(Venda\)/)
  })

  test('funciona mesmo com o login removido (não precisa da Rede Busca)', async () => {
    jaConsultada()
    expect((await reutilizarConsulta(ctx('dono', null, mem.db), 'C-0001', { finalidade: 'Venda' })).id).toBe('C-0001')
  })

  test('consulta de outra imobiliária: 404, igual a «não existe»', async () => {
    jaConsultada({ tenant: OUTRO, id: 'C-0009' })
    expect((await erro(reutilizarConsulta(ctx('dono', null, mem.db), 'C-0009', { finalidade: 'Venda' })))?.statusCode).toBe(404)
    expect(mem.tabelas.gestao_eventos).toHaveLength(0)
  })

  test('expurgada, fora do prazo ou não concluída: 409', async () => {
    jaConsultada({ id: 'C-0001', quando: '2026-05-16T12:00:00Z' })
    jaConsultada({ id: 'C-0002' })
    mem.tabelas.gestao_consultas![1]!.status = 'sem-dados'
    expect((await erro(reutilizarConsulta(ctx('dono', null, mem.db), 'C-0001', { finalidade: 'Venda' })))?.statusCode).toBe(409)
    expect((await erro(reutilizarConsulta(ctx('dono', null, mem.db), 'C-0002', { finalidade: 'Venda' })))?.statusCode).toBe(409)
  })

  test('sem `consulta`: 403', async () => {
    jaConsultada()
    expect((await erro(reutilizarConsulta(ctx('corretor', A, mem.db), 'C-0001', { finalidade: 'Venda' })))?.statusCode).toBe(403)
  })
})

describe('login da Rede Busca', () => {
  test('a leitura nunca devolve a senha nem o cifrado', async () => {
    comConta()
    const r = await contaConsulta(ctx('dono', null, mem.db))
    expect(r).toEqual({ login: 'imob', atualizadoPorNome: 'Ana', atualizadoEm: '2026-11-01T12:00:00Z' })
    const tudo = JSON.stringify(r)
    expect(tudo).not.toContain('ab_c')
    expect(tudo).not.toContain(String(mem.tabelas.gestao_rede_busca_conta![0]!.senha_cifrada))
  })

  test('salvar cifra a senha, registra quem e não a devolve', async () => {
    const r = await salvarContaConsulta(ctx('dono', null, mem.db), { login: ' imob ', senha: 'x_y', tenantId: OUTRO })
    expect(r).toMatchObject({ login: 'imob', atualizadoPorNome: 'Fulana' })
    const linha = mem.tabelas.gestao_rede_busca_conta![0]!
    expect(linha.tenant_id).toBe(T)
    expect(String(linha.senha_cifrada)).toMatch(/^v1:/)
    expect(JSON.stringify([r, mem.tabelas.gestao_eventos])).not.toContain('x_y')
  })

  test('senha em branco mantém a atual; sem conta anterior é 422', async () => {
    expect((await erro(salvarContaConsulta(ctx('dono', null, mem.db), { login: 'imob' })))?.statusCode).toBe(422)
    comConta()
    const antes = mem.tabelas.gestao_rede_busca_conta![0]!.senha_cifrada
    await salvarContaConsulta(ctx('dono', null, mem.db), { login: 'novo', senha: '' })
    expect(mem.tabelas.gestao_rede_busca_conta![0]).toMatchObject({ login: 'novo', senha_cifrada: antes })
  })

  test('só quem tem `admin`: recepção 403 em ler, salvar e remover', async () => {
    comConta()
    expect((await erro(contaConsulta(ctx('recepcao', null, mem.db))))?.statusCode).toBe(403)
    expect((await erro(salvarContaConsulta(ctx('recepcao', null, mem.db), { login: 'x', senha: 'y' })))?.statusCode).toBe(403)
    expect((await erro(removerContaConsulta(ctx('recepcao', null, mem.db))))?.statusCode).toBe(403)
    expect(mem.tabelas.gestao_rede_busca_conta).toHaveLength(1)
  })

  test('remover apaga só a da imobiliária', async () => {
    comConta()
    comConta(OUTRO)
    await removerContaConsulta(ctx('dono', null, mem.db))
    expect(mem.tabelas.gestao_rede_busca_conta!.map((c) => c.tenant_id)).toEqual([OUTRO])
  })
})

describe('idDeConsulta', () => {
  test('C-NNNN passa; o resto é 404, igual a «não existe»', async () => {
    const { idDeConsulta } = await import('~~/server/utils/gestao-leituras')
    expect(idDeConsulta(' C-0001 ')).toBe('C-0001')
    for (const ruim of ['', null, 'C-1', 'V-2026-0001', "C-0001' or 1=1"]) {
      expect(() => idDeConsulta(ruim), String(ruim)).toThrow(expect.objectContaining({ statusCode: 404 }))
    }
  })
})
