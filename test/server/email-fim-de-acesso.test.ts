import { describe, expect, test } from 'vitest'
import { emailFimDeAcesso } from '~~/server/utils/email-templates'

/**
 * O e-mail avisa que o acesso à locação encerrada vai acabar. A ameaça é de conteúdo: ele fica em caixa de
 * entrada e backup, então não leva valor nem CPF, só o mínimo para reconhecer o imóvel e agir antes da data.
 */
const dados = {
  nomeImobiliaria: 'Imobiliária Exemplo',
  nomeCliente: 'Ana Teste da Silva',
  imovel: 'Apto 12 · Rua das Flores, 100',
  disponivelAte: '08/03/2027',
  link: 'https://exemplo.com.br/area-cliente?l=L-2026-0001&p=proprietario',
}
const corpo = emailFimDeAcesso(dados)

describe('emailFimDeAcesso', () => {
  test('assunto com a data real', () => {
    expect(corpo.assunto).toBe('Seu acesso à locação termina em 08/03/2027')
  })

  test('html e texto trazem primeiro nome, imóvel, data e link', () => {
    for (const s of [corpo.html, corpo.texto]) {
      expect(s).toContain('Ana')
      expect(s).not.toContain('da Silva')
      expect(s).toContain('Rua das Flores, 100')
      expect(s).toContain('08/03/2027')
      expect(s).toContain('area-cliente?l=L-2026-0001')
      expect(s).toContain('baixe o que quiser guardar até lá')
    }
  })

  test('sem valor nem CPF', () => {
    for (const s of [corpo.html, corpo.texto]) {
      expect(s).not.toMatch(/R\$/)
      expect(s).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/)
    }
  })

  test('escapa o que vem do cadastro', () => {
    expect(emailFimDeAcesso({ ...dados, imovel: '<b>x</b>' }).html).not.toContain('<b>x</b>')
  })
})
