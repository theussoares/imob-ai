/**
 * O que decide se uma evidência pode ir para o PR. Separado de `gravar.mjs` para
 * ter teste sem abrir navegador: errar aqui escreve commit na branch errada ou
 * manda ao dono meia gravação como se fosse inteira.
 */
/** Acima disto o PR demora a abrir no celular, que é onde o dono aprova. */
export const TETO_MB = 5
const EXIGIDOS = ['video-celular.gif', 'video-computador.gif']

/** `arquivos` é `{ nome, bytes }[]`. Devolve o motivo da recusa, ou null. */
export function motivoParaNaoPublicar(branch, arquivos) {
  if (!branch || branch === 'main' || branch === 'develop') return `Evidência vai na branch do PR, não em "${branch || 'HEAD solto'}".`
  // O roteiro que falha no meio deixa parte dos arquivos para trás.
  const faltam = EXIGIDOS.filter((n) => !arquivos.some((a) => a.nome === n))
  if (faltam.length) return `Gravação incompleta, falta ${faltam.join(' e ')}. Rode hmg:gravar até o fim.`
  if (!arquivos.some((a) => a.nome.endsWith('.png'))) return 'Nenhum print. Chame foto() no roteiro.'
  const grandes = arquivos.filter((a) => a.bytes > TETO_MB * 1024 * 1024).map((a) => a.nome)
  return grandes.length ? `Acima de ${TETO_MB} MB: ${grandes.join(', ')}. Encurte o roteiro.` : null
}

export function nomeDoPrint(titulo, tela) {
  const limpo = titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '')
  return `${limpo || 'print'}-${tela}.png`
}
