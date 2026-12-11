import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/shared/types/database.types'
import type { CatalogoBairros } from '~~/shared/utils/neighborhood'
import { canonicalNeighborhood, displayNeighborhood, erroBairroNovo, resolverBairro } from '~~/shared/utils/neighborhood'
import { slugify } from '~~/shared/utils/property-url'
import { criarBairroCanonico, getCatalogoBairros } from '~~/server/repositories/neighborhood.repository'
import { listNeighborhoods } from '~~/server/repositories/property.repository'

type Client = SupabaseClient<Database>

const CATALOGO_VAZIO: CatalogoBairros = { canonicos: [], aliases: [] }

/**
 * Catálogo de bairros do tenant, ou vazio se a leitura falhar.
 *
 * Falha aberta, ao contrário do entitlement: catálogo vazio é o comportamento de
 * antes da 0072, não um recurso dado a quem não pagou. Derrubar o cadastro de
 * imóvel (ou a página de bairro) porque a tabela nova sumiu seria trocar um
 * problema de SEO por um site fora do ar. A falha fica no log.
 */
export async function catalogoBairrosOuVazio(client: Client, tenantId: string): Promise<CatalogoBairros> {
  try {
    return await getCatalogoBairros(client, tenantId)
  } catch (e) {
    logError('bairros.leitura_falhou', { tenant: tenantId, reason: errMessage(e) })
    return CATALOGO_VAZIO
  }
}

/**
 * O bairro que o cadastro de imóvel grava, a partir do que foi digitado.
 *
 * Porta única de escrita do campo bairro: `/admin` (criar e editar) e `/gestao`
 * passam por aqui, para não existir caminho que grave "Bela Vista da Laga" sem
 * consultar o alias.
 *
 * - Com bairros canônicos (tenant que passou pelo runbook): alias ou canônico
 *   resolvem; bairro novo passa pela checagem de título/rua e vira canônico.
 * - Sem: o comportamento de 22/09 (`canonicalNeighborhood` sobre o que já está
 *   gravado); texto que não bate com nenhum bairro existente passa pela mesma
 *   checagem de título/rua. Um bairro antigo e sujo continua aceito na edição,
 *   para não travar a troca de preço de um imóvel por causa do bairro dele.
 */
export async function canonizarBairroDoCadastro(
  client: Client,
  tenantId: string,
  input: string | null | undefined,
): Promise<string | null> {
  const catalogo = await catalogoBairrosOuVazio(client, tenantId)

  if (!catalogo.canonicos.length) {
    const existentes = await listNeighborhoods(client, tenantId)
    const nome = canonicalNeighborhood(input, existentes)
    if (!nome) return null
    const jaExiste = existentes.some((e) => slugify(e) === slugify(nome))
    const erro = jaExiste ? null : erroBairroNovo(nome)
    if (erro) throw createError({ statusCode: 422, statusMessage: erro })
    return nome
  }

  const r = resolverBairro(input, catalogo)
  if (r.tipo === 'vazio') return null
  if (r.tipo === 'existente') return r.bairro.name

  const erro = erroBairroNovo(r.name)
  if (erro) throw createError({ statusCode: 422, statusMessage: erro })
  // Grafia de exibição já no canônico: "BELA VISTA NOVA" digitado em caixa alta
  // seria a grafia de todos os imóveis seguintes daquele bairro.
  return (await criarBairroCanonico(client, tenantId, { name: displayNeighborhood(r.name), slug: r.slug })).name
}
