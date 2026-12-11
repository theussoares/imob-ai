import type { Database } from '~~/shared/types/database.types'
import type { BairroCanonico, CatalogoBairros } from '~~/shared/utils/neighborhood'

type NeighborhoodRow = Pick<Database['public']['Tables']['neighborhoods']['Row'], 'id' | 'name' | 'slug'>
type AliasRow = Pick<Database['public']['Tables']['neighborhood_aliases']['Row'], 'alias_slug' | 'neighborhood_id'>

export const NEIGHBORHOOD_SELECT = 'id, name, slug'
export const NEIGHBORHOOD_ALIAS_SELECT = 'alias_slug, neighborhood_id'

export function toBairroCanonico(row: NeighborhoodRow): BairroCanonico {
  return { id: row.id, name: row.name, slug: row.slug }
}

export function toCatalogoBairros(bairros: NeighborhoodRow[], aliases: AliasRow[]): CatalogoBairros {
  return {
    canonicos: bairros.map(toBairroCanonico),
    aliases: aliases.map((a) => ({ aliasSlug: a.alias_slug, neighborhoodId: a.neighborhood_id })),
  }
}
