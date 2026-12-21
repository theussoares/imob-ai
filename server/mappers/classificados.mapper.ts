import type { PropertyImage } from '~~/shared/models/property'
import type {
  Anunciante,
  Anuncio,
  DenunciaAnuncio,
  MotivoDenuncia,
  CamposAnuncio,
  Encerramento,
  PendenciaAnuncio,
  SituacaoAnuncio,
} from '~~/shared/models/classificados'
import { toPropertyImageModel, type PropertyImageFields } from '~~/server/mappers/property.mapper'

/**
 * Rows de `classificados_*` (0081) escritas à mão: `database.types.ts` é gerado
 * do banco e só ganha estas tabelas depois que a migration for aplicada (mesmo
 * motivo do repository de vistorias). O tipo da row é o contrato daqui.
 */
export interface AnuncianteRow {
  id: string
  tenant_id: string
  user_id: string
  nome: string
  email: string
  whatsapp: string
  termos_aceitos_em: string | null
  criado_por: string | null
  consentimento_verbal_em: string | null
}

export interface AnuncioRow {
  property_id: string
  tenant_id: string
  anunciante_id: string
  situacao: string
  whatsapp: string
  pendencia: PendenciaAnuncio | null
  motivo_recusa: string | null
  numero_conferido: string | null
  numero_conferido_em: string | null
  publicado_em: string | null
  expira_em: string | null
  saiu_do_ar_em: string | null
  recusado_em: string | null
  removido_por_abuso_em: string | null
  encerramento: string | null
  pelo_site: boolean | null
}

/** Só as colunas de `properties` que um anúncio de classificado usa. */
export interface AnuncioPropertyRow {
  id: string
  code: string
  type: CamposAnuncio['type']
  purpose: CamposAnuncio['purpose']
  price: number | string
  neighborhood: string | null
  bedrooms: number
  bathrooms: number
  parking: number
  area: number | string
  description: string | null
}

/**
 * `tenant_id` e `user_id` ficam de fora de propósito: o modelo de domínio não
 * os carrega, para que ninguém reuse o do anunciante como se viesse do request.
 */
export function toAnunciante(row: AnuncianteRow): Anunciante {
  return {
    id: row.id,
    nome: row.nome,
    email: row.email,
    whatsapp: row.whatsapp,
    termosAceitosEm: row.termos_aceitos_em,
    criadoPor: row.criado_por,
    consentimentoVerbalEm: row.consentimento_verbal_em,
  }
}

export function toAnuncio(row: AnuncioRow, prop: AnuncioPropertyRow, imagens: PropertyImageFields[] = []): Anuncio {
  const fotos: PropertyImage[] = imagens
    .map(toPropertyImageModel)
    .sort((a, b) => (a.isCover !== b.isCover ? (a.isCover ? -1 : 1) : a.position - b.position))
  return {
    propertyId: row.property_id,
    code: prop.code,
    anuncianteId: row.anunciante_id,
    situacao: row.situacao as SituacaoAnuncio,
    campos: {
      purpose: prop.purpose,
      type: prop.type,
      price: Number(prop.price),
      neighborhood: prop.neighborhood ?? '',
      bedrooms: prop.bedrooms,
      bathrooms: prop.bathrooms,
      parking: prop.parking,
      area: Number(prop.area),
      description: prop.description ?? '',
      whatsapp: row.whatsapp,
    },
    fotos,
    pendencia: row.pendencia,
    motivoRecusa: row.motivo_recusa,
    numeroConferido: row.numero_conferido,
    numeroConferidoEm: row.numero_conferido_em,
    publicadoEm: row.publicado_em,
    expiraEm: row.expira_em,
    saiuDoArEm: row.saiu_do_ar_em,
    recusadoEm: row.recusado_em,
    removidoPorAbusoEm: row.removido_por_abuso_em ?? null,
    encerramento: row.encerramento as Encerramento | null,
    peloSite: row.pelo_site,
  }
}

/** `classificados_denuncias` (0081). Sem IP nem dado de quem denunciou: a tabela não os tem. */
export interface DenunciaRow {
  id: string
  tenant_id: string
  property_id: string
  motivo: string
  texto: string | null
  resolvida_em: string | null
  created_at: string
}

export function toDenuncia(row: DenunciaRow, code: string | null): DenunciaAnuncio {
  return {
    id: row.id,
    propertyId: row.property_id,
    code,
    motivo: row.motivo as MotivoDenuncia,
    texto: row.texto,
    criadaEm: row.created_at,
    resolvidaEm: row.resolvida_em,
  }
}
