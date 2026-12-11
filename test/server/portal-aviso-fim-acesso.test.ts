import { beforeEach, describe, expect, it, vi } from 'vitest'
import { abrirLocacao } from '~~/layers/gestao/domain/acoes-locacao'
import type { Locacao } from '~~/layers/gestao/domain/types'
import { toLocacaoRow } from '~~/server/mappers/gestao-locacao'
import type { Tenant } from '~~/shared/models/tenant'
import { fakeSupabase, touched, type RecordedCall } from '../helpers/fake-supabase'

/**
 * O passo do cron que avisa o cliente de que o acesso a uma locação encerrada termina em até 15 dias. Ele manda
 * e-mail a clientes reais, de todas as imobiliárias, sozinho: os testes cobrem o que impede o erro caro (aviso em
 * dobro, aviso a quem não deve, vazamento entre tenants, e-mail no log). O provedor, a origem e o remetente são
 * dublês; NENHUM teste chama o envio de verdade.
 */
vi.mock('~~/server/utils/entitlement', () => ({ areaClienteAtiva: async () => true }))
vi.mock('~~/server/utils/mailer', () => ({ enviarEmail: () => { throw new Error('e-mail real num teste') } }))
vi.mock('~~/server/utils/mail-sender', () => ({ remetenteDoTenant: async () => 'avisos@exemplo.com.br' }))
vi.mock('~~/server/utils/portal-origin', async (orig) => ({
  ...(await orig<typeof import('~~/server/utils/portal-origin')>()),
  portalOrigin: async () => 'https://real.exemplo.com.br',
}))

import { avisarFimDeAcesso, type DepsFimAcesso } from '~~/server/utils/portal-aviso-fim-acesso'

const T = 'tenant-a'
const U = 'tenant-b'
const AGORA = new Date('2026-12-11T15:00:00Z')
const EMAIL = 'maria.secreta@exemplo.com'
const IMOVEL = 'Rua Reservada 123, apto 4'

const logs: { evento: string; detalhe: Record<string, unknown> }[] = []
beforeEach(() => {
  logs.length = 0
  ;(globalThis as Record<string, unknown>).logError = (evento: string, detalhe: Record<string, unknown>) => logs.push({ evento, detalhe })
})

function locacao(id: string, status: Locacao['status'] = 'Encerrada'): Locacao {
  const r = abrirLocacao({ processos: [], documentos: [], locacoes: [] }, { locador: 'Ana', locatario: 'Bruno', imovelId: '22222222-2222-4222-8222-222222222222', imovel: IMOVEL, corretorId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }, { nome: 'C' }, '17/11/2026 10:00')
  if (!r.ok) throw new Error(r.erro)
  return { ...r.estado.locacoes[0]!, id, status }
}
const linhaLocacao = (tenant: string, l: Locacao) => ({ ...toLocacaoRow(l, tenant), versao: 1, updated_at: '2026-11-17T10:00:00Z' })
const vinc = (id: string, tenant: string, loc: string, papel: string, user: string) => ({ id, tenant_id: tenant, locacao_id: loc, papel, portal_user_id: user })
const cliente = (id: string, tenant: string, over: Record<string, unknown> = {}) => ({ id, tenant_id: tenant, user_id: `auth-${id}`, name: 'Maria Silva', email: EMAIL, doc: null, phone: null, active: true, access_confirmed_at: null, first_login_at: null, created_at: '2026-11-01T00:00:00Z', ...over })
const tenantModel = (id: string) => ({ id, slug: id, name: `Imob ${id}`, email: 'contato@exemplo.com.br' }) as unknown as Tenant

interface Enviado { para: string; assunto: string; texto: string; html: string }

function deps(over: Partial<DepsFimAcesso> = {}) {
  const enviados: Enviado[] = []
  const d: DepsFimAcesso = {
    portalAtivo: async () => true,
    tenant: async (_db, id) => tenantModel(id),
    origem: async () => 'https://acme.exemplo.com.br',
    remetente: async (t) => ({ nome: t.name, endereco: 'avisos@exemplo.com.br', replyTo: t.email }),
    enviar: async (para, c) => {
      enviados.push({ para, assunto: c.assunto, texto: c.texto, html: c.html })
      return { enviado: true }
    },
    ...over,
  }
  return { d, enviados }
}

const ok = (data: unknown) => ({ data, error: null })
const escritas = (calls: RecordedCall[], metodo: 'update') => calls.filter((c) => c.table === 'gestao_portal_vinculos' && c.method === metodo)
const idsDe = (calls: RecordedCall[]) => calls.filter((c) => c.table === 'gestao_portal_vinculos' && c.method === 'in').map((c) => c.args[1] as string[])

describe('avisarFimDeAcesso', () => {
  it('pessoa com dois papéis na mesma locação: um e-mail só, e os dois vínculos na mesma reserva', async () => {
    const { client, calls } = fakeSupabase({
      gestao_portal_vinculos: [
        ok([vinc('v1', T, 'L-2026-0001', 'proprietario', 'p1'), vinc('v2', T, 'L-2026-0001', 'inquilino', 'p1')]),
        ok([{ id: 'v1' }, { id: 'v2' }]),
      ],
      gestao_locacoes: [ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }]), ok([linhaLocacao(T, locacao('L-2026-0001'))])],
      portal_users: ok([cliente('p1', T)]),
    })
    const { d, enviados } = deps()

    expect(await avisarFimDeAcesso(client, AGORA, d)).toBe(1)
    expect(enviados).toHaveLength(1)
    expect(enviados[0]!.para).toBe(EMAIL)
    expect(escritas(calls, 'update')).toHaveLength(1)
    expect(idsDe(calls)[0]).toEqual(['v1', 'v2'])
  })

  it('o link aponta o papel inquilino quando a pessoa é inquilina e fiadora', async () => {
    const { client } = fakeSupabase({
      gestao_portal_vinculos: [
        ok([vinc('v1', T, 'L-2026-0001', 'fiador', 'p1'), vinc('v2', T, 'L-2026-0001', 'inquilino', 'p1')]),
        ok([{ id: 'v1' }, { id: 'v2' }]),
      ],
      gestao_locacoes: [ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }]), ok([linhaLocacao(T, locacao('L-2026-0001'))])],
      portal_users: ok([cliente('p1', T)]),
    })
    const { d, enviados } = deps()
    await avisarFimDeAcesso(client, AGORA, d)

    expect(enviados[0]!.texto).toContain('/area-cliente?l=L-2026-0001&p=inquilino')
    expect(enviados[0]!.texto).not.toContain('p=fiador')
  })

  it('o e-mail diz até quando vai o acesso (encerrada em 20/09 + 90 dias)', async () => {
    const { client } = fakeSupabase({
      gestao_portal_vinculos: [ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1')]), ok([{ id: 'v1' }])],
      gestao_locacoes: [ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }]), ok([linhaLocacao(T, locacao('L-2026-0001'))])],
      portal_users: ok([cliente('p1', T)]),
    })
    const { d, enviados } = deps()
    await avisarFimDeAcesso(client, AGORA, d)
    expect(enviados[0]!.assunto).toContain('19/12/2026')
  })

  it('enviar lança: desfaz a reserva e o log não leva o endereço nem o e-mail do cliente', async () => {
    const { client, calls } = fakeSupabase({
      gestao_portal_vinculos: [ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1')]), ok([{ id: 'v1' }]), ok(null)],
      gestao_locacoes: [ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }]), ok([linhaLocacao(T, locacao('L-2026-0001'))])],
      portal_users: ok([cliente('p1', T)]),
    })
    // O provedor às vezes devolve o destinatário na mensagem de erro: o log não pode carregá-lo.
    const { d } = deps({ enviar: async (para) => { throw new Error(`recusou ${para} para ${IMOVEL}`) } })

    expect(await avisarFimDeAcesso(client, AGORA, d)).toBe(0)
    const updates = escritas(calls, 'update')
    expect(updates).toHaveLength(2)
    expect(updates[1]!.args[0]).toEqual({ aviso_fim_acesso_em: null })
    expect(idsDe(calls).at(-1)).toEqual(['v1'])
    expect(logs).toHaveLength(1)
    expect(logs[0]!.evento).toBe('portal.aviso_fim_acesso')
    expect(logs[0]!.detalhe).toMatchObject({ tenantId: T, locacaoId: 'L-2026-0001' })
    const texto = JSON.stringify(logs)
    expect(texto).not.toContain(EMAIL)
    expect(texto).not.toContain('Reservada')
    expect(texto).not.toContain('Maria')
  })

  it('enviar devolve enviado:false: também desfaz', async () => {
    const { client, calls } = fakeSupabase({
      gestao_portal_vinculos: [ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1')]), ok([{ id: 'v1' }]), ok(null)],
      gestao_locacoes: [ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }]), ok([linhaLocacao(T, locacao('L-2026-0001'))])],
      portal_users: ok([cliente('p1', T)]),
    })
    const { d } = deps({ enviar: async () => ({ enviado: false }) })

    expect(await avisarFimDeAcesso(client, AGORA, d)).toBe(0)
    expect(escritas(calls, 'update').at(-1)!.args[0]).toEqual({ aviso_fim_acesso_em: null })
    expect(logs[0]!.evento).toBe('portal.aviso_fim_acesso')
  })

  it('a reserva devolve vazio (outra execução chegou antes): não envia', async () => {
    const { client } = fakeSupabase({
      gestao_portal_vinculos: [ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1')]), ok([])],
      gestao_locacoes: [ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }]), ok([linhaLocacao(T, locacao('L-2026-0001'))])],
      portal_users: ok([cliente('p1', T)]),
    })
    const { d, enviados } = deps()
    expect(await avisarFimDeAcesso(client, AGORA, d)).toBe(0)
    expect(enviados).toHaveLength(0)
  })

  it('a reserva parcial (outra execução ficou com um dos vínculos): não envia e não desfaz o que a outra tratou', async () => {
    const { client, calls } = fakeSupabase({
      gestao_portal_vinculos: [
        ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1'), vinc('v2', T, 'L-2026-0001', 'fiador', 'p1')]),
        ok([{ id: 'v1' }]),
      ],
      gestao_locacoes: [ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }]), ok([linhaLocacao(T, locacao('L-2026-0001'))])],
      portal_users: ok([cliente('p1', T)]),
    })
    const { d, enviados } = deps()
    expect(await avisarFimDeAcesso(client, AGORA, d)).toBe(0)
    expect(enviados).toHaveLength(0)
    expect(escritas(calls, 'update')).toHaveLength(1)
    // Fica registrado, sem e-mail, nome nem imóvel: é o único sinal de que a outra execução pode ter falhado.
    expect(logs).toHaveLength(1)
    expect(logs[0]!.detalhe).toMatchObject({ tenantId: T, locacaoId: 'L-2026-0001', etapa: 'reserva_parcial' })
    const texto = JSON.stringify(logs)
    expect(texto).not.toContain(EMAIL)
    expect(texto).not.toContain('Reservada')
    expect(texto).not.toContain('Maria')
  })

  it('portal desligado: não consulta locações nem envia', async () => {
    const { client, calls } = fakeSupabase({ gestao_portal_vinculos: ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1')]) })
    const { d, enviados } = deps({ portalAtivo: async () => false })

    expect(await avisarFimDeAcesso(client, AGORA, d)).toBe(0)
    expect(touched(calls, 'gestao_locacoes')).toBe(false)
    expect(escritas(calls, 'update')).toHaveLength(0)
    expect(enviados).toHaveLength(0)
  })

  it('o portal é consultado uma vez por tenant, mesmo com vários vínculos', async () => {
    const { client } = fakeSupabase({
      gestao_portal_vinculos: ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1'), vinc('v2', T, 'L-2026-0002', 'inquilino', 'p2')]),
    })
    const portalAtivo = vi.fn(async () => false)
    await avisarFimDeAcesso(client, AGORA, deps({ portalAtivo }).d)
    expect(portalAtivo).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['inativo', { active: false }],
    ['sem e-mail', { email: null }],
    ['com e-mail em branco', { email: '   ' }],
  ])('cliente %s: não reserva nem envia', async (_nome, over) => {
    const { client, calls } = fakeSupabase({
      gestao_portal_vinculos: ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1')]),
      gestao_locacoes: [ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }]), ok([linhaLocacao(T, locacao('L-2026-0001'))])],
      portal_users: ok([cliente('p1', T, over)]),
    })
    const { d, enviados } = deps()
    expect(await avisarFimDeAcesso(client, AGORA, d)).toBe(0)
    expect(escritas(calls, 'update')).toHaveLength(0)
    expect(enviados).toHaveLength(0)
  })

  it('locação com status não final: não envia nem reserva', async () => {
    const { client, calls } = fakeSupabase({
      gestao_portal_vinculos: ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1')]),
      gestao_locacoes: [ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }]), ok([linhaLocacao(T, locacao('L-2026-0001', 'Ativa'))])],
      portal_users: ok([cliente('p1', T)]),
    })
    const { d, enviados } = deps()
    expect(await avisarFimDeAcesso(client, AGORA, d)).toBe(0)
    expect(enviados).toHaveLength(0)
    expect(escritas(calls, 'update')).toHaveLength(0)
  })

  it('um tenant cujo tenant() lança não impede o envio do outro', async () => {
    const { client, calls } = fakeSupabase({
      gestao_portal_vinculos: [
        ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1'), vinc('v2', U, 'L-2026-0002', 'inquilino', 'p2')]),
        ok([{ id: 'v2' }]),
      ],
      // A segunda leitura de locações (tenant U) vem depois da primeira (tenant T, que cai no tenant()).
      gestao_locacoes: [
        ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }]),
        ok([{ id: 'L-2026-0002', encerrada_em: '2026-09-21' }]),
        ok([linhaLocacao(U, locacao('L-2026-0002'))]),
      ],
      portal_users: ok([cliente('p2', U)]),
    })
    const { d, enviados } = deps({
      tenant: async (_db, id) => {
        if (id === T) throw new Error('banco fora')
        return tenantModel(id)
      },
    })

    expect(await avisarFimDeAcesso(client, AGORA, d)).toBe(1)
    expect(enviados).toHaveLength(1)
    expect(logs.some((l) => l.detalhe.tenantId === T)).toBe(true)
    // O vínculo do tenant que caiu não foi reservado.
    expect(idsDe(calls).flat()).not.toContain('v1')
  })

  it('com 3 grupos e o teto em 2, saem os 2 de encerradaEm mais antigo', async () => {
    const { client, calls } = fakeSupabase({
      gestao_portal_vinculos: [
        ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1'), vinc('v2', T, 'L-2026-0002', 'inquilino', 'p2'), vinc('v3', T, 'L-2026-0003', 'inquilino', 'p3')]),
        ok([{ id: 'v3' }]),
        ok([{ id: 'v2' }]),
      ],
      gestao_locacoes: [
        ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-25' }, { id: 'L-2026-0002', encerrada_em: '2026-09-22' }, { id: 'L-2026-0003', encerrada_em: '2026-09-21' }]),
        ok([linhaLocacao(T, locacao('L-2026-0002')), linhaLocacao(T, locacao('L-2026-0003'))]),
      ],
      portal_users: ok([cliente('p2', T, { email: 'dois@exemplo.com' }), cliente('p3', T, { email: 'tres@exemplo.com' })]),
    })
    const { d, enviados } = deps()

    expect(await avisarFimDeAcesso(client, AGORA, d, 2)).toBe(2)
    expect(enviados.map((e) => e.para).sort()).toEqual(['dois@exemplo.com', 'tres@exemplo.com'])
    expect(idsDe(calls).flat()).not.toContain('v1')
  })

  it('toda chamada a vínculos e locações fora da varredura leva tenant_id', async () => {
    const { client, calls } = fakeSupabase({
      gestao_portal_vinculos: [ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1')]), ok([{ id: 'v1' }]), ok(null)],
      gestao_locacoes: [ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }]), ok([linhaLocacao(T, locacao('L-2026-0001'))])],
      portal_users: ok([cliente('p1', T)]),
    })
    const { d } = deps({ enviar: async () => ({ enviado: false }) })
    await avisarFimDeAcesso(client, AGORA, d)

    // Segmenta as chamadas em cadeias (cada `select`/`update` abre uma) e confere que só a varredura inicial
    // dos vínculos (a única sem tenant, por desenho) vai sem `eq('tenant_id', …)`.
    const cadeias: RecordedCall[][] = []
    for (const c of calls) {
      // `update(...).select('id')` é a mesma cadeia (a reserva devolve os ids marcados).
      if (c.method === 'update' || (c.method === 'select' && cadeias.at(-1)?.[0]?.method !== 'update')) cadeias.push([c])
      else cadeias.at(-1)!.push(c)
    }
    const tabelas = ['gestao_portal_vinculos', 'gestao_locacoes', 'portal_users']
    const semTenant = cadeias.filter((c) => tabelas.includes(c[0]!.table) && !c.some((x) => x.method === 'eq' && x.args[0] === 'tenant_id'))
    expect(semTenant).toHaveLength(1)
    expect(semTenant[0]![0]!.table).toBe('gestao_portal_vinculos')
    expect(semTenant[0]!.some((x) => x.method === 'is')).toBe(true)
    // E toda escrita leva o tenant da linha lida.
    for (const c of cadeias.filter((c) => c[0]!.method === 'update')) {
      expect(c).toContainEqual({ table: 'gestao_portal_vinculos', method: 'eq', args: ['tenant_id', T] })
    }
  })

  it('o envio não leva as etiquetas da entrega de vistoria', async () => {
    // O webhook do provedor só registra eventos com as etiquetas tenant+vistoria (`avisoDoProvedor`): sem elas
    // o evento responde 200 «ignorado» e não grava nada, como acontece com os avisos de boleto. A devolução
    // deste aviso não é acompanhada (spec, «Devolução não acompanhada»).
    const { client } = fakeSupabase({
      gestao_portal_vinculos: [ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1')]), ok([{ id: 'v1' }])],
      gestao_locacoes: [ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }]), ok([linhaLocacao(T, locacao('L-2026-0001'))])],
      portal_users: ok([cliente('p1', T)]),
    })
    const enviar = vi.fn(async (..._a: unknown[]) => ({ enviado: true }))
    await avisarFimDeAcesso(client, AGORA, deps({ enviar }).d)
    expect(enviar).toHaveBeenCalledTimes(1)
    // A assinatura de `enviar` não tem parâmetro de etiquetas: nada de vistoria pode viajar nele.
    expect(enviar.mock.calls[0]).toHaveLength(3)
  })

  it('a janela falha num segundo lote para o tenant: nada dele sai, e o outro tenant segue', async () => {
    // Os dois vínculos da mesma pessoa (v1, v2) caem em lotes diferentes (200 por lote). Sem descartar o tenant
    // inteiro, v1 sairia agora e v2, ainda sem marca, geraria um segundo e-mail amanhã.
    const fillers = Array.from({ length: 198 }, (_, i) => vinc(`f${i}`, T, `L-2026-1${String(i).padStart(3, '0')}`, 'inquilino', `pf${i}`))
    const lote1 = [vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1'), vinc('u1', U, 'L-2026-0009', 'inquilino', 'p9'), ...fillers]
    expect(lote1).toHaveLength(200)
    const { client, calls } = fakeSupabase({
      gestao_portal_vinculos: [ok(lote1), ok([vinc('v2', T, 'L-2026-0001', 'fiador', 'p1')]), ok([{ id: 'u1' }])],
      gestao_locacoes: [
        ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }]),
        ok([{ id: 'L-2026-0009', encerrada_em: '2026-09-21' }]),
        { data: null, error: { message: 'timeout' } },
        ok([linhaLocacao(U, locacao('L-2026-0009'))]),
      ],
      portal_users: ok([cliente('p9', U, { email: 'nove@exemplo.com' })]),
    })
    const { d, enviados } = deps()

    expect(await avisarFimDeAcesso(client, AGORA, d)).toBe(1)
    expect(enviados.map((e) => e.para)).toEqual(['nove@exemplo.com'])
    expect(idsDe(calls).flat()).toEqual(['u1'])
    expect(escritas(calls, 'update')).toHaveLength(1)
  })

  it('falha na varredura não lança', async () => {
    const { client } = fakeSupabase({ gestao_portal_vinculos: { data: null, error: { message: 'column aviso_fim_acesso_em does not exist' } } })
    // null (e não 0): sem a coluna da 0071 o cron não pode mostrar o mesmo número de «nada a enviar».
    await expect(avisarFimDeAcesso(client, AGORA, deps().d)).resolves.toBeNull()
    expect(logs.at(-1)!.evento).toBe('portal.aviso_fim_acesso')
  })

  it('passou o prazo: não reserva grupo novo, e o que já tinha começado termina', async () => {
    // Função morta entre reservar e enviar = grupo marcado sem e-mail. O relógio falso anda 15 s a cada envio;
    // com prazo de 20 s o 1º e o 2º grupos começam (0 s e 15 s) e o 3º (30 s) não pode ser reservado.
    const { client, calls } = fakeSupabase({
      gestao_portal_vinculos: [
        ok([vinc('v1', T, 'L-2026-0001', 'inquilino', 'p1'), vinc('v2', T, 'L-2026-0002', 'inquilino', 'p2'), vinc('v3', T, 'L-2026-0003', 'inquilino', 'p3')]),
        ok([{ id: 'v1' }]),
        ok([{ id: 'v2' }]),
        ok([{ id: 'v3' }]),
      ],
      gestao_locacoes: [
        ok([{ id: 'L-2026-0001', encerrada_em: '2026-09-20' }, { id: 'L-2026-0002', encerrada_em: '2026-09-21' }, { id: 'L-2026-0003', encerrada_em: '2026-09-22' }]),
        ok([linhaLocacao(T, locacao('L-2026-0001')), linhaLocacao(T, locacao('L-2026-0002')), linhaLocacao(T, locacao('L-2026-0003'))]),
      ],
      portal_users: ok([cliente('p1', T, { email: 'um@exemplo.com' }), cliente('p2', T, { email: 'dois@exemplo.com' }), cliente('p3', T, { email: 'tres@exemplo.com' })]),
    })
    let t = 0
    const { d, enviados } = deps({
      relogio: () => t,
      enviar: async (para) => {
        t += 15_000
        enviados.push({ para, assunto: '', texto: '', html: '' })
        return { enviado: true }
      },
    })

    expect(await avisarFimDeAcesso(client, AGORA, d, 100, 20_000)).toBe(2)
    expect(enviados.map((e) => e.para)).toEqual(['um@exemplo.com', 'dois@exemplo.com'])
    expect(idsDe(calls).flat()).toEqual(['v1', 'v2'])
  })
})
