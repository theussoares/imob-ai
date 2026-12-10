import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { urlContratoPortal } from '~~/server/utils/portal-origin'
import { emailAcessoLiberado } from '~~/server/utils/email-templates'

// O link do e-mail de «acesso liberado» abre o contrato certo (D12): sem `l` e `p`, quem tem vários contratos
// cairia no seletor e teria de adivinhar qual a imobiliária liberou.
describe('link do contrato no e-mail de acesso', () => {
  test('urlContratoPortal codifica a locação e leva o papel', () => {
    expect(urlContratoPortal('https://x.exemplo.com', 'a b', 'fiador')).toBe('https://x.exemplo.com/area-cliente?l=a%20b&p=fiador')
  })

  test('o template escapa o & no href e deixa o texto puro', () => {
    const c = emailAcessoLiberado({ nomeCliente: 'Bia Lima', nomeImobiliaria: 'Imobiliária Modelo', urlPortal: 'https://x.exemplo.com/area-cliente?l=L1&p=inquilino' })
    expect(c.html).toContain('href="https://x.exemplo.com/area-cliente?l=L1&amp;p=inquilino"')
    expect(c.texto).toContain('https://x.exemplo.com/area-cliente?l=L1&p=inquilino')
  })
})

describe('fiação do link no convite e no aviso', () => {
  const fonte = readFileSync(join(process.cwd(), 'server', 'utils', 'gestao-portal-acesso.ts'), 'utf8')

  test('depsReais monta a URL do e-mail com urlContratoPortal, não com o login simples', () => {
    // Voltar a `urlLoginPortal` quebra o D12 sem derrubar nenhum outro teste: a pessoa cai no primeiro contrato
    // (ou no seletor) em vez de no que a imobiliária acabou de liberar.
    expect(fonte).not.toContain('urlLoginPortal')
    expect(fonte).toContain('urlContratoPortal(')
  })
})
