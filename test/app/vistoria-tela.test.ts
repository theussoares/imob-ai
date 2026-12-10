import { describe, expect, it } from 'vitest'
import {
  acoesDoPainel,
  amareloDoCampo,
  fotoEmDestaque,
  motivoCapturaBloqueada,
  motivoDaTrava,
  midiasDoItemNoCampo,
  seloDeEnvio,
  blocosDaLista,
  desfechoDoEmail,
  textoPrazoSemData,
  emailNaoChegou,
  fotoEscura,
  idsQueMudaram,
  itemEhExcecao,
  itemPassa,
  LIMIAR_FOTO_ESCURA,
  luminanciaMedia,
  midiasDoItem,
  MOTIVO_EMAIL_NA_TELA,
  outrasMidias,
  ORIENTACAO_EMAIL_DESCONHECIDO,
  PASSOS_SUBSTITUIR,
  progressoEmItens,
  proximoNaoAvaliado,
  proximoPasso,
  itensDoResumoDoAdendo,
  respostasDaContestada,
  resumoParaPublicar,
  textoEmailEnviado,
  textoItensContestados,
  TEXTO_SEM_ACAO,
  TEXTO_ADENDO,
  TEXTO_CONTESTADA_LISTA,
  TEXTO_DATA_CONTESTACAO,
  TEXTO_NAO_CHEGOU,
  TEXTO_PRAZO_SUSPENSO,
  TEXTO_PUBLICAR,
  textoPrazoCorrendo,
  TEXTO_SUBSTITUIR,
  videoToca,
  verboDoCampo,
  type FiltroRevisao,
} from '~~/layers/gestao/domain/vistoria-tela'
import { laudoPadrao } from '~~/layers/gestao/domain/vistoria-modelo'
import { rotuloEvento, type MidiaDaVistoria, type ResumoVistoria } from '~~/layers/gestao/domain/vistoria-respostas'
import { laudoSaidaDe } from '~~/layers/gestao/domain/vistoria-laudo'
import type { EventoVistoria, ItemVistoria, LaudoVistoria } from '~~/layers/gestao/domain/types'

/** Ids sequenciais: o teste lê o laudo por posição, não por UUID. */
const laudoNovo = (): LaudoVistoria => {
  let n = 0
  return laudoPadrao(() => `i${++n}`)
}
const itensDe = (l: LaudoVistoria) => l.ambientes.flatMap((a) => a.itens)
/** Primeiro item que mede `estado`: os de leitura/quantidade têm outra regra de «avaliado». */
const itemComEstado = (l: LaudoVistoria) => itensDe(l).find((i) => i.campos.includes('estado'))!

const resumo = (o: Partial<ResumoVistoria> = {}): ResumoVistoria => ({
  id: 'v', tipo: 'entrada', estado: 'rascunho', locacaoId: 'l', imovel: { endereco: 'Rua Teste, 1' }, versao: 1, podeEditar: false, ...o,
})
const ev = (tipo: string, dados: Record<string, unknown> = {}): EventoVistoria => ({
  id: tipo + Math.random(), vistoriaId: 'v', locacaoId: 'l', tipo, ator: { tipo: 'sistema' } as EventoVistoria['ator'], dados, criadoEm: '2026-12-10T12:00:00.000Z',
})
const publicada = (eventos: EventoVistoria[], prazoAte: string | null = null) => ({
  estado: 'publicada' as const, publicadaEm: '2026-12-09T12:00:00.000Z', prazoAte, eventos,
})
const midia = (o: Partial<MidiaDaVistoria>): MidiaDaVistoria => ({
  id: 'm', vistoriaId: 'v', alvoTipo: 'item', alvoId: 'i1', tipo: 'foto', mime: 'image/jpeg', tamanho: 1, sha256: null, capturadaEm: null, recebidaEm: null, confirmada: true, ...o,
})

describe('blocosDaLista', () => {
  const lista = [
    resumo({ id: 'a', estado: 'rascunho', podeEditar: true }),
    resumo({ id: 'b', estado: 'contestada' }),
    resumo({ id: 'c', estado: 'em_revisao' }),
    resumo({ id: 'd', estado: 'aceita' }),
    resumo({ id: 'e', estado: 'em_revisao', podeEditar: true }),
    resumo({ id: 'f', estado: 'contestada' }),
  ]

  it('põe cada vistoria em um bloco só, com podeEditar à frente de tudo', () => {
    const b = blocosDaLista(lista, true)
    expect(b.campo.map((v) => v.id)).toEqual(['a', 'e'])
    expect(b.responder.map((v) => v.id)).toEqual(['b', 'f'])
    expect(b.revisar.map((v) => v.id)).toEqual(['c'])
    expect(b.outras.map((v) => v.id)).toEqual(['d'])
    const todas = [...b.campo, ...b.responder, ...b.revisar, ...b.outras]
    expect(todas).toHaveLength(lista.length)
  })

  it('quem não gere não vê «responder» nem «revisar»: caem em outras, na ordem de entrada', () => {
    const b = blocosDaLista(lista, false)
    expect(b.responder).toEqual([])
    expect(b.revisar).toEqual([])
    expect(b.outras.map((v) => v.id)).toEqual(['b', 'c', 'd', 'f'])
  })
})

describe('verboDoCampo', () => {
  it('devolvida corrige, mesmo com progresso', () => {
    expect(verboDoCampo({ estado: 'devolvida', progresso: { avaliados: 3, total: 10 } })).toBe('Corrigir no campo')
  })
  it('com item avaliado continua; sem nenhum (ou sem progresso) inicia', () => {
    expect(verboDoCampo({ estado: 'rascunho', progresso: { avaliados: 1, total: 10 } })).toBe('Continuar no campo')
    expect(verboDoCampo({ estado: 'rascunho', progresso: { avaliados: 0, total: 10 } })).toBe('Iniciar no campo')
    expect(verboDoCampo({ estado: 'rascunho' })).toBe('Iniciar no campo')
  })
})

describe('proximoPasso', () => {
  it('um verbo por bloco; o de campo segue verboDoCampo', () => {
    expect(proximoPasso(resumo({ estado: 'devolvida' }), 'campo')).toEqual({ rotulo: 'Corrigir no campo', destino: 'campo' })
    expect(proximoPasso(resumo({ estado: 'contestada' }), 'responder')).toEqual({ rotulo: 'Ver contestação', destino: 'detalhe' })
    expect(proximoPasso(resumo({ estado: 'em_revisao' }), 'revisar')).toEqual({ rotulo: 'Revisar', destino: 'detalhe' })
  })
  it('em «outras» só a publicada sem prazo tem ação; o resto é null', () => {
    expect(proximoPasso(resumo({ estado: 'publicada', publicadaEm: '2026-12-09T12:00:00.000Z', prazoAte: null }), 'outras')).toEqual({ rotulo: 'Ver o motivo', destino: 'detalhe' })
    expect(proximoPasso(resumo({ estado: 'aceita' }), 'outras')).toBeNull()
  })
})

describe('emailNaoChegou', () => {
  it('só a publicada com data de publicação e sem prazo', () => {
    expect(emailNaoChegou({ estado: 'publicada', publicadaEm: '2026-12-09T12:00:00.000Z', prazoAte: null })).toBe(true)
    expect(emailNaoChegou({ estado: 'publicada', publicadaEm: '2026-12-09T12:00:00.000Z', prazoAte: '2026-12-14T22:00:00.000Z' })).toBe(false)
    expect(emailNaoChegou({ estado: 'publicada', publicadaEm: null, prazoAte: null })).toBe(false)
    expect(emailNaoChegou({ estado: 'aceita', publicadaEm: '2026-12-09T12:00:00.000Z', prazoAte: null })).toBe(false)
  })
})

describe('progressoEmItens', () => {
  it('soma os ambientes pela regra do campo, sem recontar', () => {
    const l = laudoNovo()
    const total = itensDe(l).length
    expect(progressoEmItens(l)).toEqual({ avaliados: 0, total })
    itemComEstado(l).estado = 'bom'
    expect(progressoEmItens(l)).toEqual({ avaliados: 1, total })
  })
})

describe('resumoParaPublicar', () => {
  it('conta sem estado, ruim, não funciona e só as mídias confirmadas', () => {
    const l = laudoNovo()
    const comEstado = itensDe(l).filter((i) => i.campos.includes('estado'))
    comEstado[0]!.estado = 'ruim'
    comEstado[1]!.estado = 'nao_funciona'
    comEstado[2]!.estado = 'bom'
    const r = resumoParaPublicar(l, [
      { tipo: 'foto', confirmada: true }, { tipo: 'foto', confirmada: true }, { tipo: 'foto', confirmada: false },
      { tipo: 'video', confirmada: true }, { tipo: 'video', confirmada: false },
    ])
    const p = progressoEmItens(l)
    expect(r.itens).toBe(p.total)
    expect(r.semEstado).toBe(p.total - p.avaliados)
    expect(r.ruim).toBe(1)
    expect(r.naoFunciona).toBe(1)
    expect(r.fotos).toBe(2)
    expect(r.videos).toBe(1)
  })
  // O número da folha de Publicar e o «Ver» ao lado dele contavam regras diferentes: o filtro só pegava quem mede
  // estado, e o medidor sem leitura entrava no número mas sumia da lista. Quem conferia achava item faltando.
  it('«N itens sem estado» é exatamente o que o filtro «não avaliado» mostra, com medidor sem leitura', () => {
    const l = laudoNovo()
    const medidor = itensDe(l).find((i) => !i.campos.includes('estado'))
    expect(medidor, 'o laudo padrão precisa ter um item sem estado (medidor) para o teste valer').toBeDefined()
    itemComEstado(l).estado = 'bom'
    const r = resumoParaPublicar(l, [])
    const filtrados = itensDe(l).filter((i) => itemPassa(i, new Set<FiltroRevisao>(['nao_avaliado']), new Set()))
    expect(filtrados).toContain(medidor)
    expect(filtrados.length).toBe(r.semEstado)
  })
})

describe('itemPassa e itemEhExcecao', () => {
  const item = (o: Partial<ItemVistoria>): ItemVistoria => ({ id: 'x', nome: 'Porta', campos: ['estado'], observacao: '', ...o })
  const f = (...x: FiltroRevisao[]) => new Set<FiltroRevisao>(x)
  const nenhum = new Set<string>()

  it('sem filtro, passa tudo; com vários, basta um (união)', () => {
    expect(itemPassa(item({ estado: 'bom' }), f(), nenhum)).toBe(true)
    expect(itemPassa(item({ estado: 'bom' }), f('ruim', 'nao_funciona'), nenhum)).toBe(false)
    expect(itemPassa(item({ estado: 'ruim' }), f('ruim', 'nao_funciona'), nenhum)).toBe(true)
    expect(itemPassa(item({ estado: 'nao_funciona' }), f('ruim', 'nao_funciona'), nenhum)).toBe(true)
  })
  it('observação em branco não conta; «não avaliado» segue a regra do progresso, medidor incluído', () => {
    expect(itemPassa(item({ estado: 'bom', observacao: '   ' }), f('observacao'), nenhum)).toBe(false)
    expect(itemPassa(item({ estado: 'bom', observacao: 'risco na pintura' }), f('observacao'), nenhum)).toBe(true)
    expect(itemPassa(item({}), f('nao_avaliado'), nenhum)).toBe(true)
    expect(itemPassa(item({ estado: '' }), f('nao_avaliado'), nenhum)).toBe(true)
    expect(itemPassa(item({ estado: 'bom' }), f('nao_avaliado'), nenhum)).toBe(false)
    // Medidor sem leitura sai como «não vistoriado» no laudo: some do filtro só com todos os campos preenchidos.
    expect(itemPassa(item({ campos: ['leitura'] }), f('nao_avaliado'), nenhum)).toBe(true)
    expect(itemPassa(item({ campos: ['leitura'], leitura: 1234 }), f('nao_avaliado'), nenhum)).toBe(false)
  })
  it('«mudou» olha o conjunto de ids que mudaram na comparação', () => {
    expect(itemPassa(item({ id: 'x', estado: 'bom' }), f('mudou'), new Set(['x']))).toBe(true)
    expect(itemPassa(item({ id: 'y', estado: 'bom' }), f('mudou'), new Set(['x']))).toBe(false)
  })
  it('exceção é ruim, não funciona ou observação não vazia', () => {
    expect(itemEhExcecao(item({ estado: 'ruim' }))).toBe(true)
    expect(itemEhExcecao(item({ estado: 'nao_funciona' }))).toBe(true)
    expect(itemEhExcecao(item({ estado: 'bom', observacao: 'x' }))).toBe(true)
    expect(itemEhExcecao(item({ estado: 'bom', observacao: ' ' }))).toBe(false)
    expect(itemEhExcecao(item({ estado: 'regular' }))).toBe(false)
  })
})

describe('desfechoDoEmail', () => {
  it('é nulo fora da publicada', () => {
    expect(desfechoDoEmail({ ...publicada([]), estado: 'aceita' })).toBeNull()
    expect(desfechoDoEmail({ ...publicada([]), estado: 'em_revisao' })).toBeNull()
  })
  it('com prazo, o e-mail saiu', () => {
    expect(desfechoDoEmail(publicada([ev('email_falhou', { motivo: 'erro' })], '2026-12-14T22:00:00.000Z'))).toEqual({ tipo: 'enviado', prazoAte: '2026-12-14T22:00:00.000Z' })
  })
  it('sem prazo, o último entre falha e suspensão decide', () => {
    expect(desfechoDoEmail(publicada([ev('email_falhou', { motivo: 'provedor' })]))).toEqual({ tipo: 'nao_chegou', motivo: 'provedor' })
    expect(desfechoDoEmail(publicada([ev('email_falhou', { motivo: 'provedor' }), ev('prazo_suspenso')]))).toEqual({ tipo: 'suspenso' })
    expect(desfechoDoEmail(publicada([ev('prazo_suspenso'), ev('email_falhou', { motivo: 'sem_destinatario' })]))).toEqual({ tipo: 'nao_chegou', motivo: 'sem_destinatario' })
  })
  it('publicada sem evento de falha (dado antigo): não chegou, motivo desconhecido (Foco 3)', () => {
    expect(desfechoDoEmail(publicada([]))).toEqual({ tipo: 'nao_chegou', motivo: null })
    expect(desfechoDoEmail(publicada([ev('email_enviado')]))).toEqual({ tipo: 'nao_chegou', motivo: null })
  })
  it('motivo fora da lista fechada vira desconhecido', () => {
    expect(desfechoDoEmail(publicada([ev('email_falhou', { motivo: 'inventado' })]))).toEqual({ tipo: 'nao_chegou', motivo: null })
    expect(desfechoDoEmail(publicada([ev('email_falhou')]))).toEqual({ tipo: 'nao_chegou', motivo: null })
  })
  it('falha de antes do adendo não vale no ciclo de hoje (Foco 4)', () => {
    const eventos = [ev('email_falhou', { motivo: 'provedor' }), ev('adendo_publicado')]
    expect(desfechoDoEmail(publicada(eventos))).toEqual({ tipo: 'nao_chegou', motivo: null })
    expect(desfechoDoEmail(publicada([...eventos, ev('email_falhou', { motivo: 'erro' })]))).toEqual({ tipo: 'nao_chegou', motivo: 'erro' })
  })
})

describe('textoPrazoSemData', () => {
  it('suspenso diz que os e-mails voltaram', () => {
    expect(textoPrazoSemData({ tipo: 'suspenso' })).toBe('Suspenso: os e-mails do aviso voltaram')
  })
  it('não chegou diz que o e-mail não chegou', () => {
    expect(textoPrazoSemData({ tipo: 'nao_chegou', motivo: null })).toBe('Não começou: o e-mail não chegou')
  })
})

describe('textos da tela', () => {
  it('o e-mail enviado mostra o prazo no fuso de Mato Grosso do Sul', () => {
    expect(textoEmailEnviado('2026-12-14T22:00:00.000Z')).toBe('Laudo publicado e e-mail enviado. Prazo de ciência até 14/12 às 18:00 (horário de Mato Grosso do Sul).')
  })
  it('textos jurídicos literais', () => {
    expect(TEXTO_PUBLICAR).toBe('Publicar envia o laudo ao inquilino por e-mail e trava o texto: depois disso, correções só por adendo. Quando o e-mail sair, ele tem 5 dias (120 horas) para aceitar ou contestar; sem resposta, o laudo vale como aceito por decurso.')
    expect(TEXTO_NAO_CHEGOU).toBe('Laudo publicado, mas o e-mail não chegou ao inquilino. O prazo de 5 dias ainda não começou e não corre decurso enquanto isso.')
    expect(TEXTO_CONTESTADA_LISTA).toBe('O inquilino contestou o laudo. Responda com um adendo ou substitua por uma nova vistoria.')
    expect(TEXTO_ADENDO).toBe('O adendo acrescenta ao laudo a resposta aos itens contestados, sem apagar o texto original nem a contestação, e reabre a ciência: o inquilino recebe novo e-mail e tem novo prazo de 5 dias.')
    expect(TEXTO_SUBSTITUIR).toBe('Substituir cria uma nova vistoria vinculada, que vai a campo agora. Até ela ser publicada, este laudo continua sendo o registro, com a contestação anexada. Depois ele passa a substituído e fica no histórico; nada é apagado. O inquilino recebe um novo aviso, com novo prazo de 5 dias, quando a nova for publicada.')
    expect(TEXTO_DATA_CONTESTACAO).toBe('A contestação vale pela data em que foi recebida, não pela data deste registro.')
    expect(TEXTO_ADENDO).not.toMatch(/corrige/i)
  })
  it('cada motivo tem frase e orientação; desconhecido age como erro genérico', () => {
    expect(MOTIVO_EMAIL_NA_TELA.provedor).toEqual({ motivo: 'o provedor de e-mail recusou', orientacao: 'Confira o endereço e reenvie.' })
    expect(MOTIVO_EMAIL_NA_TELA.erro).toEqual({ motivo: 'falha no nosso sistema', orientacao: 'Reenvie.' })
    expect(MOTIVO_EMAIL_NA_TELA.sem_destinatario).toEqual({ motivo: 'nenhum inquilino com acesso e e-mail', orientacao: 'Nenhum inquilino com acesso à Área do Cliente e e-mail cadastrado. Resolva o acesso e reenvie.' })
    expect(MOTIVO_EMAIL_NA_TELA.area_cliente_desligada).toEqual({ motivo: 'a Área do Cliente não está contratada', orientacao: 'Ative a Área do Cliente e reenvie.' })
    expect(ORIENTACAO_EMAIL_DESCONHECIDO).toBe('Reenvie.')
  })
})

describe('midiasDoItem', () => {
  const todas = [
    midia({ id: 'a', alvoId: 'i1' }),
    midia({ id: 'b', alvoId: 'i1', tipo: 'video', mime: 'video/mp4' }),
    midia({ id: 'c', alvoId: 'i1', confirmada: false }),
    midia({ id: 'd', alvoId: 'i2' }),
    midia({ id: 'e', alvoId: 'i1', alvoTipo: 'adendo' }),
  ]
  it('só as confirmadas do item, tipadas (Foco 1)', () => {
    const r = midiasDoItem(todas, 'i1', 'Porta')
    expect(r.map((m) => m.id)).toEqual(['a', 'b'])
    expect(r.map((m) => m.tipo)).toEqual(['foto', 'video'])
    expect(r[1]!.mime).toBe('video/mp4')
  })
  it('legenda curta, numerada quando há mais de uma; zero mídias dá lista vazia', () => {
    expect(midiasDoItem(todas, 'i1', 'Porta').map((m) => m.legenda)).toEqual(['Porta · 1 de 2', 'Porta · 2 de 2'])
    expect(midiasDoItem(todas, 'i2', 'Janela').map((m) => m.legenda)).toEqual(['Janela'])
    expect(midiasDoItem([], 'i1', 'Porta')).toEqual([])
  })
})

// A seção «Fotos e vídeos» do fim da página saiu (cada foto foi para o seu item). Sem este grupo, a foto que o
// inquilino mandou na contestação deixava de ter onde abrir assim que a vistoria saía de «contestada»: depois do
// adendo, do aceite ou do decurso, a prova dele sumia da tela da gestão.
describe('outrasMidias', () => {
  const todas = [
    midia({ id: 'a', alvoTipo: 'item', alvoId: 'i1' }),
    midia({ id: 'b', alvoTipo: 'contestacao', alvoId: 'c1' }),
    midia({ id: 'c', alvoTipo: 'contestacao', alvoId: 'c1', tipo: 'video', mime: 'video/mp4' }),
    midia({ id: 'd', alvoTipo: 'contestacao', alvoId: 'c1', confirmada: false }),
    midia({ id: 'e', alvoTipo: 'adendo', alvoId: 'ad1' }),
    midia({ id: 'f', alvoTipo: 'ocorrencia', alvoId: 'o1' }),
    midia({ id: 'g', alvoTipo: 'item', alvoId: 'removido' }),
  ]
  it('só as confirmadas que não estão num item do laudo, inclusive de item que saiu do laudo', () => {
    expect(outrasMidias(todas, new Set(['i1'])).map((m) => m.id)).toEqual(['b', 'c', 'e', 'f', 'g'])
  })
  it('legenda diz a origem, numerada dentro de cada origem', () => {
    const r = outrasMidias(todas, new Set(['i1']))
    expect(r.map((m) => m.legenda)).toEqual([
      'Enviada pelo inquilino na contestação · 1 de 2',
      'Enviada pelo inquilino na contestação · 2 de 2',
      'Anexada a um adendo',
      'Registrada numa ocorrência',
      'De um item que não está mais no laudo',
    ])
    expect(r[1]!.tipo).toBe('video')
  })
  it('o que outro bloco já mostra (contestação aberta) fica de fora, e a numeração recomeça sem ele', () => {
    const r = outrasMidias(todas, new Set(['i1']), new Set(['b']))
    expect(r.map((m) => m.id)).toEqual(['c', 'e', 'f', 'g'])
    expect(r[0]!.legenda).toBe('Enviada pelo inquilino na contestação')
  })
  it('sem nada fora dos itens, lista vazia (o grupo não aparece)', () => {
    expect(outrasMidias([midia({ id: 'a' })], new Set(['i1']))).toEqual([])
  })
})

describe('foto escura', () => {
  const pixels = (r: number, g: number, b: number, a = 255) => new Uint8ClampedArray([r, g, b, a, r, g, b, a])
  it('média ponderada sobre 255, ignorando o alfa', () => {
    expect(luminanciaMedia(pixels(0, 0, 0))).toBe(0)
    expect(luminanciaMedia(pixels(255, 255, 255, 0))).toBeCloseTo(1, 10)
    expect(luminanciaMedia(pixels(0, 255, 0))).toBeCloseTo(0.7152, 10)
  })
  it('array vazio não vira NaN', () => {
    expect(luminanciaMedia(new Uint8ClampedArray(0))).toBe(0)
  })
  it('escura abaixo do limiar', () => {
    expect(fotoEscura(LIMIAR_FOTO_ESCURA - 0.01)).toBe(true)
    expect(fotoEscura(LIMIAR_FOTO_ESCURA)).toBe(false)
    expect(fotoEscura(0.5)).toBe(false)
  })
})

describe('videoToca', () => {
  it('.mov sem suporte a HEVC não toca (Foco 5); «maybe» e «probably» tocam', () => {
    expect(videoToca('video/quicktime', () => '')).toBe(false)
    expect(videoToca('video/quicktime', () => 'maybe')).toBe(true)
    expect(videoToca('video/mp4', () => 'probably')).toBe(true)
  })
})

describe('prazo suspenso e prazo correndo', () => {
  it('o texto 7 é a frase do domínio, igual à do histórico, e nunca «não chegou»', () => {
    expect(TEXTO_PRAZO_SUSPENSO).toBe('Prazo suspenso: todos os e-mails do aviso voltaram. Corrija o e-mail na Área do Cliente e reenvie')
    expect(rotuloEvento(ev('prazo_suspenso') as Parameters<typeof rotuloEvento>[0])).toBe(TEXTO_PRAZO_SUSPENSO)
    expect(TEXTO_PRAZO_SUSPENSO).not.toMatch(/não chegou/i)
  })
  it('com o prazo correndo, a vez é do inquilino, no fuso de Mato Grosso do Sul', () => {
    expect(textoPrazoCorrendo('2026-12-14T22:00:00.000Z')).toBe('Agora é com o inquilino, até 14/12 às 18:00.')
  })
})

describe('acoesDoPainel', () => {
  // A caixa antiga (`temAcaoNaCaixa`) não conta `registrarContestacao`: com ela sozinha (prazo correndo, aprovada
  // por decurso), a caixa sumia e levava junto o único caminho para lançar a carta entregue no balcão.
  it('registrar contestação sozinha aparece', () => {
    expect(acoesDoPainel(['registrarContestacao'])).toEqual(['registrarContestacao'])
  })
  it('registrar contestação junto de outras aparece, na ordem da tela', () => {
    expect(acoesDoPainel(['registrarContestacao', 'reatribuir', 'publicar', 'devolver'])).toEqual(['devolver', 'publicar', 'registrarContestacao'])
  })
  it('sem a ação, não aparece; reenviar, reatribuir e adendo moram em outro lugar', () => {
    expect(acoesDoPainel(['publicar', 'devolver'])).not.toContain('registrarContestacao')
    expect(acoesDoPainel(['reenviarEmail', 'reatribuir', 'publicarAdendo', 'enviarRevisao'])).toEqual([])
    expect(acoesDoPainel([])).toEqual([])
  })
})

describe('idsQueMudaram', () => {
  it('só os itens da saída cujo campo medido difere da entrada', () => {
    const entrada = laudoNovo()
    let n = 0
    const saida = laudoSaidaDe(entrada, () => `s${++n}`)
    const [a, b] = itensDe(saida).filter((i) => i.campos.includes('estado'))
    const origemA = itensDe(entrada).find((i) => i.id === a!.refEntradaId)!
    const origemB = itensDe(entrada).find((i) => i.id === b!.refEntradaId)!
    origemA.estado = 'bom'
    origemB.estado = 'bom'
    a!.estado = 'ruim'
    b!.estado = 'bom'
    const vigente = { ambientes: entrada.ambientes.map((am) => ({ ...am, itens: am.itens.map((i) => ({ ...i, origem: {} })) })) }
    const mudaram = idsQueMudaram(vigente, saida)
    expect(mudaram.has(a!.id)).toBe(true)
    expect(mudaram.has(b!.id)).toBe(false)
  })
})

describe('proximoNaoAvaliado', () => {
  const laudo = (): LaudoVistoria => ({
    ambientes: [
      { id: 'A', nome: 'Sala', itens: [{ id: 'a1', nome: 'Porta', campos: ['estado'], observacao: '' }, { id: 'a2', nome: 'Janela', campos: ['estado'], observacao: '' }] },
      { id: 'B', nome: 'Cozinha', itens: [{ id: 'b1', nome: 'Pia', campos: ['estado'], observacao: '' }] },
    ],
  })
  it('sem referência, o primeiro do laudo ainda não avaliado', () => {
    const l = laudo()
    l.ambientes[0]!.itens[0]!.estado = 'bom'
    expect(proximoNaoAvaliado(l, null)).toEqual({ ambienteId: 'A', itemId: 'a2' })
  })
  it('depois do item dado, atravessando ambientes e voltando ao começo', () => {
    const l = laudo()
    expect(proximoNaoAvaliado(l, 'a1')).toEqual({ ambienteId: 'A', itemId: 'a2' })
    expect(proximoNaoAvaliado(l, 'a2')).toEqual({ ambienteId: 'B', itemId: 'b1' })
    expect(proximoNaoAvaliado(l, 'b1')).toEqual({ ambienteId: 'A', itemId: 'a1' })
  })
  it('o próprio item dado, se é o único que falta: pular sem avaliar não some com ele', () => {
    const l = laudo()
    l.ambientes[0]!.itens[0]!.estado = 'bom'
    l.ambientes[1]!.itens[0]!.estado = 'bom'
    expect(proximoNaoAvaliado(l, 'a2')).toEqual({ ambienteId: 'A', itemId: 'a2' })
  })
  it('tudo avaliado: nulo', () => {
    const l = laudo()
    for (const i of itensDe(l)) i.estado = 'bom'
    expect(proximoNaoAvaliado(l, null)).toBeNull()
    expect(proximoNaoAvaliado({ ambientes: [] }, null)).toBeNull()
  })
})

describe('campo: mídias do item', () => {
  const servidor = [midia({ id: 'a', alvoId: 'i1' }), midia({ id: 'n', alvoId: 'i1', confirmada: false }), midia({ id: 'x', alvoId: 'i2' })]
  const local = (midiaId: string, alvoId = 'i1') => ({ midiaId, alvoId, tipo: 'foto' as const, mime: 'image/jpeg' })

  it('confirmadas do servidor primeiro, depois as do aparelho marcadas, com a numeração das duas juntas', () => {
    const r = midiasDoItemNoCampo(servidor, [local('l1'), local('l2', 'i2')], 'i1', '3.4 Chuveiro')
    expect(r.map((m) => [m.id, !!m.noAparelho])).toEqual([['a', false], ['l1', true]])
    expect(r.map((m) => m.legenda)).toEqual(['3.4 Chuveiro · 1 de 2', '3.4 Chuveiro · 2 de 2'])
  })
  it('entre o «ok» do envio e o aparelho apagar os bytes, o mesmo id aparece uma vez só, como do servidor', () => {
    const r = midiasDoItemNoCampo(servidor, [local('a')], 'i1', 'Porta')
    expect(r).toEqual([{ id: 'a', tipo: 'foto', mime: 'image/jpeg', legenda: 'Porta' }])
  })
})

describe('campo: selo e trava do envio', () => {
  const vazio = { midias: 0, fotos: 0, videos: 0, laudo: false, recusados: 0 }

  it('três situações; a recusa vence a espera', () => {
    expect(seloDeEnvio(vazio, false)).toMatchObject({ tipo: 'enviado', rotulo: 'Tudo enviado' })
    expect(seloDeEnvio({ ...vazio, midias: 3, fotos: 3 }, false)).toMatchObject({ tipo: 'aguardando', rotulo: '3 fotos aguardando envio' })
    expect(seloDeEnvio({ ...vazio, laudo: true }, false).rotulo).toBe('Laudo aguardando envio')
    expect(seloDeEnvio({ ...vazio, midias: 3, fotos: 3, recusados: 1 }, false)).toMatchObject({ tipo: 'recusado', rotulo: '1 recusado' })
  })
  it('o texto falado não muda com a contagem, só com a situação e o sinal', () => {
    const um = seloDeEnvio({ ...vazio, midias: 1, fotos: 1 }, false).falado
    expect(seloDeEnvio({ ...vazio, midias: 9, fotos: 5, videos: 4 }, false).falado).toBe(um)
    expect(seloDeEnvio({ ...vazio, midias: 1, fotos: 1 }, true).falado).not.toBe(um)
  })
  it('lista local atrasada em relação à fila diz «arquivos», nunca o tipo errado', () => {
    expect(seloDeEnvio({ ...vazio, midias: 2, fotos: 1 }, false).rotulo).toBe('2 arquivos aguardando envio')
    expect(motivoDaTrava({ ...vazio, midias: 3, fotos: 2, videos: 1 }, false)).toBe('Espera 2 fotos e 1 vídeo subirem')
    expect(motivoDaTrava({ ...vazio, midias: 1, videos: 1 }, false)).toBe('Espera 1 vídeo subir')
  })
  it('trava só pela fila ou pela cópia do aparelho; nulo é exatamente podeFinalizar && !daCopia', () => {
    expect(motivoDaTrava(vazio, false)).toBeNull()
    expect(motivoDaTrava(vazio, true)).toBe('Precisa de sinal')
    expect(motivoDaTrava({ ...vazio, recusados: 1, midias: 2, fotos: 2 }, false)).toBe('Resolva o que foi recusado')
    expect(motivoDaTrava({ ...vazio, laudo: true }, false)).toBe('Espera o laudo subir')
  })
})

describe('campo: captura e amarelo', () => {
  const livre = { foraDoApp: false, exigeApp: true, semArmazenamento: false, conflito: false }
  it('captura trava com o motivo; fora do app só com o servidor de verdade', () => {
    expect(motivoCapturaBloqueada(livre)).toBeNull()
    expect(motivoCapturaBloqueada({ ...livre, foraDoApp: true })).toBe('Abra pelo app instalado')
    expect(motivoCapturaBloqueada({ ...livre, foraDoApp: true, exigeApp: false })).toBeNull()
    expect(motivoCapturaBloqueada({ ...livre, semArmazenamento: true, conflito: true })).toBe('Navegador sem armazenamento')
    expect(motivoCapturaBloqueada({ ...livre, conflito: true })).toBe('Escolha a cópia do laudo antes')
  })
  it('um amarelo só: devolvida com item por avaliar > foto (com item por avaliar) > enviar > nenhum', () => {
    const base = { devolvida: false, temNaoAvaliado: true, podeEnviar: true, podeCapturar: true }
    expect(amareloDoCampo({ ...base, devolvida: true })).toBe('proximo')
    expect(amareloDoCampo(base)).toBe('foto')
    expect(amareloDoCampo({ ...base, podeCapturar: false })).toBe('enviar')
    expect(amareloDoCampo({ ...base, temNaoAvaliado: false })).toBe('enviar')
    expect(amareloDoCampo({ ...base, devolvida: true, temNaoAvaliado: false })).toBe('enviar')
    expect(amareloDoCampo({ ...base, temNaoAvaliado: false, podeEnviar: false })).toBeNull()
  })
  it('vistoria recém-aberta (0 avaliados, fila vazia): o amarelo é a Foto, não Enviar', () => {
    const l = laudoNovo()
    expect(progressoEmItens(l).avaliados).toBe(0)
    const temNaoAvaliado = !!proximoNaoAvaliado(l, null)
    expect(amareloDoCampo({ devolvida: false, temNaoAvaliado, podeEnviar: true, podeCapturar: true })).toBe('foto')
  })
  it('com o amarelo na Foto, exatamente um item fica em destaque: o que o «Próximo item» aponta', () => {
    const l = laudoNovo()
    const ids = itensDe(l).map((i) => i.id)
    const destaque = fotoEmDestaque(l, null, 'foto')
    expect(ids.filter((i) => i === destaque)).toHaveLength(1)
    expect(destaque).toBe(proximoNaoAvaliado(l, null)!.itemId)
    const depois = fotoEmDestaque(l, destaque, 'foto')
    expect(depois).toBe(proximoNaoAvaliado(l, destaque)!.itemId)
    expect(depois).not.toBe(destaque)
  })
  it('sem o amarelo na Foto, nenhum item fica em destaque', () => {
    const l = laudoNovo()
    expect(fotoEmDestaque(l, null, 'enviar')).toBeNull()
    expect(fotoEmDestaque(l, null, 'proximo')).toBeNull()
    expect(fotoEmDestaque(l, null, null)).toBeNull()
  })
})

describe('contestada: o que a tela oferece', () => {
  it('as duas respostas andam juntas e só com publicarAdendo nas ações e sem vinculada', () => {
    expect(respostasDaContestada(['publicarAdendo'], null)).toEqual({ responde: true, semAcao: false })
    expect(respostasDaContestada(['publicarAdendo'], 'v2')).toEqual({ responde: false, semAcao: false })
  })
  it('sem nenhuma ação (locação arquivada, fim do acesso): só a frase, sem inventar o motivo', () => {
    expect(respostasDaContestada([], null)).toEqual({ responde: false, semAcao: true })
    expect(TEXTO_SEM_ACAO).toBe('Nenhuma ação disponível para esta locação.')
  })
  it('conta os itens contestados no singular e no plural', () => {
    expect(textoItensContestados(0)).toBe('')
    expect(textoItensContestados(1)).toBe('1 item contestado')
    expect(textoItensContestados(3)).toBe('3 itens contestados')
  })
  it('os dois passos de Substituir dizem agora e depois, e nenhum fala de adendo como correção', () => {
    expect(PASSOS_SUBSTITUIR.map((p) => p.quando)).toEqual(['Agora', 'Quando a nova for publicada'])
    expect(JSON.stringify(PASSOS_SUBSTITUIR)).not.toMatch(/corrig/i)
  })
  it('resumo do adendo: numeração do laudo, campo trocado e o valor de antes; item que sumiu fica de fora', () => {
    const l = laudoNovo()
    const item = itemComEstado(l)
    const r = itensDoResumoDoAdendo(l, [
      { itemId: item.id, campos: { estado: 'bom' }, justificativa: 'Testado de novo.' },
      { itemId: 'nao-existe', campos: { estado: 'bom' }, justificativa: 'x' },
    ])
    expect(r).toHaveLength(1)
    expect(r[0]!.item).toContain(item.nome)
    expect(r[0]!.mudancas).toMatch(/estado/)
  })
})
