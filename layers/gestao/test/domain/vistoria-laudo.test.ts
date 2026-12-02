import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import { compararLaudos, correcaoDoFormulario, laudoSaidaDe, laudoVigente, type AdendoVistoria } from '../../domain/vistoria-laudo'
import type { LaudoVistoria } from '../../domain/types'

function contador(prefixo = 'n') {
  let n = 0
  return () => `${prefixo}${++n}`
}

/** Entrada com dois ambientes; «2.3» (Parede da Cozinha) é o item que o adendo corrige. */
function entrada(): LaudoVistoria {
  return {
    ambientes: [
      {
        id: 'a1',
        nome: 'Sala',
        itens: [
          { id: 'i11', nome: 'Porta', campos: ['material', 'pintura', 'cor', 'estado'], material: 'metal', pintura: 'conservada', cor: 'branco', estado: 'bom', observacao: 'fechadura com 2 chaves' },
        ],
      },
      {
        id: 'a2',
        nome: 'Cozinha',
        itens: [
          { id: 'i21', nome: 'Piso', campos: ['material', 'cor', 'estado'], material: 'ceramica', cor: 'bege', estado: 'bom', observacao: '' },
          { id: 'i22', nome: 'Pia', campos: ['material', 'cor', 'estado'], material: 'granito', cor: 'preto', estado: 'bom', observacao: '' },
          { id: 'i23', nome: 'Parede', campos: ['material', 'pintura', 'cor', 'estado'], material: 'alvenaria', pintura: 'conservada', cor: 'branco', estado: 'bom', observacao: '' },
        ],
      },
      { id: 'a3', nome: 'Medidores', itens: [{ id: 'i31', nome: 'Água', campos: ['leitura'], leitura: 1234, observacao: '' }] },
    ],
  }
}

const adendo = (numero: number, itemId: string, campos: AdendoVistoria['correcoes'][number]['campos']): AdendoVistoria => ({
  id: `ad${numero}`,
  numero,
  publicadoEm: `2026-12-0${3 + numero}T12:00:00.000Z`,
  correcoes: [{ itemId, campos, justificativa: 'inquilino apontou mancha' }],
})

const itemVigente = (v: ReturnType<typeof laudoVigente>, id: string) => v.ambientes.flatMap((a) => a.itens).find((i) => i.id === id)!

describe('laudoVigente', () => {
  it('aplica a correção do adendo, marca a origem e não muta o original', () => {
    const original = entrada()
    const copia = structuredClone(original)
    const v = laudoVigente(original, [adendo(1, 'i23', { estado: 'regular' })])
    const parede = itemVigente(v, 'i23')
    expect(parede.estado).toBe('regular')
    expect(parede.origem.estado).toEqual({ adendo: 1, em: '2026-12-04T12:00:00.000Z' })
    expect(parede.origem.material).toBeUndefined()
    expect(original).toEqual(copia)
  })

  it('aceita o laudo reativo da tela (Proxy do Vue) sem DataCloneError', () => {
    // `structuredClone` recusa Proxy. Visto no navegador: a tela do gestão com adendo, que passa o `ref` do laudo,
    // caía em «Algo deu errado» (a Task 11 já tinha esbarrado nisso no mock e corrigido só lá).
    const v = laudoVigente(reactive(entrada()), reactive([adendo(1, 'i23', { estado: 'regular' })]))
    expect(itemVigente(v, 'i23').estado).toBe('regular')
  })

  it('item sem correção tem origem vazia', () => {
    const v = laudoVigente(entrada(), [adendo(1, 'i23', { estado: 'regular' })])
    expect(itemVigente(v, 'i11').origem).toEqual({})
  })

  it('aplica em ordem de número: o 2 vence o 1 no mesmo campo, mesmo chegando antes na lista', () => {
    const v = laudoVigente(entrada(), [adendo(2, 'i23', { estado: 'ruim' }), adendo(1, 'i23', { estado: 'regular' })])
    const parede = itemVigente(v, 'i23')
    expect(parede.estado).toBe('ruim')
    expect(parede.origem.estado?.adendo).toBe(2)
  })

  it('correção para item inexistente é ignorada e não lança', () => {
    const v = laudoVigente(entrada(), [adendo(1, 'nao-existe', { estado: 'ruim' })])
    expect(v.ambientes.flatMap((a) => a.itens).every((i) => Object.keys(i.origem).length === 0)).toBe(true)
  })

  it('campo ausente na correção não apaga o valor do original', () => {
    const v = laudoVigente(entrada(), [adendo(1, 'i23', { estado: undefined, cor: 'cinza' })])
    const parede = itemVigente(v, 'i23')
    expect(parede.estado).toBe('bom')
    expect(parede.cor).toBe('cinza')
    expect(parede.origem.estado).toBeUndefined()
  })
})

describe('laudoSaidaDe', () => {
  it('copia ambientes e itens com ids novos e refEntradaId apontando a origem', () => {
    const saida = laudoSaidaDe(entrada(), contador())
    expect(saida.ambientes.map((a) => a.nome)).toEqual(['Sala', 'Cozinha', 'Medidores'])
    const itens = saida.ambientes.flatMap((a) => a.itens)
    expect(itens.map((i) => i.refEntradaId)).toEqual(['i11', 'i21', 'i22', 'i23', 'i31'])
    const idsEntrada = new Set(['a1', 'a2', 'a3', 'i11', 'i21', 'i22', 'i23', 'i31'])
    expect(saida.ambientes.some((a) => idsEntrada.has(a.id))).toBe(false)
    expect(itens.some((i) => idsEntrada.has(i.id))).toBe(false)
  })

  it('estado e observação vazios; material, pintura e cor mantidos', () => {
    const porta = laudoSaidaDe(entrada(), contador()).ambientes[0]!.itens[0]!
    expect(porta.estado).toBeUndefined()
    expect(porta.observacao).toBe('')
    expect([porta.material, porta.pintura, porta.cor]).toEqual(['metal', 'conservada', 'branco'])
  })

  it('leitura do medidor não é copiada: a saída mede de novo', () => {
    const agua = laudoSaidaDe(entrada(), contador()).ambientes[2]!.itens[0]!
    expect(agua.leitura).toBeUndefined()
  })

  it('a partir do vigente, leva o valor corrigido pelo adendo e não carrega a marca de origem', () => {
    const vigente = laudoVigente(entrada(), [adendo(1, 'i23', { cor: 'cinza' })])
    const parede = laudoSaidaDe(vigente, contador()).ambientes[1]!.itens[2]!
    expect(parede.cor).toBe('cinza')
    expect('origem' in parede).toBe(false)
  })
})

describe('compararLaudos', () => {
  it('marca igual, mudou com os campos, novo e removido', () => {
    const vigente = laudoVigente(entrada(), [])
    const saida = laudoSaidaDe(entrada(), contador())
    const cozinha = saida.ambientes[1]!
    // Piso da saída ficou regular; Pia foi apagada; um Armário entrou novo.
    cozinha.itens[0]!.estado = 'regular'
    cozinha.itens.splice(1, 1)
    cozinha.itens.push({ id: 'novo-arm', nome: 'Armário', campos: ['estado'], estado: 'bom', observacao: '' })
    // O resto repete o estado da entrada.
    saida.ambientes[0]!.itens[0]!.estado = 'bom'
    cozinha.itens.find((i) => i.refEntradaId === 'i23')!.estado = 'bom'
    saida.ambientes[2]!.itens[0]!.leitura = 1234

    const r = compararLaudos(vigente, saida)
    expect(r.map((g) => g.ambiente)).toEqual(['Sala', 'Cozinha', 'Medidores'])
    expect(r[0]!.itens.map((d) => d.tipo)).toEqual(['igual'])

    const coz = r[1]!.itens
    const piso = coz.find((d) => d.entrada?.id === 'i21')!
    expect(piso.tipo).toBe('mudou')
    expect(piso.campos).toEqual(['estado'])
    expect(coz.find((d) => d.saida?.id === 'novo-arm')!.tipo).toBe('novo')
    const pia = coz.find((d) => d.entrada?.id === 'i22')!
    expect(pia.tipo).toBe('removido')
    expect(pia.saida).toBeUndefined()
  })

  it('observação diferente não conta como mudança: a saída começa com ela vazia', () => {
    const vigente = laudoVigente(entrada(), [])
    const saida = laudoSaidaDe(entrada(), contador())
    saida.ambientes[0]!.itens[0]!.estado = 'bom'
    expect(compararLaudos(vigente, saida)[0]!.itens[0]!.tipo).toBe('igual')
  })

  it('ambiente inteiro apagado na saída aparece com os itens removidos', () => {
    const vigente = laudoVigente(entrada(), [])
    const saida = laudoSaidaDe(entrada(), contador())
    saida.ambientes.splice(2, 1)
    const r = compararLaudos(vigente, saida)
    const medidores = r.find((g) => g.ambiente === 'Medidores')!
    expect(medidores.itens).toHaveLength(1)
    expect(medidores.itens[0]!.tipo).toBe('removido')
  })
})

describe('correcaoDoFormulario', () => {
  // Campo em branco no editor do adendo quer dizer «manter»: mandar '' corrigiria o valor para vazio, e o PDF
  // diria que o adendo apagou o estado da porta.
  const item = { id: 'i1', nome: 'Porta', campos: ['estado', 'leitura', 'quantidade'] as const, observacao: '' }
  it('leva só o que foi preenchido, com número onde o campo é número', () => {
    expect(correcaoDoFormulario({ ...item, campos: [...item.campos] }, { estado: 'regular', leitura: '12,5', quantidade: '', observacao: '  ' }, ' Risco antigo. ')).toEqual({
      itemId: 'i1',
      campos: { estado: 'regular', leitura: 12.5 },
      justificativa: 'Risco antigo.',
    })
  })
  it('número fora da faixa do servidor some da correção, em vez de dar 422 no adendo inteiro', () => {
    expect(correcaoDoFormulario({ ...item, campos: [...item.campos] }, { leitura: '-1', quantidade: '2.5' }, 'x').campos).toEqual({})
  })
  it('ignora campo que o item não tem, menos a observação', () => {
    expect(correcaoDoFormulario({ ...item, campos: ['estado'] }, { pintura: 'nova', observacao: 'Trinca no batente.' }, 'x').campos).toEqual({ observacao: 'Trinca no batente.' })
  })
})
