import { describe, expect, test } from 'vitest'
import { fakeSupabase, type RecordedCall } from '../helpers/fake-supabase'
import {
  encerrarOrfasDoDocumento,
  buscarReaproveitavel,
  encerrarOrfas,
  existeEmAndamento,
  expurgarConsultas,
  finalizarConsulta,
  listarConsultas,
  registrarResultadoNaoGravado,
  reservarConsulta,
} from '~~/server/repositories/gestao-consulta.repository'
import { lerConta, lerContaPublica, removerConta, salvarConta } from '~~/server/repositories/gestao-rede-busca-conta.repository'

/**
 * `gestao_consultas` e `gestao_rede_busca_conta` só são lidas pela service role, que
 * ignora RLS: o `tenant_id` no `where` é a ÚNICA coisa entre a imobiliária A e o
 * histórico de crédito da B. Cada função de tenant prova que o filtro está na cadeia.
 */

const T = 'tenant-a'
const HMAC = 'f'.repeat(64)

const temTenant = (calls: RecordedCall[], tabela: string) =>
  calls.some((c) => c.table === tabela && c.method === 'eq' && c.args[0] === 'tenant_id' && c.args[1] === T)

const linha = {
  id: 'C-0007', documento_mascarado: '529.***.***-25', tipo: 'cpf', finalidade: 'Locação', contrato_id: null,
  ator_nome: 'Ana', situacao: 'sem-restricoes', score: 700, restricoes: [], quando: new Date().toISOString(),
  provedor: 'rede-busca', produto: 28, status: 'concluida', codigo_retorno: 0, mensagem_retorno: null,
  faturavel: 'sim', expurgada_em: null,
}

describe('ciclo da consulta', () => {
  // A listagem vai inteira ao navegador de todo membro com `consulta`, e nenhum acesso a
  // ela fica registrado: se trouxesse score e restrições, o histórico de crédito de cada
  // documento estaria aberto sem rastro. O resultado só sai pela consulta e pelo «usar a
  // já feita», que gravam evento. A situação fica: é a coluna «Resultado» da tela.
  test('listarConsultas: do tenant, sem score nem restrições no select e no modelo', async () => {
    const comRestricao = { ...linha, situacao: 'com-restricoes', score: 410, restricoes: [{ credor: 'Loja', valor: 980, desde: '2025-05-15' }] }
    const { client, calls } = fakeSupabase({ gestao_consultas: { data: [comRestricao], error: null } })
    const [c] = await listarConsultas(client, T)
    expect(temTenant(calls, 'gestao_consultas')).toBe(true)
    const colunas = String(calls.find((x) => x.method === 'select')?.args[0])
    expect(colunas).not.toMatch(/\bscore\b|\brestricoes\b/)
    expect(colunas).toMatch(/\bsituacao\b/)
    expect(c).toMatchObject({ id: 'C-0007', situacao: 'com-restricoes', score: null, restricoes: [] })
  })

  test('buscarReaproveitavel: do tenant, só concluída, não expurgada, dentro dos 6 meses, a mais recente', async () => {
    const { client, calls } = fakeSupabase({ gestao_consultas: { data: [linha], error: null } })
    const agora = new Date('2026-12-17T12:00:00Z')
    const c = await buscarReaproveitavel(client, T, { produto: 28, documentoHmac: HMAC }, agora)
    expect(c?.id).toBe('C-0007')
    expect(temTenant(calls, 'gestao_consultas')).toBe(true)
    const m = (method: string) => calls.filter((x) => x.method === method).map((x) => x.args)
    expect(m('eq')).toEqual(expect.arrayContaining([['produto', 28], ['documento_hmac', HMAC], ['status', 'concluida']]))
    expect(m('is')).toEqual(expect.arrayContaining([['expurgada_em', null]]))
    expect(m('gte')).toEqual([['quando', '2026-06-17T12:00:00.000Z']])
    expect(m('order')[0]).toEqual(['quando', { ascending: false }])
  })

  test('buscarReaproveitavel: nada achado → null', async () => {
    const { client } = fakeSupabase({ gestao_consultas: { data: [], error: null } })
    expect(await buscarReaproveitavel(client, T, { produto: 29, documentoHmac: HMAC })).toBeNull()
  })

  test('existeEmAndamento: do tenant, mesmo documento e produto, reservada depois do limite', async () => {
    const { client, calls } = fakeSupabase({ gestao_consultas: { data: [{ id: 'C-0008' }], error: null } })
    expect(await existeEmAndamento(client, T, { produto: 28, documentoHmac: HMAC, desdeIso: '2026-12-17T11:59:00.000Z' })).toBe(true)
    expect(temTenant(calls, 'gestao_consultas')).toBe(true)
    expect(calls.filter((x) => x.method === 'eq').map((x) => x.args)).toEqual(expect.arrayContaining([['status', 'em-andamento']]))
    expect(calls.filter((x) => x.method === 'gte').map((x) => x.args)).toEqual([['quando', '2026-12-17T11:59:00.000Z']])
  })

  test('reservarConsulta grava em-andamento da Rede Busca, com HMAC e sem documento inteiro', async () => {
    const { client, calls } = fakeSupabase({ gestao_consultas: { data: null, error: null } })
    const r = await reservarConsulta(client, T, {
      id: 'C-0009', documentoMascarado: '529.***.***-25', tipo: 'cpf', finalidade: 'Locação', contratoId: null,
      produto: 28, documentoHmac: HMAC, ator: { userId: 'u1', nome: 'Ana' },
    })
    expect(r).toBe('ok')
    const ins = calls.find((c) => c.method === 'insert')!.args[0] as Record<string, unknown>
    expect(ins).toMatchObject({ tenant_id: T, id: 'C-0009', status: 'em-andamento', provedor: 'rede-busca', produto: 28, documento_hmac: HMAC, simulada: false })
    expect(JSON.stringify(ins)).not.toContain('52998224725')
  })

  test('reservarConsulta: número já usado (23505) → duplicada', async () => {
    const { client } = fakeSupabase({ gestao_consultas: { data: null, error: { code: '23505' } } })
    const r = await reservarConsulta(client, T, {
      id: 'C-0009', documentoMascarado: '529.***.***-25', tipo: 'cpf', finalidade: 'Locação', contratoId: null,
      produto: 28, documentoHmac: HMAC, ator: { userId: 'u1', nome: 'Ana' },
    })
    expect(r).toBe('duplicada')
  })

  test('finalizarConsulta atualiza só a linha do tenant e devolve o modelo', async () => {
    const { client, calls } = fakeSupabase({ gestao_consultas: { data: { ...linha, id: 'C-0009' }, error: null } })
    const c = await finalizarConsulta(client, T, 'C-0009', {
      status: 'concluida', faturavel: 'sim', codigo: 0, mensagem: null, situacao: 'sem-restricoes', score: 700, restricoes: [], xmlCifrado: 'v1:a:b:c',
    })
    expect(c.id).toBe('C-0009')
    expect(temTenant(calls, 'gestao_consultas')).toBe(true)
    expect(calls.find((x) => x.method === 'update')!.args[0]).toMatchObject({ status: 'concluida', faturavel: 'sim', codigo_retorno: 0, xml_cifrado: 'v1:a:b:c' })
    expect(calls.filter((x) => x.method === 'eq').map((x) => x.args)).toEqual(expect.arrayContaining([['id', 'C-0009']]))
  })

  test('registrarResultadoNaoGravado: só a reserva em andamento do tenant — nunca apaga um resultado já gravado', async () => {
    // Chamada quando `finalizarConsulta` falha. Se a falha foi só na leitura de volta, a linha
    // já está `concluida` com o resultado; sem o filtro de status esta gravação o zeraria.
    const { client, calls } = fakeSupabase({ gestao_consultas: { data: [{ id: 'C-0009' }], error: null } })
    expect(await registrarResultadoNaoGravado(client, T, 'C-0009', { faturavel: 'sim', codigo: 0, xmlCifrado: 'v1:a:b:c' })).toBe(true)
    expect(temTenant(calls, 'gestao_consultas')).toBe(true)
    expect(calls.filter((x) => x.method === 'eq').map((x) => x.args)).toEqual(expect.arrayContaining([['id', 'C-0009'], ['status', 'em-andamento']]))
    expect(calls.find((x) => x.method === 'update')!.args[0]).toMatchObject({ status: 'erro', faturavel: 'sim', codigo_retorno: 0, xml_cifrado: 'v1:a:b:c', situacao: null })
  })

  test('expurgarConsultas apaga o conteúdo de crédito e mantém a linha', async () => {
    const { client, calls } = fakeSupabase({ gestao_consultas: { data: [{ id: 'C-0001' }, { id: 'C-0002' }], error: null } })
    const n = await expurgarConsultas(client, new Date('2026-06-17T12:00:00Z'), new Date('2026-12-17T12:00:00Z'))
    expect(n).toBe(2)
    expect(calls.some((c) => c.method === 'delete')).toBe(false)
    expect(calls.find((x) => x.method === 'update')!.args[0]).toEqual({
      xml_cifrado: null, documento_hmac: null, score: null, situacao: null, restricoes: [], expurgada_em: '2026-12-17T12:00:00.000Z',
    })
    expect(calls.filter((x) => x.method === 'lt').map((x) => x.args)).toEqual([['quando', '2026-06-17T12:00:00.000Z']])
    expect(calls.filter((x) => x.method === 'is').map((x) => x.args)).toEqual([['expurgada_em', null]])
  })

  test('encerrarOrfas: em-andamento antes do limite vira não concluída, cobrança indefinida', async () => {
    const { client, calls } = fakeSupabase({ gestao_consultas: { data: [{ id: 'C-0003' }], error: null } })
    expect(await encerrarOrfas(client, '2026-12-17T11:59:00.000Z')).toBe(1)
    expect(calls.find((x) => x.method === 'update')!.args[0]).toEqual({ status: 'nao-concluida', faturavel: 'indefinido' })
    expect(calls.filter((x) => x.method === 'eq').map((x) => x.args)).toEqual([['status', 'em-andamento']])
    expect(calls.filter((x) => x.method === 'lt').map((x) => x.args)).toEqual([['quando', '2026-12-17T11:59:00.000Z']])
  })
})

describe('órfãs do documento', () => {
  test('encerrarOrfasDoDocumento: só do tenant, do produto e do documento, reservadas antes do limite', async () => {
    // Com o índice único da reserva, uma órfã (função morta) travaria o documento até o cron do
    // dia seguinte. Encerrá-la antes de reservar libera — e só ela: outro documento ou outra
    // imobiliária não são tocados.
    const { client, calls } = fakeSupabase({ gestao_consultas: { data: [{ id: 'C-0002' }], error: null } })
    expect(await encerrarOrfasDoDocumento(client, T, { produto: 28, documentoHmac: HMAC, antesDeIso: '2026-12-17T11:59:00.000Z' })).toBe(1)
    expect(calls.find((x) => x.method === 'update')!.args[0]).toEqual({ status: 'nao-concluida', faturavel: 'indefinido' })
    expect(calls.filter((x) => x.method === 'eq').map((x) => x.args)).toEqual([
      ['tenant_id', T], ['produto', 28], ['documento_hmac', HMAC], ['status', 'em-andamento'],
    ])
    expect(calls.filter((x) => x.method === 'lt').map((x) => x.args)).toEqual([['quando', '2026-12-17T11:59:00.000Z']])
  })
})

describe('credencial da Rede Busca', () => {
  test('lerConta: do tenant, com a senha cifrada (uso só no servidor)', async () => {
    const { client, calls } = fakeSupabase({
      gestao_rede_busca_conta: { data: { login: 'imob', senha_cifrada: 'v1:x', atualizado_por_nome: 'Ana', atualizado_em: '2026-12-17T12:00:00Z' }, error: null },
    })
    expect(await lerConta(client, T)).toEqual({ login: 'imob', senhaCifrada: 'v1:x', atualizadoPorNome: 'Ana', atualizadoEm: '2026-12-17T12:00:00Z' })
    expect(temTenant(calls, 'gestao_rede_busca_conta')).toBe(true)
  })

  test('lerContaPublica nem pede a senha ao banco', async () => {
    const { client, calls } = fakeSupabase({
      gestao_rede_busca_conta: { data: { login: 'imob', atualizado_por_nome: 'Ana', atualizado_em: '2026-12-17T12:00:00Z' }, error: null },
    })
    const c = await lerContaPublica(client, T)
    expect(c).toEqual({ login: 'imob', atualizadoPorNome: 'Ana', atualizadoEm: '2026-12-17T12:00:00Z' })
    expect(String(calls.find((x) => x.method === 'select')!.args[0])).not.toMatch(/senha/)
    expect(temTenant(calls, 'gestao_rede_busca_conta')).toBe(true)
  })

  test('sem conta → null', async () => {
    const { client } = fakeSupabase({ gestao_rede_busca_conta: { data: null, error: null } })
    expect(await lerConta(client, T)).toBeNull()
    expect(await lerContaPublica(client, T)).toBeNull()
  })

  test('salvarConta faz upsert por tenant com quem e quando', async () => {
    const { client, calls } = fakeSupabase({ gestao_rede_busca_conta: { data: null, error: null } })
    await salvarConta(client, T, { login: 'imob', senhaCifrada: 'v1:x', userId: 'u1', nome: 'Ana' }, new Date('2026-12-17T12:00:00Z'))
    const up = calls.find((x) => x.method === 'upsert')!
    expect(up.args[0]).toEqual({ tenant_id: T, login: 'imob', senha_cifrada: 'v1:x', atualizado_por: 'u1', atualizado_por_nome: 'Ana', atualizado_em: '2026-12-17T12:00:00.000Z' })
    expect(up.args[1]).toEqual({ onConflict: 'tenant_id' })
  })

  test('removerConta apaga só a do tenant', async () => {
    const { client, calls } = fakeSupabase({ gestao_rede_busca_conta: { data: null, error: null } })
    await removerConta(client, T)
    expect(calls.some((x) => x.method === 'delete')).toBe(true)
    expect(temTenant(calls, 'gestao_rede_busca_conta')).toBe(true)
  })
})
