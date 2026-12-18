import type { PropertyImage, PropertyPurpose, PropertyType } from '~~/shared/models/property'
import type { FiltrosBusca } from '~~/shared/utils/classificados-rastreio'
import { PROPERTY_TYPE_LABELS, temQuartos } from '~~/shared/models/property-type'

/**
 * Classificados: anúncios grátis de proprietário, num tenant especial da
 * plataforma. Um anúncio é um `properties` + extensão; este arquivo é a fonte
 * única das listas fechadas, dos prazos e das regras puras.
 */

export type SituacaoAnuncio = 'em_analise' | 'recusado' | 'no_ar' | 'fora_do_ar' | 'encerrado'
export type Encerramento = 'alugado' | 'vendido' | 'expirou'

export const MOTIVOS_DENUNCIA = [
  'golpe',
  'nao_e_proprietario',
  'imovel_indisponivel',
  'dados_errados',
  'conteudo_improprio',
  'outro',
] as const
export type MotivoDenuncia = (typeof MOTIVOS_DENUNCIA)[number]

export const MOTIVO_DENUNCIA_LABELS: Record<MotivoDenuncia, string> = {
  golpe: 'Parece golpe',
  nao_e_proprietario: 'O anunciante não é o proprietário',
  imovel_indisponivel: 'Imóvel já alugado ou vendido',
  dados_errados: 'Dados errados no anúncio',
  conteudo_improprio: 'Conteúdo impróprio',
  outro: 'Outro motivo',
}

/** Eventos de rastreio. Sem dado pessoal: o que identifica é só o sal do dia. */
export const EVENTOS = [
  'visita',
  'busca',
  'busca_sem_resultado',
  'aparicao',
  'abertura',
  'clique_whatsapp',
  'denuncia',
  'cadastro_inicio',
  'cadastro_fotos',
  'cadastro_concluido',
] as const
export type TipoEvento = (typeof EVENTOS)[number]

export const LIMITE_ANUNCIOS = 3
export const FOTOS_ANUNCIO_MAX = 15
export const DIAS_NO_AR = 30
export const DIAS_FORA_DO_AR = 30
export const RETENCAO_EVENTOS_DIAS = 180
export const METAS = { anunciosAtivos: 30, anunciantesSozinhos: 10, cliquesWhatsapp: 100 }

/** Constante única: se a identidade visual trocar o texto, só esta linha muda. */
export const SELO_ANUNCIO = 'Direto com o dono'

export interface CamposAnuncio {
  purpose: PropertyPurpose
  type: PropertyType
  price: number
  neighborhood: string
  bedrooms: number
  bathrooms: number
  parking: number
  area: number
  description: string
  whatsapp: string
}

export type FotoPlanejada =
  | { origem: 'atual'; id: string }
  | { origem: 'pendente'; path: string; pathSm: string }

/** Edição de anúncio no ar que ainda espera moderação; o público segue vendo a versão aprovada. */
export interface PendenciaAnuncio {
  campos: Partial<CamposAnuncio>
  fotos: FotoPlanejada[] | null
  enviadaEm: string
}

export interface Anuncio {
  propertyId: string
  code: string
  anuncianteId: string
  situacao: SituacaoAnuncio
  campos: CamposAnuncio
  fotos: PropertyImage[]
  pendencia: PendenciaAnuncio | null
  motivoRecusa: string | null
  numeroConferido: string | null
  numeroConferidoEm: string | null
  publicadoEm: string | null
  expiraEm: string | null
  saiuDoArEm: string | null
  recusadoEm: string | null
  /** Última remoção por denúncia; só é zerada quando o moderador aprova de novo. Aparece na fila. */
  removidoPorAbusoEm: string | null
  encerramento: Encerramento | null
  peloSite: boolean | null
}

/** Quem o moderador vê na fila. Só a /gestao recebe isto: nunca vai a payload público nem ao próprio anunciante. */
export type AnuncianteNaFila = Pick<Anunciante, 'id' | 'nome' | 'email' | 'whatsapp'> & {
  /** Conta criada em nome do dono que ele ainda não assumiu: a fila oferece "Reenviar convite". */
  aguardaAssumir: boolean
}

/** Foto do plano de uma edição pendente, com URL assinada de poucos minutos (o bucket é privado). */
export interface FotoPendenteComUrl {
  path: string
  pathSm: string
  /** Só na leitura de um anúncio; a lista assina apenas a miniatura. */
  url?: string
  urlSm: string
}

/**
 * Item da fila de moderação: o anúncio, quem o enviou e as fotos pendentes com URL assinada (grandes, para conferir).
 * `assinatura` resume o conteúdo que o moderador está vendo; volta no corpo de conferir e aprovar, e o servidor recusa
 * (409) se o anúncio mudou desde a leitura. Ver `assinaturaDeModeracao`.
 */
export type AnuncioNaFila = Anuncio & { anunciante: AnuncianteNaFila | null; fotosPendentes: FotoPendenteComUrl[]; assinatura: string }

/** O que o anunciante recebe: o modelo mais as fotos pendentes que ele precisa enxergar. */
export type AnuncioDoAnunciante = Anuncio & { fotosPendentes: FotoPendenteComUrl[] }

export interface Anunciante {
  id: string
  nome: string
  email: string
  whatsapp: string
  termosAceitosEm: string | null
  criadoPor: string | null
  consentimentoVerbalEm: string | null
}

/**
 * Aceita o telefone como a pessoa digita e devolve só dígitos com DDI 55.
 * Recusa o que não tem DDD + número (10 ou 11 dígitos): o contato é o único
 * canal entre comprador e dono, número truncado tornaria o anúncio mudo.
 */
export function normalizarWhatsapp(raw: string): string | null {
  const digitos = raw.replace(/\D/g, '')
  if (/^55\d{10,11}$/.test(digitos) && digitos[2] !== '0') return digitos
  if (/^[1-9]\d{9,10}$/.test(digitos)) return `55${digitos}`
  return null
}

export function tituloDoAnuncio(
  c: Pick<CamposAnuncio, 'type' | 'purpose' | 'bedrooms' | 'neighborhood'>,
): string {
  const quartos = temQuartos(c.type) && c.bedrooms > 0
    ? ` com ${c.bedrooms} ${c.bedrooms === 1 ? 'quarto' : 'quartos'}`
    : ''
  const finalidade = c.purpose === 'aluguel' ? 'para alugar' : 'à venda'
  return `${PROPERTY_TYPE_LABELS[c.type]}${quartos} ${finalidade} no ${c.neighborhood}`
}

/**
 * O limite de anúncios conta `em_analise` junto com `no_ar`. Se contasse só o
 * que está no ar, bastaria enfileirar anúncios para burlar o limite de 3 e
 * entupir a fila de moderação.
 */
export function contaParaLimite(s: SituacaoAnuncio): boolean {
  return s === 'em_analise' || s === 'no_ar'
}

/**
 * O moderador confirmou o número por contato direto. A conferência vale para
 * um número só: se uma edição pendente troca o WhatsApp, a conferência antiga
 * deixa de valer e é preciso conferir de novo.
 */
export function podeAprovar(a: Pick<Anuncio, 'numeroConferido' | 'campos' | 'pendencia'>): boolean {
  if (!a.numeroConferido) return false
  const efetivo = a.pendencia?.campos.whatsapp ?? a.campos.whatsapp
  return a.numeroConferido === efetivo
}

/** Preço é a única edição que vai direto ao ar: não muda quem é o anunciante nem o que o imóvel é. */
export function camposImediatos(p: Partial<CamposAnuncio>): Partial<CamposAnuncio> {
  return p.price === undefined ? {} : { price: p.price }
}

export function camposModerados(p: Partial<CamposAnuncio>): Partial<CamposAnuncio> {
  const { price: _price, ...resto } = p
  return resto
}

/** Faixa em vez do valor exato: o evento fica sem informação que identifique o imóvel. */
export function faixaPreco(purpose: PropertyPurpose, price: number): string {
  if (purpose === 'aluguel') {
    if (price < 1000) return 'até 1.000'
    if (price < 2000) return '1.000–2.000'
    if (price < 3500) return '2.000–3.500'
    return 'acima de 3.500'
  }
  if (price < 200_000) return 'até 200 mil'
  if (price < 400_000) return '200–400 mil'
  if (price < 700_000) return '400–700 mil'
  return 'acima de 700 mil'
}

/**
 * Dia civil em Brasília ('AAAA-MM-DD'). Um evento às 23:30 de lá é 02:30 UTC
 * do dia seguinte; usar UTC jogaria o evento no dia errado e trocaria o sal.
 * `en-CA` porque é o locale que já formata como ISO.
 */
export function diaBrasilia(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

/** O que o moderador decide numa denúncia. `tirar_do_ar` recusa o anúncio; `manter` só encerra a denúncia. */
export const DESFECHOS_DENUNCIA = ['tirar_do_ar', 'manter'] as const
export type DesfechoDenuncia = (typeof DESFECHOS_DENUNCIA)[number]

export interface DenunciaAnuncio {
  id: string
  propertyId: string
  /** Código público do anúncio; null se a leitura do imóvel não o devolveu. */
  code: string | null
  motivo: MotivoDenuncia
  texto: string | null
  criadaEm: string
  resolvidaEm: string | null
}

export const DIAS_DO_PAINEL = [7, 30] as const
export type DiasDoPainel = (typeof DIAS_DO_PAINEL)[number]

/** Painel do moderador (`GET /gestao/classificados/painel`). Só agregados: nenhuma linha por visitante. */
export interface PainelClassificados {
  metas: {
    lancadoEm: string | null
    anunciosAtivos: number
    anunciantesSozinhos: number
    cliquesWhatsapp: number
    alvo: typeof METAS
  }
  porDia: { dia: string; visitantes: number; buscas: number; cliques: number }[]
  origens: { origem: string; visitantes: number; cliques: number }[]
  semResultado: { filtros: FiltrosBusca; vezes: number }[]
  funilCadastro: { inicio: number; fotos: number; concluido: number }
  situacoes: Record<SituacaoAnuncio, number>
}

/** Desempenho de UM anúncio para o dono dele (`GET /classificados/anuncios/[id]/desempenho`). */
export interface DesempenhoAnuncio {
  aparicoes: number
  aberturas: number
  cliques: number
  taxaAbertura: number
  taxaClique: number
  origens: { origem: string; pct: number }[]
  porDia: { dia: string; aparicoes: number; aberturas: number; cliques: number }[]
}
