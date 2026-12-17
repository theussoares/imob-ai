import { describe, expect, test } from 'vitest'
import { acoesDoCiclo } from '~~/shared/utils/classificados-ciclo'

const agora = new Date('2026-12-17T12:00:00Z')
const dias = (n: number) => new Date(agora.getTime() + n * 86_400_000).toISOString()
const base = { expiraEm: null, saiuDoArEm: null, recusadoEm: null }

describe('acoesDoCiclo', () => {
  test('no ar vencido sai do ar', () => {
    expect(acoesDoCiclo([{ ...base, propertyId: 'a', situacao: 'no_ar', expiraEm: dias(-1) }], agora))
      .toEqual([{ tipo: 'tirar_do_ar', propertyId: 'a' }])
  })
  test('no ar que expira amanhã não muda', () => {
    expect(acoesDoCiclo([{ ...base, propertyId: 'a', situacao: 'no_ar', expiraEm: dias(1) }], agora)).toEqual([])
  })
  test('fora do ar há 30 dias é apagado e registrado', () => {
    expect(acoesDoCiclo([{ ...base, propertyId: 'b', situacao: 'fora_do_ar', saiuDoArEm: dias(-30) }], agora))
      .toEqual([{ tipo: 'apagar', propertyId: 'b', registrar: true }])
  })
  test('fora do ar há 29 dias ainda espera', () => {
    expect(acoesDoCiclo([{ ...base, propertyId: 'b', situacao: 'fora_do_ar', saiuDoArEm: dias(-29) }], agora)).toEqual([])
  })
  test('encerrado há 30 dias é apagado e registrado', () => {
    expect(acoesDoCiclo([{ ...base, propertyId: 'c', situacao: 'encerrado', saiuDoArEm: dias(-30) }], agora))
      .toEqual([{ tipo: 'apagar', propertyId: 'c', registrar: true }])
  })
  // Recusado nunca foi público: não vira linha em classificados_encerrados.
  test('recusado há 30 dias é apagado sem registro', () => {
    expect(acoesDoCiclo([{ ...base, propertyId: 'd', situacao: 'recusado', recusadoEm: dias(-30) }], agora))
      .toEqual([{ tipo: 'apagar', propertyId: 'd', registrar: false }])
  })
  test('em análise nunca é tocado, por mais antigo que seja', () => {
    expect(acoesDoCiclo([{ ...base, propertyId: 'e', situacao: 'em_analise', expiraEm: dias(-90), saiuDoArEm: dias(-90) }], agora))
      .toEqual([])
  })
})
