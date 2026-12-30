/**
 * Grava a evidência de tela de um PR: roda um roteiro na homologação, no celular
 * e no computador, e guarda os prints pedidos e um vídeo de cada tela.
 *
 *   pnpm hmg:gravar <slug> <roteiro.mjs>
 *   pnpm hmg:gravar --publicar
 *
 * O roteiro é descartável e não vai para o repositório:
 *
 *   export const painel = 'gestao' // ou 'admin'; sem isto, abre o site público
 *   export default async ({ page, abrir, comecar, foto, tela }) => {
 *     await abrir('/gestao/imoveis/novo') // e espera a tela parar de mexer
 *     await comecar()                     // o vídeo começa aqui
 *     await foto('vazio')                 // um print com nome
 *   }
 *
 * O vídeo sai em GIF porque é o único formato que toca dentro do PR sem ninguém
 * anexar à mão: o GitHub só mostra MP4 enviado pelo navegador.
 *
 * `--publicar` guarda os arquivos num commit da própria branch e os retira no
 * seguinte. O link aponta para o primeiro, que o PR mantém vivo, e o squash leva
 * só o resultado: nada disso pesa na `develop`. Descartada a branch só de
 * evidência: exigiria do agent agendado escrever fora da branch da sessão.
 */
import { chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BASE, ESCONDER_DEVTOOLS, TELAS, entrar } from './navegador.mjs'

const SAIDA = '.verify/evidencia'
/** Acima disto o PR demora a abrir no celular, que é onde o dono aprova. */
const TETO_MB = 5

const [alvo, roteiroArq] = process.argv.slice(2)
if (alvo === '--publicar') publicar()
else if (!alvo || !roteiroArq) {
  console.error('Uso: pnpm hmg:gravar <slug> <roteiro.mjs>  ou  pnpm hmg:gravar --publicar')
  process.exit(1)
} else await gravar(alvo, await import(pathToFileURL(resolve(roteiroArq)).href))

/**
 * Espera dois prints seguidos iguais. `networkidle` não basta: os painéis abrem
 * com uma animação que cobre a tela já carregada, e o vídeo começaria nela.
 * Desiste em 10 s, porque uma tela com animação contínua nunca fica igual.
 */
async function assentar(page) {
  let antes = null
  for (const fim = Date.now() + 10_000; Date.now() < fim; ) {
    const agora = await page.screenshot()
    if (antes?.equals(agora)) return
    antes = agora
    await page.waitForTimeout(250)
  }
}

async function gravar(slug, roteiro) {
  // Só o que este comando escreveu: evidência de outra tarefa não pode ir junto.
  rmSync(SAIDA, { recursive: true, force: true })
  mkdirSync(SAIDA, { recursive: true })
  const browser = await chromium.launch()
  try {
    for (const { nome, ...tela } of TELAS) {
      const opcoes = { ...tela, locale: 'pt-BR', colorScheme: 'light' }
      // Entra num contexto à parte: o login não interessa ao vídeo.
      const antes = await browser.newContext(opcoes)
      const porta = await antes.newPage()
      await porta.goto(`${BASE}/?tenant=${slug}`)
      if (roteiro.painel) await entrar(porta, slug, roteiro.painel)
      const storageState = await antes.storageState()
      await antes.close()

      const bruto = mkdtempSync(join(tmpdir(), 'hmg-gravar-'))
      const contexto = await browser.newContext({ ...opcoes, storageState, recordVideo: { dir: bruto, size: tela.viewport } })
      const inicio = Date.now()
      let corte = 0
      const page = await contexto.newPage()
      const limpar = () => page.addStyleTag({ content: ESCONDER_DEVTOOLS })
      await roteiro.default({
        page,
        tela: nome,
        abrir: async (rota) => {
          if (!/^\/(?!\/)/.test(rota)) throw new Error(`Rota da homologação, começando com "/": ${rota}`)
          await page.goto(`${BASE}${rota}`, { waitUntil: 'networkidle' })
          await limpar()
          await assentar(page)
        },
        comecar: async () => {
          await page.waitForTimeout(300)
          corte = (Date.now() - inicio) / 1000
          await page.waitForTimeout(700) // um instante parado, para dar tempo de reconhecer a tela
        },
        foto: async (titulo) => {
          await limpar()
          await page.screenshot({ path: join(SAIDA, `${titulo.replace(/[^\w-]+/g, '-')}-${nome}.png`) })
        },
      })
      await page.waitForTimeout(1200) // o último quadro precisa dar tempo de ler
      const video = page.video()
      await contexto.close()
      const gif = join(SAIDA, `video-${nome}.gif`)
      const largura = Math.min(tela.viewport.width, 960)
      execFileSync('ffmpeg', [
        '-v', 'error', '-y', '-ss', String(corte), '-i', await video.path(),
        '-vf', `fps=8,scale=${largura}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`,
        gif,
      ])
      rmSync(bruto, { recursive: true, force: true })
    }
  } finally {
    await browser.close()
  }
  for (const f of readdirSync(SAIDA)) {
    const mb = statSync(join(SAIDA, f)).size / 1024 / 1024
    console.log(`${join(SAIDA, f)} · ${mb.toFixed(1)} MB${mb > TETO_MB ? ' · GRANDE DEMAIS: encurte o roteiro' : ''}`)
  }
}

function publicar() {
  const git = (args, env) => execFileSync('git', args, { encoding: 'utf8', env: { ...process.env, ...env } }).trim()
  const branch = git(['branch', '--show-current'])
  if (!branch || ['main', 'develop'].includes(branch)) throw new Error(`Evidência vai na branch do PR, não em "${branch || 'HEAD solto'}".`)
  const arquivos = readdirSync(SAIDA).sort()
  const grandes = arquivos.filter((f) => statSync(join(SAIDA, f)).size > TETO_MB * 1024 * 1024)
  if (!arquivos.length || grandes.length) throw new Error(grandes.length ? `Acima de ${TETO_MB} MB: ${grandes.join(', ')}` : 'Nada gravado.')

  // Índice à parte: não toca nos arquivos da pasta nem no que estiver em stage.
  const tmp = mkdtempSync(join(tmpdir(), 'hmg-indice-'))
  const env = { GIT_INDEX_FILE: join(tmp, 'index') }
  const pai = git(['rev-parse', 'HEAD'])
  const assinatura = git(['log', '-1', '--format=%(trailers)'])
  const mensagem = (t) => [t, assinatura].filter(Boolean).join('\n\n')
  git(['read-tree', pai], env)
  for (const f of arquivos) {
    const blob = git(['hash-object', '-w', join(SAIDA, f)])
    git(['update-index', '--add', '--cacheinfo', `100644,${blob},evidencia/${f}`], env)
  }
  const com = git(['commit-tree', git(['write-tree'], env), '-p', pai, '-m', mensagem('docs: evidência de tela do PR')])
  const sem = git(['commit-tree', `${pai}^{tree}`, '-p', com, '-m', mensagem('docs: retira a evidência, que fica no commit anterior')])
  git(['update-ref', `refs/heads/${branch}`, sem, pai])
  rmSync(tmp, { recursive: true, force: true })

  const repo = git(['remote', 'get-url', 'origin']).replace(/\.git$/, '').split(/[/:]/).slice(-2).join('/')
  const link = (f) => `https://raw.githubusercontent.com/${repo}/${com}/evidencia/${encodeURIComponent(f)}`
  const largura = (f) => (f.includes('-celular.') ? 300 : 720)
  console.log(`Falta o \`git push\`. Cole na Evidência do PR:\n`)
  for (const f of arquivos.sort((a, b) => Number(b.endsWith('.gif')) - Number(a.endsWith('.gif')))) {
    const nome = f.replace(/\.\w+$/, '').replace(/-/g, ' ')
    console.log(`**${nome}**\n\n<img src="${link(f)}" width="${largura(f)}" alt="${nome}">\n`)
  }
}
