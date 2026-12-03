/**
 * Refaz os prints do painel de gestão e da Área do Cliente usados na landing
 * (seção #gestao de app/components/MoradiLanding.vue).
 *
 * Script separado do `prints-landing.mjs` porque o servidor é outro: estas
 * telas só abrem sem banco em `pnpm dev:gestao` (mocker + acesso rápido de
 * demonstração), enquanto o catálogo precisa do tenant demo de verdade. Juntar
 * os dois num script só obrigaria a subir o modo gestão para refazer um print
 * do catálogo, e o mocker não serve o catálogo.
 *
 * Os dados são o seed fictício do layer gestao (layers/gestao/domain/*-seed.ts):
 * nenhum nome, CPF ou contrato de cliente real. Print do painel de um cliente
 * de verdade não entra na landing, nem borrado: o seed existe justamente para
 * a demonstração não depender de dado de ninguém.
 *
 * Uso, com `pnpm dev:gestao` de pé:
 *
 *   node scripts/prints-gestao-landing.mjs                  # http://localhost:3000
 *   OUT_DIR=/tmp/antes node scripts/prints-gestao-landing.mjs   # não toca public/
 *
 * Mesma regra do outro script: as dimensões de saída são as do `<img>` da
 * landing. Mudou aqui, muda lá.
 */
import { chromium } from '@playwright/test'
import sharp from 'sharp'

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const OUT = process.env.OUT_DIR
  ? new URL(`file://${process.env.OUT_DIR.replace(/\/?$/, '/')}`)
  : new URL('../public/moradi/', import.meta.url)

/** Locação ativa do seed: é a que tem etapas concluídas, aviso de atraso e histórico para mostrar. */
const LOCACAO = process.env.LOCACAO || 'L-2026-0001'

// Devtools do Nuxt sai no print do dev server; o resto é a tela como ela é.
const SEM_DEVTOOLS = '#nuxt-devtools-container, [id^="nuxt-devtools"] { display: none !important; }'

/**
 * Tema claro fixo: o painel segue o `prefers-color-scheme` do sistema, e um
 * print feito numa máquina em modo escuro destoaria do resto da landing sem
 * ninguém ter decidido isso.
 */
async function contexto(browser, { width, height, scale, mobile = false }) {
  return browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    isMobile: mobile,
    hasTouch: mobile,
    locale: 'pt-BR',
    colorScheme: 'light',
    // Sem movimento, a Área do Cliente pula a abertura animada (PortalAbertura.vue)
    // e o print sai da tela, não da casinha no meio da animação.
    reducedMotion: 'reduce',
  })
}

/** Entra pelo «Acesso rápido» como Dono, o perfil que enxerga todas as telas. */
async function entrarComoDono(page) {
  await page.goto(`${BASE}/gestao/login`, { waitUntil: 'networkidle' })
  // O radio só responde depois da hidratação; clicar antes não marca nada.
  await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__)
  await page.locator('[data-testid="perfil-dono"]').check()
  await page.locator('[data-testid="entrar"]').click()
  await page.waitForURL(/\/gestao(\/|$)/)
}

/**
 * `pronto` é um texto que só existe com a tela montada. O /gestao é SPA: o
 * `networkidle` chega ainda com o splash de carregamento, e foi ele que saiu no
 * primeiro print.
 */
async function abrir(page, caminho, pronto) {
  await page.goto(`${BASE}${caminho}`, { waitUntil: 'networkidle' })
  await page.getByText(pronto, { exact: false }).first().waitFor({ state: 'visible' })
  // A tela monta POR BAIXO da abertura dos prédios, que segura 2,7 s de
  // propósito (plugins/gestao-splash.client.ts): o texto já está «visível» para
  // o Playwright enquanto o print ainda sairia com o splash por cima.
  await page.locator('.gestao-splash').waitFor({ state: 'detached' })
  await page.addStyleTag({ content: SEM_DEVTOOLS })
  await page.evaluate(() => document.fonts.ready)
  // A entrada do painel (`gestao-entrando`) é um fade curto; o print no meio dele sai lavado.
  await page.waitForTimeout(700)
}

async function salvar(buf, arquivo, { width, height }) {
  const destino = new URL(`${arquivo}.webp`, OUT)
  await sharp(buf).resize(width, height, { fit: 'cover', position: 'top' }).webp({ quality: 74, effort: 6 }).toFile(destino.pathname)
  console.log(`✓ ${arquivo}.webp (${width}x${height})`)
}

const browser = await chromium.launch()
try {
  // Painel: 1280x800 a 1400/1280 = 1400x875 (o notebook), e as três telas
  // menores a 1200/1280 = 1200x750. A janela de 1280 é a de um notebook comum:
  // mais larga, o painel só espalha os cards e o texto fica ilegível no tamanho
  // em que a landing mostra.
  {
    const ctx = await contexto(browser, { width: 1280, height: 800, scale: 1400 / 1280 })
    const page = await ctx.newPage()
    await entrarComoDono(page)
    await abrir(page, '/gestao', 'Precisa de atenção')
    await salvar(await page.screenshot(), 'gestao-dashboard', { width: 1400, height: 875 })
    await ctx.close()
  }
  {
    const ctx = await contexto(browser, { width: 1280, height: 800, scale: 1200 / 1280 })
    const page = await ctx.newPage()
    await entrarComoDono(page)
    for (const [caminho, arquivo, pronto] of [
      ['/gestao/vendas', 'gestao-vendas', 'Abrir processo'],
      [`/gestao/locacao/${LOCACAO}`, 'gestao-locacao', 'Progresso'],
      ['/gestao/auditoria', 'gestao-historico', 'Histórico de alterações'],
    ]) {
      await abrir(page, caminho, pronto)
      await salvar(await page.screenshot(), arquivo, { width: 1200, height: 750 })
    }
    await ctx.close()
  }

  // Área do Cliente no celular: 350x700 a 2x = 700x1400, a mesma moldura dos
  // celulares de tema. Em demonstração ela entra sem senha (ver `portalEmDemo`).
  {
    const ctx = await contexto(browser, { width: 350, height: 700, scale: 2, mobile: true })
    const page = await ctx.newPage()
    await abrir(page, '/area-cliente', 'Próximo aluguel')
    await salvar(await page.screenshot(), 'area-cliente', { width: 700, height: 1400 })
    await ctx.close()
  }
} finally {
  await browser.close()
}
