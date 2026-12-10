import { FUSO_GESTAO, rotuloQuando } from '~~/layers/gestao/domain/fuso'

/**
 * Textos do sino de atividades da Área do Cliente. Funções puras: a folha só escolhe onde mostrar.
 *
 * O `quando` do servidor é «dd/mm/aaaa hh:mm» já no relógio de `FUSO_GESTAO`. «Hoje» e «ontem» saem
 * desse mesmo relógio (via `rotuloQuando`, como em `portal-vistoria.ts`): usar o dia do navegador
 * faria a mesma atividade mudar de «hoje» para «ontem» conforme o aparelho de quem lê.
 */

const QUANDO = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/

/** Mês por extenso sem depender de `app/utils` (`shared/` não importa de lá). `timeZone: 'UTC'` evita que o fuso da máquina vire o dia 1 em mês anterior. */
const NOME_MES = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' })

export function quandoDoSino(quando: string, agora: Date): { texto: string; datetime: string | null } {
  const m = QUANDO.exec(quando)
  if (!m) return { texto: quando, datetime: null }
  const [, d, mes, a, h, mi] = m as unknown as [string, string, string, string, string, string]
  // Com deslocamento: sem ele o `datetime` é flutuante e leitor de tela/crawler o lê no fuso de quem olha.
  // Alternativa descartada: converter para UTC («Z»), que mostraria outra hora da exibida. Fixo em -04:00
  // porque `FUSO_GESTAO` (America/Campo_Grande) não tem horário de verão desde 2019.
  const datetime = `${a}-${mes}-${d}T${h}:${mi}-04:00`

  // «Hoje» no relógio da imobiliária, não em UTC: às 23h de Campo Grande já é dia seguinte em UTC.
  const hoje = rotuloQuando(agora.toISOString(), FUSO_GESTAO).slice(0, 10)
  if (`${d}/${mes}/${a}` === hoje) return { texto: `hoje, ${h}:${mi}`, datetime }

  // Ontem por Date.UTC sobre ano/mês/dia: vira mês e ano sem depender do fuso da máquina.
  const [hd, hm, ha] = hoje.split('/').map(Number) as [number, number, number]
  const o = new Date(Date.UTC(ha, hm - 1, hd - 1))
  const ontem = `${String(o.getUTCDate()).padStart(2, '0')}/${String(o.getUTCMonth() + 1).padStart(2, '0')}/${o.getUTCFullYear()}`
  if (`${d}/${mes}/${a}` === ontem) return { texto: `ontem, ${h}:${mi}`, datetime }

  // Ano anterior mostra o ano: «28/11» sozinho, em janeiro, leria como o novembro que vem.
  return { texto: Number(a) === ha ? `${d}/${mes}` : `${d}/${mes}/${a}`, datetime }
}

/**
 * Competência «AAAA-MM» no texto da ação vira «dezembro de 2026»; mês inválido («2026-13») fica como veio.
 * O `(?!-\d)` deixa a data ISO inteira em paz: sem ele «2026-12-10» virava «dezembro de 2026-10».
 */
export function acaoDoSino(acao: string): string {
  return acao.replace(/\b(\d{4})-(0[1-9]|1[0-2])\b(?!-\d)/g, (_, a: string, m: string) =>
    `${NOME_MES.format(new Date(Date.UTC(Number(a), Number(m) - 1, 1)))} de ${a}`)
}

export function rotuloDoSino(novas: number): string {
  if (novas <= 0) return 'Atividades recentes'
  return `Atividades recentes, ${novas} ${novas === 1 ? 'nova' : 'novas'}`
}

export function fraseDasNovas(novas: number): string | null {
  if (novas <= 0) return null
  return `${novas} ${novas === 1 ? 'nova' : 'novas'} desde a última vez que você abriu, neste aparelho.`
}
