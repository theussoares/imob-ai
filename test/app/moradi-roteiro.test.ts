import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { ADICIONAIS, DURACAO_PROMOCAO, LIMITES, NO_INICIAL, PRECOS, REGRA_ANUAL, brl, montarRoteiro, precoCorretor } from '~~/app/utils/moradi-roteiro'

// Duas ameaças. A primeira é o beco sem saída: um nó que responde e não
// oferece nada, ou um botão que aponta para um nó que foi renomeado — no chat,
// isso é o visitante clicando e nada acontecendo. A segunda é o preço do chat
// divergir do card de plano no primeiro reajuste.

const NA_PROMOCAO = new Date('2027-01-31T23:59:59-03:00')
const DEPOIS = new Date('2027-02-01T00:00:00-03:00')
const montar = (agora: Date) => montarRoteiro({
  wa: (m) => `https://wa.me/5500000000000?text=${encodeURIComponent(m)}`,
  demoUrl: 'https://demo.usemoradi.com.br',
  cotaIa: 30,
  agora,
})
const roteiro = montar(NA_PROMOCAO)
const landing = readFileSync('app/components/MoradiLanding.vue', 'utf8')

describe('roteiro do chat da landing', () => {
  test('o nó inicial existe', () => {
    expect(roteiro[NO_INICIAL]).toBeDefined()
  })

  test('todo botão de nó aponta para um nó que existe', () => {
    for (const [id, no] of Object.entries(roteiro)) {
      for (const a of no.acoes) {
        if (a.tipo === 'no') expect(roteiro[a.para], `${id} → ${a.para}`).toBeDefined()
      }
    }
  })

  test('todo nó tem saída que não é só "voltar"', () => {
    for (const [id, no] of Object.entries(roteiro)) {
      if (id === NO_INICIAL) continue
      const saidas = no.acoes.filter((a) => !(a.tipo === 'no' && a.para === NO_INICIAL))
      expect(saidas.length, `nó "${id}" sem saída`).toBeGreaterThan(0)
    }
  })

  test('todo nó é alcançável a partir do início', () => {
    const visto = new Set([NO_INICIAL])
    const fila = [NO_INICIAL]
    while (fila.length) {
      for (const a of roteiro[fila.shift()!]!.acoes) {
        if (a.tipo === 'no' && !visto.has(a.para)) {
          visto.add(a.para)
          fila.push(a.para)
        }
      }
    }
    expect([...visto].sort()).toEqual(Object.keys(roteiro).sort())
  })

  test('a seção citada existe na landing', () => {
    for (const no of Object.values(roteiro)) {
      for (const a of no.acoes) {
        if (a.tipo === 'secao') expect(landing, `#${a.id}`).toContain(`id="${a.id}"`)
      }
    }
  })

  test('o chat cita os mesmos preços da constante', () => {
    const texto = roteiro.precos!.falas.join(' ')
    const { corretor, essencial, imobiliaria } = PRECOS
    for (const v of [corretor.promocao.preco, corretor.mensal, essencial.mensal, essencial.anual, imobiliaria.mensal, imobiliaria.anual]) {
      expect(texto).toContain(brl(v))
    }
  })

  test('o preço sai com vírgula, e inteiro sem centavos', () => {
    expect(brl(39.9)).toBe('R$ 39,90')
    expect(brl(500)).toBe('R$ 500')
    expect(brl(215.9)).toBe('R$ 215,90')
  })

  // A oferta não pode sobreviver ao prazo por falta de deploy, nem acabar às 21h
  // do último dia porque o servidor conta em UTC.
  test('a promoção do Corretor vale até o fim de 31/01/2027 em Brasília', () => {
    expect(precoCorretor(NA_PROMOCAO)).toBe(39.9)
    expect(precoCorretor(DEPOIS)).toBe(49.9)
    const depois = montar(DEPOIS).precos!.falas.join(' ')
    expect(depois).toContain('R$ 49,90/mês')
    expect(depois).not.toContain('39,90/mês na promoção')
    expect(depois).not.toContain(DURACAO_PROMOCAO)
  })

  // "Depois, R$ 49,90" sem dizer por quanto tempo o preço dura deixa quem assina
  // em janeiro sem saber quanto paga em fevereiro.
  test('a duração do preço promocional aparece no chat, no cartão e nas dúvidas', () => {
    expect(DURACAO_PROMOCAO).toContain('3 meses sem contrato, ou até o fim do contrato, de 6 ou 12 meses')
    expect(roteiro.precos!.falas).toContain(DURACAO_PROMOCAO)
    expect(landing.match(/\$\{DURACAO_PROMOCAO\}/g)).toHaveLength(2)
  })

  test('domínio próprio e portais aparecem já no Corretor', () => {
    const corretor = roteiro.precos!.falas.find((f) => f.startsWith('Corretor:'))
    expect(corretor).toContain('domínio próprio e portais')
    const card = landing.slice(landing.indexOf('nome: "Corretor"'), landing.indexOf('nome: "Imobiliária Essencial"'))
    expect(card).toContain('Domínio próprio')
    expect(card).toContain('Feed para ZAP')
  })

  test.each([NA_PROMOCAO, DEPOIS])('o chat cita os limites da constante (%s)', (quando) => {
    const texto = montar(quando).precos!.falas.join(' ')
    for (const l of Object.values(LIMITES)) expect(texto).toContain(`${l.imoveis} imóveis`)
    expect(texto).toContain(brl(ADICIONAIS.pacoteImoveis.preco))
    expect(texto).toContain(brl(ADICIONAIS.usuarioExtra.preco))
  })

  test('o limite sobe a cada degrau', () => {
    const { corretor, essencial, imobiliaria } = LIMITES
    expect(corretor.imoveis).toBeLessThan(essencial.imoveis)
    expect(essencial.imoveis).toBeLessThan(imobiliaria.imoveis)
    expect(corretor.usuarios).toBeLessThan(essencial.usuarios)
    expect(essencial.usuarios).toBeLessThan(imobiliaria.usuarios)
    expect(essencial.contratos).toBeLessThan(imobiliaria.contratos)
  })

  // O cartão prometia contratos no Essencial enquanto a seção de gestão e o chat
  // diziam que o painel era só da Imobiliária: quem comprasse pelo cartão não
  // saberia o que ia receber.
  test('a gestão de contratos começa no Essencial na página e no chat', () => {
    expect(roteiro.gestao!.falas[0]).toContain('Imobiliária Essencial')
    expect(roteiro.gestao!.falas[0]).toContain(`${LIMITES.essencial.contratos} contratos`)
    expect(landing).toContain('A partir do Essencial · Gestão de contratos')
    expect(landing).not.toContain('Plano Imobiliária · Gestão de contratos')
  })

  // Devolver o desconto é condição da oferta: quem só descobre ao sair foi enganado.
  test('a página e o chat dizem como se paga o anual e o que acontece ao sair antes', () => {
    expect(REGRA_ANUAL).toContain('mês a mês, por 12 meses')
    expect(REGRA_ANUAL).toContain('devolve só o desconto')
    expect(roteiro.precos!.falas).toContain(REGRA_ANUAL)
    expect(roteiro.dominio!.falas.join(' ')).toContain(REGRA_ANUAL)
    expect(landing).toContain('{{ REGRA_ANUAL }}')
    expect(landing).toContain('${REGRA_ANUAL}')
  })

  test('o Corretor não tem anual', () => {
    expect(PRECOS.corretor).not.toHaveProperty('anual')
  })

  test('a landing não tem preço digitado à mão', () => {
    // Se alguém voltar a escrever "R$ 500" no template, o chat e o card deixam
    // de ter uma fonte só.
    const valores = [
      PRECOS.corretor.mensal,
      PRECOS.corretor.promocao.preco,
      ...Object.values(PRECOS.essencial),
      ...Object.values(PRECOS.imobiliaria),
      ADICIONAIS.pacoteImoveis.preco,
      ADICIONAIS.usuarioExtra.preco,
    ]
    for (const v of valores) {
      for (const texto of [brl(v), String(v).replace('.', ',')]) {
        expect(landing, `${texto} literal na landing`).not.toContain(`R$ ${texto}`)
      }
    }
  })

  test('a landing não fala mais em contrato ou mensalidade livre como forma de pagar', () => {
    expect(landing).not.toContain('Mensalidade livre')
    expect(landing).not.toContain('Com contrato')
  })
})
