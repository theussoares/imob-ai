import { agora, type Ator, type Estado, type Resultado } from './acoes.ts'
import { alterar, hojeDe, naCobranca } from './acoes-locacao.ts'
import { devidoDaCobranca } from './cobranca.ts'
import { locacaoFinal } from './locacao-status.ts'

/**
 * Boleto na cobrança e pedido de segunda via. Fica fora de `acoes-locacao.ts`
 * porque aqui a ação nasce de dois lados: o painel anexa, o cliente pede.
 * O pedido repetido devolve o MESMO estado (mesma referência): é o sinal que o
 * servidor usa para não gravar nem registrar histórico de novo.
 */

const MSG_PAGA = 'Esta cobrança já está paga.'

export function anexarBoleto(
  estado: Estado,
  id: string,
  cobrancaId: string,
  d: { documentoId: string; nome: string; linhaDigitavel?: string },
  ator: Ator,
  quando = agora(),
): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    if (!d.documentoId || !d.nome?.trim()) return { ok: false, erro: 'Escolha o arquivo do boleto.' }
    // Colar com pontos e espaços é o normal; guardamos só os números.
    // Preenchida e sem dígito ('abc') também é recusada: descartar em silêncio gravaria um boleto sem a linha que o usuário achou ter colado.
    const digitos = d.linhaDigitavel?.replace(/\D/g, '')
    if (d.linhaDigitavel?.trim() && digitos!.length !== 47 && digitos!.length !== 48) {
      return { ok: false, erro: 'A linha digitável deve ter 47 ou 48 números.' }
    }
    const r = naCobranca(l, cobrancaId, (c) => {
      if (c.pago) return MSG_PAGA
      const boleto = {
        documentoId: d.documentoId,
        nome: d.nome.trim(),
        ...(digitos ? { linhaDigitavel: digitos } : {}),
        anexadoEm: quando,
        anexadoPor: ator.nome,
      }
      // Anexar atende o pedido aberto: sem isso o cliente continuaria vendo «pedido enviado» com o boleto novo na mão.
      const { segundaVia: _atendido, ...resto } = c
      return { ...resto, boleto }
    })
    if (!r.ok) return r
    const antes = l.cobrancas.find((x) => x.id === cobrancaId)!
    const acao = antes.boleto
      ? `Substituiu o boleto de ${r.acao}${antes.segundaVia ? ' (atendeu o pedido de segunda via)' : ''}`
      : `Anexou o boleto de ${r.acao}`
    return { ...r, acao }
  })
}

export function pedirSegundaVia(estado: Estado, id: string, cobrancaId: string, cliente: Ator, quando = agora()): Resultado {
  const l = estado.locacoes.find((x) => x.id === id)
  // Encerrada fica de fora do atalho: `alterar` responde com a frase de só consulta.
  if (l && !locacaoFinal(l.status) && l.cobrancas.find((c) => c.id === cobrancaId)?.segundaVia) {
    return { ok: true, estado }
  }
  return alterar(estado, id, cliente, quando, (loc) => {
    const r = naCobranca(loc, cobrancaId, (c) => {
      if (c.pago) return MSG_PAGA
      if (!c.boleto) return 'Esta cobrança ainda não tem boleto.'
      // `devidoDaCobranca` é a fonte única de «vencida»: `situacaoCobranca` chama de `parcial` até a que ainda não venceu.
      if (!devidoDaCobranca(c, hojeDe(quando)).vencida) return 'O boleto ainda não venceu.'
      return { ...c, segundaVia: { pedidoEm: quando, pedidoPor: cliente.nome } }
    })
    return r.ok ? { ...r, acao: `Pediu a segunda via do boleto de ${r.acao}` } : r
  })
}
