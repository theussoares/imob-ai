/**
 * Refaz os prints do painel de gestão e da Área do Cliente usados na landing
 * (seções #gestao e #vistoria de app/components/MoradiLanding.vue).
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
 * `pronto` é um texto que só existe com a tela montada, ou um locator quando a
 * tela não tem texto fixo que a identifique. O /gestao é SPA: o `networkidle`
 * chega ainda com o splash de carregamento, e foi ele que saiu no primeiro
 * print.
 */
async function abrir(page, caminho, pronto) {
  await page.goto(`${BASE}${caminho}`, { waitUntil: 'networkidle' })
  await marcaDe(page, pronto).first().waitFor({ state: 'visible' })
  // A tela monta POR BAIXO da abertura dos prédios, que segura 2,7 s de
  // propósito (plugins/gestao-splash.client.ts): o texto já está «visível» para
  // o Playwright enquanto o print ainda sairia com o splash por cima.
  await page.locator('.gestao-splash').waitFor({ state: 'detached' })
  await page.addStyleTag({ content: SEM_DEVTOOLS })
  await page.evaluate(() => document.fonts.ready)
  // A entrada do painel (`gestao-entrando`) é um fade curto; o print no meio dele sai lavado.
  await page.waitForTimeout(700)
}

const marcaDe = (page, pronto) => (typeof pronto === 'string' ? page.getByText(pronto, { exact: false }) : pronto)

/**
 * A lista de vistorias, já com os dados: o subtítulo da página sai antes deles,
 * e o print sairia vazio. A tabela é a do notebook, os blocos os do celular;
 * cada tela esconde a outra, daí o `:visible`.
 */
const listaVistorias = (page) => page.locator('[data-testid="vistorias-tabela"]:visible, [data-testid="vistorias-blocos"]:visible')

/**
 * Abre uma tela por clique, e não por `page.goto`: as vistorias do demo vivem
 * num `useState` do navegador, semeadas com ids aleatórios a cada carga
 * (layers/gestao/domain/vistoria-demo.ts). Recarregar a página sorteia ids
 * novos, e o endereço copiado da lista cai em «Vistoria não encontrada».
 * `pronto` como em `abrir`.
 */
async function seguir(page, alvo, pronto) {
  await alvo.first().click()
  await marcaDe(page, pronto).first().waitFor({ state: 'visible' })
  await page.addStyleTag({ content: SEM_DEVTOOLS })
  await page.waitForTimeout(700)
}

/**
 * O app de campo, aberto no navegador, cobre a tela com o aviso «faça pelo
 * ícone do app» (campo.vue, `instalado`): é o aviso certo para o vistoriador e
 * o print errado para a landing, que mostra o app como ele é usado, instalado.
 * Só a consulta `display-mode: standalone` responde «sim»; o resto da tela é a
 * de sempre.
 */
function comoAppInstalado() {
  const original = window.matchMedia.bind(window)
  window.matchMedia = (q) =>
    q.includes('display-mode: standalone')
      ? { matches: true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }
      : original(q)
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

  // Vistorias. O notebook é a fila da gestão; as duas telas menores, o laudo
  // para impressão (o que vai para a assinatura) e a correção por adendo. A
  // saída em rascunho fica de fora: a comparação dela no painel conta como
  // «mudou» todo item que o seed não preencheu, e o número assusta sem dizer
  // nada. A comparação que entra é a da Área do Cliente, mais abaixo.
  {
    const ctx = await contexto(browser, { width: 1280, height: 800, scale: 1400 / 1280 })
    const page = await ctx.newPage()
    await entrarComoDono(page)
    await abrir(page, '/gestao/vistorias', listaVistorias(page))
    await salvar(await page.screenshot(), 'vistoria-lista', { width: 1400, height: 875 })
    await ctx.close()
  }
  {
    const ctx = await contexto(browser, { width: 1280, height: 800, scale: 1200 / 1280 })
    const page = await ctx.newPage()
    await entrarComoDono(page)
    await abrir(page, '/gestao/vistorias?estado=aceita', listaVistorias(page))
    // No notebook o link do laudo fica no painel lateral; o do menu «⋯» existe
    // no DOM, mas escondido (é o do celular).
    const laudo = page.locator('[data-testid="vistoria-laudo-impressao-painel"]')
    await seguir(page, page.locator('[data-testid="vistorias-linha"] a'), laudo)
    await seguir(page, laudo, 'Laudo de vistoria')
    await salvar(await page.screenshot(), 'vistoria-laudo', { width: 1200, height: 750 })
    await abrir(page, '/gestao/vistorias?estado=publicada', listaVistorias(page))
    await seguir(page, page.locator('[data-testid="vistorias-linha"] a'), 'Adendos publicados')
    await salvar(await page.screenshot(), 'vistoria-adendo', { width: 1200, height: 750 })
    await ctx.close()
  }
  {
    const ctx = await contexto(browser, { width: 350, height: 700, scale: 2, mobile: true })
    await ctx.addInitScript(comoAppInstalado)
    const page = await ctx.newPage()
    await entrarComoDono(page)
    await abrir(page, '/gestao/vistorias?estado=rascunho', listaVistorias(page))
    await seguir(page, page.locator('a[href$="/campo"]'), page.locator('[data-testid="campo-progresso"]'))
    await salvar(await page.screenshot(), 'vistoria-campo', { width: 700, height: 1400 })
    await ctx.close()
  }
  {
    const ctx = await contexto(browser, { width: 350, height: 700, scale: 2, mobile: true })
    const page = await ctx.newPage()
    const saida = page.locator('a[data-testid^="vistoria-"]').filter({ hasText: /saída/i })
    await abrir(page, '/area-cliente/vistorias', saida)
    await seguir(page, saida, page.locator('[data-testid="vistoria-aceitar"]'))
    await salvar(await page.screenshot(), 'vistoria-cliente', { width: 700, height: 1400 })
    await ctx.close()
  }

  // Área do Cliente no celular: 350x700 a 2x = 700x1400, a mesma moldura dos
  // celulares de tema. Em demonstração ela entra sem senha (ver `portalEmDemo`).
  {
    const ctx = await contexto(browser, { width: 350, height: 700, scale: 2, mobile: true })
    const page = await ctx.newPage()
    await abrir(page, '/area-cliente', page.locator('[data-testid^="atalho-"]'))
    await salvar(await page.screenshot(), 'area-cliente', { width: 700, height: 1400 })
    await ctx.close()
  }
} finally {
  await browser.close()
}
