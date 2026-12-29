/**
 * Qual logo desenhar sobre qual fundo.
 *
 * Duas logos por imobiliária: `logoUrl` (traço para fundo CLARO, a que sempre existiu) e `logoDarkUrl` (para
 * fundo ESCURO, opcional). Sem a escura, sobre fundo escuro vale a clara, do jeito que o cabeçalho já a
 * desenhava antes de a escura existir. É por isso que o campo ser opcional não muda a aparência de nenhum
 * cliente: a migration 0079 não altera nenhuma tela até alguém enviar a logo nova.
 *
 * Alternativas descartadas:
 * - um campo só, invertendo a cor por CSS (`filter: invert`): serve para logo de uma cor e destrói qualquer
 *   logo que use a cor da marca;
 * - cair numa caixa branca atrás da logo clara: ficaria mais legível, mas mudaria o site de todo cliente que
 *   hoje usa cabeçalho escuro, sem ele ter pedido.
 */
export interface LogosDoTenant {
  logoUrl?: string | null
  logoDarkUrl?: string | null
}

export type FundoDaLogo = 'claro' | 'escuro'

const limpa = (v: string | null | undefined): string | null => (v && v.trim() ? v.trim() : null)

export function logoPorFundo(t: LogosDoTenant | null | undefined, fundo: FundoDaLogo): string | null {
  const clara = limpa(t?.logoUrl)
  if (fundo === 'claro') return clara
  return limpa(t?.logoDarkUrl) ?? clara
}

/** Os cabeçalhos «Cor da marca» e «Escuro» pedem logo de fundo escuro; só o «Claro» pede a clara. */
export const fundoDoCabecalho = (estilo: string | null | undefined): FundoDaLogo => (estilo === 'marca' || estilo === 'escuro' ? 'escuro' : 'claro')
