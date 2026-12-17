/**
 * Lê a resposta bruta da Rede Busca guardada em `gestao_consultas.xml_cifrado`, para
 * diagnosticar um erro do uso real (ver docs/runbooks/rede-busca-diagnostico.md).
 *
 * Por que existe: testes contra a API real não são feitos — cada consulta com código 0 é
 * cobrada da imobiliária. O primeiro contato real é o uso dela, e o erro mais provável ali é
 * a resposta num formato que o parser provisório não reconhece. O log não leva o conteúdo
 * (pode ter CPF e dado de crédito); ele fica só cifrado na linha da consulta.
 *
 * Por que repete a decifragem de `server/utils/cofre.ts` em vez de importá-la: o cofre lê a
 * chave do runtime do Nitro, que não existe fora do app. O formato fica travado pelo teste
 * `test/server/consulta-resposta-script.test.ts`, que cifra pelo cofre e abre por aqui.
 *
 * Uso (a chave é a de produção — rodar só na máquina de quem investiga, nunca colar a saída
 * em ticket ou chat: ela tem o documento inteiro e o resultado de crédito):
 *
 *   NUXT_CONSULTA_ENCRYPTION_KEY=... node scripts/consulta-resposta.mjs 'v1:...'
 */
import { createDecipheriv, createHash } from 'node:crypto'
import { argv, env, exit, stderr, stdout } from 'node:process'
import { fileURLToPath } from 'node:url'

export function abrirResposta(guardado, chave) {
  const [versao, iv, tag, cifrado] = String(guardado).trim().split(':')
  if (versao !== 'v1' || !iv || !tag || !cifrado) throw new Error('formato desconhecido: esperado v1:iv:tag:cifrado')
  const d = createDecipheriv('aes-256-gcm', createHash('sha256').update(chave).digest(), Buffer.from(iv, 'base64'))
  d.setAuthTag(Buffer.from(tag, 'base64'))
  return Buffer.concat([d.update(Buffer.from(cifrado, 'base64')), d.final()]).toString('utf8')
}

if (argv[1] === fileURLToPath(import.meta.url)) {
  const chave = env.NUXT_CONSULTA_ENCRYPTION_KEY ?? ''
  if (chave.length < 32 || !argv[2]) {
    stderr.write("uso: NUXT_CONSULTA_ENCRYPTION_KEY=... node scripts/consulta-resposta.mjs 'v1:...'\n")
    exit(1)
  }
  stdout.write(abrirResposta(argv[2], chave) + '\n')
}
