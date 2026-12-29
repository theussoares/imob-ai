import { existsSync } from 'node:fs'
import { defineConfig } from '@playwright/test'
import { exigirLocal } from './hmg/local.mjs'

// `.env.hmg`, e não `.env`: o `.env` de desenvolvimento aponta para o banco dos
// clientes, e esta suíte cria e apaga imobiliária. Quem gera o arquivo é
// `pnpm hmg subir`. Lido aqui porque o Playwright roda fora do app e precisa da
// service role para provisionar; `loadEnvFile` é do Node 22 e evita o `dotenv`.
if (!existsSync('.env.hmg')) throw new Error('Falta o .env.hmg. Rode `pnpm hmg subir` antes do E2E.')
process.loadEnvFile('.env.hmg')
// `loadEnvFile` não sobrescreve o que o terminal já exporta. Se for produção, para aqui.
exigirLocal(process.env.SUPABASE_URL)

export default defineConfig({
  testDir: './e2e',
  // Varre resíduo de execuções anteriores ANTES de qualquer spec provisionar —
  // ver o comentário em `e2e/support/global-setup.ts` para o porquê de isto
  // não estar dentro de um teste.
  globalSetup: './e2e/support/global-setup.ts',
  // Serial de propósito, mas não porque os testes compartilhem tenant: cada
  // spec (menos `fumaca`, que não provisiona nada) chama `criarAmbiente()` uma
  // vez só para si — seis tenants descartáveis, vinte e quatro contas de Auth,
  // trinta e seis documentos e trinta e seis objetos no bucket por
  // execução completa da suíte. `workers: 1` está aqui por um motivo que,
  // sozinho, já bastaria: o `?tenant=` do dev grava cookie, e paralelizar
  // faria uma worker trocar o tenant debaixo da outra.
  workers: 1,
  fullyParallel: false,
  // Sem retry: teste de vazamento que passa "na segunda" é teste que ninguém
  // acredita. Falhou, é para olhar.
  retries: 0,
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:3100',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm hmg:dev',
    // 3100, e não 3000: a 3000 costuma ter um `pnpm dev` com o `.env` de produção,
    // e o `reuseExistingServer` abaixo o aproveitaria calado.
    url: 'http://localhost:3100',
    // Padrão do Playwright, não `true` fixo: local, reusa o dev server que já
    // estiver de pé na 3100 — subir o Nuxt leva dezenas de segundos e quem
    // roda isto na máquina costuma já ter um aberto (a conveniência que este
    // comentário sempre existiu para justificar). No CI, `!process.env.CI`
    // vira `false` e força um servidor novo: sem isso, uma porta 3100 ocupada
    // por outra branch faria a suíte — que existe para travar regressão antes
    // do merge, com `retries: 0` — rodar contra código que não é o desta PR e
    // reportar verde sobre ele. Um verde falso aqui custa o propósito inteiro
    // da suíte.
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    // Painel de gestão em modo demo, só para o servidor que o Playwright sobe: o
    // acesso rápido pula senha e 2º fator e o seed mora no localStorage. Não vale
    // para um dev server já aberto (`reuseExistingServer`): quem roda local sem
    // as variáveis abaixo cai no 404 do `/gestao`.
    env: { NUXT_PUBLIC_GESTAO_ENABLED: 'true', NUXT_PUBLIC_GESTAO_DEMO: 'true', NUXT_PUBLIC_GESTAO_BACKEND: 'mock' },
  },
})
