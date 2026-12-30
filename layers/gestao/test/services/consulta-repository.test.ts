import { describe, expect, it } from 'vitest'
import { criarClienteGestao, type Fetcher } from '../../app/services/clienteGestao'
import { HttpGestaoRepository } from '../../app/services/HttpGestaoRepository'
import { MockGestaoRepository } from '../../app/services/MockGestaoRepository'
import type { ConsultaFeita } from '../../domain/consulta'
import { armazemEmMemoria } from '../helpers/servidor-falso'

/**
 * «Já consultado» chega ao front como 409 COM a consulta existente. Se o 409 genérico
 * engolisse isso (virando «alterado por outra pessoa, recarregue»), a tela não teria como
 * oferecer «usar a já feita» — e a pessoa pagaria de novo sem saber. O mock (demo) faz a
 * mesma pergunta, para a tela se comportar igual nos dois modos.
 */

const existente = { id: 'C-0001', documentoMascarado: '529.***.***-25', produto: 28, status: 'concluida', quando: '02/12/2026 10:00', quem: 'Ana' } as ConsultaFeita

function http(fetcher: Fetcher) {
  const chamadas: { url: string; method?: string; body?: unknown }[] = []
  const api = criarClienteGestao({
    fetcher: (async (url: string, o?: { method?: string; body?: unknown }) => {
      chamadas.push({ url, method: o?.method, body: o?.body })
      return fetcher(url, o)
    }) as Fetcher,
    token: () => 'tok',
  })
  return { repo: new HttpGestaoRepository(api, { ler: () => undefined, gravar: () => {} }, () => 'dono'), chamadas }
}
const erro409 = (statusMessage: string, data: Record<string, unknown> = {}) =>
  Object.assign(new Error('x'), { status: 409, data: { statusCode: 409, statusMessage, data } })

describe('http: consulta', () => {
  it('409 com consultaExistente → falha que carrega a consulta (não vira «recarregue»)', async () => {
    const { repo } = http(async () => {
      throw erro409('Este documento já foi consultado.', { consultaExistente: existente })
    })
    const r = await repo.consultar({ documento: '529.982.247-25', finalidade: 'Locação', produto: 28 })
    expect(r).toEqual({ ok: false, erro: 'Este documento já foi consultado.', consultaExistente: existente })
  })

  it('409 de consulta em andamento mantém a frase do servidor', async () => {
    const { repo } = http(async () => {
      throw erro409('Já existe uma consulta deste documento em andamento.')
    })
    expect(await repo.consultar({ documento: '529.982.247-25', finalidade: 'Locação', produto: 28 })).toEqual({
      ok: false,
      erro: 'Já existe uma consulta deste documento em andamento.',
    })
  })

  it('reutilizar vai para a rota da consulta, com a finalidade', async () => {
    const { repo, chamadas } = http(async () => ({ consulta: existente }) as never)
    const r = await repo.reutilizarConsulta('C-0001', { finalidade: 'Venda', contratoId: null })
    expect(r).toEqual({ ok: true, consulta: existente })
    expect(chamadas[0]).toMatchObject({ url: '/api/gestao/consultas/C-0001/reutilizar', method: 'POST', body: { finalidade: 'Venda', contratoId: null } })
  })

  it('login da Rede Busca: ler, salvar e remover nas rotas próprias', async () => {
    const conta = { login: 'imob', atualizadoPorNome: 'Ana', atualizadoEm: '2026-12-17T12:00:00Z' }
    const { repo, chamadas } = http(async (url, o) => (o?.method === 'DELETE' ? null : { conta }) as never)
    expect(await repo.lerContaConsulta()).toEqual({ ok: true, conta })
    expect(await repo.salvarContaConsulta({ login: 'imob', senha: 'x_y' })).toEqual({ ok: true, conta })
    expect((await repo.removerContaConsulta()).ok).toBe(true)
    expect(chamadas.map((c) => `${c.method ?? 'GET'} ${c.url}`)).toEqual([
      'GET /api/gestao/consulta-conta',
      'PUT /api/gestao/consulta-conta',
      'DELETE /api/gestao/consulta-conta',
    ])
  })
})

describe('mock (demo): consulta', () => {
  const montar = () => new MockGestaoRepository(armazemEmMemoria(), () => ({ nome: 'Helena' }), async () => { throw new Error('sem semente') }, () => '17/12/2026 10:00')

  it('mesmo documento e produto: pergunta antes; confirmarNova consulta de novo; outro produto não pergunta', async () => {
    const repo = montar()
    const a = await repo.consultar({ documento: '529.982.247-25', finalidade: 'Locação', produto: 28 })
    expect(a.ok && a.consulta).toMatchObject({ produto: 28, simulada: true })
    const b = await repo.consultar({ documento: '52998224725', finalidade: 'Venda', produto: 28 })
    expect(b).toMatchObject({ ok: false, consultaExistente: { id: a.ok ? a.consulta.id : '' } })
    expect((await repo.consultar({ documento: '52998224725', finalidade: 'Venda', produto: 28, confirmarNova: true })).ok).toBe(true)
    expect((await repo.consultar({ documento: '52998224725', finalidade: 'Venda', produto: 29 })).ok).toBe(true)
  })

  it('reutilizar devolve a existente sem criar outra', async () => {
    const repo = montar()
    const a = await repo.consultar({ documento: '529.982.247-25', finalidade: 'Locação', produto: 28 })
    const id = a.ok ? a.consulta.id : ''
    const r = await repo.reutilizarConsulta(id, { finalidade: 'Venda', contratoId: null })
    expect(r.ok && r.consulta.id).toBe(id)
  })

  it('o demo não tem login da Rede Busca a configurar', async () => {
    expect(await montar().lerContaConsulta()).toEqual({ ok: true, conta: null })
  })
})
