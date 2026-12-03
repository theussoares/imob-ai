import { describe, expect, test } from 'vitest'
import {
  adendoSchema,
  laudoSchema,
  toEvento,
  toMidia,
  toOcorrencia,
  toVistoria,
  toVistoriaRow,
  type GestaoVistoriaRow,
} from '~~/server/mappers/gestao-vistoria'

/**
 * O laudo é jsonb sem schema no banco e chega do aparelho do vistoriador, que pode estar numa versão
 * velha do app. O Zod é o que impede um item sem `id` de entrar: sem id, a mídia, a contestação e a
 * comparação de saída que apontam para ele ficam órfãs, e o erro só aparece na disputa da caução.
 */
const T = '11111111-1111-4111-8111-111111111111'
const V = '22222222-2222-4222-8222-222222222222'
const M = '33333333-3333-4333-8333-333333333333'

const laudo = {
  ambientes: [{ id: 'a1', nome: 'Sala', itens: [{ id: 'i1', nome: 'Porta', campos: ['material', 'estado'], material: 'metal', estado: 'bom', observacao: '' }] }],
}

function row(o: Partial<GestaoVistoriaRow> = {}): GestaoVistoriaRow {
  return {
    tenant_id: T,
    id: V,
    locacao_id: 'L-2026-0001',
    tipo: 'entrada',
    estado: 'rascunho',
    vistoriador_member_id: M,
    origem_id: null,
    entrada_id: null,
    publicada_em: null,
    email_enviado_em: null,
    prazo_ate: null,
    laudo,
    adendos: [],
    versao: 3,
    created_at: '2026-12-02T12:00:00.000Z',
    ...o,
  }
}

describe('laudoSchema', () => {
  test('rejeita item sem id', () => {
    const semId = { ambientes: [{ id: 'a1', nome: 'Sala', itens: [{ nome: 'Porta', campos: ['estado'], observacao: '' }] }] }
    expect(laudoSchema.safeParse(semId).success).toBe(false)
  })

  test('rejeita ambiente sem id e campo fora da lista', () => {
    expect(laudoSchema.safeParse({ ambientes: [{ nome: 'Sala', itens: [] }] }).success).toBe(false)
    const campoInventado = { ambientes: [{ id: 'a', nome: 'Sala', itens: [{ id: 'i', nome: 'P', campos: ['preco'], observacao: '' }] }] }
    expect(laudoSchema.safeParse(campoInventado).success).toBe(false)
  })

  test('descarta chave desconhecida do item em vez de guardá-la', () => {
    const comLixo = { ambientes: [{ id: 'a', nome: 'Sala', itens: [{ id: 'i', nome: 'P', campos: ['estado'], observacao: '', cpfDoInquilino: '123' }] }] }
    const r = laudoSchema.parse(comLixo)
    expect(r.ambientes[0]!.itens[0]).not.toHaveProperty('cpfDoInquilino')
  })

  test('material, pintura e estado só aceitam as opções da lista do domínio', () => {
    const com = (campos: Record<string, string>) => ({ ambientes: [{ id: 'a', nome: 'Sala', itens: [{ id: 'i', nome: 'P', campos: ['material'], observacao: '', ...campos }] }] })
    expect(laudoSchema.safeParse(com({ material: 'metal', pintura: 'nova', estado: 'bom' })).success).toBe(true)
    expect(laudoSchema.safeParse(com({ material: 'ouro' })).success).toBe(false)
    expect(laudoSchema.safeParse(com({ pintura: 'linda' })).success).toBe(false)
    expect(laudoSchema.safeParse(com({ estado: 'otimo' })).success).toBe(false)
  })

  test('aceita o laudo padrão inteiro', async () => {
    const { laudoPadrao } = await import('~~/layers/gestao/domain/vistoria-modelo')
    let n = 0
    expect(laudoSchema.safeParse(laudoPadrao(() => `id${++n}`)).success).toBe(true)
  })
})

describe('adendoSchema', () => {
  test('exige número positivo e justificativa', () => {
    const ok = { id: 'ad1', numero: 1, publicadoEm: '2026-12-04T12:00:00.000Z', correcoes: [{ itemId: 'i1', campos: { estado: 'regular' }, justificativa: 'mancha' }] }
    expect(adendoSchema.safeParse(ok).success).toBe(true)
    expect(adendoSchema.safeParse({ ...ok, numero: 0 }).success).toBe(false)
    expect(adendoSchema.safeParse({ ...ok, correcoes: [{ itemId: 'i1', campos: { estado: 'regular' } }] }).success).toBe(false)
  })
})

describe('toVistoria', () => {
  test('converte a linha e devolve a versão à parte', () => {
    const r = toVistoria(row())
    expect(r.versao).toBe(3)
    expect(r.vistoria).toEqual({
      id: V,
      locacaoId: 'L-2026-0001',
      tipo: 'entrada',
      estado: 'rascunho',
      vistoriadorId: M,
      origemId: null,
      entradaId: null,
      publicadaEm: null,
      emailEnviadoEm: null,
      prazoAte: null,
      laudo,
      adendos: [],
      criadaEm: '2026-12-02T12:00:00.000Z',
    })
  })

  test('aceita adendos vazios e lança com laudo malformado', () => {
    expect(toVistoria(row({ adendos: [] })).vistoria.adendos).toEqual([])
    expect(() => toVistoria(row({ laudo: { ambientes: [{ nome: 'x' }] } }))).toThrow()
  })

  test('adendos têm teto: a lista é regravada inteira a cada gravação', () => {
    const adendo = (n: number) => ({ id: `ad${n}`, numero: n, publicadoEm: '2026-12-04T12:00:00.000Z', correcoes: [] })
    expect(() => toVistoria(row({ adendos: Array.from({ length: 51 }, (_, i) => adendo(i + 1)) }))).toThrow()
    expect(toVistoria(row({ adendos: Array.from({ length: 50 }, (_, i) => adendo(i + 1)) })).vistoria.adendos).toHaveLength(50)
  })

  test('estado fora dos oito lança: falha fechado em vez de supor um estado', () => {
    expect(() => toVistoria(row({ estado: 'aprovada' }))).toThrow()
  })

  test('ida e volta: a linha gravada não leva tenant de fora nem versão', () => {
    const { vistoria } = toVistoria(row())
    const r = toVistoriaRow(vistoria, T)
    expect(r.tenant_id).toBe(T)
    expect(r).not.toHaveProperty('versao')
    expect(r.laudo).toEqual(laudo)
  })
})

describe('toMidia, toEvento, toOcorrencia', () => {
  test('mídia: remetente membro ou cliente, nunca os dois', () => {
    const base = {
      tenant_id: T, id: M, vistoria_id: V, locacao_id: 'L-2026-0001', alvo_tipo: 'item', alvo_id: 'i1', tipo: 'foto',
      storage_path: `${T}/${V}/${M}.jpg`, mime: 'image/jpeg', tamanho: 1000, sha256: null, capturada_em: '2026-12-02T10:00:00.000Z',
      recebida_em: null, enviado_por_member: 'mem', enviado_por_portal_user: null, confirmada: false, created_at: '2026-12-02T12:00:00.000Z',
    }
    const m = toMidia(base)
    expect(m.enviadoPor).toEqual({ tipo: 'membro', id: 'mem' })
    expect(m.alvoTipo).toBe('item')
    expect(toMidia({ ...base, enviado_por_member: null, enviado_por_portal_user: 'pu' }).enviadoPor).toEqual({ tipo: 'portal_user', id: 'pu' })
    expect(() => toMidia({ ...base, alvo_tipo: 'qualquer' })).toThrow()
  })

  test('evento sem autor é do sistema (cron do decurso)', () => {
    const e = toEvento({
      tenant_id: T, id: 'e1', vistoria_id: V, locacao_id: 'L-2026-0001', tipo: 'aprovada_por_decurso',
      ator_member_id: null, ator_portal_user_id: null, ator_nome: '', dados: {}, criado_em: '2026-12-08T03:00:00.000Z',
    })
    expect(e.ator).toEqual({ tipo: 'sistema', id: null, nome: '' })
  })

  test('ocorrência não vista tem vistoPor e vistoEm nulos', () => {
    const o = toOcorrencia({
      tenant_id: T, id: 'o1', locacao_id: 'L-2026-0001', texto: 'goteira no quarto', portal_user_id: 'pu',
      criado_em: '2026-12-02T12:00:00.000Z', visto_por_member: null, visto_em: null,
    })
    expect(o).toEqual({ id: 'o1', locacaoId: 'L-2026-0001', texto: 'goteira no quarto', portalUserId: 'pu', criadaEm: '2026-12-02T12:00:00.000Z', vistoPor: null, vistoEm: null })
  })
})
