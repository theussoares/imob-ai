import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { VistoriaModulo } from '~~/layers/gestao/domain/types'
import { laudoPadrao } from '~~/layers/gestao/domain/vistoria-modelo'
import { toVistoriaRow } from '~~/server/mappers/gestao-vistoria'
import { memoriaSupabase } from '../helpers/memoria-supabase'

/**
 * Decurso do prazo de ciência pelo cron diário. A vistoria publicada cujo prazo venceu sem resposta do inquilino
 * vira `aprovada_por_decurso`, com evento do `sistema` (o laudo impresso data o desfecho por ele).
 *
 * As ameaças são de corrida e de alcance, não de autorização (o cron não tem usuário):
 * - o inquilino aceita no mesmo instante em que o cron grava: o decurso NÃO pode sobrescrever o aceite (a
 *   gravação exige a versão lida; perdeu, desiste);
 * - rodar duas vezes (retry da Vercel, cron manual) não pode duplicar o evento que serve de prova;
 * - vistoria sem `prazo_ate` (o e-mail não saiu) nunca decorre: o prazo não corre para quem não foi avisado;
 * - tenant com a flag `vistorias` desligada não é tocado (recurso novo vai à produção desligado);
 * - a escrita usa o tenant DA LINHA lida, como a retenção do portal.
 */
const flags = vi.hoisted(() => ({ ligados: new Set<string>() }))
vi.mock('~~/server/utils/entitlement', async (original) => ({
  ...(await original<typeof import('~~/server/utils/entitlement')>()),
  vistoriasAtiva: async (tenantId: string) => flags.ligados.has(tenantId),
}))

import { aplicarDecurso, LOTE_DECURSO } from '~~/server/utils/vistoria-decurso'

const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const T2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const DESLIGADO = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const AGORA = new Date('2026-12-10T12:00:00.000Z')
const VENCIDO = '2026-12-09T12:00:00.000Z'
const FUTURO = '2026-12-11T12:00:00.000Z'

let seq = 0
const gerarId = () => `90000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`

function vistoria(o: Partial<VistoriaModulo> = {}): VistoriaModulo {
  return {
    id: gerarId(), locacaoId: 'L-2026-0001', tipo: 'entrada', estado: 'publicada', vistoriadorId: gerarId(),
    publicadaEm: '2026-12-01T10:00:00.000Z', emailEnviadoEm: '2026-12-04T12:00:00.000Z', prazoAte: VENCIDO,
    origemId: null, entradaId: null, laudo: laudoPadrao(gerarId), adendos: [], criadaEm: '2026-12-01T09:00:00.000Z', ...o,
  }
}
const linha = (v: VistoriaModulo, tenant = T) => ({ ...toVistoriaRow(v, tenant), versao: 3, created_at: v.criadaEm, created_by: 'x' })

let m: ReturnType<typeof memoriaSupabase>
const linhaDe = (id: string) => m.tabelas.gestao_vistorias!.find((r) => r.id === id)!
const eventos = (tipo?: string) => (m.tabelas.gestao_vistoria_eventos ?? []).filter((e) => !tipo || e.tipo === tipo)

function banco(vs: [VistoriaModulo, string?][]) {
  m = memoriaSupabase({ gestao_vistorias: vs.map(([v, t]) => linha(v, t)), gestao_vistoria_eventos: [] })
}

beforeEach(() => {
  seq = 0
  flags.ligados = new Set([T, T2])
})

describe('aplicarDecurso', () => {
  test('vencida vira aprovada por decurso, com versão nova e evento do sistema no tenant da linha', async () => {
    const a = vistoria()
    const b = vistoria({ locacaoId: 'L-2026-0009' })
    banco([[a], [b, T2]])
    expect(await aplicarDecurso(m.db, AGORA)).toEqual({ aprovadas: 2 })
    expect(linhaDe(a.id)).toMatchObject({ tenant_id: T, estado: 'aprovada_por_decurso', versao: 4 })
    expect(linhaDe(b.id)).toMatchObject({ tenant_id: T2, estado: 'aprovada_por_decurso' })
    expect(eventos('aprovada_por_decurso')).toEqual([
      expect.objectContaining({ tenant_id: T, vistoria_id: a.id, locacao_id: a.locacaoId, ator_member_id: null, ator_portal_user_id: null, dados: { prazoAte: VENCIDO } }),
      expect.objectContaining({ tenant_id: T2, vistoria_id: b.id, locacao_id: 'L-2026-0009' }),
    ])
  })

  test('rodar duas vezes não duplica o evento', async () => {
    banco([[vistoria()]])
    await aplicarDecurso(m.db, AGORA)
    expect(await aplicarDecurso(m.db, AGORA)).toEqual({ aprovadas: 0 })
    expect(eventos('aprovada_por_decurso')).toHaveLength(1)
  })

  test('sem prazo (e-mail não saiu), prazo no futuro ou já respondida: não entra', async () => {
    const semPrazo = vistoria({ prazoAte: null, emailEnviadoEm: null })
    const noPrazo = vistoria({ prazoAte: FUTURO })
    const aceita = vistoria({ estado: 'aceita' })
    const contestada = vistoria({ estado: 'contestada' })
    banco([[semPrazo], [noPrazo], [aceita], [contestada]])
    expect(await aplicarDecurso(m.db, AGORA)).toEqual({ aprovadas: 0 })
    for (const v of [semPrazo, noPrazo]) expect(linhaDe(v.id).estado).toBe('publicada')
    expect(linhaDe(aceita.id).estado).toBe('aceita')
    expect(linhaDe(contestada.id).estado).toBe('contestada')
    expect(eventos()).toEqual([])
  })

  test('tenant com a flag desligada não é tocado, e não trava o lote dos outros', async () => {
    const desligadas = Array.from({ length: LOTE_DECURSO + 1 }, () => vistoria())
    const ligada = vistoria()
    banco([...desligadas.map((v) => [v, DESLIGADO] as [VistoriaModulo, string]), [ligada]])
    expect(await aplicarDecurso(m.db, AGORA)).toEqual({ aprovadas: 1 })
    expect(desligadas.every((v) => linhaDe(v.id).estado === 'publicada')).toBe(true)
    expect(linhaDe(ligada.id).estado).toBe('aprovada_por_decurso')
  })

  test('o inquilino aceitou entre a leitura e a gravação: o aceite fica, sem evento de decurso', async () => {
    const v = vistoria()
    banco([[v]])
    // A corrida real: o update do cron chega depois de o aceite do portal ter subido a versão.
    const from = m.db.from.bind(m.db)
    m.db.from = (tabela: string) => {
      const c = from(tabela)
      if (tabela !== 'gestao_vistorias') return c
      const update = c.update.bind(c)
      c.update = (valores: unknown) => {
        Object.assign(linhaDe(v.id), { estado: 'aceita', versao: 4 })
        return update(valores)
      }
      return c
    }
    expect(await aplicarDecurso(m.db, AGORA)).toEqual({ aprovadas: 0 })
    expect(linhaDe(v.id)).toMatchObject({ estado: 'aceita', versao: 4 })
    expect(eventos('aprovada_por_decurso')).toEqual([])
  })

  test('o evento falha depois do estado gravado: o decurso vale, conta, e a próxima vistoria segue', async () => {
    // O cron não volta a uma linha que já não está publicada, então o evento perdido não é refeito; o que
    // segura o laudo é a data do desfecho vir do prazo (`desfechoDe`), e não do evento.
    const primeira = vistoria()
    const segunda = vistoria()
    banco([[primeira], [segunda]])
    const from = m.db.from.bind(m.db)
    let falhas = 1
    m.db.from = (tabela: string) => {
      const c = from(tabela)
      if (tabela !== 'gestao_vistoria_eventos') return c
      const insert = c.insert.bind(c)
      c.insert = (linha: unknown) => (falhas-- > 0 ? (Promise.resolve({ data: null, error: { message: 'timeout simulado' } }) as never) : insert(linha))
      return c
    }
    expect(await aplicarDecurso(m.db, AGORA)).toEqual({ aprovadas: 2 })
    expect(linhaDe(primeira.id).estado).toBe('aprovada_por_decurso')
    expect(linhaDe(segunda.id).estado).toBe('aprovada_por_decurso')
    expect(eventos('aprovada_por_decurso').map((e) => e.vistoria_id)).toEqual([segunda.id])
  })

  test('falha ao gravar uma vistoria não derruba as outras', async () => {
    const primeira = vistoria()
    const segunda = vistoria()
    banco([[primeira], [segunda]])
    const from = m.db.from.bind(m.db)
    let vez = 0
    m.db.from = (tabela: string) => {
      const c = from(tabela)
      if (tabela === 'gestao_vistorias') {
        const update = c.update.bind(c)
        c.update = (valores: unknown) => {
          if (vez++ === 0) throw new Error('banco fora')
          return update(valores)
        }
      }
      return c
    }
    expect(await aplicarDecurso(m.db, AGORA)).toEqual({ aprovadas: 1 })
    expect([linhaDe(primeira.id).estado, linhaDe(segunda.id).estado]).toEqual(['publicada', 'aprovada_por_decurso'])
  })

  test('o laudo publicado não é regravado: só estado e versão mudam', async () => {
    // `gravarVistoria` reescreveria o laudo passando pelo schema; num laudo publicado, que é prova, qualquer
    // normalização do schema seria alteração feita por ninguém.
    const v = vistoria()
    banco([[v]])
    const antes = structuredClone(linhaDe(v.id))
    await aplicarDecurso(m.db, AGORA)
    expect(linhaDe(v.id)).toEqual({ ...antes, estado: 'aprovada_por_decurso', versao: 4 })
  })
})
