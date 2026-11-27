import type { Cobranca, ComprovanteCliente } from './types'

/**
 * O que o painel avisa sobre a cobrança além da situação de pagamento: boleto, pedido de segunda via
 * e comprovante do cliente esperando conferência. Função pura para a tela só desenhar: a escolha do
 * selo decide o que a imobiliária deixa de ver, e componente Vue não é montado no Vitest deste repo.
 *
 * `tom` é só a ênfase (`atencao` = pede ação de quem está no painel). A cor sai dos tokens do tema na
 * tela; cor fixa aqui quebraria o tema escuro.
 */
export interface SeloCobranca {
  chave: 'boleto' | 'segunda-via' | 'comprovante'
  rotulo: string
  tom: 'neutro' | 'atencao'
}

export const comprovantesPendentes = (c: Cobranca): ComprovanteCliente[] => (c.comprovantesCliente ?? []).filter((x) => x.estado === 'pendente')

export function selosDaCobranca(c: Cobranca): SeloCobranca[] {
  const selos: SeloCobranca[] = []
  if (c.boleto) selos.push({ chave: 'boleto', rotulo: 'Boleto anexado', tom: 'neutro' })
  // `pedidoEm` é «dd/mm/aaaa hh:mm»: o selo mostra só o dia, a hora está no histórico.
  if (c.segundaVia) selos.push({ chave: 'segunda-via', rotulo: `Segunda via pedida em ${c.segundaVia.pedidoEm.slice(0, 5)}`, tom: 'atencao' })
  if (comprovantesPendentes(c).length) selos.push({ chave: 'comprovante', rotulo: 'Comprovante a conferir', tom: 'atencao' })
  return selos
}
