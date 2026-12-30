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
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { TETO_MB, motivoParaNaoPublicar, nomeDoPrint } from './evidencia.mjs'
import { BASE, ESCONDER_DEVTOOLS, TELAS, assentar, entrar } from './navegador.mjs'

const SAIDA = '.verify/evidencia'

const [alvo, roteiroArq] = process.argv.slice(2)
if (alvo === '--publicar') publicar()
else if (!alvo || !roteiroArq) {
  console.error('Uso: pnpm hmg:gravar <slug> <roteiro.mjs>  ou  pnpm hmg:gravar --publicar')
  process.exit(1)
} else await gravar(alvo, await import(pathToFileURL(resolve(roteiroArq)).href))

/** Aba nova (link do WhatsApp) ainda não tem frame, e o Playwright lança erro em vez de devolver null. */
function emIframe(pedido) {
  try {
    return !!pedido.frame().parentFrame()
  } catch {
    return false
  }
}

async function gravar(slug, roteiro) {
  // Antes de tudo: sem ele o roteiro inteiro roda e só quebra na hora do vídeo.
  if (spawnSync('ffmpeg', ['-version']).error) {
    console.error('Falta o ffmpeg, que monta o vídeo. Instale com: apt-get install ffmpeg (ou brew install ffmpeg)')
    process.exit(1)
  }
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
      // O roteiro recebe `page` inteira; sem isto, um endereço errado gravaria o site de um cliente.
      // Só a página: iframe também conta como navegação, e o mapa do imóvel sairia cinza.
      await contexto.route(
        (u) => u.origin !== BASE,
        (r) => (r.request().isNavigationRequest() && !emIframe(r.request()) ? r.abort() : r.fallback()),
      )
      const inicio = Date.now()
      let corte = 0
      const page = await contexto.newPage()
      await roteiro.default({
        page,
        tela: nome,
        abrir: async (rota) => {
          if (!/^\/(?!\/)/.test(rota)) throw new Error(`Rota da homologação, começando com "/": ${rota}`)
          await page.goto(`${BASE}${rota}`, { waitUntil: 'networkidle' })
          await assentar(page)
        },
        comecar: async () => {
          await page.waitForTimeout(300)
          corte = (Date.now() - inicio) / 1000
          await page.waitForTimeout(700) // um instante parado, para dar tempo de reconhecer a tela
        },
        foto: async (titulo) => {
          await page.addStyleTag({ content: ESCONDER_DEVTOOLS }) // o roteiro pode ter recarregado a página
          await page.screenshot({ path: join(SAIDA, nomeDoPrint(titulo, nome)) })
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
  const arquivos = existsSync(SAIDA) ? readdirSync(SAIDA).sort() : []
  const motivo = motivoParaNaoPublicar(branch, arquivos.map((nome) => ({ nome, bytes: statSync(join(SAIDA, nome)).size })))
  if (motivo) {
    console.error(motivo)
    process.exit(1)
  }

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
