import { beforeEach, describe, expect, test, vi } from 'vitest'
import { abrirLocacao } from '~~/layers/gestao/domain/acoes-locacao'
import { matrizPadrao } from '~~/layers/gestao/domain/permissions'
import type { Locacao } from '~~/layers/gestao/domain/types'
import { toLocacaoRow } from '~~/server/mappers/gestao-locacao'
import { fakeSupabase, type RecordedCall } from '../helpers/fake-supabase'

/**
 * O que fica fora do alcance do teste de domínio: o aviso por e-mail só sai DEPOIS de a ação
 * gravar, só para inquilino com vínculo e cadastro ativo, uma vez por pessoa, e nunca
 * transforma falha de e-mail em erro de uma ação que já valeu. O provedor, a origem e o
 * remetente são dublês (são rede/banco de outras camadas); o serviço, os repositories e as
 * ações de domínio rodam de verdade.
 */
const enviarEmail = vi.fn()
vi.mock('~~/server/utils/mailer', () => ({ enviarEmail: (m: unknown) => enviarEmail(m) }))
vi.mock('~~/server/utils/portal-origin', () => ({ portalOrigin: async () => 'https://acme.exemplo.com.br' }))
vi.mock('~~/server/utils/mail-sender', () => ({ remetenteDoTenant: async () => 'avisos@acme.exemplo.com.br' }))

const portalAtivo = vi.fn()
vi.mock('~~/server/utils/entitlement', () => ({ areaClienteAtiva: (t: string) => portalAtivo(t) }))

import { agir } from '~~/server/utils/gestao-locacao-servico'

const T = 'tenant-1'
const LOC = 'L-2026-0001'
const DOC = '33333333-3333-4333-8333-333333333333'
const IMOVEL = '22222222-2222-4222-8222-222222222222'
const BROKER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

function base(extra: Partial<Locacao> = {}): Locacao {
  const r = abrirLocacao({ processos: [], documentos: [], locacoes: [] }, { locador: 'Ana', locatario: 'Bruno', imovelId: IMOVEL, imovel: 'Casa 1', corretorId: BROKER }, { nome: 'C' }, '17/11/2026 10:00')
  if (!r.ok) throw new Error(r.erro)
  // Id fixo: `abrirLocacao` numera pelo ano corrente, e a suíte inteira caiu na virada para 2027.
  return {
    ...r.estado.locacoes[0]!, id: 'L-2026-0001',
    status: 'Ativa',
    etapa: 8,
    concluidas: [true, true, true, true, true, true, true, false],
    contrato: { valor: 3200, diaVencimento: 10, inicio: '2026-01-01', fim: '2027-01-01', reajuste: 'IGP-M', taxaPct: 8 },
    cobrancas: [{ id: 'cb-2026-11', competencia: '2026-11', valor: 3200, vencimento: '2026-11-10' }],
    ...extra,
  }
}

const comComprovante = (): Locacao =>
  base({
    cobrancas: [{
      id: 'cb-2026-11', competencia: '2026-11', valor: 3200, vencimento: '2026-11-10',
      comprovantesCliente: [{ id: 'cc-1', documentoId: DOC, nome: 'pix.pdf', valor: 3200, data: '2026-11-09', enviadoEm: '18/11/2026 09:00', enviadoPor: 'Bruno', estado: 'pendente' }],
    }],
  })

const linha = (l: Locacao) => ({ ...toLocacaoRow(l, T), versao: 1, updated_at: '2026-11-17T10:00:00Z' })
const docRow = { id: DOC, nome: 'boleto-nov.pdf', categoria: 'financeiro', alvo_id: LOC, alvo_tipo: 'locacao', visivel_cliente: true, estado: 'confirmado', tamanho: 10, versao: 1, enviado_por: 'X', apagado_em: null, apagado_por: null, storage_path: 'p', mime: 'application/pdf' }
const vinculo = (portal_user_id: string, papel = 'inquilino', pessoa_ref = 'locatario') => ({ id: `v-${portal_user_id}-${pessoa_ref}`, tenant_id: T, locacao_id: LOC, papel, pessoa_ref, portal_user_id, criado_por: 'u1', created_at: '2026-11-01T00:00:00Z' })
const cliente = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, tenant_id: T, user_id: `auth-${id}`, name, email: `${id}@exemplo.com`, doc: null, phone: null, active: true, access_confirmed_at: null, first_login_at: null, created_at: '2026-11-01T00:00:00Z', ...over })

function ctx(results: Parameters<typeof fakeSupabase>[0]) {
  const { client, calls } = fakeSupabase(results)
  const c = {
    membro: { id: 'm1', userId: 'u1', tenantId: T, nome: 'Fulano', perfil: 'dono', brokerId: null },
    tenant: { id: T, slug: 'acme', name: 'Acme Imóveis', email: 'contato@acme.exemplo.com.br' },
    sessao: { perfil: 'dono', nome: 'Fulano', corretorId: null },
    matriz: matrizPadrao(),
    db: client,
  } as never
  return { c, calls }
}

const gravou = [{ id: LOC }]
const eqs = (calls: RecordedCall[], table: string, col: string) => calls.filter((x) => x.table === table && x.method === 'eq' && x.args[0] === col).map((x) => x.args[1])
const corpo = (acao: string, dados: unknown) => ({ acao, dados, versao: 1 })
const enviados = () => enviarEmail.mock.calls.map((c) => c[0] as { para: string; assunto: string; html: string; texto: string })

// Chaves: um `beforeEach` que devolve a função vira o gancho de limpeza do vitest, e ele a CHAMARIA ao fim do teste.
beforeEach(() => {
  enviarEmail.mockReset().mockResolvedValue({ enviado: true, provedor: 'resend' })
  portalAtivo.mockReset().mockResolvedValue(true)
})

describe('anexar boleto', () => {
  const dados = { cobrancaId: 'cb-2026-11', documentoId: DOC }

  test('dois inquilinos vinculados: um e-mail para cada, com competência, vencimento e link do portal', async () => {
    const { c, calls } = ctx({
      gestao_locacoes: [{ data: linha(base()), error: null }, { data: gravou, error: null }],
      gestao_documentos: { data: docRow, error: null },
      gestao_portal_vinculos: { data: [vinculo('p1'), vinculo('p2')], error: null },
      portal_users: { data: [cliente('p1', 'Bruno Silva'), cliente('p2', 'Carla Souza')], error: null },
    })
    await agir(c, LOC, corpo('anexarBoleto', dados))
    const e = enviados()
    expect(e.map((x) => x.para).sort()).toEqual(['p1@exemplo.com', 'p2@exemplo.com'])
    expect(e[0]!.assunto).toBe('Boleto de 11/2026 disponível')
    expect(e[0]!.texto).toContain('10/11/2026')
    expect(e[0]!.texto).toContain('https://acme.exemplo.com.br/area-cliente/financeiro')
    expect(e[0]!.html).toContain('Olá, Bruno.')
    // O e-mail não leva valor nem documento: o detalhe mora no portal.
    expect(e[0]!.texto + e[0]!.html).not.toMatch(/3\.?200/)
    // Escopo de tenant nas duas leituras do aviso.
    expect(eqs(calls, 'gestao_portal_vinculos', 'tenant_id')).toEqual([T])
    expect(eqs(calls, 'portal_users', 'tenant_id')).toEqual([T])
  })

  test('sem vínculo: nenhum envio, e a ação vale', async () => {
    const { c, calls } = ctx({
      gestao_locacoes: [{ data: linha(base()), error: null }, { data: gravou, error: null }],
      gestao_documentos: { data: docRow, error: null },
      gestao_portal_vinculos: { data: [], error: null },
    })
    const r = await agir(c, LOC, corpo('anexarBoleto', dados))
    expect(r.versao).toBe(2)
    expect(enviarEmail).not.toHaveBeenCalled()
    expect(calls.some((x) => x.table === 'portal_users')).toBe(false)
  })

  test('só inquilino recebe: proprietário e fiador vinculados ficam de fora', async () => {
    const { c } = ctx({
      gestao_locacoes: [{ data: linha(base()), error: null }, { data: gravou, error: null }],
      gestao_documentos: { data: docRow, error: null },
      gestao_portal_vinculos: { data: [vinculo('p1'), vinculo('p9', 'proprietario', 'locador'), vinculo('p8', 'fiador', 'fiador:0')], error: null },
      portal_users: { data: [cliente('p1', 'Bruno')], error: null },
    })
    await agir(c, LOC, corpo('anexarBoleto', dados))
    expect(enviados().map((x) => x.para)).toEqual(['p1@exemplo.com'])
  })

  test('o mesmo cliente em dois vínculos recebe um e-mail só', async () => {
    const { c, calls } = ctx({
      gestao_locacoes: [{ data: linha(base()), error: null }, { data: gravou, error: null }],
      gestao_documentos: { data: docRow, error: null },
      gestao_portal_vinculos: { data: [vinculo('p1', 'inquilino', 'locatario'), vinculo('p1', 'inquilino', 'locatario')], error: null },
      portal_users: { data: [cliente('p1', 'Bruno'), cliente('p1', 'Bruno')], error: null },
    })
    await agir(c, LOC, corpo('anexarBoleto', dados))
    expect(enviados()).toHaveLength(1)
    const ins = calls.find((x) => x.table === 'portal_users' && x.method === 'in')!
    expect(ins.args[1]).toEqual(['p1'])
  })

  test('cliente inativo ou sem e-mail não recebe', async () => {
    const { c } = ctx({
      gestao_locacoes: [{ data: linha(base()), error: null }, { data: gravou, error: null }],
      gestao_documentos: { data: docRow, error: null },
      gestao_portal_vinculos: { data: [vinculo('p1'), vinculo('p2'), vinculo('p3')], error: null },
      portal_users: { data: [cliente('p1', 'A', { active: false }), cliente('p2', 'B', { email: null }), cliente('p3', 'C')], error: null },
    })
    await agir(c, LOC, corpo('anexarBoleto', dados))
    expect(enviados().map((x) => x.para)).toEqual(['p3@exemplo.com'])
  })

  test('ação recusada pelo domínio (422) não envia nada', async () => {
    const paga = base({ cobrancas: [{ id: 'cb-2026-11', competencia: '2026-11', valor: 3200, vencimento: '2026-11-10', pago: { data: '2026-11-09', comprovante: '' } }] })
    const { c } = ctx({
      gestao_locacoes: { data: linha(paga), error: null },
      gestao_documentos: { data: docRow, error: null },
      gestao_portal_vinculos: { data: [vinculo('p1')], error: null },
      portal_users: { data: [cliente('p1', 'Bruno')], error: null },
    })
    await expect(agir(c, LOC, corpo('anexarBoleto', dados))).rejects.toMatchObject({ statusCode: 422 })
    expect(enviarEmail).not.toHaveBeenCalled()
  })
})

describe('conferência do comprovante', () => {
  test('recusar: o motivo vai no e-mail, escapado', async () => {
    const motivo = 'Valor <b>errado</b> & "ilegível"'
    const { c } = ctx({
      gestao_locacoes: [{ data: linha(comComprovante()), error: null }, { data: gravou, error: null }],
      gestao_portal_vinculos: { data: [vinculo('p1')], error: null },
      portal_users: { data: [cliente('p1', 'Bruno')], error: null },
    })
    await agir(c, LOC, corpo('recusarComprovanteCliente', { cobrancaId: 'cb-2026-11', comprovanteId: 'cc-1', motivo }))
    const [e] = enviados()
    expect(e!.assunto).toBe('Comprovante de 11/2026 não aceito')
    expect(e!.html).toContain('Valor &lt;b&gt;errado&lt;/b&gt; &amp; &quot;ilegível&quot;')
    expect(e!.html).not.toContain('<b>errado</b>')
    expect(e!.texto).toContain(motivo)
  })

  test('aceitar: avisa a confirmação do pagamento da competência', async () => {
    const { c } = ctx({
      gestao_locacoes: [{ data: linha(comComprovante()), error: null }, { data: gravou, error: null }],
      gestao_settings: { data: null, error: null },
      gestao_portal_vinculos: { data: [vinculo('p1')], error: null },
      portal_users: { data: [cliente('p1', 'Bruno')], error: null },
    })
    await agir(c, LOC, corpo('aceitarComprovanteCliente', { cobrancaId: 'cb-2026-11', comprovanteId: 'cc-1', valor: 3200, data: '2026-11-09', forma: 'PIX' }))
    const [e] = enviados()
    expect(e!.assunto).toBe('Pagamento de 11/2026 confirmado')
    expect(e!.texto + e!.html).not.toMatch(/3\.?200/)
  })
})

describe('aceite parcial e portal desligado', () => {
  const aceite = { cobrancaId: 'cb-2026-11', comprovanteId: 'cc-1', data: '2026-11-09', forma: 'PIX' }
  const vinc = { gestao_portal_vinculos: { data: [vinculo('p1')], error: null }, portal_users: { data: [cliente('p1', 'Bruno')], error: null } }

  test('aceite que não quita: «registrado», com saldo em aberto, sem «confirm» nem valor', async () => {
    const { c } = ctx({ gestao_locacoes: [{ data: linha(comComprovante()), error: null }, { data: gravou, error: null }], gestao_settings: { data: null, error: null }, ...vinc })
    await agir(c, LOC, corpo('aceitarComprovanteCliente', { ...aceite, valor: 1000 }))
    const [e] = enviados()
    expect(e!.assunto).toBe('Pagamento de 11/2026 registrado')
    expect(e!.texto).toContain('saldo em aberto')
    expect((e!.assunto + e!.texto + e!.html).toLowerCase()).not.toContain('confirm')
    expect(e!.texto + e!.html).not.toMatch(/1\.?000/)
  })

  test('aceite que quita: «confirmado»', async () => {
    const { c } = ctx({ gestao_locacoes: [{ data: linha(comComprovante()), error: null }, { data: gravou, error: null }], gestao_settings: { data: null, error: null }, ...vinc })
    await agir(c, LOC, corpo('aceitarComprovanteCliente', { ...aceite, valor: 3200 }))
    expect(enviados()[0]!.assunto).toBe('Pagamento de 11/2026 confirmado')
  })

  test('portal desligado: a ação vale, zero envios e nenhuma consulta de destinatário', async () => {
    portalAtivo.mockResolvedValue(false)
    const { c, calls } = ctx({ gestao_locacoes: [{ data: linha(base()), error: null }, { data: gravou, error: null }], gestao_documentos: { data: docRow, error: null }, ...vinc })
    const r = await agir(c, LOC, corpo('anexarBoleto', { cobrancaId: 'cb-2026-11', documentoId: DOC }))
    expect(r.versao).toBe(2)
    expect(portalAtivo).toHaveBeenCalledWith(T)
    expect(enviarEmail).not.toHaveBeenCalled()
    expect(calls.some((x) => x.table === 'gestao_portal_vinculos' || x.table === 'portal_users')).toBe(false)
  })
})

describe('falha de envio e outras ações', () => {
  test('enviarEmail lançando: agir devolve a locação gravada e só o log recebe a falha', async () => {
    enviarEmail.mockImplementation(async () => { throw new Error('provedor fora do ar: chave re_secreta') })
    const { c } = ctx({
      gestao_locacoes: [{ data: linha(base()), error: null }, { data: gravou, error: null }],
      gestao_documentos: { data: docRow, error: null },
      gestao_portal_vinculos: { data: [vinculo('p1'), vinculo('p2')], error: null },
      portal_users: { data: [cliente('p1', 'Bruno'), cliente('p2', 'Carla')], error: null },
    })
    const r = await agir(c, LOC, corpo('anexarBoleto', { cobrancaId: 'cb-2026-11', documentoId: DOC }))
    expect(r.versao).toBe(2)
    // Um endereço falhar não impede o seguinte de ser tentado.
    expect(enviarEmail.mock.calls).toHaveLength(2)
    expect(JSON.stringify(r)).not.toContain('re_secreta')
  })

  test('falha ao ler os vínculos também não derruba a ação', async () => {
    const { c } = ctx({
      gestao_locacoes: [{ data: linha(base()), error: null }, { data: gravou, error: null }],
      gestao_documentos: { data: docRow, error: null },
      gestao_portal_vinculos: { data: null, error: { message: 'relation "gestao_portal_vinculos" does not exist' } },
    })
    const r = await agir(c, LOC, corpo('anexarBoleto', { cobrancaId: 'cb-2026-11', documentoId: DOC }))
    expect(r.versao).toBe(2)
    expect(enviarEmail).not.toHaveBeenCalled()
  })

  test('outra ação do painel não avisa nem consulta vínculo', async () => {
    const { c, calls } = ctx({ gestao_locacoes: [{ data: linha(base()), error: null }, { data: gravou, error: null }] })
    await agir(c, LOC, corpo('renovarLocacao', {}))
    expect(enviarEmail).not.toHaveBeenCalled()
    expect(calls.some((x) => x.table === 'gestao_portal_vinculos')).toBe(false)
  })

  test('conflito de versão (409): nada gravado, nada enviado', async () => {
    const { c } = ctx({
      gestao_locacoes: [{ data: linha(base()), error: null }, { data: [], error: null }],
      gestao_documentos: { data: docRow, error: null },
      gestao_portal_vinculos: { data: [vinculo('p1')], error: null },
      portal_users: { data: [cliente('p1', 'Bruno')], error: null },
    })
    await expect(agir(c, LOC, corpo('anexarBoleto', { cobrancaId: 'cb-2026-11', documentoId: DOC }))).rejects.toMatchObject({ statusCode: 409 })
    expect(enviarEmail).not.toHaveBeenCalled()
  })
})
