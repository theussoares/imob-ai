import { describe, expect, it } from 'vitest'
import type { ItemVigente } from '~~/layers/gestao/domain/vistoria-laudo'
import { linhaDoItem } from '~~/layers/gestao/domain/vistoria-modelo'

/**
 * A linha do item é o que o inquilino lê no laudo impresso e o que vai para a pasta do contrato. Duas
 * ameaças: a linha dizer outra coisa que a tela (rótulo cru como `nao_funciona`, campo que o item não mede),
 * e o adendo sumir — uma correção que não se distingue do original apaga a trilha que o aceite tácito precisa.
 */
const porta = (extra: Partial<ItemVigente> = {}): ItemVigente => ({
  id: 'i1',
  nome: 'Porta',
  campos: ['material', 'pintura', 'cor', 'estado'],
  material: 'metal',
  pintura: 'conservada',
  cor: 'branco',
  estado: 'bom',
  observacao: 'fechadura com 2 chaves',
  origem: {},
  ...extra,
})

describe('linhaDoItem', () => {
  it('segue o formato do laudo impresso da Olmi', () => {
    expect(linhaDoItem(porta())).toBe('Porta : material - metal; pintura - conservada; cor - branco; estado - bom. Observações: fechadura com 2 chaves')
  })

  it('marca o campo que veio de adendo, com o número dele', () => {
    const linha = linhaDoItem(porta({ estado: 'ruim', origem: { estado: { adendo: 1, em: '2026-12-10T12:00:00Z' } } }))
    expect(linha).toContain('estado - ruim (adendo 1)')
    expect(linha).toContain('pintura - conservada;')
  })

  it('marca a observação corrigida por adendo', () => {
    const linha = linhaDoItem(porta({ observacao: 'fechadura trocada', origem: { observacao: { adendo: 2, em: '2026-12-11T12:00:00Z' } } }))
    expect(linha.endsWith('Observações: fechadura trocada (adendo 2)')).toBe(true)
  })

  it('usa o rótulo com acento, não o valor gravado', () => {
    expect(linhaDoItem(porta({ estado: 'nao_funciona' }))).toContain('estado - não funciona')
  })

  it('lista só os campos que o item mede, e pula o que ficou em branco', () => {
    const linha = linhaDoItem({ id: 'i2', nome: 'Água', campos: ['leitura'], leitura: 1234.5, cor: 'azul', observacao: '', origem: {} })
    expect(linha).toBe('Água : leitura - 1234,5')
    expect(linhaDoItem(porta({ cor: undefined, observacao: '' }))).toBe('Porta : material - metal; pintura - conservada; estado - bom')
  })

  // «Porta :» sem nada depois parecia falha de impressão, e um espaço em branco no papel pode ser preenchido à
  // caneta depois da assinatura. O item continua no laudo: sumir com ele diria que a porta não existe.
  it('item sem nada anotado sai «não vistoriado», não some e não fica em branco', () => {
    const vazio = porta({ material: undefined, pintura: undefined, cor: undefined, estado: undefined, observacao: '' })
    expect(linhaDoItem(vazio)).toBe('Porta : não vistoriado')
  })

  it('observação em branco só de espaços conta como nada anotado', () => {
    expect(linhaDoItem({ id: 'i3', nome: 'Tomada', campos: ['estado'], observacao: '   ', origem: {} })).toBe('Tomada : não vistoriado')
  })

  it('item só com observação sai sem o ponto solto antes dela', () => {
    const so = porta({ material: undefined, pintura: undefined, cor: undefined, estado: undefined, observacao: 'sem acesso, cômodo trancado' })
    expect(linhaDoItem(so)).toBe('Porta : Observações: sem acesso, cômodo trancado')
  })

  it('leitura zero é anotação, não item vazio', () => {
    expect(linhaDoItem({ id: 'i4', nome: 'Gás', campos: ['leitura'], leitura: 0, observacao: '', origem: {} })).toBe('Gás : leitura - 0')
  })
})
