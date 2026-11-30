import { agora, type Ator, type Estado, type Resultado } from './acoes.ts'
import { alterar, hojeDe, naCobranca, registrarPagamento } from './acoes-locacao.ts'
import { MOTIVO_MAX } from './analise-financeira.ts'
import { devidoDaCobranca, validarLinhaDigitavel, validarPagamento } from './cobranca.ts'
import { locacaoFinal } from './locacao-status.ts'
import type { Cobranca, ComprovanteCliente, FormaPagamentoCobranca } from './types'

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
    const linha = validarLinhaDigitavel(d.linhaDigitavel)
    if (!linha.ok) return { ok: false, erro: linha.erro }
    const digitos = linha.digitos
    const r = naCobranca(l, cobrancaId, (c) => {
      if (c.pago) return MSG_PAGA
      // O boleto trocado continua no bucket (e na tabela): apagá-lo aqui tiraria da imobiliária a prova de qual
      // boleto o cliente recebeu, e a lixeira não serviria, porque a linha segue viva. Fica anotado para o
      // expurgo do prazo de guarda (`documentosDoCliente`) achá-lo quando a locação completar 5 anos encerrada.
      const anteriores = [...(c.boleto?.anteriores ?? []), ...(c.boleto && c.boleto.documentoId !== d.documentoId ? [c.boleto.documentoId] : [])]
      const boleto = {
        documentoId: d.documentoId,
        nome: d.nome.trim(),
        ...(digitos ? { linhaDigitavel: digitos } : {}),
        anexadoEm: quando,
        anexadoPor: ator.nome,
        ...(anteriores.length ? { anteriores: [...new Set(anteriores)] } : {}),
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

// ---- Comprovante enviado pelo cliente ----

/** Conta os já decididos também: sem teto, um cliente poderia encher a cobrança de recusas. */
export const MAX_COMPROVANTES_CLIENTE = 20

const MOTIVO_MIN = 3
const MSG_JA_CONFERIDO = 'Este comprovante já foi conferido.'

const trocarComprovante = (c: Cobranca, id: string, novo: ComprovanteCliente): Cobranca => ({
  ...c,
  comprovantesCliente: c.comprovantesCliente!.map((x) => (x.id === id ? novo : x)),
})

export function enviarComprovanteCliente(
  estado: Estado,
  id: string,
  cobrancaId: string,
  d: { documentoId: string; nome: string; valor: unknown; data: string },
  cliente: Ator,
  quando = agora(),
): Resultado {
  return alterar(estado, id, cliente, quando, (l) => {
    if (!d.documentoId || !d.nome?.trim()) return { ok: false, erro: 'Escolha o arquivo do comprovante.' }
    // `forma` não é do cliente: ele só diz quanto e quando; quem aceita escolhe a forma. 'Outro' só satisfaz a validação.
    const erro = validarPagamento({ valor: d.valor as number, data: d.data, forma: 'Outro' }, hojeDe(quando))
    if (erro) return { ok: false, erro }
    const r = naCobranca(l, cobrancaId, (c) => {
      if (c.pago) return MSG_PAGA
      const lista = c.comprovantesCliente ?? []
      if (lista.some((x) => x.estado === 'pendente')) return 'Já há um comprovante em conferência para este mês.'
      if (lista.length >= MAX_COMPROVANTES_CLIENTE) return 'Limite de comprovantes deste mês atingido. Fale com a imobiliária.'
      const novo: ComprovanteCliente = {
        id: `cc-${lista.length + 1}`,
        documentoId: d.documentoId,
        nome: d.nome.trim(),
        valor: d.valor as number,
        data: d.data,
        enviadoEm: quando,
        enviadoPor: cliente.nome,
        estado: 'pendente',
      }
      return { ...c, comprovantesCliente: [...lista, novo] }
    })
    return r.ok ? { ...r, acao: `Enviou o comprovante de ${r.acao}` } : r
  })
}

/** Acha o comprovante e garante que ainda espera decisão; devolve a frase de erro caso contrário. */
function pendenteDe(estado: Estado, id: string, cobrancaId: string, comprovanteId: string): ComprovanteCliente | string {
  const c = estado.locacoes.find((x) => x.id === id)?.cobrancas.find((x) => x.id === cobrancaId)
  const cc = c?.comprovantesCliente?.find((x) => x.id === comprovanteId)
  if (!cc) return 'Comprovante não encontrado.'
  return cc.estado === 'pendente' ? cc : MSG_JA_CONFERIDO
}

/**
 * Aceitar passa por `registrarPagamento` (um só caminho de baixa: encargos, quitação, repasse) e só
 * depois marca o comprovante. São duas linhas no histórico, de propósito: a primeira é a baixa, a
 * segunda diz que ela veio do cliente. Se o pagamento for recusado nada é gravado.
 */
export function aceitarComprovanteCliente(
  estado: Estado,
  id: string,
  cobrancaId: string,
  d: { comprovanteId: string; valor: unknown; data: string; forma: string },
  ator: Ator,
  quando = agora(),
): Resultado {
  const cc = pendenteDe(estado, id, cobrancaId, d.comprovanteId)
  if (typeof cc === 'string') return alterar(estado, id, ator, quando, () => ({ ok: false, erro: cc }))
  const pago = registrarPagamento(estado, id, cobrancaId, { valor: d.valor as number, data: d.data, forma: d.forma as FormaPagamentoCobranca, comprovante: cc.nome }, ator, quando)
  if (!pago.ok) return pago
  return alterar(pago.estado, id, ator, quando, (l) => {
    const r = naCobranca(l, cobrancaId, (c) =>
      trocarComprovante(c, cc.id, { ...cc, estado: 'aceito', decididoPor: ator.nome, decididoEm: quando }))
    return r.ok ? { ...r, acao: `Aceitou o comprovante do cliente de ${r.acao}` } : r
  })
}

export function recusarComprovanteCliente(
  estado: Estado,
  id: string,
  cobrancaId: string,
  d: { comprovanteId: string; motivo: string },
  ator: Ator,
  quando = agora(),
): Resultado {
  return alterar(estado, id, ator, quando, (l) => {
    const motivo = d.motivo?.trim() ?? ''
    if (!motivo) return { ok: false, erro: 'Informe o motivo da recusa.' }
    const cc = pendenteDe(estado, id, cobrancaId, d.comprovanteId)
    if (typeof cc === 'string') return { ok: false, erro: cc }
    if (motivo.length < MOTIVO_MIN) return { ok: false, erro: `O motivo deve ter ao menos ${MOTIVO_MIN} caracteres.` }
    if (motivo.length > MOTIVO_MAX) return { ok: false, erro: `O motivo passa de ${MOTIVO_MAX} caracteres.` }
    const r = naCobranca(l, cobrancaId, (c) =>
      trocarComprovante(c, cc.id, { ...cc, estado: 'recusado', motivo, decididoPor: ator.nome, decididoEm: quando }))
    return r.ok ? { ...r, acao: `Recusou o comprovante do cliente de ${r.acao}` } : r
  })
}
