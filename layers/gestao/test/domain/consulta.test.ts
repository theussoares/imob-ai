import { describe, expect, it } from 'vitest'
import { mascararDocumento, proximoIdConsulta, realizarConsulta, simularConsulta, statusEfetivo, rotuloResultado, temResultado, ROTULO_PRODUTO } from '../../domain/consulta'

const CPF = '529.982.247-25'
const CNPJ = '11.222.333/0001-81'
const ator = { nome: 'Marina Alves' }
const Q = '17/11/2026 10:00'

describe('mascararDocumento', () => {
  it('esconde o miolo do CPF e do CNPJ', () => {
    expect(mascararDocumento(CPF)).toBe('529.***.***-25')
    expect(mascararDocumento(CNPJ)).toBe('11.***.***/0001-81')
    expect(mascararDocumento('123')).toBe('***')
  })
})

describe('simularConsulta', () => {
  it('é determinística: o mesmo documento dá sempre o mesmo resultado, com ou sem máscara', () => {
    expect(simularConsulta(CPF)).toEqual(simularConsulta('52998224725'))
  })

  it('score dentro de 0..1000 e restrição coerente com a situação, em muitos documentos', () => {
    let com = 0
    for (let i = 0; i < 300; i++) {
      const r = simularConsulta(String(10_000_000_000 + i * 7919))
      expect(r.score).toBeGreaterThanOrEqual(0)
      expect(r.score).toBeLessThanOrEqual(1000)
      expect(r.restricoes.length > 0).toBe(r.situacao === 'com-restricoes')
      if (r.situacao === 'com-restricoes') com++
    }
    // A demo precisa mostrar os dois casos sem ninguém procurar o CPF certo.
    expect(com).toBeGreaterThan(30)
    expect(com).toBeLessThan(150)
  })
})

describe('realizarConsulta', () => {
  it('recusa documento inválido e consulta sem finalidade', () => {
    expect(realizarConsulta({ documento: '111.111.111-11', finalidade: 'Locação' }, ator, Q, 'C-0001')).toEqual({ ok: false, erro: 'Informe um CPF ou CNPJ válido.' })
    expect(realizarConsulta({ documento: '123', finalidade: 'Locação' }, ator, Q, 'C-0001')).toMatchObject({ ok: false })
    expect(realizarConsulta({ documento: CPF, finalidade: '' }, ator, Q, 'C-0001')).toEqual({ ok: false, erro: 'Informe a finalidade da consulta.' })
  })

  it('registra quem, quando e a finalidade, marca como simulada e NUNCA guarda o documento inteiro', () => {
    const r = realizarConsulta({ documento: CPF, finalidade: 'Locação', contratoId: 'L-2026-0004' }, ator, Q, 'C-0001')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.consulta).toMatchObject({ id: 'C-0001', tipo: 'cpf', quem: 'Marina Alves', quando: Q, finalidade: 'Locação', contratoId: 'L-2026-0004', simulada: true, provedor: 'simulado', status: 'concluida' })
    expect(JSON.stringify(r.consulta)).not.toContain('52998224725')
    expect(JSON.stringify(r.consulta)).not.toContain('529.982.247')
  })

  it('aceita CNPJ e contrato em branco', () => {
    const r = realizarConsulta({ documento: CNPJ, finalidade: 'Venda', contratoId: '' }, ator, Q, 'C-0002')
    expect(r.ok && r.consulta.tipo).toBe('cnpj')
    expect(r.ok && r.consulta.contratoId).toBeNull()
  })
})

describe('proximoIdConsulta', () => {
  it('fica sempre acima do maior existente', () => {
    expect(proximoIdConsulta([])).toBe('C-0001')
    const a = realizarConsulta({ documento: CPF, finalidade: 'Venda' }, ator, Q, 'C-0007')
    expect(a.ok && proximoIdConsulta([a.consulta])).toBe('C-0008')
  })
})

describe('statusEfetivo', () => {
  const t0 = '2026-12-17T13:00:00Z'
  it('em andamento há mais de 60 s é uma consulta que não concluiu (a função morreu no meio)', () => {
    expect(statusEfetivo({ status: 'em-andamento', quandoIso: t0 }, new Date('2026-12-17T13:01:01Z'))).toBe('nao-concluida')
    expect(statusEfetivo({ status: 'em-andamento', quandoIso: t0 }, new Date('2026-12-17T13:00:59Z'))).toBe('em-andamento')
  })

  it('os outros status não mudam com o tempo', () => {
    expect(statusEfetivo({ status: 'concluida', quandoIso: t0 }, new Date('2027-12-17T13:00:00Z'))).toBe('concluida')
  })
})

describe('produtos', () => {
  it('28 é Rede Acerta e 29 é Rede Define', () => {
    expect(ROTULO_PRODUTO).toEqual({ 28: 'Rede Acerta', 29: 'Rede Define' })
  })
})

describe('rotuloResultado', () => {
  // A tela e o histórico mostram a mesma coisa na coluna «Resultado»: a situação de crédito
  // quando ela existe, senão o que aconteceu com a chamada. Um só lugar decide, para as duas
  // telas não divergirem quando entrar um status novo.
  it('com situação, mostra a situação de crédito', () => {
    expect(rotuloResultado({ situacao: 'com-restricoes', status: 'concluida' })).toBe('Com restrições')
  })
  it('sem situação (erro, timeout, expurgada), mostra o status da chamada', () => {
    expect(rotuloResultado({ situacao: null, status: 'nao-concluida' })).toBe('Consulta não concluída')
    expect(rotuloResultado({ situacao: null, status: 'concluida' })).toBe('Concluída')
  })
})

describe('temResultado', () => {
  // Só a concluída ainda não expurgada tem score e restrições para mostrar. A expurgada é
  // `concluida` também: sem o segundo critério a tela diria «Nenhuma restrição encontrada»
  // para um resultado que foi APAGADO, o que é falso.
  it('concluída e não expurgada: sim', () => {
    expect(temResultado({ status: 'concluida', expurgada: false })).toBe(true)
  })
  it('expurgada ou não concluída: não', () => {
    expect(temResultado({ status: 'concluida', expurgada: true })).toBe(false)
    expect(temResultado({ status: 'erro', expurgada: false })).toBe(false)
  })
})
