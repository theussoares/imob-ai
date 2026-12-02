import { describe, expect, it } from 'vitest'
import type { AtorVistoria, CicloVistoria } from '../../domain/vistoria-estados'
import type { EventoVistoria } from '../../domain/types'
import { ehVistoriaDaGestao, inquilinoAbriu, permissoesNaVistoria, rotuloEvento } from '../../domain/vistoria-respostas'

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

  it('a gestão não edita o rascunho alheio, mas pode reatribuir e publicar direto', () => {
    expect(permissoesNaVistoria(ciclo('rascunho'), gestor, agora, false)).toEqual({ podeEditar: false, acoes: ['publicar', 'reatribuir'] })
  })

  it('em revisão, a gestão edita, devolve, publica e reatribui; o vistoriador só olha', () => {
    expect(permissoesNaVistoria(ciclo('em_revisao'), gestor, agora, false)).toEqual({ podeEditar: true, acoes: ['devolver', 'publicar', 'reatribuir'] })
    expect(permissoesNaVistoria(ciclo('em_revisao'), vistoriador, agora, false)).toEqual({ podeEditar: false, acoes: [] })
  })

  it('publicada sem prazo oferece reenviar o e-mail; com prazo correndo, nada', () => {
    expect(permissoesNaVistoria(ciclo('publicada', { publicadaEm: '2026-12-01T10:00:00Z' }), gestor, agora, false).acoes).toEqual(['reenviarEmail'])
    const comPrazo = ciclo('publicada', { publicadaEm: '2026-12-01T10:00:00Z', emailEnviadoEm: '2026-12-01T10:00:00Z', prazoAte: '2026-12-06T10:00:00Z' })
    expect(permissoesNaVistoria(comPrazo, gestor, agora, false)).toEqual({ podeEditar: false, acoes: [] })
  })

  it('locação encerrada ou arquivada trava tudo, como o servidor (409 antes da ação)', () => {
    expect(permissoesNaVistoria(ciclo('em_revisao'), gestor, agora, true)).toEqual({ podeEditar: false, acoes: [] })
  })
})

describe('ehVistoriaDaGestao', () => {
  it('reconhece a visão da gestão pelos eventos, que o vistoriador nunca recebe', () => {
    const base = { id: 'v', tipo: 'entrada', estado: 'rascunho', locacaoId: 'L-1', imovel: { endereco: 'Rua A, 1' }, laudo: { ambientes: [] }, versao: 1, podeEditar: true, acoes: [] } as const
    expect(ehVistoriaDaGestao(base)).toBe(false)
    expect(ehVistoriaDaGestao({ ...base, eventos: [] } as never)).toBe(true)
  })
})

const ev = (tipo: string, dados: Record<string, unknown> = {}, criadoEm = '2026-12-02T13:00:00Z'): EventoVistoria => ({
  id: tipo,
  vistoriaId: 'v',
  locacaoId: 'L-1',
  tipo,
  ator: { tipo: 'membro', id: 'm', nome: 'Pessoa Ficticia' },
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
})
