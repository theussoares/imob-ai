/**
 * SPIKE (Task 12 de vistorias) — descartável. Mede, no Chromium do Playwright, se o /gestao abre
 * sem rede depois de instalado o service worker.
 *
 *   node spike/offline/medir.mjs <origem-publica> [<origem-do-painel>]
 *   ex.: node spike/offline/medir.mjs http://tres-lagoas.localhost:3100 http://painel.tres-lagoas.localhost:3100
 *
 * "Fechar o app" = fechar o contexto persistente e abrir outro sobre o MESMO diretório de perfil, já
 * offline. É o mais perto de "matar o app e reabrir em modo avião" que dá para automatizar: o SW e
 * o Cache Storage sobrevivem no disco, a memória da página não.
 */
import { createRequire } from 'node:module'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { chromium } = require('@playwright/test')

const origem = process.argv[2]
const painel = process.argv[3]
if (!origem) throw new Error('uso: medir.mjs <origem-publica> [<origem-do-painel>]')

const perfil = mkdtempSync(join(tmpdir(), 'spike-offline-'))
const resultado = {}
const abrir = () => chromium.launchPersistentContext(perfil, { headless: true })

async function estado(page) {
  return page.evaluate(async () => ({
    url: location.pathname,
    controlado: !!navigator.serviceWorker?.controller,
    registros: (await navigator.serviceWorker?.getRegistrations())?.map((r) => r.scope) ?? [],
    manifest: document.querySelector('link[rel=manifest]')?.getAttribute('href') ?? null,
    spike: document.querySelector('[data-spike=vistoria]')
      ? {
          rede: document.querySelector('[data-spike=rede]')?.textContent,
          controlado: document.querySelector('[data-spike=controlado]')?.textContent,
          escopo: document.querySelector('[data-spike=escopo]')?.textContent,
          rascunho: document.querySelector('[data-spike=rascunho]')?.value,
          aberturas: document.querySelector('[data-spike=aberturas]')?.textContent,
        }
      : null,
    titulo: document.title,
    texto: document.body?.innerText?.slice(0, 120),
  }))
}

async function tentar(page, url) {
  try {
    const r = await page.goto(url, { waitUntil: 'load', timeout: 15000 })
    await page.waitForTimeout(3500) // abertura animada do gestão + montagem
    return { status: r?.status() ?? null, deSW: r?.fromServiceWorker() ?? null, ...(await estado(page)) }
  } catch (e) {
    return { erro: String(e.message).split('\n')[0] }
  }
}

// 1) Com rede: site público primeiro — nada de SW nem manifest.
let ctx = await abrir()
let page = ctx.pages()[0] ?? (await ctx.newPage())
const logs = []
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`))
resultado.publicoHome = await tentar(page, `${origem}/`)

// 2) Com rede: abre o /gestao (instala o SW), recarrega para ficar controlado, digita um rascunho.
resultado.gestaoPrimeira = await tentar(page, `${origem}/gestao/vistorias/v-001`)
await page.evaluate(() => navigator.serviceWorker.ready)
resultado.gestaoRecarregada = await tentar(page, `${origem}/gestao/vistorias/v-001`)
await page.fill('[data-spike=rascunho]', 'Parede com mancha perto da janela')

// Instalabilidade e manifest, pelo próprio Chrome (o mesmo dado da aba Application do DevTools).
const cdp = await ctx.newCDPSession(page)
resultado.instalabilidade = await cdp.send('Page.getInstallabilityErrors').catch((e) => String(e))
resultado.manifest = await cdp.send('Page.getAppManifest').then((m) => ({ url: m.url, erros: m.errors, parsed: m.manifest ? JSON.parse(m.manifest.match(/\{[\s\S]*/)?.[0] ?? 'null') : null })).catch(() => null)
const manifestJson = await page.evaluate(async (u) => (await fetch(u)).json(), '/gestao/manifest.webmanifest').catch((e) => String(e))
resultado.manifestServido = manifestJson

// Depois de visitar o /gestao, a home do site continua fora do SW.
resultado.publicoHomeDepois = await tentar(page, `${origem}/`)
await ctx.close()

// 3) "Mata o app", modo avião, reabre.
ctx = await abrir()
await ctx.setOffline(true)
page = ctx.pages()[0] ?? (await ctx.newPage())
page.on('console', (m) => logs.push(`offline ${m.type()}: ${m.text()}`))
resultado.offlineStartUrl = await tentar(page, `${origem}/gestao/vistorias`)
resultado.offlineVistoriaVisitada = await tentar(page, `${origem}/gestao/vistorias/v-001`)
resultado.offlineVistoriaNuncaVisitada = await tentar(page, `${origem}/gestao/vistorias/v-999`)
resultado.offlineOutraRotaGestao = await tentar(page, `${origem}/gestao/locacao`)
// Navegação pelo roteador do cliente, sem nova requisição de documento.
await page.goto(`${origem}/gestao/vistorias`, { timeout: 15000 }).catch(() => {})
await page.waitForTimeout(3500)
const link = page.locator('a[href="/gestao/vistorias/v-002"]')
if (await link.count()) {
  await link.click()
  await page.waitForTimeout(1500)
  resultado.offlineNavegacaoCliente = await estado(page)
}
resultado.offlinePublicoHome = await tentar(page, `${origem}/`)
await ctx.close()

// 4) Painel: o mesmo sw.js com escopo `/` não pode passar a servir o shell do gestão no /admin.
if (painel) {
  ctx = await abrir()
  page = ctx.pages()[0] ?? (await ctx.newPage())
  resultado.painel = await tentar(page, `${painel}/admin`)
  await page.evaluate(() => navigator.serviceWorker?.ready).catch(() => {})
  resultado.painelRecarregado = await tentar(page, `${painel}/admin`)
  await ctx.close()
}

resultado.console = logs.filter((l) => /pwa|error|warn/i.test(l)).slice(0, 30)
console.log(JSON.stringify(resultado, null, 2))
