/**
 * A validação inteira num comando: o que o CI roda em todo PR e o que o agent
 * verificador lê. Um lugar só, para "passou aqui" e "passou no CI" quererem
 * dizer a mesma coisa.
 *
 *   pnpm verify                 tudo (minutos)
 *   pnpm verify typecheck test  só o rápido, sem Docker
 *   pnpm verify e2e             uma etapa
 *
 * ⚠️ `e2e` e `build` REMONTAM a homologação (`hmg zerar`): banco que já estava de
 * pé pode não ter a migration do PR, e o verde seria sobre outra estrutura.
 *
 * O log de cada etapa fica em `.verify/`, e a tabela do final é para colar no PR.
 */
import { spawn } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const LOGS = '.verify'

/** A dispensa do 2º fator (`server/utils/gestao-homologacao.ts`) não pode existir no que vai ao ar. */
export function arquivosComAtalho(raiz) {
  return readdirSync(raiz, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.m?js$/.test(f.name))
    .map((f) => join(f.parentPath, f.name))
    .filter((f) => readFileSync(f, 'utf8').includes('NUXT_GESTAO_SEM_SEGUNDO_FATOR'))
}

function conferirBuild() {
  if (!existsSync('.output/server')) throw new Error('o build não gerou .output/server')
  const achados = arquivosComAtalho('.output/server')
  if (achados.length) throw new Error(`a dispensa do 2º fator do /gestao foi para o build: ${achados.join(', ')}`)
}

const ETAPAS = {
  typecheck: { comandos: [['typecheck']] },
  test: { comandos: [['test']] },
  e2e: { docker: true, comandos: [['test:e2e', '--trace', 'off', '--reporter=list']] },
  build: { docker: true, comandos: [['test:css-inline']], depois: conferirBuild },
}

const noCI = !!process.env.GITHUB_ACTIONS

function rodar(args, log) {
  return new Promise((ok, falhou) => {
    // `CI=1`: o Playwright sobe servidor próprio em vez de aproveitar um que já
    // esteja na 3100, que pode ser de outra branch.
    const p = spawn('pnpm', args, { env: { ...process.env, CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] })
    for (const saida of [p.stdout, p.stderr]) {
      saida.on('data', (d) => {
        log.write(d)
        // No CI o log do passo é o que se abre; aqui, três etapas misturadas na tela não se leem.
        if (noCI) process.stdout.write(d)
      })
    }
    p.on('error', falhou)
    p.on('close', (codigo) => (codigo === 0 ? ok() : falhou(new Error(`pnpm ${args.join(' ')} saiu com ${codigo}`))))
  })
}

async function executar(nome) {
  const inicio = Date.now()
  const log = createWriteStream(join(LOGS, `${nome}.log`))
  const etapa = ETAPAS[nome]
  let erro = ''
  try {
    for (const c of etapa.comandos) await rodar(c, log)
    etapa.depois?.()
  } catch (e) {
    erro = e.message
    log.write(`\n${erro}\n`)
  }
  log.end()
  const r = { nome, erro, segundos: Math.round((Date.now() - inicio) / 1000) }
  console.log(`${erro ? 'FALHOU' : 'ok'}  ${nome}  ${r.segundos}s${erro ? `  ${erro} (ver ${LOGS}/${nome}.log)` : ''}`)
  return r
}

async function principal(pedidas) {
  const desconhecidas = pedidas.filter((n) => !Object.hasOwn(ETAPAS, n))
  if (desconhecidas.length) throw new Error(`Etapa desconhecida: ${desconhecidas.join(', ')}. Use: ${Object.keys(ETAPAS).join(', ')}`)
  const nomes = pedidas.length ? pedidas : Object.keys(ETAPAS)
  mkdirSync(LOGS, { recursive: true })

  const rapidas = nomes.filter((n) => !ETAPAS[n].docker)
  const comDocker = nomes.filter((n) => ETAPAS[n].docker)
  const resultados = await Promise.all(rapidas.map(executar))

  if (comDocker.length) {
    const log = createWriteStream(join(LOGS, 'hmg.log'))
    try {
      await rodar(['hmg', 'zerar'], log)
      // Em sequência: `nuxt dev` e `nuxt build` escrevem na mesma pasta `.nuxt`.
      for (const n of comDocker) resultados.push(await executar(n))
    } catch (e) {
      console.log(`FALHOU  homologação  ${e.message} (ver ${LOGS}/hmg.log)`)
      for (const nome of comDocker) resultados.push({ nome, erro: 'não rodou: a homologação não subiu', segundos: 0 })
    } finally {
      log.end()
    }
  }

  console.log(`\n| Etapa | Resultado | Tempo |\n|---|---|---|`)
  for (const r of resultados) console.log(`| ${r.nome} | ${r.erro ? `falhou: ${r.erro}` : 'passou'} | ${r.segundos}s |`)
  if (resultados.some((r) => r.erro)) process.exitCode = 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
}
