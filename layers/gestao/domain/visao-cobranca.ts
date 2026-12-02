import type { Cobranca } from './types'

/**
 * O que o perfil vê numa cobrança. Quem tem `valores` vê tudo; quem só tem `cobrancasAluguel` cobra e
 * confere, mas não vê o repasse (o que a imobiliária ganha) nem o comprovante do pagamento.
 *
 * O servidor já faz este recorte (`paraPerfil`), mas o mock guarda o modelo inteiro e entrega a todos:
 * sem repetir a regra aqui, o demo mostraria o repasse a um perfil que em produção não o vê. A tela
 * desenha SEMPRE a partir desta função, então os dois modos mostram o mesmo.
 *
 * Allowlist, não `delete`: campo novo em `Cobranca` nasce escondido até alguém listá-lo.
 * `pago.comprovante` volta vazio (o tipo exige a chave); o servidor nem a manda.
 */
export function visaoDaCobranca(c: Cobranca, veValores: boolean): Cobranca {
  if (veValores) return c
  return {
    id: c.id,
    competencia: c.competencia,
    valor: c.valor,
    vencimento: c.vencimento,
    ...(c.pago && { pago: { data: c.pago.data, comprovante: '' } }),
    ...(c.pagamentos && { pagamentos: c.pagamentos }),
    ...(c.boleto && { boleto: c.boleto }),
    ...(c.segundaVia && { segundaVia: c.segundaVia }),
    ...(c.comprovantesCliente && { comprovantesCliente: c.comprovantesCliente }),
  }
}
