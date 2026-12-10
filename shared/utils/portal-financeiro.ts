import { rotuloQuando } from '~~/layers/gestao/domain/fuso'
import { ROTULO_SITUACAO_COBRANCA, type SituacaoCliente } from '~~/layers/gestao/domain/cobranca'
import type { CobrancaInquilino, LocacaoFiador, LocacaoProprietario } from '../models/portal-gestao'

/**
 * Regras do Financeiro da Área do Cliente: o que vem primeiro, o que cada cobrança oferece e o que o
 * formulário do comprovante sugere.
 *
 * Puras e aqui, e não dentro dos componentes, porque os testes deste repositório não montam Vue (ver
 * `vitest.config.ts`) e porque cada uma delas é dinheiro: oferecer «Enviar comprovante» numa cobrança paga
 * faz o inquilino pagar duas vezes. O servidor recusa o que não vale (a regra de verdade é do domínio, em
 * `acoes-cobranca-cliente.ts`); a tela só evita mostrar botão que daria em recusa.
 */

export const ROTULO_SITUACAO_CLIENTE: Record<SituacaoCliente, string> = { ...ROTULO_SITUACAO_COBRANCA, 'em-conferencia': 'Em conferência' }

/**
 * Símbolo ao lado do rótulo da situação: a cor sozinha não diz nada a quem não distingue vermelho de verde, e
 * o tom do selo some em impressão e em tela de sol. Alternativa descartada: ícone SVG por situação, que pede
 * texto alternativo em cada uso; o caractere acompanha o rótulo sem ajuda.
 */
export const SIMBOLO_SITUACAO_CLIENTE: Record<SituacaoCliente, string> = { atrasada: '!', aberta: '○', parcial: '◐', 'em-conferencia': '↑', paga: '✓' }

export const SIMBOLO_SITUACAO_PROPRIETARIO: Record<'paga' | 'aberta' | 'atrasada', string> = { paga: '✓', aberta: '○', atrasada: '!' }

/**
 * «Hoje» no fuso do painel, ISO. Não é `new Date().toISOString()` (UTC: depois das 20h em Campo Grande já é
 * amanhã) nem o relógio do navegador: o servidor recusa comprovante com «data futura» olhando o fuso DELE, e
 * a data sugerida no formulário não pode ser a que ele recusa.
 */
export function hojeNoFuso(d: Date = new Date()): string {
  const [dia, mes, ano] = rotuloQuando(d.toISOString()).slice(0, 10).split('/')
  return `${ano}-${mes}-${dia}`
}

/**
 * Em aberto primeiro, do vencimento mais antigo ao mais novo (a atrasada, que já corre multa, fica no topo);
 * pagas depois, do mês mais recente ao mais antigo, como consulta. Parcial e «em conferência» são em aberto:
 * enquanto a imobiliária não confere, a cobrança é devida. Copia antes de ordenar: a lista é o detalhe
 * compartilhado do `usePortalLocacao`.
 */
export function separarCobrancas(cobrancas: readonly CobrancaInquilino[]): { emAberto: CobrancaInquilino[]; historico: CobrancaInquilino[] } {
  const emAberto = cobrancas.filter((c) => c.situacao !== 'paga').sort((a, b) => a.vencimento.localeCompare(b.vencimento))
  const historico = cobrancas.filter((c) => c.situacao === 'paga').sort((a, b) => b.competencia.localeCompare(a.competencia))
  return { emAberto, historico }
}

export interface AcoesCobranca {
  boleto: boolean
  enviarComprovante: boolean
  segundaVia: boolean
}

const NENHUMA: AcoesCobranca = { boleto: false, enviarComprovante: false, segundaVia: false }

/**
 * O que a cobrança oferece ao inquilino.
 *
 * Locação encerrada: nada, nem em cobrança atrasada (o acesso de 90 dias depois do fim é para consultar; a
 * cobrança que sobrou se resolve com a imobiliária). Paga: nada, nem o boleto. «Em conferência» não abre um
 * segundo envio, que o domínio recusaria («Já há um comprovante em conferência»). Segunda via só com boleto e
 * vencimento ANTES de hoje: no dia do vencimento o boleto ainda vale, e o domínio responde «ainda não venceu».
 */
export function acoesDaCobranca(c: CobrancaInquilino, ctx: { encerrada: boolean; hoje: string }): AcoesCobranca {
  if (ctx.encerrada || c.situacao === 'paga') return NENHUMA
  return {
    boleto: !!c.boleto,
    enviarComprovante: c.situacao !== 'em-conferencia',
    segundaVia: !!c.boleto && c.vencimento < ctx.hoje,
  }
}

/**
 * A cobrança que a barra de pagamento serve: só a mais antiga em aberto, e só se ela tiver boleto e não
 * estiver em conferência. NÃO procura a seguinte quando a primeira não serve: a atrasada mais antiga é a que
 * corre multa, e pular para a próxima faria o inquilino pagar dezembro antes de novembro. Sem barra é melhor
 * que barra para a cobrança errada. `emAberto` tem de vir do mais antigo ao mais novo, como `separarCobrancas`
 * devolve.
 */
export function cobrancaDaBarra(emAberto: readonly CobrancaInquilino[], ctx: { encerrada: boolean; hoje: string }): CobrancaInquilino | null {
  const c = emAberto[0]
  if (!c || c.situacao === 'em-conferencia') return null
  return acoesDaCobranca(c, ctx).boleto ? c : null
}

export const TEXTO_SEM_BOLETO = 'A imobiliária ainda não anexou o boleto deste mês. Você recebe um e-mail quando anexar.'
export const TEXTO_SO_PDF = 'Este boleto veio só em PDF, sem a linha digitável. Baixe para pagar.'

/** Por que o cartão não mostra a linha digitável, quando devia. Paga ou encerrada: nada a avisar, nada a pagar. */
export function avisoDoBoleto(c: CobrancaInquilino, ctx: { encerrada: boolean }): string | null {
  if (ctx.encerrada || c.situacao === 'paga') return null
  if (!c.boleto) return TEXTO_SEM_BOLETO
  return c.boleto.linhaDigitavel ? null : TEXTO_SO_PDF
}

export type ComprovantePortal = CobrancaInquilino['comprovantes'][number]

/** O último enviado: a lista guarda a ordem de envio, e o recusado de antes não pode esconder o que está em conferência. */
export function comprovanteAtual(c: CobrancaInquilino): ComprovantePortal | null {
  return c.comprovantes.at(-1) ?? null
}

/** O formulário do comprovante começa com o saldo de hoje (multa e juros incluídos, o já pago descontado) e a data de hoje. */
export function preencherComprovante(c: CobrancaInquilino, hoje: string): { valor: number; data: string } {
  return { valor: c.saldo, data: hoje }
}

/**
 * 15 MB, o mesmo `LIMITE_BYTES_GESTAO_DOC` do servidor e o `file_size_limit` do bucket (0061). Repetido aqui
 * porque `server/utils` não entra no navegador; `portal-financeiro.test.ts` prende os dois no mesmo número.
 */
export const LIMITE_BYTES_COMPROVANTE = 15 * 1024 * 1024

const MIME_POR_EXTENSAO: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

const extensao = (nome: string) => /\.([a-z0-9]+)$/i.exec(nome.trim())?.[1]?.toLowerCase() ?? ''

/**
 * Triagem no aparelho, antes de pedir a URL de upload: no celular, descobrir DEPOIS de subir 40 MB de foto
 * que o limite era 15 é dado móvel jogado fora. A decisão final continua do servidor, pelos bytes.
 */
export function conferirArquivoComprovante(a: { nome: string; tamanho: number }): string | null {
  if (!MIME_POR_EXTENSAO[extensao(a.nome)]) return 'Use um arquivo PDF, JPG, PNG ou WEBP.'
  if (!(a.tamanho > 0)) return 'O arquivo está vazio. Escolha outro.'
  if (a.tamanho > LIMITE_BYTES_COMPROVANTE) return 'O arquivo passa de 15 MB. Envie uma foto ou um PDF menor.'
  return null
}

/** Mesmo critério do painel (`HttpGestaoRepository`): o tipo do navegador e, sem ele, o da extensão. */
export function mimeDoArquivo(nome: string, tipo: string): string {
  return tipo || MIME_POR_EXTENSAO[extensao(nome)] || 'application/octet-stream'
}

/** `pedidoEm` é o rótulo do histórico, «dd/mm/aaaa hh:mm»; a tela diz «pedida em dd/mm». */
export const diaMesDoPedido = (pedidoEm: string): string => pedidoEm.slice(0, 5)

// ---- Proprietário ----

type Repasse = LocacaoProprietario['repasses'][number]

/**
 * Feito: o que de fato saiu (`repassado`, congelado na quitação). Pendente: o aluguel menos a taxa, que é o
 * que vai sair; `repassado` de um pendente é o que já saiu até agora (quase sempre zero) e na tela pareceria
 * «você vai receber R$ 0,00».
 */
export function valorDoRepasse(r: Repasse): number {
  return r.feito ? r.repassado : Math.round((r.aluguel - r.taxa) * 100) / 100
}

export function extratoRepasses(repasses: readonly Repasse[]): Repasse[] {
  return [...repasses].sort((a, b) => b.competencia.localeCompare(a.competencia))
}

/** O pendente mais antigo (é o próximo a sair); sem pendente, o último feito, para o cartão não ficar vazio. */
export function proximoRepasse(repasses: readonly Repasse[]): { repasse: Repasse; pendente: boolean } | null {
  const pendente = repasses.filter((r) => !r.feito).sort((a, b) => a.competencia.localeCompare(b.competencia))[0]
  if (pendente) return { repasse: pendente, pendente: true }
  const ultimo = extratoRepasses(repasses)[0]
  return ultimo ? { repasse: ultimo, pendente: false } : null
}

type MesProprietario = LocacaoProprietario['cobrancas'][number]

export const ROTULO_SITUACAO_PROPRIETARIO: Record<MesProprietario['situacao'], string> = { paga: 'Paga', aberta: 'Em aberto', atrasada: 'Em atraso' }

export function mesesDoProprietario(cobrancas: readonly MesProprietario[]): MesProprietario[] {
  return [...cobrancas].sort((a, b) => b.competencia.localeCompare(a.competencia))
}

// ---- Fiador ----

// Montado à mão pelo mesmo motivo de `segunda-via.ts`: o Intl põe espaço sem quebra depois do `R$`.
const reais = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** O fiador responde pelo total devido, não pelo cálculo: quantos meses e quanto, sem multa e juros separados. */
export function resumoFiador(s: LocacaoFiador['situacao']): { titulo: string; detalhe: string } {
  if (s.emDia) return { titulo: 'Em dia', detalhe: 'Nenhum aluguel em atraso.' }
  const meses = s.mesesEmAtraso === 1 ? '1 mês' : `${s.mesesEmAtraso} meses`
  return { titulo: 'Em atraso', detalhe: `${meses} em atraso, ${reais(s.valorEmAtraso)} no total.` }
}
