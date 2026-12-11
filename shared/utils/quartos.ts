import type { PropertyType } from '~~/shared/models/property-type'
import { temQuartos } from '~~/shared/models/property-type'

export interface QuartosFields {
  type: PropertyType
  bedrooms: number
  suites?: number | null
}

/**
 * Quantos quartos o imóvel ANUNCIA: os quartos, ou as suítes quando quartos
 * ficou em zero.
 *
 * Existe por causa do VD-102 da Olmi (11/12): três suítes, quartos zerado. A
 * ficha mostrava as suítes, mas o slug, o título da busca, o JSON-LD e o
 * llms.txt liam só `bedrooms` e anunciavam uma casa de alto padrão sem quarto.
 *
 * Descartado: somar quartos + suítes. No cadastro, suíte é um tipo de quarto (o
 * `/gestao` recusa suítes acima de quartos), então a soma contaria a mesma
 * suíte duas vezes em todo cadastro bem preenchido.
 *
 * Tipo sem quarto (terreno, sala) devolve 0 mesmo com número gravado: em
 * produção há terreno com `suites: 400`, a metragem digitada no campo errado.
 */
export function quartosEfetivos(p: QuartosFields): number {
  if (!temQuartos(p.type)) return 0
  return p.bedrooms > 0 ? p.bedrooms : Math.max(0, p.suites ?? 0)
}
