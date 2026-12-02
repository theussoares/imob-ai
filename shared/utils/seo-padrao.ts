import { hubDescricao, hubTitulo } from './hub-local'

/**
 * Título e descrição padrão da home, com a cidade. Reaproveita o texto do hub
 * local em vez de duplicá-lo: a home passa a disputar "imobiliária em <cidade>"
 * com o mesmo texto que o hub já sustenta, e os dois não divergem.
 *
 * `null` sem cidade: não há o que dizer de lugar, e quem chama mantém o
 * título atual (`heroTitle`) em vez de publicar "Imobiliária em ".
 */
export function homeSeoPadrao(
  t: { name: string; city: string | null; state: string | null },
  total: number
): { title: string; description: string } | null {
  const city = (t.city ?? '').trim()
  if (!city) return null
  return {
    title: hubTitulo(city, t.state),
    description: hubDescricao({ name: t.name, city, state: t.state, imoveis: total })
  }
}

/** "Casas à venda em Três Lagoas/MS". Barra e não hífen: o hífen já separa cidade e UF no título da home. */
export function listagemSeoTitulo(rotulo: string, city: string | null, state: string | null): string {
  const c = (city ?? '').trim()
  if (!c) return rotulo
  const uf = (state ?? '').trim()
  return `${rotulo} em ${c}${uf ? `/${uf}` : ''}`
}
