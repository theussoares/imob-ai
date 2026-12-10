import { describe, expect, test } from 'vitest'
import { abrirLocacao } from '~~/layers/gestao/domain/acoes-locacao'
import { matrizPadrao } from '~~/layers/gestao/domain/permissions'
import type { Locacao, VistoriaModulo } from '~~/layers/gestao/domain/types'
import { prazoDe } from '~~/layers/gestao/domain/vistoria-estados'
import { laudoPadrao } from '~~/layers/gestao/domain/vistoria-modelo'
import { toLocacaoRow } from '~~/server/mappers/gestao-locacao'
import { toVistoriaRow } from '~~/server/mappers/gestao-vistoria'
import type { CorpoEmail } from '~~/server/utils/email-templates'
import type { DepsAviso } from '~~/server/utils/portal-avisos'
import { avisarImobiliaria, avisarPublicacao, type DepsAvisoImobiliaria } from '~~/server/utils/vistoria-avisos'
import { memoriaSupabase } from '../helpers/memoria-supabase'

/**
 * O e-mail de publicação é o que ABRE o prazo de ciência: sem ele, o inquilino não foi avisado e o decurso
 * viraria aceite de quem nem sabia. Por isso o prazo nasce do envio aceito pelo provedor, nunca do clique em
 * publicar, e a falha deixa o prazo nulo (com evento, para a gestão reenviar).
 *
 * E-mail fica em caixa de entrada, backup e notificação de celular: não leva CPF, telefone nem a outra parte.
 * Os dados de teste abaixo são fictícios e com formato de documento só para a asserção poder procurá-los.
 */
const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const GESTOR = '10000000-0000-4000-8000-000000000001'
const INQ = '30000000-0000-4000-8000-000000000001'
const LOC = 'L-2026-0001'
const VID = '40000000-0000-4000-8000-000000000001'
const CPF_FICTICIO = '111.444.777-35'
const TEL_FICTICIO = '(67) 90000-0000'
const LOCADOR = 'Pessoa Locadora Ficticia'

let seq = 0
const gerarId = () => `90000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`

function locacao(): Locacao {
  const r = abrirLocacao(
    { processos: [], documentos: [], locacoes: [] },
    { locador: LOCADOR, locatario: 'Cliente Ficticio', imovelId: 'x', imovel: 'Rua Exemplo, 100', corretorId: 'c' },
    { nome: 'Teste' },
    '17/11/2026 10:00',
  )
  if (!r.ok) throw new Error(r.erro)
  return { ...r.estado.locacoes[0]!, id: LOC, status: 'Ativa', etapa: 8, concluidas: [true, true, true, true, true, true, true, false] }
}

function publicada(o: Partial<VistoriaModulo> = {}): VistoriaModulo {
  return {
    id: VID, locacaoId: LOC, tipo: 'entrada', estado: 'publicada', vistoriadorId: GESTOR, publicadaEm: '2026-12-02T12:00:00.000Z',
    emailEnviadoEm: null, prazoAte: null, origemId: null, entradaId: null, laudo: laudoPadrao(gerarId), adendos: [], criadaEm: '2026-12-01T10:00:00.000Z', ...o,
  }
}

function cenario(o: { vistoria?: Partial<VistoriaModulo>; cliente?: Record<string, unknown> } = {}) {
  const v = publicada(o.vistoria)
  const m = memoriaSupabase({
    gestao_locacoes: [{ ...toLocacaoRow(locacao(), T), versao: 1, updated_at: '2026-11-17T10:00:00Z' }],
    gestao_vistorias: [{ ...toVistoriaRow(v, T), versao: 3, created_at: v.criadaEm, created_by: GESTOR }],
    gestao_vistoria_eventos: [],
    portal_users: [{
      tenant_id: T, id: INQ, user_id: 'u-inq', name: 'Cliente Ficticio', email: 'cliente@exemplo.test', doc: CPF_FICTICIO, phone: TEL_FICTICIO,
      active: true, access_confirmed_at: '2026-11-01T00:00:00Z', first_login_at: '2026-11-02T00:00:00Z', last_recovery_at: null,
      created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', ...o.cliente,
    }],
    gestao_portal_vinculos: [{ tenant_id: T, id: gerarId(), locacao_id: LOC, papel: 'inquilino', pessoa_ref: 'locatario', portal_user_id: INQ, criado_por: 'x', created_at: '2026-11-01T00:00:00Z' }],
  })
  const ctx = {
    membro: { id: GESTOR, userId: 'u-g', tenantId: T, nome: 'Gestora Teste', perfil: 'dono', brokerId: null },
    tenant: { id: T, name: 'Imobiliaria Exemplo', email: 'contato@exemplo.test' },
    sessao: { perfil: 'dono', nome: 'x', corretorId: null }, matriz: matrizPadrao(), db: m.db,
  } as never
  const enviados: { para: string; corpo: CorpoEmail }[] = []
  const deps: DepsAviso = {
    portalAtivo: async () => true,
    enviar: async (para, corpo) => { enviados.push({ para, corpo }) },
    origem: async () => 'https://imob.exemplo.test',
    remetente: async () => ({ nome: 'Imobiliaria Exemplo', endereco: 'avisos@exemplo.test', replyTo: null }),
  }
  const linha = () => m.tabelas.gestao_vistorias![0]!
  const eventos = (tipo: string) => m.tabelas.gestao_vistoria_eventos!.filter((e) => e.tipo === tipo)
  return { v, m, ctx, deps, enviados, linha, eventos }
}

describe('avisarPublicacao', () => {
  test('envio aceito: e-mail ao inquilino, prazo = prazoDe(envio), evento email_enviado, versão sobe', async () => {
    const c = cenario()
    expect(await avisarPublicacao(c.ctx, c.v, c.deps)).toEqual({ enviado: true })
    expect(c.enviados.map((e) => e.para)).toEqual(['cliente@exemplo.test'])
    const l = c.linha()
    expect(l.email_enviado_em).toEqual(expect.any(String))
    expect(l.prazo_ate).toBe(prazoDe(l.email_enviado_em as string))
    expect(l).toMatchObject({ estado: 'publicada', versao: 4 })
    expect(c.eventos('email_enviado')).toHaveLength(1)
    expect(c.enviados[0]!.corpo.html).toContain(`https://imob.exemplo.test/area-cliente/vistorias/${VID}`)
  })

  test('o email_enviado guarda quem recebeu e por qual mensagem, e as etiquetas levam só ids', async () => {
    // É o par que o webhook de entrega usa (L2): sem o id da mensagem, a devolução não teria a que envio se ligar.
    // O endereço não vai no evento nem na etiqueta: o histórico é lido pela gestão e o provedor guarda as etiquetas.
    const c = cenario()
    let etiquetas: unknown
    c.deps.enviar = async (_para, _corpo, _remetente, e) => {
      etiquetas = e
      return { enviado: true, provedor: 'resend', id: 'msg-1' }
    }
    await avisarPublicacao(c.ctx, c.v, c.deps)
    expect(etiquetas).toEqual({ tenant: T, vistoria: VID })
    expect(c.eventos('email_enviado')[0]!.dados).toMatchObject({ envios: [{ portalUserId: INQ, mensagemId: 'msg-1' }], falhas: [] })
    expect(JSON.stringify(c.eventos('email_enviado'))).not.toContain('exemplo.test')
  })

  test('depois de um adendo, o e-mail diz que o laudo foi corrigido e qual adendo, com o prazo novo', async () => {
    // O inquilino já respondeu ao laudo uma vez: «publicou a vistoria» de novo pareceria engano, e ele não saberia
    // que o prazo que corre agora é sobre a correção.
    const adendo = { id: gerarId(), numero: 2, publicadoEm: '2026-12-03T12:00:00.000Z', correcoes: [] }
    const c = cenario({ vistoria: { adendos: [{ ...adendo, id: gerarId(), numero: 1 }, adendo] } })
    expect(await avisarPublicacao(c.ctx, c.v, c.deps)).toEqual({ enviado: true })
    const { assunto, texto } = c.enviados[0]!.corpo
    expect(assunto).toMatch(/^Adendo 2 à vistoria de entrada: confira até /)
    expect(texto).toContain('corrigiu a vistoria de entrada do imóvel Rua Exemplo, 100 (adendo 2)')
    expect(texto).toContain('aceitar ou contestar até')
  })

  test('provedor falha: não lança, prazo continua nulo, evento email_falhou', async () => {
    const c = cenario()
    c.deps.enviar = async () => { throw new Error('provedor fora') }
    expect(await avisarPublicacao(c.ctx, c.v, c.deps)).toEqual({ enviado: false })
    expect(c.linha()).toMatchObject({ prazo_ate: null, email_enviado_em: null, versao: 3 })
    expect(c.eventos('email_falhou')).toHaveLength(1)
    expect(JSON.stringify(c.eventos('email_falhou')[0]!.dados)).not.toContain('provedor fora')
  })

  test('mailer sem chave (dev) devolve enviado:false sem lançar: conta como falha, prazo não abre', async () => {
    // develop e produção dividem o banco: um publicar no `pnpm dev` abriria prazo real sem e-mail nenhum.
    const c = cenario()
    c.deps.enviar = async () => ({ enviado: false, provedor: 'log' })
    expect(await avisarPublicacao(c.ctx, c.v, c.deps)).toEqual({ enviado: false })
    expect(c.linha().prazo_ate).toBeNull()
    expect(c.eventos('email_falhou')).toHaveLength(1)
  })

  test('duplo clique: o segundo envio encontra o prazo já gravado pelo primeiro e não é tratado como falha', async () => {
    const c = cenario()
    // Simula o primeiro pedido gravando o prazo enquanto o segundo ainda esperava o provedor.
    c.deps.enviar = async () => {
      Object.assign(c.linha(), { email_enviado_em: '2026-12-02T12:01:00.000Z', prazo_ate: prazoDe('2026-12-02T12:01:00.000Z'), versao: 4 })
    }
    expect(await avisarPublicacao(c.ctx, c.v, c.deps)).toEqual({ enviado: true })
    expect(c.linha().prazo_ate).toBe(prazoDe('2026-12-02T12:01:00.000Z'))
    expect(c.eventos('email_falhou')).toHaveLength(0)
  })

  test('Área do Cliente desligada ou inquilino sem cadastro ativo: não envia, prazo nulo, email_falhou', async () => {
    const desligado = cenario()
    desligado.deps.portalAtivo = async () => false
    expect((await avisarPublicacao(desligado.ctx, desligado.v, desligado.deps)).enviado).toBe(false)
    expect(desligado.enviados).toHaveLength(0)
    expect(desligado.eventos('email_falhou')).toHaveLength(1)

    const inativo = cenario({ cliente: { active: false } })
    expect((await avisarPublicacao(inativo.ctx, inativo.v, inativo.deps)).enviado).toBe(false)
    expect(inativo.linha().prazo_ate).toBeNull()
  })

  test('prazo já aberto (reenvio concorrente): não envia de novo nem estica o prazo', async () => {
    const c = cenario({ vistoria: { emailEnviadoEm: '2026-12-02T12:01:00.000Z', prazoAte: prazoDe('2026-12-02T12:01:00.000Z') } })
    expect((await avisarPublicacao(c.ctx, c.v, c.deps)).enviado).toBe(false)
    expect(c.enviados).toHaveLength(0)
    expect(c.linha().prazo_ate).toBe(prazoDe('2026-12-02T12:01:00.000Z'))
  })

  test('o e-mail não leva CPF, telefone nem a outra parte; leva imóvel e prazo no fuso da imobiliária', async () => {
    const c = cenario()
    await avisarPublicacao(c.ctx, c.v, c.deps)
    const { html, texto, assunto } = c.enviados[0]!.corpo
    for (const corpo of [html, texto, assunto]) {
      expect(corpo).not.toContain(CPF_FICTICIO)
      expect(corpo).not.toContain(CPF_FICTICIO.replace(/\D/g, ''))
      expect(corpo).not.toContain(TEL_FICTICIO)
      expect(corpo).not.toContain('90000')
      expect(corpo).not.toContain(LOCADOR)
    }
    expect(texto).toContain('Rua Exemplo, 100')
    // prazo = envio + 5 dias, mostrado em America/Campo_Grande (UTC-4)
    const prazo = c.linha().prazo_ate as string
    const local = new Date(Date.parse(prazo) - 4 * 3600_000)
    expect(texto).toContain(`${String(local.getUTCDate()).padStart(2, '0')}/${String(local.getUTCMonth() + 1).padStart(2, '0')}/${local.getUTCFullYear()}`)
  })

  test('nome do imóvel com HTML é escapado', async () => {
    const c = cenario()
    c.m.tabelas.gestao_locacoes![0]!.dados = { ...(c.m.tabelas.gestao_locacoes![0]!.dados as Locacao), imovel: '<script>x</script>' }
    await avisarPublicacao(c.ctx, c.v, c.deps)
    expect(c.enviados[0]!.corpo.html).not.toContain('<script>')
  })
})

describe('avisarImobiliaria', () => {
  const tenant = { id: T, name: 'Imobiliaria Exemplo', email: 'contato@exemplo.test' } as never
  const deps = (enviados: { para: string; corpo: CorpoEmail }[], falhar = false): DepsAvisoImobiliaria => ({
    enviar: async (para, corpo) => {
      if (falhar) throw new Error('fora')
      enviados.push({ para, corpo })
    },
    origem: async () => 'https://imob.exemplo.test',
    remetente: async () => ({ nome: 'Imobiliaria Exemplo', endereco: 'avisos@exemplo.test', replyTo: null }),
  })

  test.each([['contestacao', 'contestou'], ['ocorrencia', 'problema']] as const)('%s: e-mail da imobiliária com link para a locação', async (tipo, palavra) => {
    const enviados: { para: string; corpo: CorpoEmail }[] = []
    await avisarImobiliaria(tenant, { tipo, locacaoId: LOC, imovel: 'Rua Exemplo, 100' }, deps(enviados))
    expect(enviados.map((e) => e.para)).toEqual(['contato@exemplo.test'])
    expect(enviados[0]!.corpo.texto).toContain(palavra)
    expect(enviados[0]!.corpo.html).toContain(`https://imob.exemplo.test/gestao/locacao/${LOC}`)
  })

  // O endereço do imóvel é digitado no painel e vai para o ASSUNTO: uma quebra de linha ali vira cabeçalho novo
  // no provedor que monta o MIME à mão (o clássico `Bcc:` injetado), e no texto vira uma linha que parece do sistema.
  test('endereço com quebra de linha ou caractere de controle: assunto e texto numa linha só', async () => {
    const enviados: { para: string; corpo: CorpoEmail }[] = []
    const imovel = 'Rua Exemplo, 1\r\nBcc: alguem@exemplo.test\u0007\u0000'
    await avisarImobiliaria(tenant, { tipo: 'contestacao', locacaoId: LOC, imovel }, deps(enviados))
    const { assunto, texto, html } = enviados[0]!.corpo
    expect(assunto).toBe('Vistoria contestada: Rua Exemplo, 1 Bcc: alguem@exemplo.test')
    expect(texto.split('\n')[0]).toBe('O inquilino contestou a vistoria do imóvel Rua Exemplo, 1 Bcc: alguem@exemplo.test.')
    expect(`${assunto}${texto}${html}`).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f]/)
  })

  test('sem e-mail cadastrado, ou provedor fora: não lança', async () => {
    const enviados: { para: string; corpo: CorpoEmail }[] = []
    await avisarImobiliaria({ ...(tenant as object), email: null } as never, { tipo: 'ocorrencia', locacaoId: LOC, imovel: 'x' }, deps(enviados))
    expect(enviados).toHaveLength(0)
    await expect(avisarImobiliaria(tenant, { tipo: 'ocorrencia', locacaoId: LOC, imovel: 'x' }, deps(enviados, true))).resolves.toBeUndefined()
  })
})

