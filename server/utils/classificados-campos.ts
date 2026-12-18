import {
  FOTOS_ANUNCIO_MAX,
  normalizarWhatsapp,
  type CamposAnuncio,
  type FotoPlanejada,
} from '~~/shared/models/classificados'
import type { PropertyPurpose } from '~~/shared/models/property'
import { PROPERTY_TYPES } from '~~/shared/models/property-type'
import { areaRangeError, priceRangeError, roomsRangeError } from '~~/shared/utils/property-limits'
import { ehUuid } from '~~/shared/utils/uuid'

const invalido = (msg: string) => createError({ statusCode: 400, statusMessage: msg })

const FINALIDADES: PropertyPurpose[] = ['venda', 'aluguel']
const DESCRICAO_MAX = 4000
const BAIRRO_MAX = 120

function numero(v: unknown, rotulo: string, { inteiro, minimo }: { inteiro: boolean; minimo: number }): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < minimo || (inteiro && !Number.isInteger(v))) {
    throw invalido(`${rotulo}: valor inválido.`)
  }
  return v
}

/**
 * Valida os campos do anúncio. A MESMA função serve à criação (`parcial: false`, todos
 * obrigatórios) e à edição (`parcial: true`, só os enviados): regras separadas
 * deixariam um dos caminhos aceitar o que o outro recusa.
 *
 * Campo que não é do anúncio é descartado (a lista de chaves é fechada aqui):
 * `status`, `tenant_id` e afins do corpo nunca chegam ao banco. Erro é 400, o
 * mesmo código dos outros formulários de classificados.
 *
 * `finalidadeAtual`: o teto do preço depende da finalidade, e numa edição só de
 * preço ela não vem no corpo.
 */
export function lerCampos(raw: unknown, opcoes: { parcial: false }): CamposAnuncio
export function lerCampos(raw: unknown, opcoes: { parcial: true; finalidadeAtual: PropertyPurpose }): Partial<CamposAnuncio>
export function lerCampos(
  raw: unknown,
  opcoes: { parcial: boolean; finalidadeAtual?: PropertyPurpose },
): Partial<CamposAnuncio> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalido('Dados do anúncio inválidos.')
  const r = raw as Record<string, unknown>
  const tem = (k: string) => r[k] !== undefined
  const exige = (k: string) => {
    if (!opcoes.parcial && !tem(k)) throw invalido('Preencha todos os campos do anúncio.')
    return tem(k)
  }
  const saida: Partial<CamposAnuncio> = {}

  if (exige('purpose')) {
    if (!FINALIDADES.includes(r.purpose as PropertyPurpose)) throw invalido('Finalidade inválida.')
    saida.purpose = r.purpose as PropertyPurpose
  }
  if (exige('type')) {
    if (!(PROPERTY_TYPES as string[]).includes(r.type as string)) throw invalido('Tipo de imóvel inválido.')
    saida.type = r.type as CamposAnuncio['type']
  }
  if (exige('price')) {
    const preco = numero(r.price, 'Preço', { inteiro: false, minimo: 1 })
    const erro = priceRangeError(preco, saida.purpose ?? opcoes.finalidadeAtual ?? 'venda')
    if (erro) throw invalido(erro)
    saida.price = preco
  }
  if (exige('neighborhood')) {
    const bairro = typeof r.neighborhood === 'string' ? r.neighborhood.trim() : ''
    if (!bairro || bairro.length > BAIRRO_MAX) throw invalido(`Informe o bairro (até ${BAIRRO_MAX} caracteres).`)
    saida.neighborhood = bairro
  }
  for (const [k, rotulo] of [['bedrooms', 'Quartos'], ['bathrooms', 'Banheiros'], ['parking', 'Vagas']] as const) {
    if (!exige(k)) continue
    const v = numero(r[k], rotulo, { inteiro: true, minimo: 0 })
    const erro = roomsRangeError(v, rotulo)
    if (erro) throw invalido(erro)
    saida[k] = v
  }
  if (exige('area')) {
    const area = numero(r.area, 'Área', { inteiro: false, minimo: 0 })
    const erro = areaRangeError(area)
    if (erro) throw invalido(erro)
    saida.area = area
  }
  if (exige('description')) {
    const d = typeof r.description === 'string' ? r.description.trim() : ''
    if (!d || d.length > DESCRICAO_MAX) throw invalido(`Descreva o imóvel (até ${DESCRICAO_MAX} caracteres).`)
    saida.description = d
  }
  if (exige('whatsapp')) {
    const w = typeof r.whatsapp === 'string' ? normalizarWhatsapp(r.whatsapp) : null
    if (!w) throw invalido('WhatsApp inválido. Informe DDD e número.')
    saida.whatsapp = w
  }
  return saida
}

/**
 * Plano de fotos enviado pelo anunciante. Só a FORMA é conferida aqui; quem pertence a
 * quem (`pendente` sob a pasta deste imóvel, `atual` entre as fotos dele) é conferido
 * com o anúncio em mãos, em `conferirPlanoDeFotos`.
 */
export function lerFotosPlanejadas(raw: unknown): FotoPlanejada[] {
  if (!Array.isArray(raw)) throw invalido('Lista de fotos inválida.')
  if (raw.length > FOTOS_ANUNCIO_MAX) throw invalido(`Um anúncio aceita até ${FOTOS_ANUNCIO_MAX} fotos.`)
  return raw.map((f: unknown): FotoPlanejada => {
    const o = (f ?? {}) as Record<string, unknown>
    if (o.origem === 'atual' && typeof o.id === 'string' && ehUuid(o.id)) return { origem: 'atual', id: o.id }
    if (o.origem === 'pendente' && typeof o.path === 'string' && typeof o.pathSm === 'string') {
      return { origem: 'pendente', path: o.path, pathSm: o.pathSm }
    }
    throw invalido('Foto inválida.')
  })
}

/**
 * O plano é dado do anunciante: cada `pendente` tem de estar na pasta deste imóvel
 * (`<slug>/<propertyId>/`) e EXISTIR no bucket (senão a aprovação quebraria na hora de
 * baixar), e cada `atual` tem de ser foto deste anúncio. Sem isto, citar o caminho do
 * anúncio de outra pessoa faria a aprovação copiar a foto dela para o anúncio.
 */
export function conferirPlanoDeFotos(
  plano: FotoPlanejada[],
  ctx: { slug: string; propertyId: string; fotosAtuais: { id: string }[]; arquivosNoBucket: Set<string> },
): void {
  const prefixo = `${ctx.slug}/${ctx.propertyId}/`
  const atuais = new Set(ctx.fotosAtuais.map((f) => f.id))
  const vistos = new Set<string>()
  for (const f of plano) {
    const chave = f.origem === 'atual' ? `a:${f.id}` : `p:${f.path}`
    if (vistos.has(chave)) throw invalido('Foto repetida no anúncio.')
    vistos.add(chave)
    if (f.origem === 'atual') {
      if (!atuais.has(f.id)) throw invalido('Foto inválida para este anúncio.')
      continue
    }
    for (const p of [f.path, f.pathSm]) {
      if (!p.startsWith(prefixo) || p.includes('..') || !ctx.arquivosNoBucket.has(p)) throw invalido('Foto inválida para este anúncio.')
    }
  }
}
