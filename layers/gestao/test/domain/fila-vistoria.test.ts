import { describe, expect, it } from 'vitest'
import {
  ATRASO_MAX_MS,
  aplicarResposta,
  baseDoLaudo,
  descartarRetido,
  enfileirarLaudo,
  enfileirarMidia,
  filaVazia,
  pendentes,
  podeFinalizar,
  proximo,
  resolverConflito,
  sinalVoltou,
  type EstadoFila,
} from '../../domain/fila-vistoria'

/**
 * A fila guarda no aparelho o que o vistoriador fez sem rede: as fotos e o laudo. As ameaças são de perda
 * silenciosa — uma foto apagada porque o servidor recusou (o vistoriador perdeu a vistoria, ou ela foi
 * publicada no meio), um laudo que sobrescreve o da gestão sem ninguém escolher, uma vistoria enviada para
 * revisão com fotos ainda no aparelho — e de insistência infinita numa recusa que não vai mudar.
 */
const T0 = 1_000_000
const V = 'v-1'
/** Membro da sessão que fez a vistoria; `B` é quem entra depois no mesmo aparelho. */
const A = 'membro-a'
const B = 'membro-b'

const comMidia = (e: EstadoFila, id: string, vistoriaId = V, agora = T0) => enfileirarMidia(e, { midiaId: id, vistoriaId, dono: A }, agora)

describe('ordem de envio', () => {
  it('mídias saem antes do laudo da mesma vistoria', () => {
    let e = enfileirarLaudo(filaVazia(), { vistoriaId: V, versaoBase: 3, dono: A }, T0)
    e = comMidia(e, 'm-1')
    expect(proximo(e, T0, A)).toMatchObject({ tipo: 'midia', midiaId: 'm-1' })
  })

  it('o laudo sai quando não há mídia vencida, mesmo com mídia esperando o próximo horário', () => {
    // Uma foto que falha de novo e de novo não pode prender o laudo inteiro no aparelho.
    let e = comMidia(filaVazia(), 'm-1')
    e = aplicarResposta(e, proximo(e, T0, A)!, { ok: false, status: 0 }, T0).estado
    e = enfileirarLaudo(e, { vistoriaId: V, versaoBase: 3, dono: A }, T0)
    expect(proximo(e, T0, A)).toMatchObject({ tipo: 'laudo' })
  })

  it('item agendado para depois não sai antes da hora', () => {
    let e = comMidia(filaVazia(), 'm-1')
    e = aplicarResposta(e, proximo(e, T0, A)!, { ok: false, status: 503 }, T0).estado
    expect(proximo(e, T0 + 1, A)).toBeNull()
  })
})

describe('resposta do servidor', () => {
  it('200 remove o item', () => {
    const e = comMidia(filaVazia(), 'm-1')
    expect(aplicarResposta(e, proximo(e, T0, A)!, { ok: true }, T0).estado.fila).toEqual([])
  })

  it('erro de rede e 5xx reagendam com espera crescente, até 5 minutos', () => {
    let e = comMidia(filaVazia(), 'm-1')
    const esperas: number[] = []
    let agora = T0
    for (let i = 0; i < 8; i++) {
      const item = proximo(e, agora, A)!
      e = aplicarResposta(e, item, { ok: false, status: i % 2 ? 0 : 502 }, agora).estado
      esperas.push(e.fila[0]!.proximaEm - agora)
      agora = e.fila[0]!.proximaEm
    }
    expect(esperas.slice(0, 4)).toEqual([5_000, 10_000, 20_000, 40_000])
    expect(esperas.at(-1)).toBe(ATRASO_MAX_MS)
    expect(ATRASO_MAX_MS).toBe(300_000)
    expect(e.retidos).toEqual([])
  })

  it('500 da corrida com o trigger tenta de novo (a próxima tentativa recebe o 409 com motivo)', () => {
    const e = comMidia(filaVazia(), 'm-1')
    const r = aplicarResposta(e, proximo(e, T0, A)!, { ok: false, status: 500 }, T0)
    expect(r.aviso).toBeUndefined()
    expect(r.estado.fila).toHaveLength(1)
  })

  it('recusa sem motivo é tentada de novo, mesmo 4xx (o arquivo pode não ter chegado ao Storage)', () => {
    const e = comMidia(filaVazia(), 'm-1')
    const r = aplicarResposta(e, proximo(e, T0, A)!, { ok: false, status: 422 }, T0)
    expect(r.estado.fila).toHaveLength(1)
    expect(r.estado.retidos).toEqual([])
  })

  it.each(['sem_direito', 'publicada', 'locacao_encerrada', 'id_em_uso', 'formato'] as const)(
    'recusa definitiva (%s) tira da fila ativa e RETÉM a cópia, nunca apaga',
    (motivo) => {
      const e = comMidia(filaVazia(), 'm-1')
      const r = aplicarResposta(e, proximo(e, T0, A)!, { ok: false, status: motivo === 'sem_direito' ? 403 : 409, motivo }, T0)
      expect(r.aviso).toBe(motivo)
      expect(r.estado.fila).toEqual([])
      expect(r.estado.retidos).toEqual([expect.objectContaining({ motivo, item: expect.objectContaining({ midiaId: 'm-1' }) })])
    },
  )

  it('409 de versão no laudo vira conflito retido até o vistoriador escolher', () => {
    const e = enfileirarLaudo(filaVazia(), { vistoriaId: V, versaoBase: 3, dono: A }, T0)
    const r = aplicarResposta(e, proximo(e, T0, A)!, { ok: false, status: 409 }, T0)
    expect(r.aviso).toBe('conflito')
    expect(r.estado.fila).toEqual([])
    expect(r.estado.retidos[0]).toMatchObject({ motivo: 'conflito', item: { tipo: 'laudo', vistoriaId: V } })
  })

  it('409 com motivo no laudo mantém o motivo (publicada não é conflito de versão)', () => {
    const e = enfileirarLaudo(filaVazia(), { vistoriaId: V, versaoBase: 3, dono: A }, T0)
    expect(aplicarResposta(e, proximo(e, T0, A)!, { ok: false, status: 409, motivo: 'publicada' }, T0).aviso).toBe('publicada')
  })
})

describe('laudo editado enquanto o envio anterior estava no ar', () => {
  it('a edição nova continua na fila, já sobre a versão que o servidor acabou de devolver', () => {
    // Sem isto a edição feita durante o envio iria com a versão velha e voltaria como conflito consigo mesma.
    let e = enfileirarLaudo(filaVazia(), { vistoriaId: V, versaoBase: 3, dono: A }, T0)
    const enviado = proximo(e, T0, A)!
    e = enfileirarLaudo(e, { vistoriaId: V, versaoBase: 3, dono: A }, T0 + 10)
    e = aplicarResposta(e, enviado, { ok: true, versao: 4 }, T0 + 20).estado
    expect(e.fila).toEqual([expect.objectContaining({ tipo: 'laudo', versaoBase: 4, dono: A })])
  })

  it('sem edição nova, o laudo enviado sai da fila', () => {
    const e = enfileirarLaudo(filaVazia(), { vistoriaId: V, versaoBase: 3, dono: A }, T0)
    expect(aplicarResposta(e, proximo(e, T0, A)!, { ok: true, versao: 4 }, T0).estado.fila).toEqual([])
  })

  it('reenfileirar o laudo guarda uma entrada só e a versão da primeira edição não enviada', () => {
    let e = enfileirarLaudo(filaVazia(), { vistoriaId: V, versaoBase: 3, dono: A }, T0)
    e = enfileirarLaudo(e, { vistoriaId: V, versaoBase: 9, dono: A }, T0 + 1)
    expect(e.fila.filter((i) => i.tipo === 'laudo')).toEqual([expect.objectContaining({ versaoBase: 3, dono: A })])
  })

  it('a mesma mídia não entra duas vezes', () => {
    const e = comMidia(comMidia(filaVazia(), 'm-1'), 'm-1')
    expect(e.fila).toHaveLength(1)
  })
})

describe('escolha no conflito', () => {
  const emConflito = () => {
    const e = enfileirarLaudo(filaVazia(), { vistoriaId: V, versaoBase: 3, dono: A }, T0)
    return aplicarResposta(e, proximo(e, T0, A)!, { ok: false, status: 409 }, T0).estado
  }

  it('«manter a minha» volta o laudo para a fila sobre a versão do servidor', () => {
    const e = resolverConflito(emConflito(), V, { escolha: 'minha', versaoServidor: 5, dono: A }, T0 + 1)
    expect(e.retidos).toEqual([])
    expect(e.fila).toEqual([expect.objectContaining({ tipo: 'laudo', versaoBase: 5, tentativas: 0 })])
  })

  it('«usar a do servidor» só tira o retido; o rascunho local é trocado por quem chama', () => {
    const e = resolverConflito(emConflito(), V, { escolha: 'servidor' }, T0 + 1)
    expect(e.retidos).toEqual([])
    expect(e.fila).toEqual([])
  })
})

describe('podeFinalizar', () => {
  it('falso com mídia ou laudo da vistoria na fila', () => {
    expect(podeFinalizar(comMidia(filaVazia(), 'm-1'), V)).toBe(false)
    expect(podeFinalizar(enfileirarLaudo(filaVazia(), { vistoriaId: V, versaoBase: 1, dono: A }, T0), V)).toBe(false)
  })

  it('falso com item retido da vistoria', () => {
    const e = comMidia(filaVazia(), 'm-1')
    const retido = aplicarResposta(e, proximo(e, T0, A)!, { ok: false, status: 409, motivo: 'formato' }, T0).estado
    expect(podeFinalizar(retido, V)).toBe(false)
  })

  it('verdadeiro com fila vazia ou só com itens de outra vistoria', () => {
    expect(podeFinalizar(filaVazia(), V)).toBe(true)
    expect(podeFinalizar(comMidia(filaVazia(), 'm-9', 'v-2'), V)).toBe(true)
  })

  it('descartar o retido é o único jeito de liberar uma recusa definitiva', () => {
    const e = comMidia(filaVazia(), 'm-1')
    const retido = aplicarResposta(e, proximo(e, T0, A)!, { ok: false, status: 409, motivo: 'formato' }, T0).estado
    const livre = descartarRetido(retido, { tipo: 'midia', midiaId: 'm-1' })
    expect(livre.retidos).toEqual([])
    expect(podeFinalizar(livre, V)).toBe(true)
  })
})

describe('pendentes', () => {
  it('conta fila e retidos da vistoria, para o «N aguardando envio»', () => {
    let e = comMidia(comMidia(filaVazia(), 'm-1'), 'm-2')
    e = enfileirarLaudo(e, { vistoriaId: V, versaoBase: 1, dono: A }, T0)
    e = aplicarResposta(e, proximo(e, T0, A)!, { ok: false, status: 403, motivo: 'sem_direito' }, T0).estado
    expect(pendentes(e, V)).toEqual({ midias: 1, laudo: true, retidos: 1 })
  })
})

describe('aparelho compartilhado', () => {
  // Ameaça: o vistoriador A sai com fotos e laudo na fila; B (gestão) entra no mesmo navegador. Se a fila
  // enviasse tudo com o token de B, as fotos ficariam com autoria de B e o rascunho de A sobrescreveria, sem
  // conflito, a revisão que B está fazendo (a gestão pode gravar em `em_revisao`).
  it('só entrega o que o membro da sessão enfileirou', () => {
    let e = comMidia(filaVazia(), 'm-1')
    e = enfileirarLaudo(e, { vistoriaId: V, versaoBase: 3, dono: A }, T0)
    expect(proximo(e, T0, B)).toBeNull()
    expect(proximo(e, T0, A)).toMatchObject({ midiaId: 'm-1', dono: A })
  })

  it('«manter a minha» devolve o laudo à fila em nome de quem resolveu', () => {
    let e = enfileirarLaudo(filaVazia(), { vistoriaId: V, versaoBase: 3, dono: A }, T0)
    e = aplicarResposta(e, proximo(e, T0, A)!, { ok: false, status: 409 }, T0).estado
    e = resolverConflito(e, V, { escolha: 'minha', versaoServidor: 5, dono: A }, T0 + 1)
    expect(proximo(e, T0 + 1, A)).toMatchObject({ tipo: 'laudo', dono: A })
  })
})

describe('versão sobre a qual a edição nova é feita', () => {
  // A tela lê a versão do servidor uma vez; o aparelho sincroniza por baixo dela. Usar a versão da tela depois
  // de um envio bem-sucedido faria o vistoriador entrar em conflito consigo mesmo.
  it('sem nada pendente, a mais nova entre a da tela e a do rascunho já sincronizado', () => {
    expect(baseDoLaudo({ versao: 4 }, false, 3)).toBe(4)
    expect(baseDoLaudo({ versao: 4 }, false, 6)).toBe(6)
  })

  it('com edição pendente, a base do rascunho, mesmo que a tela tenha relido versão mais nova', () => {
    expect(baseDoLaudo({ versao: 4 }, true, 6)).toBe(4)
  })

  it('sem rascunho, a da tela', () => {
    expect(baseDoLaudo(null, false, 3)).toBe(3)
  })
})

describe('volta do sinal', () => {
  // A espera crescente existe para não martelar um servidor com erro. Sem rede, o vistoriador acumulou
  // tentativas e esperas de minutos; quando o sinal volta (às vezes por instantes, na porta do prédio), esperar
  // o resto do prazo desperdiça a janela.
  it('torna tudo vencido agora, sem perder a contagem de tentativas', () => {
    let e = comMidia(filaVazia(), 'm-1')
    for (let i = 0; i < 4; i++) e = aplicarResposta(e, e.fila[0]!, { ok: false, status: 0 }, T0).estado
    expect(proximo(e, T0 + 1, A)).toBeNull()
    e = sinalVoltou(e, T0 + 1)
    expect(proximo(e, T0 + 1, A)).toMatchObject({ midiaId: 'm-1', tentativas: 4 })
  })
})
