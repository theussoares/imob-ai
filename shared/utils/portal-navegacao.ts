import { ROTULO_PAPEL, ROTULO_PENDENCIA } from '../models/portal-gestao'
import type { PapelPortal, ResumoLocacaoPortal } from '../models/portal-gestao'
import { dataIsoParaBR } from './data-iso-br'

/**
 * Regras de navegação da Área do Cliente no celular (abas fixas + folha «Mais»), puras para serem testadas
 * sem o Nuxt. Os componentes só desenham o que estas funções decidem.
 *
 * Os caminhos SVG moram aqui, e não no layout, para a barra de abas e a barra lateral do desktop não
 * divergirem de ícone: duas cópias envelhecem separadas.
 */
export const ICONE_VISAO_GERAL = 'M3 13h8V3H3v10Zm10 8h8V11h-8v10ZM3 21h8v-6H3v6Zm10-12h8V3h-8v6Z'
export const ICONE_IMOVEL = 'M3 11 12 3l9 8M5 10v10h14V10M10 20v-5h4v5'
export const ICONE_FINANCEIRO = 'M3 7a2 2 0 0 1 2-2h12v3M3 7v11a2 2 0 0 0 2 2h14a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H5a2 2 0 0 1-2-1Zm13 6.5h2'
export const ICONE_DOCUMENTOS = 'M6 3h9l3 3v15H6V3Zm3 7h6M9 14h6M9 18h4'
export const ICONE_SOLICITACOES = 'M4 5h16v11H9l-5 4V5Zm4 4h8M8 12h5'
export const ICONE_VISTORIAS = 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'
export const ICONE_MAIS = 'M5 12h.01M12 12h.01M19 12h.01'
export const ICONE_AJUDA = 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-11.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14m0 3h.01'
export const ICONE_ATIVIDADES = 'M12 8v4l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z'

export type ChaveAba = 'inicio' | 'financeiro' | 'documentos' | 'mais'

/** `rota` é nula só em «mais», que abre a folha em vez de navegar. */
export interface AbaPortal {
  chave: ChaveAba
  rotulo: string
  rota: string | null
  icone: string
}

/**
 * Os rótulos «Financeiro» e «Documentos» levam hífen suave (U+00AD) em CADA sílaba: numa aba de ~90px o iOS
 * quebraria a palavra no meio sem hífen, ou estouraria a largura. Com fonte a 200% (94px por aba) um só ponto
 * de quebra ainda deixava «nanceiro» e «mentos» sem caber e o rótulo ia a 3 linhas. Quebrar por CSS (`hyphens`)
 * foi descartado porque depende do `lang` e do navegador; o hífen suave só aparece se a quebra for necessária.
 * Escrito como escape `\u00ad`, não como o caractere invisível: um editor pode removê-lo sem ninguém notar.
 */
const ROTULO_FINANCEIRO = 'Fi\u00adnan\u00adcei\u00adro'
const ROTULO_SITUACAO = 'Si\u00adtu\u00ada\u00adção'
const ROTULO_DOCUMENTOS = 'Do\u00adcu\u00admen\u00adtos'

/**
 * Para o fiador a aba financeira vira «Situação», na mesma rota: ele não paga nem recebe, só acompanha a
 * situação do contrato que garante. Rota própria foi descartada para não duplicar a página.
 */
export function abasDoPortal(papel: PapelPortal | null): AbaPortal[] {
  return [
    { chave: 'inicio', rotulo: 'Início', rota: '/area-cliente', icone: ICONE_VISAO_GERAL },
    {
      chave: 'financeiro',
      rotulo: papel === 'fiador' ? ROTULO_SITUACAO : ROTULO_FINANCEIRO,
      rota: '/area-cliente/financeiro',
      icone: ICONE_FINANCEIRO,
    },
    { chave: 'documentos', rotulo: ROTULO_DOCUMENTOS, rota: '/area-cliente/documentos', icone: ICONE_DOCUMENTOS },
    { chave: 'mais', rotulo: 'Mais', rota: null, icone: ICONE_MAIS },
  ]
}

export interface ItemMais {
  rota: string
  rotulo: string
  hash?: string
  icone: string
}

/**
 * Vistorias só entra com laudo publicado (`temVistorias`) e nunca para o fiador: o laudo não chega a ele
 * (PR #176). Mostrar o item com a flag desligada ensinaria o cliente a desconfiar do menu.
 * «Atividades» não é página: leva à âncora da Visão geral, daí o `hash`.
 */
export function itensDoMais(papel: PapelPortal | null, temVistorias: boolean): ItemMais[] {
  const itens: ItemMais[] = [{ rota: '/area-cliente/imovel', rotulo: 'Meu imóvel', icone: ICONE_IMOVEL }]
  if (temVistorias && papel !== 'fiador') {
    itens.push({ rota: '/area-cliente/vistorias', rotulo: 'Vistorias', icone: ICONE_VISTORIAS })
  }
  itens.push(
    { rota: '/area-cliente/solicitacoes', rotulo: 'Solicitações', icone: ICONE_SOLICITACOES },
    { rota: '/area-cliente/ajuda', rotulo: 'Ajuda', icone: ICONE_AJUDA },
    { rota: '/area-cliente', rotulo: 'Atividades', hash: '#vg-ativ', icone: ICONE_ATIVIDADES },
  )
  return itens
}

const sob = (path: string, base: string) => path === base || path.startsWith(`${base}/`)

/** Rotas fora das abas (login, etc.) devolvem nulo: nenhuma aba deve parecer selecionada nelas. */
export function abaAtiva(path: string): ChaveAba | null {
  if (path === '/area-cliente') return 'inicio'
  if (sob(path, '/area-cliente/financeiro')) return 'financeiro'
  if (sob(path, '/area-cliente/documentos')) return 'documentos'
  if (['imovel', 'vistorias', 'solicitacoes', 'ajuda'].some((s) => sob(path, `/area-cliente/${s}`))) return 'mais'
  return null
}

export interface OpcaoContrato {
  chave: string
  id: string
  papel: PapelPortal
  imovel: string
  papelRotulo: string
  encerrada: boolean
  /** `08/03`, sem o ano: a folha é estreita e o ano não muda a leitura. Nulo sem data e em locação em curso. */
  ateCurto: string | null
  /** Rótulo pronto («Aluguel em atraso»), ou nulo sem pendência. */
  pendencia: string | null
}

/**
 * Uma opção por vínculo, com a chave `id:papel` (a mesma de `chaveLocacao`): a mesma pessoa pode ser
 * inquilina e fiadora do mesmo contrato. Três grupos: com pendência (em curso ou encerrada, porque é
 * onde o cliente precisa agir), em curso, encerradas. `sort` é estável, então a ordem do servidor se mantém
 * dentro de cada grupo.
 */
export function opcoesDeContrato(lista: readonly ResumoLocacaoPortal[]): OpcaoContrato[] {
  return lista
    .map((l) => ({
      chave: `${l.id}:${l.papel}`,
      id: l.id,
      papel: l.papel,
      imovel: l.imovel,
      papelRotulo: ROTULO_PAPEL[l.papel],
      encerrada: l.encerrada,
      ateCurto: l.encerrada && l.disponivelAte ? dataIsoParaBR(l.disponivelAte).slice(0, 5) : null,
      pendencia: l.pendencia ? ROTULO_PENDENCIA[l.pendencia] : null,
    }))
    .sort((a, b) => grupo(a) - grupo(b))
}

const grupo = (o: { pendencia: string | null, encerrada: boolean }) => (o.pendencia ? 0 : o.encerrada ? 2 : 1)

/**
 * Se algum contrato que NÃO é o atual tem pendência: é o que acende o ponto no botão fechado. A pendência do
 * contrato aberto já está na tela; avisar dela no botão seria ruído, e o ponto existe para o que está fora de vista.
 */
export function outroTemPendencia(lista: readonly ResumoLocacaoPortal[], chaveAtual: string): boolean {
  return lista.some((l) => l.pendencia !== null && `${l.id}:${l.papel}` !== chaveAtual)
}

/**
 * Só o nome do imóvel, sem o endereço que o cadastro costuma anexar depois de « · »: no botão do cabeçalho a
 * 375px o texto inteiro deixava o nome em uma letra. A folha de troca mostra o texto completo.
 */
export function imovelCurto(imovel: string): string {
  return imovel.split(' · ')[0]!.trim()
}
