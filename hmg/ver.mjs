/**
 * Abre telas na homologação e mostra o que um revisor deve olhar: print no
 * celular e no computador, mais o que dá para medir sem opinião.
 *
 *   pnpm hmg:ver demo / /imoveis
 *   pnpm hmg:ver hmg-corretor /admin/imoveis /gestao
 *
 * Existe para o agent `revisor-experiencia` gastar a atenção na tela, e não em
 * reescrever login e viewport a cada PR. Só mede; quem julga é quem olha o print.
 *
 * O endereço é fixo em localhost de propósito: com URL por parâmetro, um agent
 * acabaria apontando para o preview da Vercel, que usa o banco dos clientes.
 */
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const BASE = 'http://localhost:3100'
const SAIDA = '.verify/telas'
const TELAS = [
  { nome: 'celular', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  { nome: 'computador', viewport: { width: 1280, height: 800 } },
]

const [slug, ...rotas] = process.argv.slice(2)
if (!slug || !rotas.length || rotas.some((r) => !r.startsWith('/') || r.startsWith('//'))) {
  console.error('Uso: pnpm hmg:ver <slug> </rota> [/rota...]')
  process.exit(1)
}

/** Roda na página. Devolve só o que é defeito em qualquer desenho; gosto fica com o revisor. */
function medir(celular) {
  const visivel = (el) => {
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[aria-hidden="true"], [inert]')
  }
  const quem = (el) => {
    const texto = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)
    const onde = el.id ? `#${el.id}` : `.${String(el.getAttribute('class') ?? '').slice(0, 50)}`
    return `<${el.tagName.toLowerCase()}> ${texto ? `"${texto}"` : onde}`
  }
  const rotulado = (el) =>
    [...(el.getAttribute('aria-labelledby') ?? '').split(/\s+/)].some((id) => id && document.getElementById(id)?.textContent?.trim()) ||
    !!el.getAttribute('aria-label')?.trim() ||
    !!el.getAttribute('title')?.trim()
  const comNome = (el) =>
    rotulado(el) || !!el.textContent?.trim() || !!el.querySelector('img[alt]:not([alt=""]), svg[aria-label], svg title')
  const achados = []
  const sobra = document.documentElement.scrollWidth - document.documentElement.clientWidth
  if (sobra > 1) achados.push(`rolagem lateral de ${sobra}px`)
  const interativos = [...document.querySelectorAll('button, a[href], [role="button"]')].filter(visivel)
  for (const el of interativos) if (!comNome(el)) achados.push(`sem nome para leitor de tela: ${quem(el)}`)
  for (const el of document.querySelectorAll('input:not([type=hidden]), select, textarea')) {
    if (visivel(el) && !rotulado(el) && !el.labels?.length) achados.push(`campo sem rótulo: ${quem(el)}`)
  }
  for (const el of document.querySelectorAll('img:not([alt])')) if (visivel(el)) achados.push(`imagem sem alt: ${quem(el)}`)
  if (celular) {
    // 24px é o mínimo da WCAG 2.2 (2.5.8). Link no meio de frase é exceção da própria regra.
    for (const el of interativos) {
      const r = el.getBoundingClientRect()
      if (getComputedStyle(el).display !== 'inline' && (r.width < 24 || r.height < 24)) {
        achados.push(`alvo de toque de ${Math.round(r.width)}x${Math.round(r.height)}px: ${quem(el)}`)
      }
    }
  }
  return [...new Set(achados)]
}

async function entrar(page, painel) {
  await page.goto(`${BASE}/${painel}/login`, { waitUntil: 'networkidle' })
  const enviar = page.locator('button[type=submit]').first()
  // Preenche de novo enquanto o botão não libera: o que se digita antes de a
  // página hidratar some, e no primeiro acesso o Vite ainda está compilando.
  for (let i = 0; i < 20; i++) {
    await page.locator('input[type=email]').fill('')
    await page.locator('input[type=email]').fill(`admin@${slug}.invalid`)
    await page.locator('input[type=password]').fill('')
    await page.locator('input[type=password]').fill('homologacao-local')
    // O desafio simulado do /gestao; sem chave do Turnstile, é só um clique.
    const robo = page.getByTestId('captcha-caixa')
    if ((await robo.isVisible()) && (await robo.getAttribute('aria-checked')) !== 'true') await robo.click()
    await page.waitForTimeout(800)
    if (await enviar.isEnabled()) break
  }
  await enviar.click({ timeout: 5_000 })
  await page.waitForURL((u) => !u.pathname.endsWith('/login'), { timeout: 30_000 })
}

mkdirSync(SAIDA, { recursive: true })
const browser = await chromium.launch()
try {
  for (const { nome, ...tela } of TELAS) {
    const contexto = await browser.newContext({ ...tela, locale: 'pt-BR', colorScheme: 'light', reducedMotion: 'reduce' })
    const page = await contexto.newPage()
    await page.goto(`${BASE}/?tenant=${slug}`)
    for (const painel of ['admin', 'gestao']) {
      if (rotas.some((r) => r === `/${painel}` || r.startsWith(`/${painel}/`))) await entrar(page, painel)
    }
    let erros = []
    page.on('pageerror', (e) => erros.push(`erro de script: ${e.message}`))
    page.on('console', (m) => {
      // Recurso de fora (medição da Vercel) falha onde a rede é fechada e não diz nada sobre a tela.
      const fora = /^Failed to load resource/.test(m.text()) && !m.location().url.startsWith(BASE)
      if (m.type() === 'error' && !fora) erros.push(`console: ${m.text().slice(0, 200)}`)
    })
    for (const rota of rotas) {
      erros = []
      const resposta = await page.goto(`${BASE}${rota}`, { waitUntil: 'networkidle' })
      // Os painéis abrem com uma animação sem texto; sem esta espera o print sai dela.
      await page.waitForFunction(() => document.body.innerText.trim().length > 20, null, { timeout: 20_000 })
      await page.waitForLoadState('networkidle')
      await page.addStyleTag({ content: '#nuxt-devtools-container, [id^="nuxt-devtools"] { display: none !important; }' })
      const arquivo = join(SAIDA, `${slug}${rota.replace(/[^\w-]+/g, '_')}-${nome}.png`)
      await page.screenshot({ path: arquivo, fullPage: true })
      const achados = [...(await page.evaluate(medir, nome === 'celular')), ...new Set(erros)]
      const final = new URL(page.url()).pathname
      console.log(`\n${rota} · ${nome} · HTTP ${resposta?.status()}${final === rota.split('?')[0] ? '' : ` · foi para ${final}`}\n  ${arquivo}`)
      console.log(achados.length ? achados.map((a) => `  - ${a}`).join('\n') : '  nada medido fora do lugar')
    }
    await contexto.close()
  }
} finally {
  await browser.close()
}
