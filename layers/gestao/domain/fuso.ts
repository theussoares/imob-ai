/**
 * Fuso único do painel de gestão.
 *
 * Havia três relógios: a venda gravava a hora em UTC (o servidor roda em UTC), a locação
 * em UTC-3 fixo e a consulta/lixeira em «America/Sao_Paulo». O mesmo minuto aparecia
 * com horas diferentes na venda e na locação. Agora tudo (histórico, «hoje», rótulos de
 * consulta e de documento) passa por este fuso. Os instantes continuam guardados em UTC
 * (`updated_at`, `quando` das tabelas); só o RÓTULO do histórico, que é texto
 * «dd/mm/aaaa hh:mm», é gravado já no relógio deste fuso.
 *
 * Por tenant ainda não: a imobiliária atendida hoje fica em Campo Grande (UTC-4). Quando
 * houver cliente em outro fuso, isto vira coluna de `tenants`/config. Alternativa
 * descartada: usar o fuso do navegador — o histórico é compartilhado e gravado pelo
 * servidor, dois usuários veriam horas diferentes para o mesmo evento.
 */
export const FUSO_GESTAO = 'America/Campo_Grande'

/**
 * `Date` cujos getters locais mostram o relógio de `fuso`. As funções do domínio
 * (`agora()`, `hojeISO()`) formatam com getters locais; o servidor roda em UTC.
 */
export function agoraNoFuso(agora: Date = new Date(), fuso: string = FUSO_GESTAO): Date {
  return new Date(agora.toLocaleString('en-US', { timeZone: fuso }))
}

/** ISO (instante) → «dd/mm/aaaa hh:mm» no relógio do fuso. */
export function rotuloQuando(iso: string, fuso: string = FUSO_GESTAO): string {
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: fuso,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso))
  const g = (t: string) => partes.find((p) => p.type === t)?.value ?? ''
  return `${g('day')}/${g('month')}/${g('year')} ${g('hour')}:${g('minute')}`
}

/**
 * «aaaa-mm-ddThh:mm» de um `<input type="datetime-local">`, lido como relógio de PAREDE do fuso, → instante.
 * O `new Date(valor)` do navegador lê no fuso da máquina: num computador em Brasília, «23:30» digitado viraria
 * 22:30 no histórico, que mostra em `FUSO_GESTAO`, e na contestação recebida no último dia isso decide se ela
 * está dentro ou fora do prazo. Duas passadas acertam o deslocamento mesmo perto de uma troca de horário.
 */
export function instanteDoRelogio(local: string, fuso: string = FUSO_GESTAO): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local)
  if (!m) return null
  const [, a, me, d, h, mi] = m.map(Number) as [number, number, number, number, number, number]
  const alvo = Date.UTC(a, me - 1, d, h, mi)
  const paredeEmUtc = (t: number) => {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: fuso, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(t))
    const g = (k: string) => Number(p.find((x) => x.type === k)?.value)
    return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'))
  }
  let t = alvo
  for (let i = 0; i < 2; i++) t = alvo - (paredeEmUtc(t) - t)
  return Number.isNaN(t) ? null : new Date(t)
}
