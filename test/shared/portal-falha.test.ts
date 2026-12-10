import { describe, expect, test } from 'vitest'
import { estadoDaPagina, falhaDaAcao, falhaDoDocumento, saidaDaFalha } from '~~/shared/utils/portal-falha'

/**
 * O que a pessoa lê quando uma ação do portal falha, e o que a tela mostra quando não há o que mostrar.
 *
 * O cliente do portal não é da casa: «Locação não encontrada.» depois de enviar um comprovante soa como
 * «seu contrato sumiu», e uma falha de rede pintada como «nenhum contrato disponível» manda a pessoa ligar
 * para a imobiliária por um problema que é do Wi-Fi dela.
 */

// Formas do erro do ofetch: o status no topo e o corpo do `createError` em `data`.
const erro = (status: number, statusMessage?: string) => ({ statusCode: status, data: statusMessage ? { statusCode: status, statusMessage } : undefined })

describe('falhaDaAcao', () => {
  test('404 ao confirmar o comprovante: o envio foi descartado, recomeça pelo arquivo, sem falar em locação', () => {
    const f = falhaDaAcao(erro(404, 'Locação não encontrada.'), 'confirmar')
    expect(f.recomecar).toBe(true)
    expect(f.mensagem).toMatch(/envio não foi concluído/i)
    expect(f.mensagem).toMatch(/arquivo/)
    expect(f.mensagem).not.toMatch(/locação/i)
  })

  test('404 nas outras ações não repete o texto cru do servidor', () => {
    for (const acao of ['baixar', 'enviar', 'segundaVia'] as const) {
      const f = falhaDaAcao(erro(404, 'Locação não encontrada.'), acao)
      expect(f.mensagem).not.toBe('Locação não encontrada.')
      expect(f.recomecar).toBe(false)
    }
  })

  test('409: frase fixa de tentar de novo, sem o texto do servidor', () => {
    expect(falhaDaAcao(erro(409, 'conflito de versão'), 'segundaVia').mensagem).toBe('Não foi possível registrar agora. Tente de novo.')
  })

  test('422: a regra do domínio é para o usuário e aparece como veio', () => {
    expect(falhaDaAcao(erro(422, 'Esta cobrança já está paga.'), 'enviar').mensagem).toBe('Esta cobrança já está paga.')
    expect(falhaDaAcao(erro(422, 'Use PDF, JPG, PNG ou WEBP.'), 'enviar').mensagem).toBe('Use PDF, JPG, PNG ou WEBP.')
  })

  test('422 sem texto ainda diz algo útil', () => {
    expect(falhaDaAcao(erro(422), 'enviar').mensagem).toMatch(/confira/i)
  })

  test('429: pede para tentar daqui a pouco, separando download de envio', () => {
    expect(falhaDaAcao(erro(429), 'baixar').mensagem).toMatch(/downloads.*daqui a pouco/i)
    expect(falhaDaAcao(erro(429), 'enviar').mensagem).toMatch(/daqui a pouco/i)
  })

  test('sem status é rede; 500 é genérico, sem o texto do servidor', () => {
    expect(falhaDaAcao(new TypeError('Failed to fetch'), 'baixar').mensagem).toMatch(/conexão/)
    expect(falhaDaAcao(erro(500, 'relation "gestao_locacoes" does not exist'), 'enviar').mensagem).not.toMatch(/relation/)
  })

  test('401 é sessão (o layout já mostra o aviso de entrar de novo)', () => {
    expect(falhaDaAcao(erro(401), 'baixar').mensagem).toMatch(/sessão/i)
  })

  test('lê o texto do corpo antes do `statusMessage` do topo, que o h3 limpa de acento', () => {
    const e = { statusCode: 422, statusMessage: 'Esta cobran a j  est  paga.', data: { statusMessage: 'Esta cobrança já está paga.' } }
    expect(falhaDaAcao(e, 'enviar').mensagem).toBe('Esta cobrança já está paga.')
  })
})

/**
 * O `confirmar` é o passo em que o arquivo JÁ subiu. O servidor apaga o envio quando o comprovante não entra
 * na cobrança, e o `confirmar` repetido sobre o mesmo `documentoId` só responderia 404: a tela que oferecesse
 * «tentar de novo» só esse passo prenderia a pessoa num laço sem saída. E «tente de novo» sem dizer que o
 * comprovante não ficou registrado faz achar que ele está lá.
 */
describe('falhaDaAcao no confirmar do comprovante', () => {
  test('toda falha recomeça pelo passo 1, inclusive 422, 409, rede e 500', () => {
    for (const e of [erro(404), erro(409), erro(422, 'Esta cobrança já está paga.'), erro(429), erro(500), new TypeError('Failed to fetch')]) {
      expect(falhaDaAcao(e, 'confirmar').recomecar).toBe(true)
    }
  })

  test('cada status diz que o comprovante não foi registrado e pede o arquivo de novo', () => {
    // Fora daqui o 422 COM texto: «Esta cobrança já está paga.» não se resolve reenviando, e a frase não promete isso.
    for (const e of [erro(404), erro(409), erro(422), erro(429), erro(500), new TypeError('Failed to fetch')]) {
      const m = falhaDaAcao(e, 'confirmar').mensagem
      expect(m, JSON.stringify(e)).toMatch(/(não foi registrado|não foi concluído)/)
      expect(m, JSON.stringify(e)).toMatch(/envie o arquivo de novo/i)
    }
  })

  test('as frases do confirmar não são as genéricas das outras ações', () => {
    for (const status of [404, 409, 422, 500]) {
      expect(falhaDaAcao(erro(status), 'confirmar').mensagem).not.toBe(falhaDaAcao(erro(status), 'enviar').mensagem)
    }
  })

  test('422 leva a regra do domínio junto, e 500 não leva o texto do banco', () => {
    expect(falhaDaAcao(erro(422, 'Esta cobrança já está paga.'), 'confirmar').mensagem).toBe('O comprovante não foi registrado: Esta cobrança já está paga.')
    expect(falhaDaAcao(erro(500, 'relation "gestao_documentos" does not exist'), 'confirmar').mensagem).not.toMatch(/relation/)
  })

  test('as outras ações nunca pedem recomeço', () => {
    for (const acao of ['baixar', 'enviar', 'segundaVia'] as const) {
      for (const status of [404, 409, 422, 429, 500]) expect(falhaDaAcao(erro(status), acao).recomecar).toBe(false)
    }
  })
})

describe('estadoDaPagina', () => {
  const base = { carregada: true, falhaLista: false, total: 1, indisponivel: false, temDetalhe: false, erro: '' }

  test('com detalhe, mostra a página (mesmo que uma recarga depois tenha falhado)', () => {
    expect(estadoDaPagina({ ...base, temDetalhe: true, falhaLista: true, erro: 'x' })).toBe('pronto')
  })

  test('antes da lista responder, carregando', () => {
    expect(estadoDaPagina({ ...base, carregada: false, total: 0 })).toBe('carregando')
  })

  test('lista vazia de verdade é «nenhum contrato»; lista que falhou é «não foi possível carregar»', () => {
    expect(estadoDaPagina({ ...base, total: 0 })).toBe('vazio')
    expect(estadoDaPagina({ ...base, total: 0, falhaLista: true })).toBe('falha')
  })

  test('404 do detalhe é indisponível, não erro', () => {
    expect(estadoDaPagina({ ...base, indisponivel: true })).toBe('indisponivel')
  })

  test('detalhe que falhou por rede ou servidor é falha; ainda no ar, carregando', () => {
    expect(estadoDaPagina({ ...base, erro: 'Não conseguimos falar com o servidor.' })).toBe('falha')
    expect(estadoDaPagina(base)).toBe('carregando')
  })
})

describe('saidaDaFalha', () => {
  test('erro de arquivo checado no aparelho: escolher outro', () => {
    expect(saidaDaFalha(new Error('Use um arquivo PDF, JPG, PNG ou WEBP.'), 'arquivo')).toEqual({ mensagem: 'Use um arquivo PDF, JPG, PNG ou WEBP.', saida: 'escolher' })
  })
  test('subida que caiu: frase do canvas e reenviar', () => {
    expect(saidaDaFalha(new TypeError('Failed to fetch'), 'subir')).toEqual({ mensagem: 'A conexão caiu e o envio não foi concluído. Envie o arquivo de novo.', saida: 'reenviar' })
  })
  test('429 do início: a frase do servidor e reenviar', () => {
    const e = { statusCode: 429, data: { message: 'Muitos envios iniciados em pouco tempo. Aguarde alguns minutos e tente de novo.' } }
    expect(saidaDaFalha(e, 'enviar')).toEqual({ mensagem: 'Muitos envios iniciados em pouco tempo. Aguarde alguns minutos e tente de novo.', saida: 'reenviar' })
  })
  test('422 do início (já há comprovante em conferência, cobrança paga): voltar, sem reenviar', () => {
    const e = { statusCode: 422, data: { statusMessage: 'Já há um comprovante em conferência para este mês.' } }
    expect(saidaDaFalha(e, 'enviar')).toEqual({ mensagem: 'Já há um comprovante em conferência para este mês.', saida: 'voltar' })
  })
  test('409 do confirmar: a frase de falhaDaAcao e reenviar', () => {
    expect(saidaDaFalha({ statusCode: 409 }, 'confirmar')).toEqual({ mensagem: 'O comprovante não foi registrado porque a cobrança mudou nesse meio-tempo. Envie o arquivo de novo.', saida: 'reenviar' })
  })
})

describe('saidaDaFalha — início sem texto do servidor', () => {
  test('422 sem texto: frase genérica de falhaDaAcao e voltar', () => {
    expect(saidaDaFalha({ statusCode: 422 }, 'enviar')).toEqual({ mensagem: 'Não foi possível concluir. Confira os dados e tente de novo.', saida: 'voltar' })
  })
  test('429 sem texto: frase genérica de falhaDaAcao e reenviar', () => {
    expect(saidaDaFalha({ statusCode: 429 }, 'enviar')).toEqual({ mensagem: 'Muitas tentativas em pouco tempo. Tente de novo daqui a pouco.', saida: 'reenviar' })
  })
})

describe('falhaDoDocumento', () => {
  test('documento que sumiu pede para atualizar a lista; os outros erros não', () => {
    expect(falhaDoDocumento(erro(404))).toEqual({ mensagem: 'Este arquivo não está mais disponível. Atualize a lista.', atualizar: true })
    expect(falhaDoDocumento(erro(429))).toEqual({ mensagem: 'Muitos downloads em pouco tempo. Tente de novo daqui a pouco.', atualizar: false })
    expect(falhaDoDocumento(new TypeError('Failed to fetch')).atualizar).toBe(false)
    // O boleto do Financeiro continua com a frase de antes.
    expect(falhaDaAcao(erro(404), 'baixar').mensagem).toBe('Este arquivo não está mais disponível. Atualize a página.')
  })
})
