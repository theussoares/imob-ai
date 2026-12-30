/**
 * Decide se uma tag pode ir para produção. Roda em `.github/workflows/release.yml`,
 * antes de qualquer coisa ser publicada:
 *
 *   node scripts/release.mjs v1.2.0
 *
 * `v1.2.0-urgente` dispensa estar na `main`: é a saída para correção que não pode
 * esperar o caminho normal, e o nome deixa a exceção à vista no histórico.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/** Devolve o motivo da recusa, ou null. */
export function motivoParaNaoPublicar({ tag, versao, naMain }) {
  const m = /^v(\d+\.\d+\.\d+)(-urgente)?$/.exec(tag ?? '')
  if (!m) return `Tag "${tag}" fora do padrão. Use v1.2.0, ou v1.2.0-urgente.`
  // O rodapé do /gestao mostra a versão do package.json: diferente da tag, o
  // suporte procuraria o defeito na versão errada.
  if (m[1] !== versao) return `A tag diz ${m[1]} e o package.json diz ${versao}. Suba a versão na branch de release.`
  if (!m[2] && !naMain) return `O commit de ${tag} não está na main. Leve por PR, ou use ${tag}-urgente se não puder esperar.`
  return null
}

function estaNaMain() {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', 'HEAD', 'origin/main'])
    return true
  } catch {
    return false
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  const motivo = motivoParaNaoPublicar({ tag: process.argv[2], versao: version, naMain: estaNaMain() })
  if (motivo) {
    console.error(motivo)
    process.exit(1)
  }
  console.log(`${process.argv[2]} pode ser publicada.`)
}
