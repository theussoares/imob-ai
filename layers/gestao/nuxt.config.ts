import { fileURLToPath } from 'node:url'
import type { Nuxt } from 'nuxt/schema'

/**
 * Layer `gestao`: painel de contratos (venda hoje, locação depois).
 * Spec: docs/superpowers/specs/2026-11-15-painel-gestao-design.md
 */
// O mocker-nuxt só entra quando o mock é pedido (script `dev:gestao`). Registrado sempre,
// ele empacota no build de produção um import com o caminho ABSOLUTO de
// `mocks/gestao.mock.ts` da máquina de build: na Vercel o arquivo não existe, a função
// cai com ERR_MODULE_NOT_FOUND e o site inteiro (não só /gestao) responde 500. Foi o que
// derrubou a develop no primeiro deploy do painel. Sem o módulo, o store cai no seed local.
const comMocks = process.env.NUXT_MOCKER_SERVER_ENABLED === 'true'

const mockerServer = {
  // Só `/api/gestao`. Com `/api` inteiro o gateway interceptaria também
  // /api/admin, /api/leads e o resto do app real, que não têm mock.
  basePath: '/api/gestao',
  directory: fileURLToPath(new URL('./mocks', import.meta.url)),
  // `error` (e não `proxy`): não há API real para repassar; mock faltando tem
  // que aparecer como 404 no teste, não como um proxy para lugar nenhum.
  fallback: 'error',
  // Nunca em produção pública (README do módulo): produção só liga com
  // `allowProduction`, que este layer não liga.
  allowProduction: false,
}

const mocksNoBundle = (_opcoes: unknown, nuxt: Nuxt) => {
  nuxt.hook('nitro:config', (nitro) => {
    nitro.alias ||= {}
    nitro.alias['#mock-registry'] = fileURLToPath(new URL('./mocks/registro.ts', import.meta.url))
  })
}

export default defineNuxtConfig({
  // Tema preto/amarelo/cinza do painel (layout e telas de acesso).
  css: [fileURLToPath(new URL('./app/assets/gestao-tema.css', import.meta.url))],

  // O segundo módulo vem DEPOIS do mocker de propósito: o hook dele roda depois do do mocker e troca o
  // `#mock-registry` gerado pelo `mocks/registro.ts`, que o Nitro empacota (o porquê está lá).
  modules: comMocks ? ['mocker-nuxt', mocksNoBundle] : [],

  // Chave do mocker-nuxt, só existe (e só é tipada) com o módulo registrado.
  ...(comMocks ? ({ mockerServer } as Record<string, unknown>) : {}),


  runtimeConfig: {
    // NUXT_MOCKER_SERVER_ENABLED=true liga os mocks (script `dev:gestao`). O README
    // do módulo diz NUXT_MOCK_SERVER_ENABLED, mas o runtimeConfig é `mockerServer`:
    // com o nome do README a variável é ignorada e o gateway só devolve 502.
    mockerServer: { enabled: false, target: '' },
    public: {
      // Gate do MVP. Vira `tenant_features` depois do demo (spec, "Fora do escopo").
      gestaoEnabled: false,
      // Modo demonstração: liga o «Acesso rápido» (pula senha e 2º fator), as contas de
      // exemplo e a faixa com o código do 2º fator. NUNCA ligar fora do demo.
      // env NUXT_PUBLIC_GESTAO_DEMO.
      gestaoDemo: false,
      // De onde o painel lê e grava: `mock` (localStorage + seed, o que a Olmi validou) ou `http`
      // (`/api/gestao/**` de verdade). Padrão `mock` até a Olmi validar o backend; qualquer valor
      // que não seja `http` cai em `mock`. env NUXT_PUBLIC_GESTAO_BACKEND.
      gestaoBackend: 'mock',
      // Área do Cliente em modo demonstração (`mocks/portal.mock.ts`). Segue o registro do mocker, no build;
      // o app só o lê junto com `import.meta.dev` (ver `portalEmDemo`).
      portalMock: comMocks,
    },
  },

  routeRules: {
    // Sessão do demo vive no localStorage: não há o que renderizar no servidor.
    '/gestao': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow' } },
    '/gestao/**': { ssr: false, headers: { 'X-Robots-Tag': 'noindex, nofollow' } },
  },
})
