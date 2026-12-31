/**
 * Decide se uma tag pode ir para produção. Roda duas vezes em
 * `.github/workflows/release.yml`: antes do CI, para falhar cedo, e logo antes de
 * publicar, porque outra tag pode ter ido ao ar nesse meio-tempo.
 *
 *   node scripts/release.mjs v1.2.0
 *
 * `v1.2.0+urgente` dispensa estar na `main`: é a saída para correção que não pode
 * esperar o caminho normal, e o nome deixa a exceção à vista no histórico. É `+` e não
 * `-` porque, no SemVer, `1.2.0-x` é uma versão de teste, anterior à 1.2.0.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const comparar = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

/** `noAr` é a versão e o conteúdo da branch `producao`. Devolve o motivo da recusa, ou null. */
export function motivoParaNaoPublicar({ tag, versao, naMain, conteudo, noAr }) {
  const m = /^v(\d+\.\d+\.\d+)(\+urgente)?$/.exec(tag ?? '')
  if (!m) return `Tag "${tag}" fora do padrão. Use v1.2.0, ou v1.2.0+urgente.`
  // O rodapé do /gestao mostra a versão do package.json: diferente da tag, o
  // suporte procuraria o defeito na versão errada.
  if (m[1] !== versao) return `A tag diz ${m[1]} e o package.json diz ${versao}. Suba a versão na branch de release.`
  if (!m[2] && !naMain) return `O commit de ${tag} não está na main. Leve por PR, ou use ${tag}+urgente se não puder esperar.`
  // Rodar de novo uma tag velha derrubaria a versão nova, com tudo verde. Voltar
  // atrás é o Instant Rollback da Vercel, não uma tag antiga. O mesmo conteúdo passa,
  // para dar para repetir uma publicação que falhou no fim.
  const d = comparar(versao, noAr.versao)
  if (d < 0 || (d === 0 && conteudo !== noAr.conteudo)) return `A ${noAr.versao} já está em produção. Publique uma versão maior que ela.`
  return null
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

function estaNaMain() {
  try {
    git('merge-base', '--is-ancestor', 'HEAD', 'origin/main')
    return true
  } catch {
    return false
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  const noAr = { conteudo: git('rev-parse', 'origin/producao^{tree}'), versao: JSON.parse(git('show', 'origin/producao:package.json')).version }
  const motivo = motivoParaNaoPublicar({ tag: process.argv[2], versao: version, naMain: estaNaMain(), conteudo: git('rev-parse', 'HEAD^{tree}'), noAr })
  if (motivo) {
    console.error(motivo)
    process.exit(1)
  }
  console.log(`${process.argv[2]} pode ser publicada.`)
}
