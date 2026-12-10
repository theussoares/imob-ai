/**
 * Versão do app mostrada no rodapé do menu do /gestao (`1.0.0 · 5d388f9`).
 *
 * Serve para uma pergunta só: «qual build está rodando neste aparelho?». O painel é instalado como PWA e
 * troca de versão por aviso (ver `app/plugins/pwa.client.ts`), então quem testa no celular precisa ver
 * se o aparelho já pegou o deploy novo. O número sozinho não responde isso (ninguém sobe a versão a
 * cada PR); o hash do commit responde.
 *
 * Roda no BUILD, dentro do `nuxt.config`: o valor fica assado no bundle, como deve, porque descreve o
 * código que foi empacotado e não o servidor que o atende. O `git` entra por parâmetro para o teste não
 * depender do repositório em que roda.
 */

/** Na Vercel o checkout é raso e sem `.git` confiável; a própria Vercel entrega o SHA nesta variável. */
export function hashCurtoDoBuild(env: Record<string, string | undefined>, git: () => string): string {
  const sha = env.VERCEL_GIT_COMMIT_SHA?.trim()
  if (sha) return sha.slice(0, 7)
  try {
    return git().trim() || 'dev'
  } catch {
    // Sem git (tarball, container de CI sem .git): `dev` diz «não sei de qual commit», em vez de quebrar o build.
    return 'dev'
  }
}

export function rotuloVersao(versao: string, hash: string): string {
  return versao ? `${versao} · ${hash}` : hash
}
