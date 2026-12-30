/**
 * O que `ver.mjs` e `gravar.mjs` têm em comum: onde a homologação abre, em que
 * telas, e como entrar nos painéis.
 *
 * O endereço é fixo em localhost de propósito: com URL por parâmetro, um agent
 * acabaria apontando para o preview da Vercel, que usa o banco dos clientes, e o
 * print de um cliente iria parar num PR público.
 */
export const BASE = 'http://localhost:3100'
export const TELAS = [
  { nome: 'celular', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  { nome: 'computador', viewport: { width: 1280, height: 800 } },
]
export const ESCONDER_DEVTOOLS = '#nuxt-devtools-container, [id^="nuxt-devtools"] { display: none !important; }'

export async function entrar(page, slug, painel) {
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

/**
 * Espera a tela parar de mexer: a abertura do `/gestao` sair e dois prints
 * seguidos iguais. `networkidle` não basta, porque a abertura cobre a tela já
 * carregada; e só comparar prints também não, porque com movimento reduzido ela
 * fica parada e passa por tela pronta. Desiste em 10 s: tela com animação
 * contínua nunca fica igual.
 */
export async function assentar(page) {
  await page.addStyleTag({ content: ESCONDER_DEVTOOLS })
  await page.locator('.gestao-splash').waitFor({ state: 'detached', timeout: 20_000 })
  let antes = null
  for (const fim = Date.now() + 10_000; Date.now() < fim; ) {
    const agora = await page.screenshot()
    if (antes?.equals(agora)) return
    antes = agora
    await page.waitForTimeout(250)
  }
}
