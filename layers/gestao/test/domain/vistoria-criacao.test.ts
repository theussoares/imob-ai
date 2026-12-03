import { describe, expect, it } from 'vitest'
import type { LaudoVistoria, VistoriaModulo } from '../../domain/types'
import { laudoDaNovaVistoria, regraDaNovaVistoria } from '../../domain/vistoria-criacao'

/**
 * A regra mora no domínio porque servidor e demo a usam; os casos de ponta a ponta (escopo por tenant, 404 de
 * origem alheia, gravação) estão em `test/server/gestao-vistorias.test.ts`. Aqui fica o que só o domínio vê: a
 * forma do laudo com que a vinculada nasce.
 */

const laudo = (): LaudoVistoria => ({
  ambientes: [
    {
      id: 'a1',
      nome: 'Sala',
      itens: [{ id: 'i1', nome: 'Piso', campos: ['material', 'estado'], material: 'ceramica', estado: 'bom', observacao: '', refEntradaId: 'e1' }],
    },
  ],
})

const vistoria = (o: Partial<VistoriaModulo>): VistoriaModulo => ({
  id: 'v1',
  locacaoId: 'L-2026-0001',
  tipo: 'saida',
  estado: 'contestada',
  vistoriadorId: 'm1',
  publicadaEm: '2026-12-02T10:00:00.000Z',
  emailEnviadoEm: null,
  prazoAte: null,
  origemId: null,
  entradaId: 've',
  laudo: laudo(),
  adendos: [{ id: 'ad1', numero: 1, publicadoEm: '2026-12-03T10:00:00.000Z', correcoes: [{ itemId: 'i1', campos: { estado: 'regular' }, justificativa: 'x' }] }],
  criadaEm: '2026-12-01T10:00:00.000Z',
  ...o,
})

function contador() {
  let n = 0
  return () => `n${++n}`
}

describe('laudoDaNovaVistoria', () => {
  it('vinculada: valores do vigente, sem a marca de adendo, ids novos e a referência à entrada preservada', () => {
    const r = laudoDaNovaVistoria(vistoria({}), null, contador())
    const item = r.ambientes[0]!.itens[0]!
    expect(item.estado).toBe('regular')
    // A marca `origem` é do vigente (diz que adendo mudou o campo). Copiada, a vinculada diria que o adendo da
    // original corrigiu um laudo que ainda nem foi a campo, e o laudo impresso da nova mostraria isso.
    expect(item).not.toHaveProperty('origem')
    expect(item.id).not.toBe('i1')
    expect(r.ambientes[0]!.id).not.toBe('a1')
    expect(item.refEntradaId).toBe('e1')
  })

  it('a original não muda: a cópia é outra árvore', () => {
    const o = vistoria({})
    laudoDaNovaVistoria(o, null, contador()).ambientes[0]!.itens[0]!.estado = 'ruim'
    expect(o.laudo.ambientes[0]!.itens[0]!.estado).toBe('bom')
  })
})

describe('regraDaNovaVistoria', () => {
  it('vinculada de saída leva a entrada da original, mesmo que exista uma entrada publicada mais recente', () => {
    const antiga = vistoria({ id: 've', tipo: 'entrada', estado: 'aceita', entradaId: null, publicadaEm: '2026-01-01T10:00:00.000Z' })
    const recente = vistoria({ id: 've2', tipo: 'entrada', estado: 'substituida', entradaId: null, publicadaEm: '2026-06-01T10:00:00.000Z' })
    const r = regraDaNovaVistoria([antiga, recente, vistoria({})], { tipo: 'saida', origemId: 'v1' })
    expect(r).toMatchObject({ ok: true, entrada: { id: 've' } })
  })
})
