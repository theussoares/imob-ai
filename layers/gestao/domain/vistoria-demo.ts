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
 * Fonte única para o mock do painel e o do portal: os dois lados mostram a mesma vistoria.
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
 * Vistorias do demo sobre as locações em andamento. A primeira (a ativa, se houver) recebe a entrada aceita e
 * a saída em rascunho; a segunda, a entrada contestada e corrigida por adendo. Sem locação em andamento, nada:
 * vistoria em locação encerrada só serve de consulta, e o demo existe para mostrar o fluxo.
 */
export function vistoriasDoDemo(locacoes: Locacao[], agora: Date, gerarId: () => string, membro: { id: string; nome: string }): VistoriaSemeada[] {
  const emAndamento = locacoes.filter((l) => !locacaoFinal(l.status) && !l.arquivado)
  emAndamento.sort((a, b) => Number(b.status === 'Ativa') - Number(a.status === 'Ativa'))
  const [principal, outra] = emAndamento
  if (!principal) return []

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
    const banheiro = c.r.vistoria.laudo.ambientes.find((a) => a.nome === 'Banheiro')!
    const chuveiro = banheiro.itens.find((i) => i.nome === 'Chuveiro')!
    const box = banheiro.itens.find((i) => i.nome === 'Box')!
    c.transitar('publicar', 4, gestao)
    c.registrar('publicada', 4, gestao)
    c.transitar('registrarEmail', 4, gestao)
    c.registrar('email_enviado', 4, gestao, { prazoAte: c.r.vistoria.prazoAte })
    c.registrar('aberta_pelo_inquilino', 4, c.inquilino)
    c.transitar('contestar', 3, c.inquilino)
    c.registrar('contestada', 3, c.inquilino, {
      itens: [
        { itemId: chuveiro.id, texto: 'O chuveiro não esquenta em nenhuma posição. Já estava assim quando recebi as chaves.', midiaIds: [] },
        { itemId: box.id, texto: 'O vidro do box tem uma trinca no canto de baixo.', midiaIds: [] },
      ],
    })
    c.transitar('publicarAdendo', 1, gestao)
    c.r.vistoria = {
      ...c.r.vistoria,
      adendos: [
        {
          id: gerarId(),
          numero: 1,
          publicadoEm: quando(1).toISOString(),
          correcoes: [{ itemId: chuveiro.id, campos: { estado: 'nao_funciona' }, justificativa: 'Conferido no imóvel: a resistência está queimada. O laudo dizia «bom» por engano.' }],
        },
      ],
    }
    c.registrar('adendo_publicado', 1, gestao, { numero: 1 })
    c.transitar('registrarEmail', 1, gestao)
    c.registrar('email_enviado', 1, gestao, { prazoAte: c.r.vistoria.prazoAte })
    resultado.push(c.r)
  }

  return resultado
}
