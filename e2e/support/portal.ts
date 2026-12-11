import { expect, type Locator, type Page } from '@playwright/test'
import type { Cliente } from './tenant'

/**
 * Entra no portal pela tela de verdade.
 *
 * Não injeta sessão no `localStorage` de propósito: a tela de login é onde
 * `portalAccessDenial` roda, e pular isso deixaria de fora a checagem que
 * distingue "não é cliente daqui" de "acesso desativado" — as duas frases que
 * existem justamente para a pessoa não ficar tentando a senha para sempre.
 *
 * O `?tenant=` é o atalho de dev e só funciona fora de produção
 * (`VERCEL_ENV !== 'production'`); é o que permite abrir o tenant descartável
 * sem cadastrar domínio.
 */
export async function entrarNoPortal(page: Page, slug: string, cliente: Cliente): Promise<void> {
  await page.goto(`/area-cliente/login?tenant=${slug}`)

  // Sem isto o clique corre na frente da hidratação: o HTML do SSR já mostra o
  // botão, o Playwright marca "actionable" e clica, mas o `@submit.prevent` do
  // Vue ainda não foi ligado — o navegador faz o GET nativo do form (sem
  // `name` nos campos, então sem querystring) de volta para a mesma rota, e o
  // `?tenant=` some junto. O sintoma foi um teste que fica preso na tela de
  // login sem NENHUM erro visível, porque não é login errado — é clique cedo
  // demais. `waitForSelector`/`toBeEnabled` não pegam isso: o botão já está
  // visível e habilitado antes da hidratação terminar.
  await page.waitForLoadState('networkidle')
  await page.locator('#email').fill(cliente.email)
  await page.locator('#senha').fill(cliente.senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
  // O Início abre com «Olá, <nome>» (ou «Início», sem nome cadastrado) — é o primeiro título que só existe
  // depois do login e da lista de locações carregada. Esperar a URL não basta: o middleware do portal ainda
  // pode devolver para o login.
  await expect(page.getByRole('heading', { level: 1, name: /^(Olá|Início)/ })).toBeVisible()
}

/**
 * Chama um endpoint de `/api/portal/*` de DENTRO da página, com o token do cliente logado.
 *
 * De dentro da página, e não por `page.request`, porque o tenant vem do cookie que o `?tenant=` gravou no
 * navegador; o contexto de requisição do Playwright não leva o mesmo Host nem o mesmo cookie de forma
 * garantida, e um tenant errado devolve 404 pelo motivo errado — o teste de acesso cruzado passaria por
 * acidente.
 */
export async function apiDoPortal(
  page: Page,
  caminho: string,
  init: { method?: 'GET' | 'POST'; body?: unknown } = {},
): Promise<{ status: number; corpo: unknown }> {
  return page.evaluate(
    async ({ caminho, init }) => {
      const sessao = JSON.parse(localStorage.getItem('imob-portal-auth') || '{}')
      const r = await fetch(caminho, {
        method: init.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${sessao.access_token}`,
          ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      })
      const texto = await r.text()
      let corpo: unknown = texto
      try {
        corpo = JSON.parse(texto)
      } catch {
        // corpo não-JSON (página de erro): fica como texto, para a mensagem do teste mostrar o que veio
      }
      return { status: r.status, corpo }
    },
    { caminho, init },
  )
}

/**
 * A linha de um documento na tela Documentos, achada pelo «Baixar» dela.
 *
 * Desde a lista com estados a linha mostra o nome sem a extensão («Contrato de locação assinado», e o tipo
 * à parte como «PDF · 1 KB»), e o nome inteiro só existe no rótulo acessível do botão. Procurar o nome com
 * extensão por `getByText` deixava a ausência sempre verdadeira: o `toHaveCount(0)` passaria mesmo com o
 * documento escondido aparecendo na tela. O botão é o que o cliente usa para levar o arquivo, então é o
 * que prova presença e ausência.
 */
export function botaoBaixar(page: Page, nome: string): Locator {
  return page.getByRole('button', { name: `Baixar ${nome}`, exact: true })
}
