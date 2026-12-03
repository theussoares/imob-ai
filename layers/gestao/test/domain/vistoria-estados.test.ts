import { describe, expect, it } from 'vitest'
import {
  PRAZO_CIENCIA_DIAS,
  desfechoDe,
  estadoEfetivo,
  eventosDoCiclo,
  podeGravarLaudo,
  prazoDe,
  transicionar,
  type AtorVistoria,
  type CicloVistoria,
} from '../../domain/vistoria-estados'

const AGORA = new Date('2026-12-02T15:00:00.000Z')
const PRAZO = '2026-12-07T15:00:00.000Z'

function ciclo(o: Partial<CicloVistoria> = {}): CicloVistoria {
  return { estado: 'rascunho', vistoriadorId: 'm-vist', publicadaEm: null, emailEnviadoEm: null, prazoAte: null, ...o }
}

const vistoriador: AtorVistoria = { tipo: 'membro', id: 'm-vist', podeGerir: false, podePublicarDireto: false }
const vistoriadorConfiavel: AtorVistoria = { ...vistoriador, podePublicarDireto: true }
const outroVistoriador: AtorVistoria = { tipo: 'membro', id: 'm-outro', podeGerir: false, podePublicarDireto: true }
const recepcao: AtorVistoria = { tipo: 'membro', id: 'm-rec', podeGerir: true, podePublicarDireto: true }
const recepcaoSemPublicarDireto: AtorVistoria = { tipo: 'membro', id: 'm-rec', podeGerir: true, podePublicarDireto: false }
const inquilino: AtorVistoria = { tipo: 'inquilino', portalUserId: 'pu-1' }
const sistema: AtorVistoria = { tipo: 'sistema' }

const minutos = (iso: string, m: number) => new Date(new Date(iso).getTime() + m * 60_000)

describe('transições do rascunho', () => {
  it('enviarRevisao pelo vistoriador atribuído vai para em_revisao', () => {
    const r = transicionar(ciclo(), 'enviarRevisao', vistoriador, AGORA)
    expect(r).toEqual({ ok: true, ciclo: ciclo({ estado: 'em_revisao' }) })
  })

  it('enviarRevisao por outro membro, mesmo com gestão, é 403', () => {
    for (const ator of [outroVistoriador, recepcao]) {
      const r = transicionar(ciclo(), 'enviarRevisao', ator, AGORA)
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.status).toBe(403)
    }
  })

  it('a devolvida volta à revisão do mesmo jeito', () => {
    const r = transicionar(ciclo({ estado: 'devolvida' }), 'enviarRevisao', vistoriador, AGORA)
    expect(r.ok && r.ciclo.estado).toBe('em_revisao')
  })

  it('publicar direto exige podePublicarDireto', () => {
    const sem = transicionar(ciclo(), 'publicar', vistoriador, AGORA)
    expect(sem.ok === false && sem.status).toBe(403)
    const com = transicionar(ciclo(), 'publicar', vistoriadorConfiavel, AGORA)
    expect(com.ok && com.ciclo.estado).toBe('publicada')
  })

  it('publicar direto também exige ser quem escreve: outro vistoriador não publica o rascunho alheio', () => {
    const r = transicionar(ciclo(), 'publicar', outroVistoriador, AGORA)
    expect(r.ok === false && r.status).toBe(403)
  })

  it('quem gere sem podePublicarDireto não pula a revisão a partir do rascunho', () => {
    const r = transicionar(ciclo(), 'publicar', recepcaoSemPublicarDireto, AGORA)
    expect(r.ok === false && r.status).toBe(403)
  })

  it('quem gere, mesmo com podePublicarDireto, não publica o rascunho nem a devolvida de outro', () => {
    // A ameaça é o laudo ainda em campo: o vistoriador está no imóvel com fotos na fila do aparelho, e a gestão
    // não vê essa fila. Publicar ali trava o laudo incompleto, abre o prazo do inquilino e devolve 409 às fotos
    // que ainda iam subir — o contrário de «o servidor nunca publica laudo com foto ainda no celular» (spec). A
    // gestão publica a partir da revisão, que é quando o vistoriador já esvaziou a fila.
    for (const estado of ['rascunho', 'devolvida'] as const) {
      const r = transicionar(ciclo({ estado }), 'publicar', recepcao, AGORA)
      expect(r.ok === false && r.status, estado).toBe(403)
    }
    // Quem gere e é o próprio atribuído (a recepção que se atribuiu) publica direto: a fila é dele.
    const propria = transicionar(ciclo({ vistoriadorId: recepcao.tipo === 'membro' ? recepcao.id : '' }), 'publicar', recepcao, AGORA)
    expect(propria.ok && propria.ciclo.estado).toBe('publicada')
  })

  it('inquilino não mexe em rascunho', () => {
    const r = transicionar(ciclo(), 'enviarRevisao', inquilino, AGORA)
    expect(r.ok === false && r.status).toBe(403)
  })
})

describe('transições da revisão', () => {
  const emRevisao = ciclo({ estado: 'em_revisao' })

  it('devolver e publicar só com podeGerir', () => {
    for (const acao of ['devolver', 'publicar'] as const) {
      const negado = transicionar(emRevisao, acao, vistoriadorConfiavel, AGORA)
      expect(negado.ok === false && negado.status).toBe(403)
    }
    const devolvida = transicionar(emRevisao, 'devolver', recepcaoSemPublicarDireto, AGORA)
    expect(devolvida.ok && devolvida.ciclo.estado).toBe('devolvida')
    const publicada = transicionar(emRevisao, 'publicar', recepcaoSemPublicarDireto, AGORA)
    expect(publicada.ok && publicada.ciclo.estado).toBe('publicada')
  })

  it('ação que não vale para o estado é 409', () => {
    const r = transicionar(emRevisao, 'aceitar', inquilino, AGORA)
    expect(r.ok === false && r.status).toBe(409)
  })
})

describe('publicação, e-mail e prazo', () => {
  it('publicar grava publicadaEm e deixa o prazo nulo até o e-mail sair', () => {
    const r = transicionar(ciclo({ estado: 'em_revisao' }), 'publicar', recepcao, AGORA)
    expect(r.ok && r.ciclo).toEqual(ciclo({ estado: 'publicada', publicadaEm: AGORA.toISOString(), prazoAte: null, emailEnviadoEm: null }))
  })

  it('registrarEmail grava emailEnviadoEm e o prazo a partir dele', () => {
    const publicada = ciclo({ estado: 'publicada', publicadaEm: AGORA.toISOString() })
    const envio = minutos(AGORA.toISOString(), 3)
    const r = transicionar(publicada, 'registrarEmail', recepcao, envio)
    expect(r.ok && r.ciclo.emailEnviadoEm).toBe(envio.toISOString())
    expect(r.ok && r.ciclo.prazoAte).toBe(prazoDe(envio.toISOString()))
    expect(r.ok && r.ciclo.estado).toBe('publicada')
  })

  it('registrarEmail com o prazo já correndo é 409: reenviar não estica o prazo', () => {
    const r = transicionar(ciclo({ estado: 'publicada', emailEnviadoEm: AGORA.toISOString(), prazoAte: PRAZO }), 'registrarEmail', recepcao, AGORA)
    expect(r.ok === false && r.status).toBe(409)
  })

  it('prazo é 5 × 24 h depois do envio', () => {
    expect(PRAZO_CIENCIA_DIAS).toBe(5)
    expect(prazoDe('2026-12-02T15:00:00.000Z')).toBe('2026-12-07T15:00:00.000Z')
  })
})

describe('ciência do inquilino', () => {
  const publicada = ciclo({ estado: 'publicada', publicadaEm: AGORA.toISOString(), emailEnviadoEm: AGORA.toISOString(), prazoAte: PRAZO })

  it('aceitar no limite do prazo: um minuto antes aceita, um depois é 409', () => {
    const antes = transicionar(publicada, 'aceitar', inquilino, minutos(PRAZO, -1))
    expect(antes.ok && antes.ciclo.estado).toBe('aceita')
    const depois = transicionar(publicada, 'aceitar', inquilino, minutos(PRAZO, 1))
    expect(depois).toEqual({ ok: false, erro: 'O prazo para responder terminou.', status: 409 })
  })

  it('contestar segue o mesmo prazo', () => {
    const antes = transicionar(publicada, 'contestar', inquilino, minutos(PRAZO, -1))
    expect(antes.ok && antes.ciclo.estado).toBe('contestada')
    const depois = transicionar(publicada, 'contestar', inquilino, minutos(PRAZO, 1))
    expect(depois.ok === false && depois.status).toBe(409)
  })

  it('só o inquilino aceita ou contesta', () => {
    const r = transicionar(publicada, 'aceitar', recepcao, AGORA)
    expect(r.ok === false && r.status).toBe(403)
  })

  it('decurso só depois do prazo', () => {
    const cedo = transicionar(publicada, 'decurso', sistema, minutos(PRAZO, -1))
    expect(cedo.ok === false && cedo.status).toBe(409)
    const tarde = transicionar(publicada, 'decurso', sistema, minutos(PRAZO, 1))
    expect(tarde.ok && tarde.ciclo.estado).toBe('aprovada_por_decurso')
  })

  it('decurso sem prazo (e-mail não saiu) é 409', () => {
    const semEmail = ciclo({ estado: 'publicada', publicadaEm: AGORA.toISOString() })
    const r = transicionar(semEmail, 'decurso', sistema, minutos(PRAZO, 60 * 24 * 30))
    expect(r.ok === false && r.status).toBe(409)
  })

  it('contestada pode ser substituída por quem gere', () => {
    const contestada = { ...publicada, estado: 'contestada' as const }
    const r = transicionar(contestada, 'substituir', recepcao, AGORA)
    expect(r.ok && r.ciclo.estado).toBe('substituida')
    const negado = transicionar(contestada, 'substituir', vistoriadorConfiavel, AGORA)
    expect(negado.ok === false && negado.status).toBe(403)
  })

  it('adendo: a contestada volta a publicada, com e-mail e prazo zerados e a data de publicação do laudo mantida', () => {
    // O adendo reabre a ciência sobre o laudo corrigido: o prazo antigo (já respondido) não pode valer para ele,
    // e só o e-mail do adendo abre o novo. A publicação do laudo original continua sendo a mesma.
    const contestada = { ...publicada, estado: 'contestada' as const }
    const r = transicionar(contestada, 'publicarAdendo', recepcao, AGORA)
    expect(r).toEqual({ ok: true, ciclo: { ...contestada, estado: 'publicada', emailEnviadoEm: null, prazoAte: null } })
  })

  it('adendo só por quem gere, e só sobre contestada', () => {
    const contestada = { ...publicada, estado: 'contestada' as const }
    const negado = transicionar(contestada, 'publicarAdendo', vistoriadorConfiavel, AGORA)
    expect(negado.ok === false && negado.status).toBe(403)
    for (const estado of ['em_revisao', 'publicada', 'aceita', 'aprovada_por_decurso', 'substituida'] as const) {
      const r = transicionar({ ...publicada, estado }, 'publicarAdendo', recepcao, AGORA)
      expect(r.ok === false && r.status, estado).toBe(409)
    }
  })

  it('estados finais não aceitam mais nada', () => {
    for (const estado of ['aceita', 'aprovada_por_decurso', 'substituida'] as const) {
      const r = transicionar(ciclo({ estado, prazoAte: PRAZO }), 'contestar', inquilino, AGORA)
      expect(r.ok === false && r.status).toBe(409)
    }
  })
})

describe('estadoEfetivo', () => {
  it('publicada sem prazo (e-mail não saiu) nunca vira decurso', () => {
    const c = ciclo({ estado: 'publicada', publicadaEm: AGORA.toISOString() })
    expect(estadoEfetivo(c, new Date('2027-06-01T00:00:00.000Z'))).toBe('publicada')
  })

  it('publicada com prazo vencido é aprovada_por_decurso; antes do prazo continua publicada', () => {
    const c = ciclo({ estado: 'publicada', prazoAte: PRAZO })
    expect(estadoEfetivo(c, minutos(PRAZO, 1))).toBe('aprovada_por_decurso')
    expect(estadoEfetivo(c, minutos(PRAZO, -1))).toBe('publicada')
  })

  it('aceita continua aceita mesmo com o prazo vencido', () => {
    expect(estadoEfetivo(ciclo({ estado: 'aceita', prazoAte: PRAZO }), minutos(PRAZO, 60))).toBe('aceita')
  })
})

describe('desfechoDe: a data que o laudo impresso registra', () => {
  // A data do decurso é o prazo, e não a hora em que o cron gravou: a ciência valeu no instante em que o
  // prazo venceu. Usar o evento faria a data mudar depois do cron rodar (a tela mostrava o prazo antes) e
  // sumir do laudo se o evento falhasse depois de o estado ter sido gravado (o cron não volta à linha).
  const ev = (tipo: string, criadoEm: string) => ({ tipo, criadoEm })

  it('decurso, gravado ou só efetivo, data no prazo mesmo com o evento do cron dias depois', () => {
    const tarde = minutos(PRAZO, 3 * 24 * 60).toISOString()
    expect(desfechoDe(ciclo({ estado: 'aprovada_por_decurso', prazoAte: PRAZO }), [ev('aprovada_por_decurso', tarde)], AGORA)).toEqual({ tipo: 'decurso', em: PRAZO })
    expect(desfechoDe(ciclo({ estado: 'aprovada_por_decurso', prazoAte: PRAZO }), [], AGORA)).toEqual({ tipo: 'decurso', em: PRAZO })
    expect(desfechoDe(ciclo({ estado: 'publicada', prazoAte: PRAZO }), [], minutos(PRAZO, 1))).toEqual({ tipo: 'decurso', em: PRAZO })
  })

  it('aceite: a data do último evento `aceita`; sem evento, sem data inventada', () => {
    const c = ciclo({ estado: 'aceita', prazoAte: PRAZO })
    expect(desfechoDe(c, [ev('aberta_pelo_inquilino', '2026-12-03T10:00:00.000Z'), ev('aceita', '2026-12-04T10:00:00.000Z')], AGORA)).toEqual({ tipo: 'aceite', em: '2026-12-04T10:00:00.000Z' })
    expect(desfechoDe(c, [], AGORA)).toBeNull()
  })

  it('publicada no prazo ou contestada: sem desfecho', () => {
    expect(desfechoDe(ciclo({ estado: 'publicada', prazoAte: PRAZO }), [], minutos(PRAZO, -1))).toBeNull()
    expect(desfechoDe(ciclo({ estado: 'contestada', prazoAte: PRAZO }), [ev('contestada', PRAZO)], AGORA)).toBeNull()
  })
})

describe('podeGravarLaudo: um escritor por estado', () => {
  it('rascunho e devolvida: só o vistoriador atribuído', () => {
    for (const estado of ['rascunho', 'devolvida'] as const) {
      expect(podeGravarLaudo(ciclo({ estado }), vistoriador)).toBe(true)
      expect(podeGravarLaudo(ciclo({ estado }), outroVistoriador)).toBe(false)
      expect(podeGravarLaudo(ciclo({ estado }), recepcao)).toBe(false)
    }
  })

  it('reatribuída: o vistoriador antigo perde o direito', () => {
    expect(podeGravarLaudo(ciclo({ vistoriadorId: 'm-outro' }), vistoriador)).toBe(false)
  })

  it('em_revisao: ninguém, nem quem gere (revisar é ler; mudar é devolver)', () => {
    for (const ator of [vistoriador, recepcao, inquilino]) expect(podeGravarLaudo(ciclo({ estado: 'em_revisao' }), ator)).toBe(false)
  })

  it('publicada e depois: ninguém', () => {
    for (const estado of ['publicada', 'aceita', 'contestada', 'aprovada_por_decurso', 'substituida'] as const) {
      for (const ator of [vistoriador, recepcao, inquilino]) expect(podeGravarLaudo(ciclo({ estado }), ator)).toBe(false)
    }
  })
})

describe('eventosDoCiclo: a ciência que vale agora', () => {
  const ev = (tipo: string, criadoEm: string) => ({ tipo, criadoEm })
  it('sem adendo, todos os eventos', () => {
    const evs = [ev('publicada', '2026-12-02T10:00:00Z'), ev('contestada', '2026-12-03T10:00:00Z')]
    expect(eventosDoCiclo(evs)).toEqual(evs)
  })

  it('com adendo, só os eventos depois do último adendo publicado', () => {
    // A contestação respondida pelo adendo 1 não é a contestação de hoje: tratá-la como atual faria o portal mostrar
    // «você contestou» sobre o laudo corrigido, e a abertura antiga passaria por ciência do adendo.
    const evs = [
      ev('contestada', '2026-12-03T10:00:00Z'),
      ev('adendo_publicado', '2026-12-04T10:00:00Z'),
      ev('aberta_pelo_inquilino', '2026-12-04T11:00:00Z'),
      ev('contestada', '2026-12-05T10:00:00Z'),
      ev('adendo_publicado', '2026-12-06T10:00:00Z'),
      ev('email_enviado', '2026-12-06T10:00:01Z'),
    ]
    expect(eventosDoCiclo(evs)).toEqual([ev('email_enviado', '2026-12-06T10:00:01Z')])
  })
})
