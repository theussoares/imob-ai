import { describe, expect, it } from 'vitest'
import type { AtorVistoria, CicloVistoria } from '../../domain/vistoria-estados'
import type { EventoVistoria } from '../../domain/types'
import { contestacaoDoCiclo, ehVistoriaDaGestao, inquilinoAbriu, permissoesNaVistoria, rotuloEvento, travaDaLocacao } from '../../domain/vistoria-respostas'

/**
 * O que a tela oferece sai da MESMA máquina de estados que o servidor aplica. Botão calculado à parte
 * (pelo perfil, na tela) já divergiu antes no painel: aparecia «publicar» para quem levava 403, e o
 * vistoriador via «editar» num laudo que o servidor recusava.
 */

const ciclo = (estado: CicloVistoria['estado'], extra: Partial<CicloVistoria> = {}): CicloVistoria => ({
  estado,
  vistoriadorId: 'vist-1',
  publicadaEm: null,
  emailEnviadoEm: null,
  prazoAte: null,
  ...extra,
})
const vistoriador: AtorVistoria = { tipo: 'membro', id: 'vist-1', podeGerir: false, podePublicarDireto: false }
const gestor: AtorVistoria = { tipo: 'membro', id: 'dono-1', podeGerir: true, podePublicarDireto: true }
const agora = new Date('2026-12-02T12:00:00Z')

describe('permissoesNaVistoria', () => {
  it('o vistoriador edita e envia o rascunho dele; não publica sem a chave', () => {
    expect(permissoesNaVistoria(ciclo('rascunho'), vistoriador, agora, false)).toEqual({ podeEditar: true, acoes: ['enviarRevisao'] })
  })

  it('a gestão não edita nem publica o rascunho alheio (o laudo ainda está em campo); só reatribui', () => {
    expect(permissoesNaVistoria(ciclo('rascunho'), gestor, agora, false)).toEqual({ podeEditar: false, acoes: ['reatribuir'] })
  })

  it('em revisão, a gestão devolve, publica e reatribui sem editar; o vistoriador só olha', () => {
    expect(permissoesNaVistoria(ciclo('em_revisao'), gestor, agora, false)).toEqual({ podeEditar: false, acoes: ['devolver', 'publicar', 'reatribuir'] })
    expect(permissoesNaVistoria(ciclo('em_revisao'), vistoriador, agora, false)).toEqual({ podeEditar: false, acoes: [] })
  })

  it('publicada sem prazo oferece reenviar o e-mail; com prazo correndo, só lançar a contestação recebida por fora', () => {
    expect(permissoesNaVistoria(ciclo('publicada', { publicadaEm: '2026-12-01T10:00:00Z' }), gestor, agora, false).acoes).toEqual(['reenviarEmail', 'registrarContestacao'])
    const comPrazo = ciclo('publicada', { publicadaEm: '2026-12-01T10:00:00Z', emailEnviadoEm: '2026-12-01T10:00:00Z', prazoAte: '2026-12-06T10:00:00Z' })
    expect(permissoesNaVistoria(comPrazo, gestor, agora, false)).toEqual({ podeEditar: false, acoes: ['registrarContestacao'] })
    expect(permissoesNaVistoria(comPrazo, vistoriador, agora, false).acoes).toEqual([])
  })

  it('aprovada por decurso ainda aceita a contestação recebida no prazo: o botão aparece mesmo com o prazo vencido', () => {
    // A carta entregue no último dia pode ser lançada na semana seguinte. O servidor julga pela data de recebimento;
    // a tela só esconde o botão quando nenhuma data possível (até o fim do prazo) passaria.
    const decorrida = ciclo('aprovada_por_decurso', { publicadaEm: '2026-11-20T10:00:00Z', emailEnviadoEm: '2026-11-20T10:00:00Z', prazoAte: '2026-11-25T10:00:00Z' })
    expect(permissoesNaVistoria(decorrida, gestor, agora, false).acoes).toEqual(['registrarContestacao'])
    expect(permissoesNaVistoria(ciclo('aceita', { prazoAte: '2026-12-06T10:00:00Z' }), gestor, agora, false).acoes).toEqual([])
  })

  it('contestada: a gestão publica adendo; o vistoriador não vê ação', () => {
    const contestada = ciclo('contestada', { publicadaEm: '2026-12-01T10:00:00Z', emailEnviadoEm: '2026-12-01T10:00:00Z', prazoAte: '2026-12-06T10:00:00Z' })
    expect(permissoesNaVistoria(contestada, gestor, agora, false).acoes).toContain('publicarAdendo')
    expect(permissoesNaVistoria(contestada, vistoriador, agora, false)).toEqual({ podeEditar: false, acoes: [] })
  })

  it('locação arquivada trava tudo, como o servidor (409 antes da ação)', () => {
    expect(permissoesNaVistoria(ciclo('em_revisao'), gestor, agora, 'arquivada')).toEqual({ podeEditar: false, acoes: [] })
    expect(permissoesNaVistoria(ciclo('publicada', { publicadaEm: '2026-12-01T10:00:00Z' }), gestor, agora, 'arquivada').acoes).toEqual([])
  })

  it('locação encerrada: ainda lança a contestação, reenvia o aviso e responde com adendo, e nada mais', () => {
    // A saída é publicada e a locação encerrada no mesmo dia, com o prazo correndo. Travar tudo perdia a carta
    // entregue no balcão, deixava sem prazo a vistoria cujo aviso voltou e sem resposta a contestação da saída.
    expect(permissoesNaVistoria(ciclo('publicada', { publicadaEm: '2026-12-01T10:00:00Z' }), gestor, agora, 'encerrada').acoes).toEqual(['reenviarEmail', 'registrarContestacao'])
    expect(permissoesNaVistoria(ciclo('em_revisao'), gestor, agora, 'encerrada')).toEqual({ podeEditar: false, acoes: [] })
    // A vinculada fica de fora: feita depois da entrega das chaves, não prova o estado em que o imóvel voltou.
    expect(permissoesNaVistoria(ciclo('contestada'), gestor, agora, 'encerrada').acoes).toEqual(['publicarAdendo'])
  })

  it('perto do fim do acesso do inquilino: nada que abra prazo novo; a contestação recebida ainda entra', () => {
    expect(permissoesNaVistoria(ciclo('contestada'), gestor, agora, 'fim_do_acesso').acoes).toEqual([])
    expect(permissoesNaVistoria(ciclo('publicada', { publicadaEm: '2026-12-01T10:00:00Z' }), gestor, agora, 'fim_do_acesso').acoes).toEqual(['registrarContestacao'])
  })

  it('travaDaLocacao: o prazo de 5 dias tem de terminar dentro dos 90 dias de acesso', () => {
    const hoje = new Date('2026-12-09T15:00:00Z')
    expect(travaDaLocacao({ status: 'Ativa' }, hoje)).toBe(false)
    expect(travaDaLocacao({ status: 'Encerrada', arquivado: true, encerradaEm: '2026-12-08' }, hoje)).toBe('arquivada')
    // 85 dias: o prazo acaba no 90º, ainda com acesso (o corte é «encerrada há MAIS de 90»).
    expect(travaDaLocacao({ status: 'Encerrada', encerradaEm: '2026-09-15' }, hoje)).toBe('encerrada')
    // 86 dias: o prazo acabaria no 91º, com o inquilino já fora.
    expect(travaDaLocacao({ status: 'Encerrada', encerradaEm: '2026-09-14' }, hoje)).toBe('fim_do_acesso')
    expect(travaDaLocacao({ status: 'Encerrada' }, hoje)).toBe('encerrada')
  })
})

describe('ehVistoriaDaGestao', () => {
  it('reconhece a visão da gestão pelos eventos, que o vistoriador nunca recebe', () => {
    const base = { id: 'v', tipo: 'entrada', estado: 'rascunho', locacaoId: 'L-1', imovel: { endereco: 'Rua A, 1' }, laudo: { ambientes: [] }, versao: 1, podeEditar: true, acoes: [] } as const
    expect(ehVistoriaDaGestao(base)).toBe(false)
    expect(ehVistoriaDaGestao({ ...base, eventos: [] } as never)).toBe(true)
  })
})

const MEMBRO: EventoVistoria['ator'] = { tipo: 'membro', id: 'm', nome: 'Pessoa Ficticia' }
const INQUILINO: EventoVistoria['ator'] = { tipo: 'portal_user', id: 'pu', nome: 'Cliente Ficticio' }
const ev = (tipo: string, dados: Record<string, unknown> = {}, criadoEm = '2026-12-02T13:00:00Z', ator = tipo === 'contestada' ? INQUILINO : MEMBRO): EventoVistoria => ({
  id: tipo,
  vistoriaId: 'v',
  locacaoId: 'L-1',
  tipo,
  ator,
  dados,
  criadoEm,
})

describe('rotuloEvento', () => {
  it('a falha de e-mail diz o motivo em português, para a gestão saber o que corrigir antes de reenviar', () => {
    expect(rotuloEvento(ev('email_falhou', { motivo: 'sem_destinatario' }))).toMatch(/nenhum inquilino com acesso/)
    expect(rotuloEvento(ev('email_falhou', { motivo: 'area_cliente_desligada' }))).toMatch(/Área do Cliente/)
  })

  it('o envio mostra o prazo no fuso da imobiliária', () => {
    expect(rotuloEvento(ev('email_enviado', { prazoAte: '2026-12-07T13:00:00Z' }))).toBe('E-mail enviado ao inquilino. Prazo até 07/12/2026 09:00')
  })

  it('a devolução leva o motivo; tipo desconhecido (fase futura) não quebra a tela', () => {
    expect(rotuloEvento(ev('devolvida', { motivo: 'Faltou a cozinha.' }))).toBe('Devolvida ao vistoriador: Faltou a cozinha.')
    expect(rotuloEvento(ev('algo_novo'))).toBe('algo novo')
  })
})

describe('inquilinoAbriu', () => {
  it('é a primeira abertura registrada, ou nulo', () => {
    expect(inquilinoAbriu([ev('publicada')])).toBeNull()
    expect(inquilinoAbriu([ev('aberta_pelo_inquilino', {}, '2026-12-03T10:00:00Z'), ev('aberta_pelo_inquilino', {}, '2026-12-04T10:00:00Z')])).toBe('2026-12-03T10:00:00Z')
  })
  it('depois de um adendo, só conta a abertura do laudo corrigido', () => {
    // «O inquilino abriu?» é a prova da ciência do ciclo atual; a abertura do laudo antes da correção não prova
    // que ele viu o adendo.
    const antes = [ev('aberta_pelo_inquilino', {}, '2026-12-03T10:00:00Z'), ev('adendo_publicado', {}, '2026-12-04T10:00:00Z')]
    expect(inquilinoAbriu(antes)).toBeNull()
    expect(inquilinoAbriu([...antes, ev('aberta_pelo_inquilino', {}, '2026-12-05T10:00:00Z')])).toBe('2026-12-05T10:00:00Z')
  })
})

describe('contestacaoDoCiclo', () => {
  it('é a última contestação do ciclo, com os itens e as fotos citadas', () => {
    const itens = [{ itemId: 'i1', texto: 'A porta já estava riscada.', midiaIds: ['m1'] }]
    expect(contestacaoDoCiclo([ev('publicada'), ev('contestada', { itens }, '2026-12-03T10:00:00Z')])).toEqual({ enviadaEm: '2026-12-03T10:00:00Z', itens, porOutroMeio: null })
  })
  it('a lançada pela gestão vale na data de recebimento e diz por onde chegou e quem registrou', () => {
    // A data do lançamento (`criadoEm`) é a da semana seguinte; a que decide o prazo é a do balcão.
    const itens = [{ itemId: 'i1', texto: 'Riscada.', midiaIds: [] }]
    const lancada = ev('contestada', { itens, meio: 'presencial', recebidaEm: '2026-12-03T10:00:00Z', documentoId: 'd1' }, '2026-12-09T10:00:00Z', MEMBRO)
    expect(contestacaoDoCiclo([lancada])).toEqual({
      enviadaEm: '2026-12-03T10:00:00Z',
      itens,
      porOutroMeio: { meio: 'entregue em mãos', registradaPor: 'Pessoa Ficticia', documentoId: 'd1' },
    })
    expect(rotuloEvento(lancada)).toBe('Contestação do inquilino recebida entregue em mãos em 03/12/2026 06:00, registrada por Pessoa Ficticia')
  })
  it('depois do adendo, a contestação que ele respondeu sai da tela', () => {
    // Mostrá-la ao lado do laudo corrigido convidaria um segundo adendo sobre o que já foi respondido.
    const antes = [ev('contestada', { itens: [{ itemId: 'i1', texto: 'x', midiaIds: [] }] }), ev('adendo_publicado', { numero: 1 })]
    expect(contestacaoDoCiclo(antes)).toBeNull()
  })
  it('evento malformado vira contestação sem itens, sem derrubar a tela', () => {
    // Mesma regra do portal (`lerContestacao`): o jsonb é do banco, não do tipo, e um campo errado não pode
    // esconder que o inquilino contestou.
    expect(contestacaoDoCiclo([ev('contestada', { itens: 'texto solto' }, '2026-12-03T10:00:00Z')])).toEqual({ enviadaEm: '2026-12-03T10:00:00Z', itens: [], porOutroMeio: null })
    expect(contestacaoDoCiclo([ev('contestada', { itens: [{ itemId: 'i1', texto: 7 }] }, '2026-12-03T10:00:00Z')])?.itens).toEqual([])
  })
})
