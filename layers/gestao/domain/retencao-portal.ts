import { PORTAL_ACESSO_DIAS_APOS_FIM, PORTAL_AVISO_FIM_ACESSO_DIAS, PORTAL_RETENCAO_ANOS } from '~~/shared/models/portal'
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

/** Último dia em que o cliente ainda entra (a comparação do corte é estrita, então este dia ainda conta). */
export const disponivelAtePortal = (encerradaEm: string): string => somarDias(encerradaEm, PORTAL_ACESSO_DIAS_APOS_FIM)

/**
 * Faixa de `encerradaEm`, inclusiva nas duas pontas, das locações que hoje estão a `PORTAL_AVISO_FIM_ACESSO_DIAS`
 * dias ou menos do fim do acesso e ainda entram. O início é o próprio `corteAcessoPortal`: derivar dele, em vez de
 * recalcular, impede que o aviso e o bloqueio divirjam e avisem quem já perdeu o acesso.
 */
export function janelaAvisoFimAcesso(agora: Date): { de: string; ate: string } {
  return {
    de: corteAcessoPortal(agora),
    ate: somarDias(hojeNoPainel(agora), -(PORTAL_ACESSO_DIAS_APOS_FIM - PORTAL_AVISO_FIM_ACESSO_DIAS)),
  }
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
 * Encerramento presumido da locação que parou antes do contrato (`paradasAntesDoContrato`): o fim é o dia da
 * última gravação, no fuso do painel, e o prazo de guarda conta dali — o mesmo que contaria se alguém tivesse
 * encerrado a proposta no dia em que ela parou. Status vira `Encerrada` para o painel não mostrar como em
 * andamento uma proposta que o sistema já trata como finda; o histórico diz que foi presumido, e por quê.
 *
 * Descartado: contar do dia em que o cron achou a locação (`hoje`). Somaria 5 anos de guarda a 5 anos de
 * silêncio, e o dado de quem só fez uma proposta ficaria 10 anos, o dobro do que a política promete.
 */
export function presumirEncerramento(l: Locacao, ultimaGravacao: string, quando: string): Locacao {
  const dia = hojeISO(agoraNoFuso(new Date(ultimaGravacao)))
  const [a, m, d] = dia.split('-')
  return {
    ...l,
    status: 'Encerrada',
    encerradaEm: dia,
    updated: quando,
    hist: [{ acao: `Encerramento presumido: sem movimento desde ${d}/${m}/${a}, antes do contrato`, quem: AUTOR_EXPURGO, quando }, ...l.hist],
  }
}

/**
 * Recorte por allowlist ao contrário: sai exatamente o que o portal trouxe. Valor, vencimento, recebimentos e
 * repasse ficam — são o livro da imobiliária, não dado do cliente, e o painel continua precisando deles.
 */
function semDadosDoCliente({ boleto: _b, comprovantesCliente: _c, segundaVia: _s, ...resto }: Cobranca): Cobranca {
  return resto
}

/**
 * Ids dos documentos que o portal pendurou na locação: o boleto anexado a cada cobrança (e os que ele substituiu,
 * em `boleto.anteriores`) e os comprovantes que o cliente enviou. É por estas referências — e não pela categoria `financeiro` — que o expurgo escolhe o que
 * apagar: o comprovante de pagamento ou de repasse que o próprio painel subiu também é `financeiro`, é livro da
 * imobiliária e fica. Apagar a mais seria irreversível; guardar a mais só pede ajuste no texto da política.
 */
export function documentosDoCliente(l: Locacao): string[] {
  const ids = l.cobrancas.flatMap((c) => [
    // Os substituídos primeiro: segunda via atendida é troca de boleto, e o arquivo antigo só é achado por aqui.
    ...(c.boleto?.anteriores ?? []),
    ...(c.boleto ? [c.boleto.documentoId] : []),
    ...(c.comprovantesCliente ?? []).map((x) => x.documentoId),
  ])
  return [...new Set(ids)]
}

/**
 * Primeira gravação do expurgo: a locação sem o que identifica o cliente além do contrato, AINDA SEM
 * `expurgadaEm`, com os documentos a apagar em `expurgoDocumentos`. `expurgadaEm` só vem depois que linhas e
 * arquivos saíram (`concluirExpurgo`): marcar antes tiraria a locação da fila do cron, e uma limpeza que caísse
 * no meio (Storage fora do ar, tempo da função esgotado) deixaria os PDFs para sempre.
 *
 * Idempotente, para a retomada: rodar de novo não muda nada — a entrada do histórico só entra na primeira vez
 * (`expurgoDocumentos` ausente) e a lista de ids é somada, nunca trocada.
 *
 * Fiador fica só com o nome — o CPF vira texto vazio porque `Pessoa` exige o campo — para o histórico e o
 * contrato continuarem dizendo QUEM garantiu, sem guardar como achá-lo. Locador e locatário não mudam: são
 * as partes do contrato, que a imobiliária guarda por conta própria.
 *
 * `quando` é o rótulo `dd/mm/aaaa hh:mm` do histórico.
 */
export function tirarDadosDoCliente(l: Locacao, quando: string): Locacao {
  const primeiraVez = l.expurgoDocumentos === undefined
  return {
    ...l,
    ...(l.garantia?.fiadores && { garantia: { ...l.garantia, fiadores: l.garantia.fiadores.map((f) => ({ nome: f.nome, cpf: '' })) } }),
    cobrancas: l.cobrancas.map(semDadosDoCliente),
    expurgoDocumentos: [...new Set([...(l.expurgoDocumentos ?? []), ...documentosDoCliente(l)])],
    hist: primeiraVez ? [{ acao: MSG_EXPURGO, quem: AUTOR_EXPURGO, quando }, ...l.hist] : l.hist,
  }
}

/** Última gravação: com os arquivos apagados, a lista de pendências sai e `expurgadaEm` tira a locação da fila. */
export function concluirExpurgo(l: Locacao, hoje: string): Locacao {
  const { expurgoDocumentos: _feito, ...resto } = l
  return { ...resto, expurgadaEm: hoje }
}

/**
 * A locação depois do prazo de guarda, de uma vez (as duas gravações do cron numa só). Pura. Sem `quando`, o
 * histórico leva só o dia, em vez de uma hora inventada.
 */
export function expurgarDadosDoCliente(l: Locacao, hoje: string, quando?: string): Locacao {
  const [ano, mes, dia] = hoje.split('-')
  return concluirExpurgo(tirarDadosDoCliente(l, quando ?? `${dia}/${mes}/${ano}`), hoje)
}
