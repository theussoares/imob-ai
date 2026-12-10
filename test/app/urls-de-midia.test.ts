import { describe, expect, it } from 'vitest'
import { criarUrlsDeMidia, IDADE_RENOVACAO_MS, renovacaoFalhou } from '../../layers/gestao/domain/urls-de-midia'

/** Buscas penduradas que o teste libera à mão, para medir quantas rodam ao mesmo tempo. */
function buscaControlada() {
  let ativas = 0
  let pico = 0
  const chamadas: string[] = []
  const pendentes: Array<() => void> = []
  const buscar = (id: string) => {
    chamadas.push(id)
    ativas++
    pico = Math.max(pico, ativas)
    return new Promise<string | null>((resolve) => {
      pendentes.push(() => {
        ativas--
        resolve(`u:${id}`)
      })
    })
  }
  return { buscar, chamadas, pico: () => pico, liberar: () => pendentes.splice(0).forEach((f) => f()) }
}

const esperar = () => new Promise((r) => setTimeout(r, 0))

describe('urls de mídia', () => {
  it('não pede duas vezes o mesmo id', async () => {
    const chamadas: string[] = []
    const u = criarUrlsDeMidia(async (id) => (chamadas.push(id), `u:${id}`))
    await u.pedir(['a', 'b'])
    await u.pedir(['a', 'b', 'c'])
    await Promise.all([u.pedir(['d']), u.pedir(['d'])])
    expect(chamadas).toEqual(['a', 'b', 'c', 'd'])
    expect(u.url('a')).toBe('u:a')
  })

  it('url é undefined enquanto o id não foi pedido', () => {
    expect(criarUrlsDeMidia(async () => 'x').url('z')).toBeUndefined()
  })

  it('no máximo 4 buscas ao mesmo tempo', async () => {
    const c = buscaControlada()
    const u = criarUrlsDeMidia(c.buscar)
    const fim = u.pedir(['1', '2', '3', '4', '5', '6', '7', '8', '9'])
    await esperar()
    expect(c.chamadas).toHaveLength(4)
    for (let i = 0; i < 5; i++) {
      c.liberar()
      await esperar()
    }
    await fim
    expect(c.chamadas).toHaveLength(9)
    expect(c.pico()).toBe(4)
  })

  it('renovar busca de novo; duas seguidas dentro de 50 s: a segunda grava null sem buscar', async () => {
    let n = 0
    let t = 0
    const u = criarUrlsDeMidia(async () => `u${++n}`, () => {}, () => t)
    await u.pedir(['a'])
    await u.renovar('a')
    expect(u.url('a')).toBe('u2')
    t = 10_000
    await u.renovar('a')
    expect(u.url('a')).toBeNull()
    expect(n).toBe(2)
  })

  it('segunda expiração depois de 50 s renova de novo', async () => {
    let n = 0
    let t = 0
    const u = criarUrlsDeMidia(async () => `u${++n}`, () => {}, () => t)
    await u.pedir(['a'])
    await u.renovar('a')
    t = IDADE_RENOVACAO_MS + 1
    await u.renovar('a')
    expect(u.url('a')).toBe('u3')
    expect(n).toBe(3)
  })

  it('busca que falha vira null mas é pedida de novo no próximo pedido', async () => {
    let n = 0
    const u = criarUrlsDeMidia(async () => {
      n++
      if (n === 1) throw new Error('rede')
      return 'ok'
    })
    await u.pedir(['a'])
    expect(u.url('a')).toBeNull()
    await u.pedir(['a'])
    expect(u.url('a')).toBe('ok')
    expect(n).toBe(2)
  })

  it('a renovação que fica sem URL deixa o ↻ da miniatura pedir de novo', async () => {
    // O ↻ chama `pedir`. Sem esquecer o pedido antigo, ele devolvia a promessa já resolvida e o toque não fazia nada.
    let falhar = false
    const chamadas: string[] = []
    let t = 0
    const u = criarUrlsDeMidia(async (id) => (chamadas.push(id), falhar ? null : `u:${id}:${chamadas.length}`), () => {}, () => t)
    await u.pedir(['a'])
    falhar = true
    await u.renovar('a')
    expect(u.url('a')).toBeNull()
    falhar = false
    await u.pedir(['a'])
    expect(u.url('a')).toBe('u:a:3')
    t += 1 // a segunda renovação em menos de 50 s também grava null sem buscar, e o ↻ ainda tem de funcionar
    await u.renovar('a')
    expect(u.url('a')).toBeNull()
    await u.pedir(['a'])
    expect(u.url('a')).toBe('u:a:4')
  })
  it('repetir com URL renova (a lazy venceu); sem URL pede de novo; o freio de idade evita laço', async () => {
    let n = 0
    let t = 0
    const u = criarUrlsDeMidia(async (id) => `u:${id}:${++n}`, () => {}, () => t)
    await u.repetir('a')
    expect(u.url('a')).toBe('u:a:1')
    await u.repetir('a')
    expect(u.url('a')).toBe('u:a:2')
    t += 1
    await u.repetir('a')
    expect(u.url('a')).toBeNull()
    await u.repetir('a')
    expect(u.url('a')).toBe('u:a:3')
  })
  it('avisa quem observa a cada mudança', async () => {
    let avisos = 0
    const u = criarUrlsDeMidia(async () => 'x', () => avisos++)
    await u.pedir(['a'])
    expect(avisos).toBeGreaterThan(0)
  })
})

describe('renovação de URL', () => {
  it('a mesma URL depois de renovar conta como falha', () => {
    expect(renovacaoFalhou('u1', 'u1')).toBe(true)
  })
  it('sem URL (null ou ainda undefined) depois de renovar conta como falha', () => {
    expect(renovacaoFalhou('u1', null)).toBe(true)
    expect(renovacaoFalhou('u1', undefined)).toBe(true)
  })
  it('URL diferente é uma renovação que funcionou', () => {
    expect(renovacaoFalhou('u1', 'u2')).toBe(false)
  })
})
