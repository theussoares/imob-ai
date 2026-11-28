import { describe, expect, test } from 'vitest'
import { linkSegundaVia, mensagemSegundaVia, type DadosSegundaVia } from '~~/shared/utils/segunda-via'

const dados: DadosSegundaVia = {
  nome: 'Maria Costa',
  imovel: 'Rua das Acácias, 120, apto 42',
  codigo: 'L-2026-0001',
  competencia: '2026-10',
  vencimento: '2026-10-10',
  valorAtualizado: 1531.5,
}

const TEXTO =
  'Olá! Sou Maria Costa, inquilino(a) do imóvel Rua das Acácias, 120, apto 42 (locação L-2026-0001). ' +
  'Peço a segunda via do boleto de 10/2026, vencido em 10/10/2026. Valor atualizado hoje: R$ 1.531,50. Obrigado(a)!'

describe('mensagemSegundaVia', () => {
  test('monta o texto exato, com mês, data e valor no formato brasileiro', () => {
    expect(mensagemSegundaVia(dados)).toBe(TEXTO)
  })

  // A mensagem sai do aparelho do cliente e fica no histórico do WhatsApp da imobiliária e do cliente.
  // A ausência de CPF, telefone e e-mail é da assinatura (DadosSegundaVia não tem campo de documento);
  // este teste pega o outro caminho: um valor acima de mil que vire separador errado ou espaço especial.
  test('o valor usa espaço comum, não o espaço sem quebra que o Intl devolve', () => {
    expect(mensagemSegundaVia({ ...dados, valorAtualizado: 2450 })).toContain('R$ 2.450,00.')
    expect(mensagemSegundaVia(dados)).not.toContain(' ')
  })

  // O portal lê o nome da própria linha de `portal_users`; se a leitura falhar, o pedido não pode travar nem
  // cair no e-mail (que é dado pessoal e não vai na mensagem). A frase só perde o «Sou Fulano,».
  test('sem nome, a mensagem se apresenta só como inquilino(a)', () => {
    expect(mensagemSegundaVia({ ...dados, nome: '  ' })).toBe(
      'Olá! Sou inquilino(a) do imóvel Rua das Acácias, 120, apto 42 (locação L-2026-0001). ' +
        'Peço a segunda via do boleto de 10/2026, vencido em 10/10/2026. Valor atualizado hoje: R$ 1.531,50. Obrigado(a)!',
    )
  })
})

describe('linkSegundaVia', () => {
  test('celular com máscara ganha o 55 e leva o texto codificado', () => {
    expect(linkSegundaVia('(11) 99999-8888', dados)).toBe(`https://wa.me/5511999998888?text=${encodeURIComponent(TEXTO)}`)
  })

  test('fixo de 10 dígitos também ganha o 55', () => {
    expect(linkSegundaVia('1133334444', dados)).toMatch(/^https:\/\/wa\.me\/551133334444\?text=/)
  })

  test('número que já tem o 55 não ganha outro', () => {
    expect(linkSegundaVia('5511999998888', dados)).toMatch(/^https:\/\/wa\.me\/5511999998888\?text=/)
    expect(linkSegundaVia('+55 (11) 99999-8888', dados)).toMatch(/^https:\/\/wa\.me\/5511999998888\?text=/)
  })

  test('sem número, sem link', () => {
    expect(linkSegundaVia(null, dados)).toBeNull()
    expect(linkSegundaVia('', dados)).toBeNull()
    expect(linkSegundaVia('   ', dados)).toBeNull()
  })
})
