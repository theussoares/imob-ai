import { PORTAL_ACESSO_DIAS_APOS_FIM, PORTAL_RETENCAO_ANOS } from '~~/shared/models/portal'
import { hojeISO, somarDias } from './avisos-locacao'
import { agoraNoFuso } from './fuso'
import type { Cobranca, Locacao } from './types'

/**
 * Prazos da Área do Cliente depois do fim da locação: o acesso acaba 90 dias depois do encerramento e o que
 * o cliente trouxe para a locação é apagado depois de 5 anos. Os números moram em `shared/models/portal.ts`,
 * que a política de privacidade lê.
 *
 * Os cortes são o dia de hoje NO FUSO DO PAINEL, e não em UTC: a locação foi encerrada num dia do painel
 * (`encerradaEm`), e às 22h em Campo Grande o UTC já é amanhã — o acesso acabaria uma noite antes do prometido.
 *
 * A comparação é estrita ("encerrada há MAIS de N"): no 90º dia o cliente ainda entra, e no dia em que o
 * contrato completa 5 anos de encerrado o comprovante ainda existe. ISO `aaaa-mm-dd` compara como texto.
 */

const hojeNoPainel = (agora: Date): string => hojeISO(agoraNoFuso(agora))

/** Encerrada ANTES deste dia = acesso ao portal encerrado. */
export function corteAcessoPortal(agora: Date): string {
  return somarDias(hojeNoPainel(agora), -PORTAL_ACESSO_DIAS_APOS_FIM)
}

/**
 * Encerrada ANTES deste dia = passou do prazo de guarda. Em 29/02 o corte é 28/02 de 5 anos antes, e não
 * 1º/03 (que é o que o `Date` faria): o prazo nunca encolhe.
 */
export function corteRetencaoPortal(agora: Date): string {
  const [ano, mes, dia] = hojeNoPainel(agora).split('-').map(Number) as [number, number, number]
  const alvo = ano - PORTAL_RETENCAO_ANOS
  const ultimoDia = new Date(Date.UTC(alvo, mes, 0)).getUTCDate()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${alvo}-${p(mes)}-${p(Math.min(dia, ultimoDia))}`
}

/** Sem data de encerramento não há corte: locação em curso, ou encerrada antes de o painel gravar a data. */
export const acessoPortalEncerrado = (encerradaEm: string | null | undefined, agora: Date): boolean =>
  !!encerradaEm && encerradaEm < corteAcessoPortal(agora)

export const passouDoPrazoDeGuarda = (encerradaEm: string | null | undefined, agora: Date): boolean =>
  !!encerradaEm && encerradaEm < corteRetencaoPortal(agora)

export const MSG_EXPURGO = 'Dados da Área do Cliente apagados pelo prazo de guarda'
const AUTOR_EXPURGO = 'Rotina de retenção'

/**
 * Recorte por allowlist ao contrário: sai exatamente o que o portal trouxe. Valor, vencimento, recebimentos e
 * repasse ficam — são o livro da imobiliária, não dado do cliente, e o painel continua precisando deles.
 */
function semDadosDoCliente({ boleto: _b, comprovantesCliente: _c, segundaVia: _s, ...resto }: Cobranca): Cobranca {
  return resto
}

/**
 * A locação depois do prazo de guarda, sem o que identifica o cliente além do contrato. Pura: o cron grava o
 * resultado com concorrência otimista e só então apaga os arquivos (a linha que deixa de apontar para o
 * arquivo vem antes do arquivo, como no resto do gestão).
 *
 * Fiador fica só com o nome — o CPF vira texto vazio porque `Pessoa` exige o campo — para o histórico e o
 * contrato continuarem dizendo QUEM garantiu, sem guardar como achá-lo. Locador e locatário não mudam: são
 * as partes do contrato, que a imobiliária guarda por conta própria.
 *
 * `quando` é o rótulo `dd/mm/aaaa hh:mm` do histórico; sem ele, vai só o dia, em vez de uma hora inventada.
 */
export function expurgarDadosDoCliente(l: Locacao, hoje: string, quando?: string): Locacao {
  const [ano, mes, dia] = hoje.split('-')
  const garantia = l.garantia?.fiadores
    ? { ...l.garantia, fiadores: l.garantia.fiadores.map((f) => ({ nome: f.nome, cpf: '' })) }
    : l.garantia
  return {
    ...l,
    ...(garantia && { garantia }),
    cobrancas: l.cobrancas.map(semDadosDoCliente),
    expurgadaEm: hoje,
    hist: [{ acao: MSG_EXPURGO, quem: AUTOR_EXPURGO, quando: quando ?? `${dia}/${mes}/${ano}` }, ...l.hist],
  }
}
