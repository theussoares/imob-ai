import { describe, expect, it } from 'vitest'
import type { ItemVigente } from '~~/layers/gestao/domain/vistoria-laudo'
import { colunasDoItem, fotosPorAmbiente, linhaDoItem } from '~~/layers/gestao/domain/vistoria-modelo'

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

/**
 * O laudo impresso virou tabela por ambiente (Item | Estado | Descrição) com a grade de fotos logo abaixo, no
 * modelo dos relatórios de vistoria de campo. As ameaças mudam de forma: uma célula em branco no papel pode ser
 * preenchida à caneta depois da assinatura, e a coluna Estado vazia lê como «sem defeito».
 */
describe('colunasDoItem', () => {
  it('separa o estado do resto, com rótulo e marca de adendo', () => {
    expect(colunasDoItem(porta({ estado: 'nao_funciona', origem: { estado: { adendo: 1, em: '2026-12-10T12:00:00Z' } } }))).toEqual({
      vistoriado: true,
      estado: 'não funciona (adendo 1)',
      descricao: 'material - metal; pintura - conservada; cor - branco',
      observacao: 'fechadura com 2 chaves',
    })
  })

  it('item que mede estado e ficou sem ele diz «não avaliado», mesmo com material e cor', () => {
    // Antes, a linha saía «Calçada : material - cimento; cor - branco» e ninguém percebia que o estado faltava.
    expect(colunasDoItem(porta({ estado: undefined })).estado).toBe('não avaliado')
  })

  it('item que não mede estado (medidor) não tem coluna de estado', () => {
    const agua: ItemVigente = { id: 'i2', nome: 'Água', campos: ['leitura'], leitura: 0, observacao: '', origem: {} }
    expect(colunasDoItem(agua)).toEqual({ vistoriado: true, estado: null, descricao: 'leitura - 0', observacao: '' })
  })

  it('item sem nada anotado sai não vistoriado, e a observação corrigida leva a marca', () => {
    expect(colunasDoItem(porta({ material: undefined, pintura: undefined, cor: undefined, estado: undefined, observacao: ' ' })).vistoriado).toBe(false)
    expect(colunasDoItem(porta({ observacao: 'trocada', origem: { observacao: { adendo: 2, em: '2026-12-11T12:00:00Z' } } })).observacao).toBe('trocada (adendo 2)')
  })
})

describe('fotosPorAmbiente', () => {
  const laudo = {
    ambientes: [
      { id: 'a1', nome: 'Sala', itens: [porta({ id: 'p' }), porta({ id: 'j', nome: 'Janela' })] },
      { id: 'a2', nome: 'Cozinha', itens: [porta({ id: 't', nome: 'Torneira' })] },
    ],
  }
  const f = (id: string, alvoId: string) => ({ id, alvoId })

  it('põe cada foto no ambiente do item, na ordem do laudo, com legenda numerada só quando o item tem mais de uma', () => {
    const r = fotosPorAmbiente(laudo, [f('3', 't'), f('2', 'j'), f('1', 'p'), f('4', 'p')])
    expect(r.porAmbiente.get('a1')!.map((x) => [x.foto.id, x.legenda])).toEqual([
      ['1', '1.1 Porta (1)'],
      ['4', '1.1 Porta (2)'],
      ['2', '1.2 Janela'],
    ])
    expect(r.porAmbiente.get('a2')!.map((x) => x.legenda)).toEqual(['2.1 Torneira'])
  })

  it('foto de alvo que não é item do laudo (adendo, contestação) vai para «outros registros», não some', () => {
    const r = fotosPorAmbiente(laudo, [f('9', 'adendo-1')])
    expect(r.outras.map((x) => x.id)).toEqual(['9'])
    expect(r.porAmbiente.get('a1') ?? []).toEqual([])
  })
})
