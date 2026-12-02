/**
 * Vistorias fictícias do demo. Sem elas o módulo abria vazio na reunião e as telas que mais importam (o laudo
 * aceito, a saída comparando com a entrada, a correção por adendo) só apareciam depois de alguém preencher 272
 * campos ao vivo.
 *
 * Cada vistoria anda pelas transições de verdade (`transicionar`), e não é escrita direto no estado final: um
 * seed à mão pode parar num estado que a máquina não alcança, e a tela mostraria um botão que o servidor
 * recusaria. As datas são relativas a `agora`, para o prazo de ciência da contestada não vencer sozinho entre o
 * dia em que o seed foi escrito e o da demonstração.
 *
 * Dois cenários, sobre o mesmo domínio: o do painel (`vistoriasDoDemo`), que precisa de um rascunho para mostrar
 * a tela de campo, e o da Área do Cliente (`vistoriasDoPortalDemo`), que precisa de uma vistoria publicada de
 * prazo aberto na locação a que o cliente da demonstração tem vínculo. Um cenário só não serve aos dois: o
 * rascunho não aparece no portal, e uma saída publicada no painel tiraria dele a tela de campo.
 */
import { laudoSaidaDe, laudoVigente } from './vistoria-laudo'
import { laudoPadrao } from './vistoria-modelo'
import { locacaoFinal } from './locacao-status'
import { transicionar, type AcaoVistoria, type AtorVistoria, type CicloVistoria } from './vistoria-estados'
import type { AtorEvento, EventoVistoria, ItemVistoria, LaudoVistoria, Locacao, VistoriaModulo } from './types'

export interface VistoriaSemeada {
  vistoria: VistoriaModulo
  versao: number
  eventos: EventoVistoria[]
}

const DIA_MS = 24 * 60 * 60 * 1000

const MATERIAL_POR_NOME: [RegExp, string][] = [
  [/porta|armário/i, 'madeira'],
  [/piso|vaso|lavatório|tanque/i, 'ceramica'],
  [/teto/i, 'laje'],
  [/janela|basculante/i, 'aluminio'],
  [/pia|bancada/i, 'granito'],
  [/box/i, 'vidro'],
  [/calçada/i, 'cimento'],
  [/torneira|chuveiro|registro|portão|caixa de correio/i, 'metal'],
]

const LEITURAS: Record<string, number> = { Água: 1834.2, Energia: 45210, Gás: 312.7 }

/** O item como um vistoriador cuidadoso o deixaria: tudo preenchido, quase tudo «bom». */
function preencher(i: ItemVistoria): ItemVistoria {
  const r: ItemVistoria = { ...i }
  for (const c of i.campos) {
    if (c === 'material') r.material = MATERIAL_POR_NOME.find(([re]) => re.test(i.nome))?.[1] ?? 'alvenaria'
    else if (c === 'pintura') r.pintura = 'conservada'
    else if (c === 'cor') r.cor = 'branco'
    else if (c === 'estado') r.estado = 'bom'
    else if (c === 'leitura') r.leitura = LEITURAS[i.nome] ?? 0
    else if (c === 'quantidade') r.quantidade = 3
  }
  return r
}

function laudoDeEntrada(gerarId: () => string): LaudoVistoria {
  const laudo = laudoPadrao(gerarId)
  laudo.ambientes = laudo.ambientes.map((a) => ({ ...a, itens: a.itens.map(preencher) }))
  // Um laudo real nunca sai todo «bom»: duas ressalvas dão ao que se compara na saída algo além de igualdade.
  const sala = laudo.ambientes[0]!
  sala.itens = sala.itens.map((i) => (i.nome === 'Piso' ? { ...i, estado: 'regular', observacao: 'Dois pisos trincados perto da janela.' } : i))
  return laudo
}

const atorDoEvento = (a: AtorVistoria, membro: { id: string; nome: string }, inquilino: string): AtorEvento =>
  a.tipo === 'inquilino' ? { tipo: 'portal_user', id: a.portalUserId, nome: inquilino } : { tipo: 'membro', id: membro.id, nome: membro.nome }

/**
 * Cria vistorias que só andam por `transicionar`. Os eventos são escritos à mão ao lado da transição, como o
 * servidor faz (estado numa tabela, evento na outra), e por isso cada cenário os lista na ordem real.
 */
function semeador(agora: Date, gerarId: () => string, membro: { id: string; nome: string }) {
  const quando = (dias: number) => new Date(agora.getTime() - dias * DIA_MS)
  const gestao: AtorVistoria = { tipo: 'membro', id: membro.id, podeGerir: true, podePublicarDireto: true }

  function nova(l: Locacao, tipo: 'entrada' | 'saida', laudo: LaudoVistoria, criadaHaDias: number, entradaId: string | null = null) {
    const v: VistoriaModulo = {
      id: gerarId(),
      locacaoId: l.id,
      tipo,
      origemId: null,
      entradaId,
      laudo,
      adendos: [],
      criadaEm: quando(criadaHaDias).toISOString(),
      estado: 'rascunho',
      vistoriadorId: membro.id,
      publicadaEm: null,
      emailEnviadoEm: null,
      prazoAte: null,
    }
    const r: VistoriaSemeada = { vistoria: v, versao: 1, eventos: [] }
    const inquilino: AtorVistoria = { tipo: 'inquilino', portalUserId: `demo-inquilino-${l.id}` }
    const registrar = (tipo: string, haDias: number, ator: AtorVistoria, dados: Record<string, unknown> = {}) =>
      r.eventos.push({ id: gerarId(), vistoriaId: v.id, locacaoId: l.id, tipo, ator: atorDoEvento(ator, membro, l.locatario.nome), dados, criadoEm: quando(haDias).toISOString() })
    /** Lança se a máquina recusar: um seed que não passa pelas regras não pode ir para a tela. */
    const transitar = (acao: AcaoVistoria, haDias: number, ator: AtorVistoria) => {
      const t = transicionar(r.vistoria, acao, ator, quando(haDias))
      if (!t.ok) throw new Error(`seed de vistoria inválido (${acao}): ${t.erro}`)
      r.vistoria = { ...r.vistoria, ...(t.ciclo satisfies CicloVistoria) }
      r.versao++
    }
    registrar('criada', criadaHaDias, gestao, { tipo })
    return { r, inquilino, registrar, transitar }
  }

  return { nova, quando, gestao }
}

type Semeando = ReturnType<ReturnType<typeof semeador>['nova']>

/**
 * O inquilino contesta o chuveiro e o box; a imobiliária confere e corrige só o chuveiro por adendo, que volta
 * ao inquilino com prazo novo. Um adendo que acolhe tudo esconderia que a correção é por item e pode recusar
 * parte do que foi contestado.
 */
function contestarECorrigir(
  c: Semeando,
  dias: { contestadaHa: number; adendoHa: number },
  quando: (dias: number) => Date,
  gestao: AtorVistoria,
  gerarId: () => string,
): void {
  const banheiro = c.r.vistoria.laudo.ambientes.find((a) => a.nome === 'Banheiro')!
  const chuveiro = banheiro.itens.find((i) => i.nome === 'Chuveiro')!
  const box = banheiro.itens.find((i) => i.nome === 'Box')!
  c.transitar('contestar', dias.contestadaHa, c.inquilino)
  c.registrar('contestada', dias.contestadaHa, c.inquilino, {
    itens: [
      { itemId: chuveiro.id, texto: 'O chuveiro não esquenta em nenhuma posição. Já estava assim quando recebi as chaves.', midiaIds: [] },
      { itemId: box.id, texto: 'O vidro do box tem uma trinca no canto de baixo.', midiaIds: [] },
    ],
  })
  c.transitar('publicarAdendo', dias.adendoHa, gestao)
  c.r.vistoria = {
    ...c.r.vistoria,
    adendos: [
      {
        id: gerarId(),
        numero: 1,
        publicadoEm: quando(dias.adendoHa).toISOString(),
        correcoes: [{ itemId: chuveiro.id, campos: { estado: 'nao_funciona' }, justificativa: 'Conferido no imóvel: a resistência está queimada. O laudo dizia «bom» por engano.' }],
      },
    ],
  }
  c.registrar('adendo_publicado', dias.adendoHa, gestao, { numero: 1 })
  c.transitar('registrarEmail', dias.adendoHa, gestao)
  c.registrar('email_enviado', dias.adendoHa, gestao, { prazoAte: c.r.vistoria.prazoAte })
}

/**
 * Vistorias do demo sobre as locações em andamento. A primeira (a ativa, se houver) recebe a entrada aceita e
 * a saída em rascunho; a segunda, a entrada contestada e corrigida por adendo. Sem locação em andamento, nada:
 * vistoria em locação encerrada só serve de consulta, e o demo existe para mostrar o fluxo.
 */
export function vistoriasDoDemo(locacoes: Locacao[], agora: Date, gerarId: () => string, membro: { id: string; nome: string }): VistoriaSemeada[] {
  const emAndamento = locacoes.filter((l) => !locacaoFinal(l.status) && !l.arquivado)
  emAndamento.sort((a, b) => Number(b.status === 'Ativa') - Number(a.status === 'Ativa'))
  const [principal, outra] = emAndamento
  if (!principal) return []
  const { nova, quando, gestao } = semeador(agora, gerarId, membro)

  const resultado: VistoriaSemeada[] = []

  // Locação principal: a entrada aceita e a saída começada sobre ela.
  {
    const e = nova(principal, 'entrada', laudoDeEntrada(gerarId), 46)
    e.transitar('publicar', 45, gestao)
    e.registrar('publicada', 45, gestao)
    e.transitar('registrarEmail', 45, gestao)
    e.registrar('email_enviado', 45, gestao, { prazoAte: e.r.vistoria.prazoAte })
    e.registrar('aberta_pelo_inquilino', 44, e.inquilino)
    e.transitar('aceitar', 43, e.inquilino)
    e.registrar('aceita', 43, e.inquilino)
    resultado.push(e.r)

    const laudoSaida = laudoSaidaDe(laudoVigente(e.r.vistoria.laudo, []), gerarId)
    // Os dois primeiros ambientes vistoriados, com uma piora na sala; o resto por fazer, que é o que se vê no
    // campo no meio de uma devolução de chaves.
    laudoSaida.ambientes = laudoSaida.ambientes.map((a, ia) =>
      ia > 1
        ? a
        : {
            ...a,
            itens: a.itens.map((i) => {
              const p = preencher(i)
              return ia === 0 && i.nome === 'Parede' ? { ...p, estado: 'regular', pintura: 'desgastada', observacao: 'Marcas de móvel e furos de prego atrás do sofá.' } : p
            }),
          },
    )
    const s = nova(principal, 'saida', laudoSaida, 1, e.r.vistoria.id)
    resultado.push(s.r)
  }

  // Outra locação: a entrada contestada que a gestão respondeu com adendo. Volta ao inquilino com prazo novo.
  if (outra) {
    const c = nova(outra, 'entrada', laudoDeEntrada(gerarId), 5)
    c.transitar('publicar', 4, gestao)
    c.registrar('publicada', 4, gestao)
    c.transitar('registrarEmail', 4, gestao)
    c.registrar('email_enviado', 4, gestao, { prazoAte: c.r.vistoria.prazoAte })
    c.registrar('aberta_pelo_inquilino', 4, c.inquilino)
    contestarECorrigir(c, { contestadaHa: 3, adendoHa: 1 }, quando, gestao, gerarId)
    resultado.push(c.r)
  }

  return resultado
}

/**
 * A locação do cliente da Área do Cliente em modo demonstração: a entrada que passou por contestação, adendo e
 * aceite (a seção «O laudo foi corrigido»), e a saída publicada há dois dias, completa e com o prazo de ciência
 * aberto (a comparação com a entrada e os botões de aceitar e contestar). O `gerarId` precisa ser determinístico
 * no mock do portal, que não guarda estado: a lista e o detalhe são pedidos separados e têm de achar o mesmo id.
 */
export function vistoriasDoPortalDemo(locacao: Locacao, agora: Date, gerarId: () => string, membro: { id: string; nome: string }): VistoriaSemeada[] {
  const { nova, quando, gestao } = semeador(agora, gerarId, membro)

  const e = nova(locacao, 'entrada', laudoDeEntrada(gerarId), 62)
  e.transitar('publicar', 61, gestao)
  e.registrar('publicada', 61, gestao)
  e.transitar('registrarEmail', 61, gestao)
  e.registrar('email_enviado', 61, gestao, { prazoAte: e.r.vistoria.prazoAte })
  e.registrar('aberta_pelo_inquilino', 60, e.inquilino)
  contestarECorrigir(e, { contestadaHa: 59, adendoHa: 57 }, quando, gestao, gerarId)
  e.registrar('aberta_pelo_inquilino', 56, e.inquilino)
  e.transitar('aceitar', 56, e.inquilino)
  e.registrar('aceita', 56, e.inquilino)

  const vigente = laudoVigente(e.r.vistoria.laudo, e.r.vistoria.adendos)
  const laudoSaida = laudoSaidaDe(vigente, gerarId)
  // A saída parte do que a entrada registrou, já corrigido pelo adendo. Preenchê-la do zero com `preencher`
  // «consertava» sozinho o piso regular da entrada, e a comparação mostrava ao inquilino um reparo inventado.
  const naEntrada = new Map(vigente.ambientes.flatMap((a) => a.itens).map((i) => [i.id, i]))
  const comoNaEntrada = (i: ItemVistoria): ItemVistoria => {
    const ref = i.refEntradaId ? naEntrada.get(i.refEntradaId) : undefined
    if (!ref) return preencher(i)
    const { material, pintura, cor, estado, leitura, quantidade, observacao } = ref
    return { ...i, material, pintura, cor, estado, leitura, quantidade, observacao }
  }
  // Saída de quem morou e cuidou: quase tudo igual, e três pioras que um inquilino de verdade discutiria.
  const pioras: Record<string, Partial<ItemVistoria>> = {
    'Sala/Parede': { estado: 'regular', pintura: 'desgastada', observacao: 'Marcas de móvel e furos de prego atrás do sofá.' },
    'Cozinha/Torneira': { estado: 'ruim', observacao: 'Gotejando com o registro fechado.' },
    'Dormitório 1/Porta': { estado: 'regular', observacao: 'Fechadura emperrando.' },
  }
  laudoSaida.ambientes = laudoSaida.ambientes.map((a) => ({
    ...a,
    itens: a.itens.map((i) => ({ ...comoNaEntrada(i), ...pioras[`${a.nome}/${i.nome}`] })),
  }))
  const s = nova(locacao, 'saida', laudoSaida, 3, e.r.vistoria.id)
  s.transitar('publicar', 2, gestao)
  s.registrar('publicada', 2, gestao)
  s.transitar('registrarEmail', 2, gestao)
  s.registrar('email_enviado', 2, gestao, { prazoAte: s.r.vistoria.prazoAte })

  return [e.r, s.r]
}
