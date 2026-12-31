import { contrasteComBranco } from './contrast'
import type { HeaderStyle, SiteTheme } from '../models/site-theme'

/**
 * Qual logo desenhar sobre qual fundo.
 *
 * `logoUrl` tem traço para fundo claro; `logoDarkUrl`, opcional, para fundo escuro.
 * Sem a escura vale a clara, como sempre foi: nenhum site muda até alguém enviar a
 * logo nova.
 *
 * Alternativa descartada: inverter a cor por CSS (`filter: invert`). Serve para logo
 * de uma cor só e destrói a que usa a cor da marca.
 */
export type FundoDaLogo = 'claro' | 'escuro'

export interface MarcaDoTenant {
  logoUrl?: string | null
  logoDarkUrl?: string | null
  brandPrimary?: string | null
  headerStyle?: HeaderStyle
  siteTheme?: SiteTheme
}

const limpa = (v: string | null | undefined): string | null => v?.trim() || null

export function logoPorFundo(t: MarcaDoTenant | null | undefined, fundo: FundoDaLogo): string | null {
  const clara = limpa(t?.logoUrl)
  return fundo === 'escuro' ? (limpa(t?.logoDarkUrl) ?? clara) : clara
}

/**
 * A cor da marca nem sempre é escura: logo branca sobre amarelo some do mesmo jeito
 * que a preta sobre azul-marinho. 3:1 é o mínimo da WCAG para imagem; o 4,5 de
 * `CONTRASTE_MINIMO` é de texto e recusaria laranja e verde médios, onde a logo
 * branca lê bem.
 */
function fundoDaMarca(cor: string | null | undefined): FundoDaLogo {
  const contraste = cor ? contrasteComBranco(cor) : null
  return contraste !== null && contraste < 3 ? 'claro' : 'escuro'
}

export function fundoDoCabecalho(t: MarcaDoTenant | null | undefined): FundoDaLogo {
  if (t?.headerStyle === 'escuro') return 'escuro'
  return t?.headerStyle === 'marca' ? fundoDaMarca(t.brandPrimary) : 'claro'
}

/**
 * Logo do rodapé, ou `null` para seguir com o nome em texto.
 *
 * Só a escura: nenhum rodapé mostrava logo, e desenhar a clara ali mudaria o site de
 * todo cliente, para uma arte de traço escuro sobre fundo escuro.
 *
 * O rodapé da Vitrine é pintado com a cor da marca, menos no tema Alto padrão; o do
 * Portal e o do Editorial são sempre quase pretos.
 */
export function logoDoRodape(t: MarcaDoTenant | null | undefined, layout: 'vitrine' | 'portal' | 'editorial'): string | null {
  const escuro = layout !== 'vitrine' || t?.siteTheme === 'alto_padrao' || fundoDaMarca(t?.brandPrimary) === 'escuro'
  return escuro ? limpa(t?.logoDarkUrl) : null
}
