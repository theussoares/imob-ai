import type { Property } from '~~/shared/models/property'
import { allCategories, categoryLabel, categorySlug } from '~~/shared/utils/category'

/**
 * O degrau do meio da trilha da ficha: Início › Imóveis à venda › este imóvel.
 *
 * Função, e não cálculo dentro do componente, porque dois lugares precisam do
 * MESMO valor: a trilha visível (de cada layout) e o BreadcrumbList do JSON-LD
 * (da página). Se divergirem, o Google lê uma hierarquia e a pessoa vê outra.
 *
 * O degrau é a página de PRETENSÃO, e não a de tipo ("Casas à venda"): a de
 * pretensão responde 200 sempre, a de tipo dá 404 abaixo do piso de inventário,
 * e saber disso aqui exigiria carregar o catálogo no SSR só para decidir um link.
 */
export function trilhaDoImovel(p: Pick<Property, 'purpose'>): { label: string; href: string } {
  const pretensao = allCategories().find((c) => c.type === null && c.purpose === p.purpose)!
  return { label: categoryLabel(pretensao), href: `/imoveis/${categorySlug(pretensao)}` }
}
