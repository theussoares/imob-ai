import { randomInt, randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  DIAS_FORA_DO_AR,
  contaParaLimite,
  tituloDoAnuncio,
  type Anunciante,
  type Anuncio,
  type AnuncianteNaFila,
  type CamposAnuncio,
  type DenunciaAnuncio,
  type PendenciaAnuncio,
  type SituacaoAnuncio,
} from '~~/shared/models/classificados'
import {
  toAnunciante,
  toAnuncio,
  toDenuncia,
  type AnuncianteRow,
  type DenunciaRow,
  type AnuncioPropertyRow,
  type AnuncioRow,
} from '~~/server/mappers/classificados.mapper'
import type { PropertyImageFields } from '~~/server/mappers/property.mapper'
import { createProperty, deleteProperty } from '~~/server/repositories/property.repository'
import { propertyPath } from '~~/shared/utils/property-url'

/**
 * `classificados_*` (0081). Client sem o tipo `Database`: as tabelas só entram
 * em `database.types.ts` depois de a migration ser aplicada.
 *
 * Toda query leva `tenant_id` no where: o client é a service_role, que ignora
 * RLS (CLAUDE.md, invariante 2). Colunas sempre listadas, sem `select('*')`: a
 * linha tem o WhatsApp do anunciante, que nunca sai em payload público.
 *
 * O que age em nome do anunciante filtra também por `anunciante_id`, e a recusa
 * é 404 (ou null), não 403: 403 confirmaria que o id de outra pessoa existe.
 */
type Client = SupabaseClient
/** O repository de imóveis é tipado com `Database`; o client é o mesmo, só sem o tipo das tabelas novas. */
type ClientTipado = Parameters<typeof deleteProperty>[0]
const SITUACOES: SituacaoAnuncio[] = ['em_analise', 'recusado', 'no_ar', 'fora_do_ar', 'encerrado']

const ANUNCIANTE_COLUNAS = 'id, tenant_id, user_id, nome, email, whatsapp, termos_aceitos_em, criado_por, consentimento_verbal_em'
const ANUNCIO_COLUNAS =
  'property_id, tenant_id, anunciante_id, situacao, whatsapp, pendencia, motivo_recusa, numero_conferido, numero_conferido_em, publicado_em, expira_em, saiu_do_ar_em, recusado_em, removido_por_abuso_em, encerramento, pelo_site'
const PROPERTY_COLUNAS = 'id, code, type, purpose, price, neighborhood, bedrooms, bathrooms, parking, area, description'
const IMAGEM_COLUNAS = 'id, property_id, url, url_sm, alt, position, is_cover'

const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const TENTATIVAS_CODIGO = 5
/** Teto de ids por `.in()`: a lista vai na querystring, e a fila pode crescer. */
const LOTE = 100

/**
 * Código público do anúncio: 'C' + 6 caracteres sem I, L, O, 0 e 1 (ditado por
 * telefone não pode confundir). `randomInt` e não Math.random: o código aparece
 * na URL e um gerador previsível permitiria enumerar anúncios ainda em análise.
 */
export function gerarCodigoAnuncio(): string {
  let c = 'C'
  for (let i = 0; i < 6; i++) c += ALFABETO[randomInt(ALFABETO.length)]
  return c
}

export async function buscarAnunciantePorUsuario(
  client: Client,
  tenantId: string,
  userId: string,
): Promise<Anunciante | null> {
  const { data, error } = await client
    .from('classificados_anunciantes')
    .select(ANUNCIANTE_COLUNAS)
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw error
  return data ? toAnunciante(data as AnuncianteRow) : null
}

export async function criarAnunciante(
  client: Client,
  tenantId: string,
  input: {
    userId: string
    nome: string
    email: string
    whatsapp: string
    termosAceitosEm: string | null
    criadoPor: string | null
    consentimentoVerbalEm: string | null
  },
): Promise<Anunciante> {
  const { data, error } = await client
    .from('classificados_anunciantes')
    .insert({
      tenant_id: tenantId,
      user_id: input.userId,
      nome: input.nome,
      email: input.email,
      whatsapp: input.whatsapp,
      termos_aceitos_em: input.termosAceitosEm,
      criado_por: input.criadoPor,
      consentimento_verbal_em: input.consentimentoVerbalEm,
    })
    .select(ANUNCIANTE_COLUNAS)
    .single()
  if (error) throw error
  return toAnunciante(data as AnuncianteRow)
}

/**
 * Junta as linhas laterais com o imóvel e as fotos. Três leituras em vez de um
 * embed: a lateral aponta para `properties` e este fica filtrado por tenant
 * também, então linha cujo imóvel não é do tenant (dado inconsistente) some em
 * vez de vazar. `property_images` não tem `tenant_id`; os ids que entram aqui
 * já saíram de uma leitura escopada.
 */
async function hidratar(client: Client, tenantId: string, linhas: AnuncioRow[]): Promise<Anuncio[]> {
  if (!linhas.length) return []
  const ids = linhas.map((l) => l.property_id)
  const props = new Map<string, AnuncioPropertyRow>()
  const imagens = new Map<string, PropertyImageFields[]>()
  for (let i = 0; i < ids.length; i += LOTE) {
    const lote = ids.slice(i, i + LOTE)
    const { data: ps, error: e1 } = await client
      .from('properties')
      .select(PROPERTY_COLUNAS)
      .eq('tenant_id', tenantId)
      .in('id', lote)
    if (e1) throw e1
    for (const p of (ps ?? []) as AnuncioPropertyRow[]) props.set(p.id, p)
    const { data: is, error: e2 } = await client.from('property_images').select(IMAGEM_COLUNAS).in('property_id', lote)
    if (e2) throw e2
    for (const im of (is ?? []) as (PropertyImageFields & { property_id: string })[]) {
      const lista = imagens.get(im.property_id) ?? []
      lista.push(im)
      imagens.set(im.property_id, lista)
    }
  }
  return linhas.flatMap((l) => {
    const p = props.get(l.property_id)
    return p ? [toAnuncio(l, p, imagens.get(l.property_id) ?? [])] : []
  })
}

export async function listarAnunciosDoAnunciante(client: Client, tenantId: string, anuncianteId: string): Promise<Anuncio[]> {
  const { data, error } = await client
    .from('classificados_anuncios')
    .select(ANUNCIO_COLUNAS)
    .eq('tenant_id', tenantId)
    .eq('anunciante_id', anuncianteId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return hidratar(client, tenantId, (data ?? []) as AnuncioRow[])
}

/** Filtra por tenant, anunciante E id: o anúncio de outro anunciante é indistinguível de um que não existe. */
export async function buscarAnuncioDoAnunciante(
  client: Client,
  tenantId: string,
  anuncianteId: string,
  propertyId: string,
): Promise<Anuncio | null> {
  const { data, error } = await client
    .from('classificados_anuncios')
    .select(ANUNCIO_COLUNAS)
    .eq('tenant_id', tenantId)
    .eq('anunciante_id', anuncianteId)
    .eq('property_id', propertyId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return (await hidratar(client, tenantId, [data as AnuncioRow]))[0] ?? null
}

/** Sem filtro de anunciante: só para a moderação, que age sobre o anúncio de qualquer um do tenant. */
export async function buscarAnuncio(client: Client, tenantId: string, propertyId: string): Promise<Anuncio | null> {
  const { data, error } = await client
    .from('classificados_anuncios')
    .select(ANUNCIO_COLUNAS)
    .eq('tenant_id', tenantId)
    .eq('property_id', propertyId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return (await hidratar(client, tenantId, [data as AnuncioRow]))[0] ?? null
}

/**
 * Conta `em_analise` junto com `no_ar` (`contaParaLimite`). Contar só o que está
 * no ar deixaria enfileirar anúncios para furar o limite de 3. A lista de
 * situações sai da função de domínio, e não de uma cópia aqui, para as duas não
 * divergirem.
 */
export async function contarAnunciosNoLimite(client: Client, tenantId: string, anuncianteId: string): Promise<number> {
  const situacoes = SITUACOES.filter(contaParaLimite)
  const { count, error } = await client
    .from('classificados_anuncios')
    .select('property_id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('anunciante_id', anuncianteId)
    .in('situacao', situacoes)
  if (error) throw error
  return count ?? 0
}

/**
 * Cria o imóvel (rascunho: só vai ao ar depois da moderação) e a lateral em
 * `em_analise`. A escrita em `properties` é do repository de imóveis. Cidade e
 * UF vêm do tenant, não do anunciante: o site é de uma praça só.
 *
 * Não há transação entre as duas escritas (PostgREST). Se a lateral falha, o
 * imóvel é apagado, senão sobraria um rascunho sem dono que ninguém enxerga. O
 * custo é um delete a mais num caminho raro; a alternativa, uma RPC, viraria
 * migration só para isto.
 */
export async function criarAnuncio(
  client: Client,
  tenantId: string,
  anuncianteId: string,
  campos: CamposAnuncio,
): Promise<Anuncio> {
  const { data: tenant, error: erroTenant } = await client
    .from('tenants')
    .select('city, state')
    .eq('id', tenantId)
    .maybeSingle()
  if (erroTenant) throw erroTenant

  const propertyId = await criarImovelDoAnuncio(client, tenantId, campos, {
    city: (tenant as { city: string | null } | null)?.city ?? null,
    state: (tenant as { state: string | null } | null)?.state ?? null,
  })

  const { error } = await client.from('classificados_anuncios').insert({
    property_id: propertyId,
    tenant_id: tenantId,
    anunciante_id: anuncianteId,
    situacao: 'em_analise',
    whatsapp: campos.whatsapp,
  })
  if (error) {
    await deleteProperty(client as ClientTipado, tenantId, propertyId).catch((e) =>
      logError('classificados.imovel_orfao', { tenantId, propertyId, reason: errMessage(e) }),
    )
    throw error
  }
  return (await buscarAnuncioDoAnunciante(client, tenantId, anuncianteId, propertyId))!
}

/** O código é aleatório e curto: em colisão (409 do repository de imóveis) sorteia outro, em vez de falhar o cadastro. */
async function criarImovelDoAnuncio(
  client: Client,
  tenantId: string,
  c: CamposAnuncio,
  local: { city: string | null; state: string | null },
): Promise<string> {
  for (let tentativa = 1; ; tentativa++) {
    try {
      const imovel = await createProperty(client as ClientTipado, tenantId, {
        code: gerarCodigoAnuncio(),
        title: tituloDoAnuncio(c),
        type: c.type,
        purpose: c.purpose,
        price: c.price,
        neighborhood: c.neighborhood,
        city: local.city,
        state: local.state,
        bedrooms: c.bedrooms,
        bathrooms: c.bathrooms,
        parking: c.parking,
        area: c.area,
        description: c.description,
        status: 'draft',
      })
      return imovel.id
    } catch (e) {
      if ((e as { statusCode?: number }).statusCode !== 409 || tentativa >= TENTATIVAS_CODIGO) throw e
    }
  }
}

/**
 * Guarda a edição que espera moderação; o público segue vendo a versão aprovada.
 * Filtra por tenant, anunciante e imóvel: zero linhas é 404, não 403, para não
 * confirmar que o anúncio de outro anunciante existe. `fotos_pendentes` guarda
 * os caminhos no bucket privado para o cron conseguir apagá-los ao expirar.
 */
export async function salvarPendencia(
  client: Client,
  tenantId: string,
  anuncianteId: string,
  propertyId: string,
  p: PendenciaAnuncio,
): Promise<Anuncio> {
  const caminhos = (p.fotos ?? []).flatMap((f) => (f.origem === 'pendente' ? [f.path, f.pathSm] : []))
  const { data, error } = await client
    .from('classificados_anuncios')
    .update({ pendencia: p, fotos_pendentes: caminhos })
    .eq('tenant_id', tenantId)
    .eq('anunciante_id', anuncianteId)
    .eq('property_id', propertyId)
    .select('property_id')
  if (error) throw error
  if (!(data ?? []).length) throw createError({ statusCode: 404, statusMessage: 'Anúncio não encontrado.' })
  return (await buscarAnuncioDoAnunciante(client, tenantId, anuncianteId, propertyId))!
}

/**
 * Escreve no imóvel do anúncio. Filtra por tenant e id: o `id` já saiu de
 * `buscarAnuncioDoAnunciante`, mas a service_role não tem RLS e o `tenant_id` no
 * where é o que impede o UPDATE de alcançar imóvel de outro cliente. O título é
 * recalculado por quem chama quando tipo, finalidade, quartos ou bairro mudam: ele
 * é derivado, e o anunciante não o edita.
 */
export async function atualizarImovelDoAnuncio(
  client: Client,
  tenantId: string,
  propertyId: string,
  patch: { campos?: Partial<Omit<CamposAnuncio, 'whatsapp'>>; titulo?: string; status?: 'active' | 'draft' | 'rented' | 'sold' },
): Promise<void> {
  const { campos = {}, titulo, status } = patch
  const row: Record<string, unknown> = {}
  for (const k of ['purpose', 'type', 'price', 'neighborhood', 'bedrooms', 'bathrooms', 'parking', 'area', 'description'] as const) {
    if (campos[k] !== undefined) row[k] = campos[k]
  }
  if (titulo !== undefined) row.title = titulo
  if (status !== undefined) row.status = status
  if (!Object.keys(row).length) return
  const { error } = await client.from('properties').update(row).eq('tenant_id', tenantId).eq('id', propertyId)
  if (error) throw error
}

/** O WhatsApp do anúncio mora na lateral (nunca em `properties`, que tem payload público). Escopo igual ao de `salvarPendencia`. */
export async function atualizarWhatsappDoAnuncio(
  client: Client,
  tenantId: string,
  anuncianteId: string,
  propertyId: string,
  whatsapp: string,
): Promise<void> {
  const { error } = await client
    .from('classificados_anuncios')
    .update({ whatsapp })
    .eq('tenant_id', tenantId)
    .eq('anunciante_id', anuncianteId)
    .eq('property_id', propertyId)
  if (error) throw error
}

type PatchSituacao = Partial<
  Pick<
    Anuncio,
    | 'situacao' | 'motivoRecusa' | 'numeroConferido' | 'numeroConferidoEm' | 'publicadoEm' | 'expiraEm'
    | 'saiuDoArEm' | 'recusadoEm' | 'removidoPorAbusoEm' | 'encerramento' | 'peloSite' | 'pendencia'
  >
>

const COLUNA_DO_CAMPO: Record<keyof PatchSituacao, string> = {
  situacao: 'situacao',
  motivoRecusa: 'motivo_recusa',
  numeroConferido: 'numero_conferido',
  numeroConferidoEm: 'numero_conferido_em',
  publicadoEm: 'publicado_em',
  expiraEm: 'expira_em',
  saiuDoArEm: 'saiu_do_ar_em',
  recusadoEm: 'recusado_em',
  removidoPorAbusoEm: 'removido_por_abuso_em',
  encerramento: 'encerramento',
  peloSite: 'pelo_site',
  pendencia: 'pendencia',
}

/**
 * Para moderação e cron, que agem pelo tenant e não por um anunciante. Só grava
 * as chaves presentes: `undefined` é "não mexe", `null` é "zera". Zerar a
 * pendência zera também `fotos_pendentes`, para não sobrar lista de arquivos de
 * uma edição que já não existe (apagar os arquivos é de quem chama).
 */
export async function atualizarSituacao(
  client: Client,
  tenantId: string,
  propertyId: string,
  patch: PatchSituacao,
): Promise<void> {
  const row: Record<string, unknown> = {}
  for (const [campo, coluna] of Object.entries(COLUNA_DO_CAMPO)) {
    const v = patch[campo as keyof PatchSituacao]
    if (v !== undefined) row[coluna] = v
  }
  if (patch.pendencia === null) row.fotos_pendentes = []
  if (!Object.keys(row).length) return
  const { error } = await client
    .from('classificados_anuncios')
    .update(row)
    .eq('tenant_id', tenantId)
    .eq('property_id', propertyId)
  if (error) throw error
}

/**
 * Escrita da aprovação, condicionada ao que o moderador viu: situação, número conferido, WhatsApp da lateral e a
 * versão da pendência (`enviadaEm`, que `salvarPendencia` renova a cada edição; `null` = sem pendência). A situação
 * entra porque número e pendência sobrevivem a uma derrubada por denúncia no meio da aprovação: sem ela, o UPDATE
 * que publica gravava `no_ar` por cima do `recusado` e zerava a marca de abuso (L1 da auditoria). Zero linhas = o
 * anunciante mexeu no meio da aprovação, e quem chama responde 409 em vez de publicar número que ninguém conferiu.
 * Leitura-depois-escrita não fecharia a janela; o filtro no próprio UPDATE a fecha, no banco. `whatsapp` grava o
 * número efetivo na lateral (o da pendência, se houver).
 */
export async function atualizarAnuncioSe(
  client: Client,
  tenantId: string,
  propertyId: string,
  patch: PatchSituacao & { whatsapp?: string },
  cond: { situacao: SituacaoAnuncio; numeroConferido: string | null; whatsapp: string; enviadaEm: string | null },
): Promise<boolean> {
  const row: Record<string, unknown> = {}
  for (const [campo, coluna] of Object.entries(COLUNA_DO_CAMPO)) {
    const v = patch[campo as keyof PatchSituacao]
    if (v !== undefined) row[coluna] = v
  }
  if (patch.whatsapp !== undefined) row.whatsapp = patch.whatsapp
  if (patch.pendencia === null) row.fotos_pendentes = []
  let q = client
    .from('classificados_anuncios')
    .update(row)
    .eq('tenant_id', tenantId)
    .eq('property_id', propertyId)
    .eq('situacao', cond.situacao)
    .eq('whatsapp', cond.whatsapp)
  q = cond.numeroConferido === null ? q.is('numero_conferido', null) : q.eq('numero_conferido', cond.numeroConferido)
  q = cond.enviadaEm === null ? q.is('pendencia', null) : q.eq('pendencia->>enviadaEm', cond.enviadaEm)
  const { data, error } = await q.select('property_id')
  if (error) throw error
  return (data ?? []).length > 0
}

/**
 * Escrita do `renovar`, condicionada às mesmas regras que ele confere na leitura: a situação lida, publicado, sem
 * remoção por denúncia e com o WhatsApp igual ao conferido. Conferir só na leitura deixava uma renovação disparada em
 * laço gravar `no_ar` por cima do `recusado` de uma retirada por denúncia que chegou no meio (M-N1 da auditoria de
 * 17/12). Zero linhas = algo mudou desde a leitura, e quem chama responde 409 sem tocar no imóvel.
 */
export async function renovarAnuncioSe(
  client: Client,
  tenantId: string,
  anuncianteId: string,
  propertyId: string,
  patch: Pick<PatchSituacao, 'expiraEm' | 'saiuDoArEm'>,
  cond: { situacao: SituacaoAnuncio; numeroConferido: string; whatsapp: string },
): Promise<boolean> {
  const { data, error } = await client
    .from('classificados_anuncios')
    .update({ situacao: 'no_ar', expira_em: patch.expiraEm, saiu_do_ar_em: patch.saiuDoArEm })
    .eq('tenant_id', tenantId)
    .eq('anunciante_id', anuncianteId)
    .eq('property_id', propertyId)
    .eq('situacao', cond.situacao)
    .eq('numero_conferido', cond.numeroConferido)
    .eq('whatsapp', cond.whatsapp)
    .is('removido_por_abuso_em', null)
    .not('publicado_em', 'is', null)
    .select('property_id')
  if (error) throw error
  return (data ?? []).length > 0
}

/** Só a situação, para a reconferência depois de pôr o imóvel `active` (ver `confirmarNoArOuEsconder`). */
export async function lerSituacao(client: Client, tenantId: string, propertyId: string): Promise<SituacaoAnuncio | null> {
  const { data, error } = await client
    .from('classificados_anuncios')
    .select('situacao')
    .eq('tenant_id', tenantId)
    .eq('property_id', propertyId)
    .maybeSingle()
  if (error) throw error
  return ((data as { situacao?: SituacaoAnuncio } | null)?.situacao) ?? null
}

/** Anúncios que esperam o moderador: os novos e os no ar com edição pendente. Mais antigo primeiro. */
export async function listarFila(client: Client, tenantId: string): Promise<Anuncio[]> {
  // `created_at` só aqui: é o que ordena a fila, e a coluna não é pública nem entra no modelo.
  const base = () => client.from('classificados_anuncios').select(`${ANUNCIO_COLUNAS}, created_at`).eq('tenant_id', tenantId)
  const [novos, editados] = await Promise.all([
    base().eq('situacao', 'em_analise'),
    base().eq('situacao', 'no_ar').not('pendencia', 'is', null),
  ])
  if (novos.error) throw novos.error
  if (editados.error) throw editados.error
  const linhas = [...(novos.data ?? []), ...(editados.data ?? [])] as (AnuncioRow & { created_at?: string })[]
  const anuncios = await hidratar(client, tenantId, linhas)
  const ordem = new Map(linhas.map((l) => [l.property_id, l.created_at ?? '']))
  return anuncios.sort((a, b) => (ordem.get(a.propertyId) ?? '').localeCompare(ordem.get(b.propertyId) ?? ''))
}

/**
 * O que o cron de prazos percorre: no ar (expira), fora do ar, encerrado e recusado (apagam). Em análise fica de
 * fora: o prazo só começa na aprovação. `encerrado` entra porque `acoesDoCiclo` o apaga 30 dias depois de
 * `saiuDoArEm`; sem ele na leitura, o alugado/vendido nunca seria apagado e guardaria dado do anunciante para sempre.
 */
export async function listarParaCiclo(client: Client, tenantId: string): Promise<Anuncio[]> {
  const { data, error } = await client
    .from('classificados_anuncios')
    .select(ANUNCIO_COLUNAS)
    .eq('tenant_id', tenantId)
    .in('situacao', ['no_ar', 'fora_do_ar', 'encerrado', 'recusado'])
  if (error) throw error
  return hidratar(client, tenantId, (data ?? []) as AnuncioRow[])
}

/** Apaga o imóvel; a lateral sai em cascata (FK da 0081). Fotos no Storage são de quem chama. */
export async function apagarAnuncio(client: Client, tenantId: string, propertyId: string): Promise<void> {
  await deleteProperty(client as ClientTipado, tenantId, propertyId)
}

/**
 * Grava o aceite dos termos de quem foi cadastrado em seu nome. O `is null` no
 * where torna a chamada idempotente: repetir não troca a data do primeiro aceite,
 * que é a que vale como prova. Devolve o anunciante, com ou sem alteração.
 */
export async function aceitarTermos(client: Client, tenantId: string, anuncianteId: string, agora: string): Promise<void> {
  const { error } = await client
    .from('classificados_anunciantes')
    .update({ termos_aceitos_em: agora })
    .eq('tenant_id', tenantId)
    .eq('id', anuncianteId)
    .is('termos_aceitos_em', null)
  if (error) throw error
}

/** Anúncios da conta em QUALQUER situação: zero = o ciclo acabou de apagar o último, e a conta vai junto. */
export async function contarAnunciosDoAnunciante(client: Client, tenantId: string, anuncianteId: string): Promise<number> {
  const { count, error } = await client
    .from('classificados_anuncios')
    .select('property_id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('anunciante_id', anuncianteId)
  if (error) throw error
  return count ?? 0
}

/** Usuário do Auth por trás do anunciante, para o ciclo apagar a conta. Só o id: nada mais sai daqui. */
export async function usuarioDoAnunciante(client: Client, tenantId: string, anuncianteId: string): Promise<string | null> {
  const { data, error } = await client
    .from('classificados_anunciantes')
    .select('user_id')
    .eq('tenant_id', tenantId)
    .eq('id', anuncianteId)
    .maybeSingle()
  if (error) throw error
  return (data as { user_id: string | null } | null)?.user_id ?? null
}

/** Remove só a linha do anunciante (o papel). Imóveis e fotos são de quem chama, antes. */
export async function apagarAnunciante(client: Client, tenantId: string, anuncianteId: string): Promise<void> {
  const { error } = await client.from('classificados_anunciantes').delete().eq('tenant_id', tenantId).eq('id', anuncianteId)
  if (error) throw error
}

/**
 * O que a exclusão de conta precisa saber de cada anúncio para esvaziar o Storage:
 * o id do imóvel e a lista de arquivos pendentes registrada na lateral.
 */
export async function listarArquivosDosAnuncios(
  client: Client,
  tenantId: string,
  anuncianteId: string,
): Promise<{ propertyId: string; fotosPendentes: string[] }[]> {
  const { data, error } = await client
    .from('classificados_anuncios')
    .select('property_id, fotos_pendentes')
    .eq('tenant_id', tenantId)
    .eq('anunciante_id', anuncianteId)
  if (error) throw error
  return ((data ?? []) as { property_id: string; fotos_pendentes: unknown }[]).map((r) => ({
    propertyId: r.property_id,
    fotosPendentes: Array.isArray(r.fotos_pendentes) ? r.fotos_pendentes.filter((p): p is string => typeof p === 'string') : [],
  }))
}

/**
 * URLs das fotos públicas de imóveis. `property_images` não tem `tenant_id`: os ids
 * vêm de `listarArquivosDosAnuncios`, que já saiu escopada por tenant e anunciante.
 */
export async function listarUrlsDasFotos(client: Client, propertyIds: string[]): Promise<string[]> {
  if (!propertyIds.length) return []
  const { data, error } = await client.from('property_images').select('url, url_sm').in('property_id', propertyIds)
  if (error) throw error
  return ((data ?? []) as { url: string | null; url_sm: string | null }[]).flatMap((r) => [r.url, r.url_sm]).filter((u): u is string => !!u)
}

/**
 * O que o redirect de contato precisa de um anúncio NO AR. Tipo à parte, e não o
 * `Anuncio`: aquele carrega pendência, anunciante e motivo de recusa, que não
 * podem nem passar perto de um endpoint público. Aqui só entra o necessário para
 * montar o `wa.me` e a mensagem, e quem chama não devolve nada disto ao navegador
 * além do `Location`.
 */
export interface ContatoDoAnuncio {
  propertyId: string
  /** Dígitos com DDI 55. Só sai no `Location` do 302. */
  whatsapp: string
  /** Título público do anúncio, o mesmo que a ficha mostra. */
  titulo: string
  /** Caminho público da ficha (`/slug/CODIGO`), sem origem. */
  caminho: string
}

/**
 * Anúncio no ar pelo código público, só deste tenant. Em análise, recusado, fora
 * do ar, de outro tenant e inexistente são o mesmo `null`: quem chama responde
 * 404 igual para todos, e o endpoint não vira detector de quais códigos existem.
 */
export async function buscarContatoDoAnuncio(client: Client, tenantId: string, codigo: string): Promise<ContatoDoAnuncio | null> {
  const { data: imoveis, error } = await client
    .from('properties')
    .select('id, code, type, purpose, neighborhood, bedrooms')
    .eq('tenant_id', tenantId)
    .eq('code', codigo)
    .limit(1)
  if (error) throw error
  const imovel = (imoveis ?? [])[0] as
    | { id: string; code: string; type: CamposAnuncio['type']; purpose: CamposAnuncio['purpose']; neighborhood: string; bedrooms: number }
    | undefined
  if (!imovel) return null

  const { data: laterais, error: eLateral } = await client
    .from('classificados_anuncios')
    .select('property_id, whatsapp')
    .eq('tenant_id', tenantId)
    .eq('property_id', imovel.id)
    .eq('situacao', 'no_ar')
    .limit(1)
  if (eLateral) throw eLateral
  const lateral = (laterais ?? [])[0] as { whatsapp: string | null } | undefined
  if (!lateral?.whatsapp) return null

  return {
    propertyId: imovel.id,
    whatsapp: lateral.whatsapp,
    titulo: tituloDoAnuncio(imovel),
    caminho: propertyPath(imovel),
  }
}

/**
 * Anúncio que NUNCA foi ao ar (`publicado_em` nulo): a página de encerrado
 * responde 404 para ele, e não 410. O 410 diz "existiu e saiu"; para um anúncio
 * recusado ou apagado antes de publicar isso seria mentira e entregaria a
 * existência de um rascunho de terceiro. Sem lateral (imóvel que não é anúncio)
 * devolve `false`.
 */
export async function anuncioNuncaPublicado(client: Client, tenantId: string, propertyId: string): Promise<boolean> {
  const { data, error } = await client
    .from('classificados_anuncios')
    .select('publicado_em')
    .eq('tenant_id', tenantId)
    .eq('property_id', propertyId)
    .limit(1)
  if (error) throw error
  const lateral = (data ?? [])[0] as { publicado_em: string | null } | undefined
  return !!lateral && lateral.publicado_em == null
}

/**
 * Denúncia pública. Grava só tenant, anúncio, motivo e texto: nada de IP, visitante
 * ou qualquer dado de quem denunciou (0081). O limite por IP mora em
 * `classificados_tentativas`, que guarda só o hash e nunca aponta para a denúncia.
 */
export async function registrarDenuncia(
  client: Client,
  tenantId: string,
  d: { propertyId: string; motivo: string; texto: string | null },
): Promise<void> {
  const { error } = await client
    .from('classificados_denuncias')
    .insert({ tenant_id: tenantId, property_id: d.propertyId, motivo: d.motivo, texto: d.texto })
  if (error) throw error
}

/**
 * E-mail do anunciante, para o aviso do ciclo. Retorna só o endereço: o nome não entra em e-mail nenhum
 * (texto digitado por terceiro) e nada mais da linha precisa sair daqui.
 */
export async function emailDoAnunciante(client: Client, tenantId: string, anuncianteId: string): Promise<string | null> {
  const { data, error } = await client
    .from('classificados_anunciantes')
    .select('email')
    .eq('tenant_id', tenantId)
    .eq('id', anuncianteId)
    .maybeSingle()
  if (error) throw error
  const email = ((data as { email: string | null } | null)?.email ?? '').trim()
  return email || null
}

/**
 * Somas que sobrevivem ao apagamento do anúncio: aparições (contador diário), aberturas e cliques no WhatsApp
 * (eventos). Lidas ANTES de apagar o imóvel: `property_id` do evento vira null em cascata e a ligação se perde.
 */
export async function resumirMetricasDoAnuncio(
  client: Client,
  tenantId: string,
  propertyId: string,
): Promise<{ aparicoes: number; aberturas: number; cliques: number }> {
  const { data, error } = await client
    .from('classificados_aparicoes')
    .select('total')
    .eq('tenant_id', tenantId)
    .eq('property_id', propertyId)
  if (error) throw error
  const aparicoes = ((data ?? []) as { total: number }[]).reduce((soma, r) => soma + (r.total ?? 0), 0)
  const contar = async (tipo: 'abertura' | 'clique_whatsapp') => {
    const { count, error: e } = await client
      .from('classificados_eventos')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('property_id', propertyId)
      .eq('tipo', tipo)
    if (e) throw e
    return count ?? 0
  }
  return { aparicoes, aberturas: await contar('abertura'), cliques: await contar('clique_whatsapp') }
}

/**
 * Resumo anônimo do anúncio que acabou (0082). O `id` é sorteado aqui e NÃO o do imóvel: com o id do imóvel
 * a linha continuaria ligável ao anúncio (e ao anunciante) por quem tivesse um backup. Sem nome, contato, código,
 * título, descrição nem endereço. ⚠️ `bairro` é texto digitado pelo proprietário (não vem de lista fechada); fica
 * porque a estatística por bairro é o motivo da tabela, e o risco é baixo (um bairro, sem rua nem número).
 * `encerradoEm` é só o dia, para a linha não registrar a hora em que o anúncio sumiu.
 */
export interface ResumoEncerrado {
  tipo: string
  finalidade: string
  bairro: string
  faixaPreco: string
  diasNoAr: number | null
  encerramento: string
  peloSite: boolean | null
  aparicoes: number
  aberturas: number
  cliques: number
  encerradoEm: string
}

export async function registrarEncerrado(client: Client, tenantId: string, r: ResumoEncerrado): Promise<void> {
  const { error } = await client.from('classificados_encerrados').insert({
    id: randomUUID(),
    tenant_id: tenantId,
    tipo: r.tipo,
    finalidade: r.finalidade,
    bairro: r.bairro,
    faixa_preco: r.faixaPreco,
    dias_no_ar: r.diasNoAr,
    encerramento: r.encerramento,
    pelo_site: r.peloSite,
    aparicoes: r.aparicoes,
    aberturas: r.aberturas,
    cliques: r.cliques,
    encerrado_em: r.encerradoEm,
  })
  if (error) throw error
}

/** Quantos registros um `delete` apagou: `count` no Postgres de verdade, o tamanho do retorno no fake de teste. */
const apagados = (r: { count?: number | null; data?: unknown }): number => r.count ?? (Array.isArray(r.data) ? r.data.length : 0)

/** Sal de dias anteriores a `dia` ('AAAA-MM-DD', Brasília). Única tabela sem `tenant_id`: o sal é do dia, igual para todos. */
export async function apagarSalAntes(client: Client, dia: string): Promise<number> {
  const r = await client.from('classificados_sal').delete({ count: 'exact' }).lt('dia', dia)
  if (r.error) throw r.error
  return apagados(r)
}

/** Eventos brutos mais velhos que o prazo de retenção (180 dias), do tenant. */
export async function apagarEventosAntes(client: Client, tenantId: string, dia: string): Promise<number> {
  const r = await client.from('classificados_eventos').delete({ count: 'exact' }).eq('tenant_id', tenantId).lt('dia', dia)
  if (r.error) throw r.error
  return apagados(r)
}

/** Tentativas de cadastro/denúncia (hash de IP) só servem à janela do limite; nada além de `antesDe` fica. */
export async function apagarTentativasAntes(client: Client, tenantId: string, antesDe: string): Promise<void> {
  const { error } = await client.from('classificados_tentativas').delete().eq('tenant_id', tenantId).lt('created_at', antesDe)
  if (error) throw error
}

/**
 * Tenants que têm dado de classificados a tratar, com ou sem o recurso comercial ligado: a retenção (LGPD) é dever
 * de quem guarda o dado, não depende do contrato. Só entram linhas ACIONÁVEIS, o mesmo critério de `acoesDoCiclo`
 * (e da data de segurança do cron): `no_ar` vencido; `fora_do_ar`/`encerrado` há `DIAS_FORA_DO_AR` dias ou sem
 * `saiu_do_ar_em`; `recusado` há o mesmo prazo ou sem `recusado_em`; e eventos e tentativas já vencidos.
 *
 * Por que filtrar: cada leitura é limitada (1000) e sem ordem. Sem o filtro, anúncio no ar, em análise ou
 * rascunho, que o ciclo não toca por semanas, encheria o limite e esconderia, para sempre, um tenant com recurso
 * desligado cujo anúncio venceu. Com ele, o conjunto lido DRENA: o que o ciclo trata sai do filtro, e o que sobrou
 * de um dia aparece no seguinte. Uma consulta por critério (e não um `or`) para a mesma lógica valer no fake de
 * teste. Única leitura sem `tenant_id` no where, porque a pergunta é justamente "quais tenants".
 */
export async function tenantIdsComDadosDeClassificados(
  client: Client,
  corte: { agora: Date; eventosAntesDoDia: string; tentativasAntesDe: string },
): Promise<string[]> {
  const ids = new Set<string>()
  const ler = async (r: PromiseLike<{ data: unknown; error: unknown }>) => {
    const { data, error } = await r
    if (error) throw error
    for (const l of (data ?? []) as { tenant_id: string }[]) ids.add(l.tenant_id)
  }
  const anuncios = () => client.from('classificados_anuncios').select('tenant_id')
  const limite = new Date(corte.agora.getTime() - DIAS_FORA_DO_AR * 86_400_000).toISOString()
  const foraDoAr = ['fora_do_ar', 'encerrado']
  await ler(anuncios().eq('situacao', 'no_ar').lte('expira_em', corte.agora.toISOString()).limit(1000))
  await ler(anuncios().in('situacao', foraDoAr).lte('saiu_do_ar_em', limite).limit(1000))
  await ler(anuncios().in('situacao', foraDoAr).is('saiu_do_ar_em', null).limit(1000))
  await ler(anuncios().eq('situacao', 'recusado').lte('recusado_em', limite).limit(1000))
  await ler(anuncios().eq('situacao', 'recusado').is('recusado_em', null).limit(1000))
  await ler(client.from('classificados_eventos').select('tenant_id').lt('dia', corte.eventosAntesDoDia).limit(1000))
  await ler(client.from('classificados_tentativas').select('tenant_id').lt('created_at', corte.tentativasAntesDe).limit(1000))
  return [...ids]
}

/**
 * Anunciante do tenant pelo id, para a /gestao agir em nome dele. Outro tenant (ou id que não existe) é `null`,
 * e a rota responde 404: o id vem da URL e a service_role não tem RLS para barrar.
 */
export async function buscarAnunciantePorId(client: Client, tenantId: string, anuncianteId: string): Promise<Anunciante | null> {
  const { data, error } = await client
    .from('classificados_anunciantes')
    .select(ANUNCIANTE_COLUNAS)
    .eq('tenant_id', tenantId)
    .eq('id', anuncianteId)
    .maybeSingle()
  if (error) throw error
  return data ? toAnunciante(data as AnuncianteRow) : null
}

/**
 * Contato dos anunciantes que aparecem na fila de moderação (nome, e-mail, WhatsApp): quem modera precisa
 * conferir o número por ligação. Devolve só estes quatro campos, e só para a /gestao; o consumo é `fila.get`.
 */
export async function buscarAnunciantesDaFila(client: Client, tenantId: string, ids: string[]): Promise<Map<string, AnuncianteNaFila>> {
  const saida = new Map<string, AnuncianteNaFila>()
  const unicos = [...new Set(ids)]
  for (let i = 0; i < unicos.length; i += LOTE) {
    const { data, error } = await client
      .from('classificados_anunciantes')
      .select(ANUNCIANTE_COLUNAS)
      .eq('tenant_id', tenantId)
      .in('id', unicos.slice(i, i + LOTE))
    if (error) throw error
    for (const row of (data ?? []) as AnuncianteRow[]) {
      saida.set(row.id, {
        id: row.id,
        nome: row.nome,
        email: row.email,
        whatsapp: row.whatsapp,
        aguardaAssumir: row.criado_por !== null && row.termos_aceitos_em === null,
      })
    }
  }
  return saida
}

const DENUNCIA_COLUNAS = 'id, tenant_id, property_id, motivo, texto, resolvida_em, created_at'

/** Códigos públicos dos imóveis dados (mesma leitura escopada por tenant do `hidratar`). */
async function codigosDosImoveis(client: Client, tenantId: string, ids: string[]): Promise<Map<string, string>> {
  const saida = new Map<string, string>()
  const unicos = [...new Set(ids)]
  for (let i = 0; i < unicos.length; i += LOTE) {
    const { data, error } = await client.from('properties').select('id, code').eq('tenant_id', tenantId).in('id', unicos.slice(i, i + LOTE))
    if (error) throw error
    for (const p of (data ?? []) as { id: string; code: string }[]) saida.set(p.id, p.code)
  }
  return saida
}

/** Denúncias ainda sem desfecho, a mais antiga primeiro. */
export async function listarDenunciasAbertas(client: Client, tenantId: string): Promise<DenunciaAnuncio[]> {
  const { data, error } = await client
    .from('classificados_denuncias')
    .select(DENUNCIA_COLUNAS)
    .eq('tenant_id', tenantId)
    .is('resolvida_em', null)
    .order('created_at', { ascending: true })
  if (error) throw error
  const linhas = (data ?? []) as DenunciaRow[]
  const codigos = await codigosDosImoveis(client, tenantId, linhas.map((l) => l.property_id))
  return linhas.map((l) => toDenuncia(l, codigos.get(l.property_id) ?? null))
}

export async function buscarDenuncia(client: Client, tenantId: string, denunciaId: string): Promise<DenunciaAnuncio | null> {
  const { data, error } = await client
    .from('classificados_denuncias')
    .select(DENUNCIA_COLUNAS)
    .eq('tenant_id', tenantId)
    .eq('id', denunciaId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const row = data as DenunciaRow
  return toDenuncia(row, (await codigosDosImoveis(client, tenantId, [row.property_id])).get(row.property_id) ?? null)
}

/**
 * Dá desfecho a uma denúncia (`id`) ou a TODAS as abertas do mesmo anúncio (`propertyId`): ao tirar o anúncio do
 * ar, as outras denúncias contra ele ficam sem objeto e continuariam na fila do moderador.
 */
export async function resolverDenuncias(
  client: Client,
  tenantId: string,
  alvo: { id: string } | { propertyId: string },
  agora: string,
): Promise<void> {
  let q = client.from('classificados_denuncias').update({ resolvida_em: agora }).eq('tenant_id', tenantId).is('resolvida_em', null)
  q = 'id' in alvo ? q.eq('id', alvo.id) : q.eq('property_id', alvo.propertyId)
  const { error } = await q
  if (error) throw error
}

/** Anúncios do tenant por situação, para o painel. Uma contagem (head) por situação: nenhuma linha trafega. */
export async function contarAnunciosPorSituacao(client: Client, tenantId: string): Promise<Record<SituacaoAnuncio, number>> {
  const saida = Object.fromEntries(SITUACOES.map((s) => [s, 0])) as Record<SituacaoAnuncio, number>
  for (const situacao of SITUACOES) {
    const { count, error } = await client
      .from('classificados_anuncios')
      .select('property_id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('situacao', situacao)
    if (error) throw error
    saida[situacao] = count ?? 0
  }
  return saida
}

/** No ar e publicado de `desdeIso` em diante: a meta de 30 anúncios conta o que o lançamento trouxe. */
export async function contarAnunciosNoArDesde(client: Client, tenantId: string, desdeIso: string): Promise<number> {
  const { count, error } = await client
    .from('classificados_anuncios')
    .select('property_id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('situacao', 'no_ar')
    .gte('publicado_em', desdeIso)
  if (error) throw error
  return count ?? 0
}

/**
 * Anunciantes que vieram sozinhos (`criado_por` nulo) e já tiveram anúncio publicado desde `desdeIso`. Cadastro
 * sem anúncio no ar não conta: a meta mede quem chegou até o fim do funil, não quem abriu uma conta.
 */
export async function contarAnunciantesSozinhos(client: Client, tenantId: string, desdeIso: string): Promise<number> {
  const { data, error } = await client
    .from('classificados_anuncios')
    .select('anunciante_id')
    .eq('tenant_id', tenantId)
    .not('publicado_em', 'is', null)
    .gte('publicado_em', desdeIso)
  if (error) throw error
  const ids = [...new Set(((data ?? []) as { anunciante_id: string }[]).map((r) => r.anunciante_id))]
  let total = 0
  for (let i = 0; i < ids.length; i += LOTE) {
    const { count, error: e2 } = await client
      .from('classificados_anunciantes')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .is('criado_por', null)
      .in('id', ids.slice(i, i + LOTE))
    if (e2) throw e2
    total += count ?? 0
  }
  return total
}

/** Anunciante deste tenant com o e-mail (já em minúsculas), para o cadastro em nome recusar duplicata antes de criar usuário. */
export async function buscarAnunciantePorEmail(client: Client, tenantId: string, email: string): Promise<Anunciante | null> {
  const { data, error } = await client
    .from('classificados_anunciantes')
    .select(ANUNCIANTE_COLUNAS)
    .eq('tenant_id', tenantId)
    .eq('email', email)
    .limit(1)
  if (error) throw error
  const row = (data ?? [])[0] as AnuncianteRow | undefined
  return row ? toAnunciante(row) : null
}
