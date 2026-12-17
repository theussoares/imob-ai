import { beforeEach, describe, expect, test, vi } from 'vitest'
import { enviarFotosLocais, type FotoItem } from '../../app/utils/foto-anuncio'

/**
 * Ameaça: lote 1 já está no bucket privado e o lote 2 cai. Se a lista só voltasse no fim, a tela ficaria com tudo
 * `local` e a nova tentativa subiria tudo de novo, deixando arquivos órfãos num bucket que ninguém lista.
 */
class Leitor {
  result = 'data:image/webp;base64,AAAA'
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  readAsDataURL() { queueMicrotask(() => this.onload?.()) }
}
const local = (n: number): FotoItem => ({ chave: `l${n}`, estado: 'local', url: `x${n}`, lg: new Blob(['a']), sm: new Blob(['b']) })

beforeEach(() => {
  vi.stubGlobal('FileReader', Leitor)
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} })
})

describe('enviarFotosLocais', () => {
  test('falha no 2o lote: o que o 1o subiu é entregue por onLote e a nova tentativa só envia o que falta', async () => {
    const itens = [local(1), local(2), local(3), local(4), local(5)]
    let chamadas = 0
    const falha = async (_id: string, corpo: unknown[]) => {
      chamadas++
      if (chamadas === 2) throw new Error('caiu')
      return { fotos: corpo.map((_, k) => ({ path: `p${chamadas}-${k}`, pathSm: `s${chamadas}-${k}`, url: `u${chamadas}-${k}` })) }
    }
    let atual = itens
    await expect(enviarFotosLocais('id', itens, falha, (l) => { atual = l })).rejects.toThrow('caiu')
    expect(atual.map((f) => f.estado)).toEqual(['pendente', 'pendente', 'local', 'local', 'local'])

    const corpos: number[] = []
    await enviarFotosLocais('id', atual, async (_i, corpo) => { corpos.push(corpo.length); return { fotos: corpo.map((_, k) => ({ path: `q${k}`, pathSm: `r${k}`, url: 'u' })) } }, (l) => { atual = l })
    expect(corpos).toEqual([2, 1])
    expect(atual.every((f) => f.estado === 'pendente')).toBe(true)
  })
})
