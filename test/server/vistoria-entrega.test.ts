import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, test } from 'vitest'
import type { VistoriaModulo } from '~~/layers/gestao/domain/types'
import { laudoPadrao } from '~~/layers/gestao/domain/vistoria-modelo'
import { toVistoriaRow } from '~~/server/mappers/gestao-vistoria'
import { assinaturaValida, avisoDoProvedor, registrarAvisoDeEntrega, type AvisoDeEntrega } from '~~/server/utils/vistoria-entrega'
import { memoriaSupabase } from '../helpers/memoria-supabase'

/**
 * Entrega e devolução do e-mail de vistoria (L2). As ameaças:
 * - um POST forjado suspende o prazo de ciência de qualquer vistoria (a assinatura é a única porta);
 * - um aviso velho, capturado, é reenviado depois (a assinatura tem prazo);
 * - um aviso de outra vistoria, ou de um e-mail que não é de vistoria, grava evento onde não devia;
 * - o provedor reenvia o mesmo aviso e o histórico, que é prova, ganha linhas duplicadas;
 * - a devolução de UM inquilino suspende o prazo de quem foi avisado, ou a de um e-mail antigo suspende o
 *   prazo aberto por um reenvio que chegou.
 */
const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OUTRO_T = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const INQ = '50000000-0000-4000-8000-000000000001'
const COINQ = '50000000-0000-4000-8000-000000000002'
const PRAZO = '2026-12-14T12:00:00.000Z'
const SEGREDO = `whsec_${Buffer.from('segredo-de-teste-do-webhook').toString('base64')}`
const AGORA = new Date('2026-12-09T12:00:00.000Z')

let seq = 0
const gerarId = () => `90000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`

function vistoria(o: Partial<VistoriaModulo> = {}): VistoriaModulo {
  return {
    id: gerarId(), locacaoId: 'L-2026-0001', tipo: 'entrada', estado: 'publicada', vistoriadorId: gerarId(),
    publicadaEm: '2026-12-09T10:00:00.000Z', emailEnviadoEm: '2026-12-09T11:00:00.000Z', prazoAte: PRAZO,
    origemId: null, entradaId: null, laudo: laudoPadrao(gerarId), adendos: [], criadaEm: '2026-12-01T09:00:00.000Z', ...o,
  }
}

let m: ReturnType<typeof memoriaSupabase>
let v: VistoriaModulo
const linhaDe = () => m.tabelas.gestao_vistorias!.find((r) => r.id === v.id)!
const eventos = (tipo?: string) => (m.tabelas.gestao_vistoria_eventos ?? []).filter((e) => !tipo || e.tipo === tipo)
const enviado = (envios: { portalUserId: string; mensagemId: string | null }[], criadoEm = '2026-12-09T11:00:00.000Z') => ({
  tenant_id: T, id: gerarId(), vistoria_id: v.id, locacao_id: v.locacaoId, tipo: 'email_enviado', ator_member_id: gerarId(),
  ator_portal_user_id: null, ator_nome: 'Gestor', dados: { prazoAte: PRAZO, envios, falhas: [] }, criado_em: criadoEm,
})
const aviso = (tipo: AvisoDeEntrega['tipo'], mensagemId: string, o: Partial<AvisoDeEntrega> = {}): AvisoDeEntrega => ({
  tipo, mensagemId, tenantId: T, vistoriaId: v.id, quando: AGORA.toISOString(), ...(tipo === 'devolvido' ? { motivo: 'Permanent' } : {}), ...o,
})

function banco(...envios: ReturnType<typeof enviado>[]) {
  m = memoriaSupabase({ gestao_vistorias: [{ ...toVistoriaRow(v, T), versao: 3, created_at: v.criadaEm, created_by: 'x' }], gestao_vistoria_eventos: envios })
}

beforeEach(() => {
  seq = 0
  v = vistoria()
})

describe('assinatura', () => {
  const corpo = '{"type":"email.delivered","data":{"email_id":"m1"}}'
  const assinar = (id: string, ts: number, c: string, segredo = SEGREDO) =>
    `v1,${createHmac('sha256', Buffer.from(segredo.slice(6), 'base64')).update(`${id}.${ts}.${c}`).digest('base64')}`
  const ts = Math.floor(AGORA.getTime() / 1000)

  test('a assinatura certa passa, inclusive no meio da lista da troca de segredo', () => {
    expect(assinaturaValida(SEGREDO, { id: 'msg_1', timestamp: String(ts), assinatura: assinar('msg_1', ts, corpo) }, corpo, AGORA)).toBe(true)
    const lista = `v1,b3V0cm8= ${assinar('msg_1', ts, corpo)}`
    expect(assinaturaValida(SEGREDO, { id: 'msg_1', timestamp: String(ts), assinatura: lista }, corpo, AGORA)).toBe(true)
  })

  test.each([
    ['corpo alterado', { corpo: corpo.replace('delivered', 'bounced') }],
    ['outro segredo', { assinatura: assinar('msg_1', ts, corpo, `whsec_${Buffer.from('outro').toString('base64')}`) }],
    ['id trocado', { id: 'msg_2' }],
    ['velha (6 minutos)', { ts: ts - 6 * 60 }],
    ['sem cabeçalho', { assinatura: '' }],
  ])('%s: recusa', (_n, o: { corpo?: string; assinatura?: string; id?: string; ts?: number }) => {
    const t = o.ts ?? ts
    const assinatura = o.assinatura ?? assinar('msg_1', t, corpo)
    expect(assinaturaValida(SEGREDO, { id: o.id ?? 'msg_1', timestamp: String(t), assinatura }, o.corpo ?? corpo, AGORA)).toBe(false)
  })

  test('segredo vazio ou sem o prefixo do provedor: recusa tudo, em vez de assinar com chave vazia', () => {
    const a = assinar('msg_1', ts, corpo)
    expect(assinaturaValida('', { id: 'msg_1', timestamp: String(ts), assinatura: a }, corpo, AGORA)).toBe(false)
    expect(assinaturaValida('qualquer', { id: 'msg_1', timestamp: String(ts), assinatura: a }, corpo, AGORA)).toBe(false)
  })
})

describe('leitura do aviso', () => {
  const tags = { tenant: T, vistoria: '90000000-0000-4000-8000-000000000001' }

  test('entrega e devolução de e-mail de vistoria, com etiquetas em objeto ou em lista', () => {
    expect(avisoDoProvedor({ type: 'email.delivered', created_at: '2026-12-09T12:00:00Z', data: { email_id: 'm1', tags } })).toMatchObject({
      tipo: 'entregue', mensagemId: 'm1', tenantId: T, vistoriaId: tags.vistoria,
    })
    const lista = Object.entries(tags).map(([name, value]) => ({ name, value }))
    expect(avisoDoProvedor({ type: 'email.bounced', data: { email_id: 'm1', tags: lista, bounce: { type: 'Permanent', message: 'texto do servidor' } } })).toMatchObject({
      tipo: 'devolvido', motivo: 'Permanent',
    })
  })

  test('o motivo leva só o tipo da devolução: a mensagem do servidor de destino costuma citar o endereço', () => {
    const a = avisoDoProvedor({ type: 'email.bounced', data: { email_id: 'm1', tags, bounce: { type: 'Permanent', message: 'fulano@exemplo: no such user' } } })
    expect(JSON.stringify(a)).not.toContain('exemplo')
  })

  test.each([
    ['outro tipo de evento', { type: 'email.opened', data: { email_id: 'm1', tags } }],
    ['e-mail sem etiqueta de vistoria (convite, senha)', { type: 'email.delivered', data: { email_id: 'm1', tags: {} } }],
    ['etiqueta que não é uuid', { type: 'email.delivered', data: { email_id: 'm1', tags: { ...tags, tenant: 'x' } } }],
    ['sem id da mensagem', { type: 'email.delivered', data: { tags } }],
    ['corpo vazio', null],
  ])('%s: ignorado', (_n, corpo) => {
    expect(avisoDoProvedor(corpo)).toBeNull()
  })
})

describe('registro', () => {
  test('entrega vira email_entregue com quem recebeu, sem tocar no prazo', async () => {
    banco(enviado([{ portalUserId: INQ, mensagemId: 'm1' }]))
    expect(await registrarAvisoDeEntrega(m.db, aviso('entregue', 'm1'))).toBe('registrado')
    expect(eventos('email_entregue')).toEqual([expect.objectContaining({ tenant_id: T, vistoria_id: v.id, ator_member_id: null, dados: expect.objectContaining({ mensagemId: 'm1', portalUserId: INQ }) })])
    expect(linhaDe()).toMatchObject({ prazo_ate: PRAZO, versao: 3 })
  })

  test('o mesmo aviso de novo não duplica o evento', async () => {
    banco(enviado([{ portalUserId: INQ, mensagemId: 'm1' }]))
    await registrarAvisoDeEntrega(m.db, aviso('entregue', 'm1'))
    expect(await registrarAvisoDeEntrega(m.db, aviso('entregue', 'm1'))).toBe('repetido')
    expect(eventos('email_entregue')).toHaveLength(1)
  })

  test('dois reenvios simultâneos: o segundo perde no índice único (23505) e vira repetido, sem erro ao provedor', async () => {
    // Os dois leram o histórico antes de qualquer um gravar; o banco é quem decide. Um 500 aqui faria o provedor
    // reenviar para sempre um aviso que já está registrado.
    banco(enviado([{ portalUserId: INQ, mensagemId: 'm1' }]))
    const from = m.db.from.bind(m.db)
    m.db.from = ((t: string) => {
      const c = from(t) as Record<string, unknown>
      if (t === 'gestao_vistoria_eventos') c.insert = () => Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key' } })
      return c
    }) as typeof m.db.from
    expect(await registrarAvisoDeEntrega(m.db, aviso('entregue', 'm1'))).toBe('repetido')
  })

  test('outro erro ao gravar o evento propaga: o provedor recebe 500 e reenvia', async () => {
    banco(enviado([{ portalUserId: INQ, mensagemId: 'm1' }]))
    const from = m.db.from.bind(m.db)
    m.db.from = ((t: string) => {
      const c = from(t) as Record<string, unknown>
      if (t === 'gestao_vistoria_eventos') c.insert = () => Promise.resolve({ data: null, error: { code: '57014', message: 'timeout' } })
      return c
    }) as typeof m.db.from
    await expect(registrarAvisoDeEntrega(m.db, aviso('entregue', 'm1'))).rejects.toThrow()
  })

  test('mensagem que não está num email_enviado desta vistoria: nada gravado', async () => {
    banco(enviado([{ portalUserId: INQ, mensagemId: 'm1' }]))
    const umaHoraDepois = new Date(AGORA.getTime() + 61 * 60 * 1000)
    expect(await registrarAvisoDeEntrega(m.db, aviso('devolvido', 'de-outra-vistoria'), umaHoraDepois)).toBe('desconhecido')
    expect(await registrarAvisoDeEntrega(m.db, aviso('devolvido', 'm1', { tenantId: OUTRO_T }))).toBe('desconhecido')
    expect(eventos('email_devolvido')).toEqual([])
    expect(linhaDe().prazo_ate).toBe(PRAZO)
  })

  test('todas as mensagens do envio voltaram: prazo suspenso, com evento, e o decurso deixa de correr', async () => {
    banco(enviado([{ portalUserId: INQ, mensagemId: 'm1' }]))
    expect(await registrarAvisoDeEntrega(m.db, aviso('devolvido', 'm1'))).toBe('suspenso')
    expect(linhaDe()).toMatchObject({ estado: 'publicada', email_enviado_em: null, prazo_ate: null, versao: 4 })
    expect(eventos('email_devolvido')).toHaveLength(1)
    expect(eventos('prazo_suspenso')).toEqual([expect.objectContaining({ dados: expect.objectContaining({ motivo: 'email_devolvido', prazoAte: PRAZO, mensagemIds: ['m1'] }) })])
  })

  test('aviso que chega antes do email_enviado ser gravado: «adiantado» (503), nada gravado, e o reenvio acha o envio', async () => {
    // A recusa do servidor de destino volta em segundos, às vezes antes de `avisarPublicacao` gravar os ids.
    // Com 200 o provedor desistia, e a devolução que suspende o prazo se perdia.
    banco()
    expect(await registrarAvisoDeEntrega(m.db, aviso('devolvido', 'm1'), AGORA)).toBe('adiantado')
    expect(eventos('email_devolvido')).toHaveLength(0)
    m.tabelas.gestao_vistoria_eventos!.push(enviado([{ portalUserId: INQ, mensagemId: 'm1' }]))
    expect(await registrarAvisoDeEntrega(m.db, aviso('devolvido', 'm1'), AGORA)).toBe('suspenso')
  })

  test('devoluções simultâneas dos dois inquilinos: a regra «todas voltaram» relê depois de gravar', async () => {
    // As duas requisições leem o histórico antes de qualquer uma gravar. Com a leitura de antes, cada uma via só
    // a própria devolução, e nenhuma suspendia o prazo.
    banco(enviado([{ portalUserId: INQ, mensagemId: 'm1' }, { portalUserId: COINQ, mensagemId: 'm2' }]))
    const from = m.db.from.bind(m.db)
    let primeira = true
    m.db.from = ((t: string) => {
      const c = from(t) as Record<string, unknown>
      if (t === 'gestao_vistoria_eventos' && primeira) {
        const insert = c.insert as (r: Record<string, unknown>) => unknown
        c.insert = (r: Record<string, unknown>) => {
          primeira = false
          // A outra requisição grava a devolução de m2 no mesmo instante.
          m.tabelas.gestao_vistoria_eventos!.push({ ...r, id: gerarId(), dados: { mensagemId: 'm2', portalUserId: COINQ }, criado_em: AGORA.toISOString() })
          return insert(r)
        }
      }
      return c
    }) as typeof m.db.from
    expect(await registrarAvisoDeEntrega(m.db, aviso('devolvido', 'm1'))).toBe('suspenso')
    expect(eventos('prazo_suspenso')).toHaveLength(1)
  })

  test('um coinquilino recebeu: a devolução do outro é registrada, e o prazo segue', async () => {
    banco(enviado([{ portalUserId: INQ, mensagemId: 'm1' }, { portalUserId: COINQ, mensagemId: 'm2' }]))
    expect(await registrarAvisoDeEntrega(m.db, aviso('devolvido', 'm1'))).toBe('registrado')
    expect(linhaDe().prazo_ate).toBe(PRAZO)
    expect(await registrarAvisoDeEntrega(m.db, aviso('devolvido', 'm2'))).toBe('suspenso')
    expect(linhaDe().prazo_ate).toBeNull()
  })

  test('a devolução de um e-mail antigo não suspende o prazo aberto pelo reenvio', async () => {
    banco(enviado([{ portalUserId: INQ, mensagemId: 'antigo' }], '2026-12-08T11:00:00.000Z'), enviado([{ portalUserId: INQ, mensagemId: 'novo' }]))
    expect(await registrarAvisoDeEntrega(m.db, aviso('devolvido', 'antigo'))).toBe('registrado')
    expect(linhaDe().prazo_ate).toBe(PRAZO)
    expect(eventos('prazo_suspenso')).toEqual([])
  })

  test('o inquilino já respondeu: a devolução fica no histórico e não desfaz a resposta', async () => {
    v = vistoria({ estado: 'aceita' })
    banco(enviado([{ portalUserId: INQ, mensagemId: 'm1' }]))
    expect(await registrarAvisoDeEntrega(m.db, aviso('devolvido', 'm1'))).toBe('registrado')
    expect(linhaDe()).toMatchObject({ estado: 'aceita', prazo_ate: PRAZO })
  })

  test('envio sem id do provedor nunca conta como devolvido: na dúvida, o prazo segue', async () => {
    banco(enviado([{ portalUserId: INQ, mensagemId: 'm1' }, { portalUserId: COINQ, mensagemId: null }]))
    expect(await registrarAvisoDeEntrega(m.db, aviso('devolvido', 'm1'))).toBe('registrado')
    expect(linhaDe().prazo_ate).toBe(PRAZO)
  })

  test('a suspensão que perdeu a corrida é refeita no reenvio do aviso, sem segundo email_devolvido', async () => {
    banco(enviado([{ portalUserId: INQ, mensagemId: 'm1' }]))
    const rpc = m.db.rpc.bind(m.db)
    let primeira = true
    m.db.rpc = (nome: string, args: Record<string, unknown>) => {
      if (primeira) {
        primeira = false
        return Promise.resolve({ data: false, error: null })
      }
      return rpc(nome, args)
    }
    await expect(registrarAvisoDeEntrega(m.db, aviso('devolvido', 'm1'))).rejects.toThrow()
    expect(await registrarAvisoDeEntrega(m.db, aviso('devolvido', 'm1'))).toBe('suspenso')
    expect(eventos('email_devolvido')).toHaveLength(1)
    expect(eventos('prazo_suspenso')).toHaveLength(1)
  })
})
