import { describe, expect, it } from 'vitest'
import {
  diferencasLaudo,
  linhasDosAdendos,
  linhasDaComparacao,
  resumoDaComparacao,
  duracaoVideoOk,
  AMBIENTES_PADRAO,
  OPCOES_ESTADO,
  OPCOES_MATERIAL,
  OPCOES_PINTURA,
  laudoPadrao,
  novoAmbiente,
  numeracao,
  progressoDoAmbiente,
  ambienteParaAbrir,
  progressoDoLaudo,
} from '../../domain/vistoria-modelo'
import type { LaudoVistoria } from '../../domain/types'
import { laudoVigente } from '../../domain/vistoria-laudo'

/** Gerador de id previsível: o modelo nunca inventa id sozinho, porque no campo ele vem do aparelho. */
function contador(prefixo = 'id') {
  let n = 0
  return () => `${prefixo}${++n}`
}

describe('lista padrão de ambientes', () => {
  it('segue a da Olmi, na ordem', () => {
    expect(AMBIENTES_PADRAO.map((a) => a.nome)).toEqual([
      'Sala',
      'Cozinha',
      'Banheiro',
      'Corredor',
      'Dormitório 1',
      'Dormitório 2',
      'Área de serviço / Quintal',
      'Frente do imóvel',
      'Medidores',
    ])
  })

  it('medidores usam leitura, não material', () => {
    const m = AMBIENTES_PADRAO.find((a) => a.nome === 'Medidores')!
    expect(m.itens.map((i) => i.nome)).toEqual(['Água', 'Energia', 'Gás'])
    expect(m.itens.every((i) => i.campos.includes('leitura') && !i.campos.includes('material'))).toBe(true)
  })

  it('chaves entregues é quantidade na frente do imóvel', () => {
    const frente = AMBIENTES_PADRAO.find((a) => a.nome === 'Frente do imóvel')!
    const chaves = frente.itens.find((i) => i.nome === 'Chaves entregues')!
    expect(chaves.campos).toEqual(['quantidade'])
  })

  it('luminária e interruptores só têm estado e cor, sem material nem pintura', () => {
    for (const a of AMBIENTES_PADRAO) {
      for (const i of a.itens.filter((i) => /^Luminária|^Interruptores/.test(i.nome))) {
        expect([...i.campos].sort()).toEqual(['cor', 'estado'])
      }
    }
  })

  it('todo item fora dos medidores e das chaves tem estado', () => {
    // Sem estado o item não entra na comparação de saída, que é onde a vistoria vale dinheiro.
    for (const a of AMBIENTES_PADRAO.filter((a) => a.nome !== 'Medidores')) {
      for (const i of a.itens.filter((i) => i.nome !== 'Chaves entregues')) expect(i.campos).toContain('estado')
    }
  })
})

describe('laudo padrão e ambiente novo', () => {
  it('laudo padrão tem os ambientes da lista, com id novo em cada ambiente e item e observação vazia', () => {
    const laudo = laudoPadrao(contador())
    expect(laudo.ambientes.map((a) => a.nome)).toEqual(AMBIENTES_PADRAO.map((a) => a.nome))
    const ids = laudo.ambientes.flatMap((a) => [a.id, ...a.itens.map((i) => i.id)])
    expect(new Set(ids).size).toBe(ids.length)
    expect(laudo.ambientes.flatMap((a) => a.itens).every((i) => i.observacao === '')).toBe(true)
  })

  it('laudo padrão não compartilha array com a lista padrão', () => {
    const laudo = laudoPadrao(contador())
    laudo.ambientes[0]!.itens[0]!.campos.push('leitura')
    expect(AMBIENTES_PADRAO[0]!.itens[0]!.campos).not.toContain('leitura')
  })

  it('ambiente com nome da lista padrão nasce com os itens dela; nome livre nasce vazio', () => {
    const gerar = contador()
    expect(novoAmbiente('Dormitório 1', gerar).itens.length).toBeGreaterThan(0)
    const livre = novoAmbiente('Escritório', gerar)
    expect(livre.nome).toBe('Escritório')
    expect(livre.itens).toEqual([])
  })
})

describe('numeração', () => {
  it('deriva da ordem e acompanha a remoção de um ambiente', () => {
    const laudo: LaudoVistoria = {
      ambientes: [
        { id: 'sala', nome: 'Sala', itens: [{ id: 'porta', nome: 'Porta', campos: ['estado'], observacao: '' }] },
        {
          id: 'coz',
          nome: 'Cozinha',
          itens: [
            { id: 'piso', nome: 'Piso', campos: ['estado'], observacao: '' },
            { id: 'pia', nome: 'Pia', campos: ['estado'], observacao: '' },
          ],
        },
      ],
    }
    const antes = numeracao(laudo)
    expect(antes.get('sala')).toBe('1')
    expect(antes.get('porta')).toBe('1.1')
    expect(antes.get('coz')).toBe('2')
    expect(antes.get('pia')).toBe('2.2')

    const depois = numeracao({ ambientes: laudo.ambientes.slice(1) })
    expect(depois.get('coz')).toBe('1')
    expect(depois.get('piso')).toBe('1.1')
    expect(depois.has('sala')).toBe(false)
  })
})

describe('opções de escolha', () => {
  it('valores não têm acento', () => {
    for (const o of [...OPCOES_MATERIAL, ...OPCOES_PINTURA, ...OPCOES_ESTADO]) expect(o.valor).toMatch(/^[a-z_]+$/)
  })

  it('estado traz a escala da spec, do novo ao que não funciona', () => {
    expect(OPCOES_ESTADO.map((o) => o.rotulo)).toEqual(['Novo', 'Bom', 'Regular', 'Ruim', 'Não funciona'])
  })
})

describe('vídeo da vistoria', () => {
  // O vídeo sobe como o aparelho gravou (sem transcodificar, decisão da spec): o limite de duração é o que
  // segura o tamanho, e um vídeo de vários minutos travaria a fila em 4G.
  it('aceita até 60 s e recusa acima', () => {
    expect(duracaoVideoOk(60)).toBe(true)
    expect(duracaoVideoOk(61)).toBe(false)
  })

  it('recusa duração que o navegador não conseguiu ler', () => {
    expect(duracaoVideoOk(Number.NaN)).toBe(false)
    expect(duracaoVideoOk(Number.POSITIVE_INFINITY)).toBe(false)
  })
})

describe('diferença entre a cópia do aparelho e a do servidor', () => {
  // No conflito o vistoriador escolhe entre as duas cópias inteiras; escolher sem ver o que muda é escolher
  // às cegas qual trabalho jogar fora.
  const base = (): LaudoVistoria => ({
    ambientes: [
      { id: 'a1', nome: 'Sala', itens: [{ id: 'i1', nome: 'Piso', campos: ['estado'], estado: 'bom', observacao: '' }, { id: 'i2', nome: 'Teto', campos: ['estado'], observacao: '' }] },
    ],
  })

  it('cópias iguais não têm diferença', () => {
    expect(diferencasLaudo(base(), base())).toEqual([])
  })

  it('a ordem das chaves não conta (o jsonb do Postgres devolve reordenado)', () => {
    const servidor = base()
    const [i1] = servidor.ambientes[0]!.itens
    servidor.ambientes[0]!.itens[0] = { observacao: i1!.observacao, estado: i1!.estado, campos: i1!.campos, nome: i1!.nome, id: i1!.id }
    expect(diferencasLaudo(base(), servidor)).toEqual([])
  })

  it('aponta o item alterado com a numeração, e o ambiente que só existe de um lado', () => {
    const local = base()
    local.ambientes[0]!.itens[0]!.estado = 'ruim'
    local.ambientes.push({ id: 'a2', nome: 'Cozinha', itens: [] })
    expect(diferencasLaudo(local, base())).toEqual(['1.1 Piso', '2 Cozinha (só no aparelho)'])
    expect(diferencasLaudo(base(), local)).toEqual(['1.1 Piso', 'Cozinha (só no servidor)'])
  })
})

describe('linhasDosAdendos: o que o inquilino lê antes da nova ciência', () => {
  // O PDF e o portal marcam o campo corrigido com «(adendo N)», mas sem a justificativa o inquilino daria ciência a
  // uma correção sem saber por quê, que é o motivo de o adendo existir à parte do laudo.
  it('uma linha por item corrigido, com numeração do laudo, valor impresso e justificativa, em ordem de número', () => {
    let n = 0
    const laudo = laudoPadrao(() => `id-${++n}`)
    const porta = laudo.ambientes[0]!.itens[0]!
    const piso = laudo.ambientes[0]!.itens[1]!
    const linhas = linhasDosAdendos(laudo, [
      { id: 'a2', numero: 2, publicadoEm: '2026-12-06T10:00:00.000Z', correcoes: [{ itemId: piso.id, campos: { observacao: 'trinca perto da janela' }, justificativa: 'Vista na revisita.' }] },
      { id: 'a1', numero: 1, publicadoEm: '2026-12-04T10:00:00.000Z', correcoes: [
        { itemId: porta.id, campos: { estado: 'regular', pintura: 'desgastada' }, justificativa: 'Fotos do inquilino.' },
        { itemId: 'sumiu', campos: { estado: 'ruim' }, justificativa: 'x' },
      ] },
    ])
    expect(linhas).toEqual([
      { numero: 1, publicadoEm: '2026-12-04T10:00:00.000Z', itens: [{ item: `1.1 ${porta.nome}`, mudancas: 'estado - regular; pintura - desgastada', justificativa: 'Fotos do inquilino.' }] },
      { numero: 2, publicadoEm: '2026-12-06T10:00:00.000Z', itens: [{ item: `1.2 ${piso.nome}`, mudancas: 'observações - trinca perto da janela', justificativa: 'Vista na revisita.' }] },
    ])
  })
})

describe('linhasDaComparacao: entrada × saída na tela', () => {
  /**
   * A gestão e o inquilino leem a mesma comparação. A ameaça é o item que some: removido da saída, ele não tem
   * linha no laudo e a tela por item («Na entrada: …») nunca o mostra, justamente o que vale caução.
   */
  const entrada: LaudoVistoria = {
    ambientes: [
      {
        id: 'a1',
        nome: 'Sala',
        itens: [
          { id: 'e1', nome: 'Piso', campos: ['material', 'estado'], material: 'ceramica', estado: 'bom', observacao: '' },
          { id: 'e2', nome: 'Porta', campos: ['material', 'estado'], material: 'madeira', estado: 'bom', observacao: '' },
          { id: 'e3', nome: 'Janela', campos: ['estado'], estado: 'bom', observacao: '' },
        ],
      },
    ],
  }
  const saida: LaudoVistoria = {
    ambientes: [
      {
        id: 's1',
        nome: 'Sala',
        itens: [
          { id: 's11', nome: 'Piso', campos: ['material', 'estado'], material: 'ceramica', estado: 'ruim', observacao: 'riscado', refEntradaId: 'e1' },
          { id: 's12', nome: 'Porta', campos: ['material', 'estado'], material: 'madeira', estado: 'bom', observacao: '', refEntradaId: 'e2' },
          { id: 's13', nome: 'Ar-condicionado', campos: ['estado'], estado: 'bom', observacao: '' },
        ],
      },
    ],
  }

  it('cada item com o que mudou, o novo e o removido, e as contas do resumo', () => {
    const r = linhasDaComparacao(laudoVigente(entrada, []), saida)
    expect(r.resumo).toEqual({ igual: 1, mudou: 1, novo: 1, removido: 1 })
    expect(resumoDaComparacao(r.resumo)).toBe('1 mudou · 1 novo · 1 fora da saída · 1 igual')
    expect(resumoDaComparacao({ igual: 0, mudou: 2, novo: 3, removido: 0 })).toBe('2 mudaram · 3 novos · 0 fora da saída · 0 iguais')
    const itens = r.ambientes[0]!.itens
    expect(itens.find((i) => i.nome === 'Piso')).toMatchObject({ tipo: 'mudou', campos: ['estado'], entrada: 'material - cerâmica; estado - bom', saida: 'material - cerâmica; estado - ruim. Observações: riscado' })
    expect(itens.find((i) => i.nome === 'Ar-condicionado')).toMatchObject({ tipo: 'novo', entrada: '', saida: 'estado - bom' })
    expect(itens.find((i) => i.nome === 'Janela')).toMatchObject({ tipo: 'removido', entrada: 'estado - bom', saida: '' })
  })

  it('o lado da entrada é o vigente: a correção do adendo aparece marcada', () => {
    const vig = laudoVigente(entrada, [{ id: 'ad', numero: 1, publicadoEm: '2026-01-05T12:00:00.000Z', correcoes: [{ itemId: 'e1', campos: { estado: 'regular' }, justificativa: 'x' }] }])
    const piso = linhasDaComparacao(vig, saida).ambientes[0]!.itens.find((i) => i.nome === 'Piso')!
    expect(piso.entrada).toMatch(/estado - regular \(adendo 1\)/)
  })

  it('problemas relatados entram como referência, numa lista à parte, do mais antigo ao mais novo', () => {
    // À parte porque o relato é da locação, não de um item: misturado aos itens, a goteira do banheiro viraria
    // «mudou» de algum item e entraria na conta do resumo, que é a pergunta da caução.
    const ocorrencias = [
      { id: 'o2', criadaEm: '2026-06-01T10:00:00.000Z', texto: 'Infiltração na sala.' },
      { id: 'o1', criadaEm: '2026-03-01T10:00:00.000Z', texto: 'Goteira no banheiro.' },
    ]
    const sem = linhasDaComparacao(laudoVigente(entrada, []), saida)
    const com = linhasDaComparacao(laudoVigente(entrada, []), saida, ocorrencias)
    expect(com.ocorrencias.map((o) => o.id)).toEqual(['o1', 'o2'])
    expect(com.resumo).toEqual(sem.resumo)
    expect(com.ambientes).toEqual(sem.ambientes)
    expect(sem.ocorrencias).toEqual([])
    expect(ocorrencias.map((o) => o.id)).toEqual(['o2', 'o1'])
  })
})


describe('progresso do ambiente no campo', () => {
  // O campo abre com os ambientes recolhidos (a lista padrão passa de 270 campos), e a contagem no resumo é o que
  // diz ao vistoriador onde ainda falta. A ameaça é a contagem mentir: um ambiente «8/8» com item sem estado
  // seria fechado e esquecido, e o laudo publicado sairia com o item em branco.
  const amb = (itens: LaudoVistoria['ambientes'][number]['itens']) => ({ id: 'a', nome: 'Sala', itens })
  const item = (o: Partial<LaudoVistoria['ambientes'][number]['itens'][number]> = {}) => ({ id: Math.random().toString(36), nome: 'Porta', campos: ['material', 'estado'] as const, observacao: '', ...o }) as LaudoVistoria['ambientes'][number]['itens'][number]

  it('conta o item pelo estado, não pelos outros campos', () => {
    expect(progressoDoAmbiente(amb([item({ estado: 'bom' }), item({ material: 'madeira' }), item()]))).toEqual({ avaliados: 1, total: 3 })
  })

  it('observação sozinha não conta: o estado é o que o laudo afirma', () => {
    expect(progressoDoAmbiente(amb([item({ observacao: 'riscada' })]))).toEqual({ avaliados: 0, total: 1 })
  })

  it('item sem campo de estado (medidor) conta quando os campos dele estão preenchidos', () => {
    const medidor = (o = {}) => item({ nome: 'Relógio de luz', campos: ['leitura'], ...o })
    expect(progressoDoAmbiente(amb([medidor({ leitura: 0 }), medidor()]))).toEqual({ avaliados: 1, total: 2 })
  })

  it('item sem campo nenhum conta como avaliado: não há o que preencher', () => {
    expect(progressoDoAmbiente(amb([item({ campos: [] })]))).toEqual({ avaliados: 1, total: 1 })
  })

  it('ambiente vazio é 0/0', () => {
    expect(progressoDoAmbiente(amb([]))).toEqual({ avaliados: 0, total: 0 })
  })

  it('abre o primeiro ambiente ainda incompleto; com tudo completo, o primeiro; sem ambiente, nenhum', () => {
    const l = (ambientes: LaudoVistoria['ambientes']): LaudoVistoria => ({ ambientes })
    const completo = (id: string) => ({ id, nome: id, itens: [item({ estado: 'bom' })] })
    const falta = (id: string) => ({ id, nome: id, itens: [item({ estado: 'bom' }), item()] })
    expect(ambienteParaAbrir(l([completo('a'), falta('b'), falta('c')]))).toBe('b')
    expect(ambienteParaAbrir(l([completo('a'), completo('b')]))).toBe('a')
    expect(ambienteParaAbrir(l([]))).toBeNull()
  })

  describe('progresso do laudo inteiro, na barra do topo', () => {
    const l = (ambientes: LaudoVistoria['ambientes']): LaudoVistoria => ({ ambientes })
    const com = (id: string, avaliados: number, total: number) => ({
      id,
      nome: id,
      itens: Array.from({ length: total }, (_, k) => item(k < avaliados ? { estado: 'bom' } : {})),
    })

    it('conta ambientes completos, e o percentual sai dos itens', () => {
      // Pelo número de ambientes, o banheiro de 12 itens e os medidores de 3 valeriam o mesmo, e a barra diria que
      // falta pouco com o banheiro inteiro em branco.
      expect(progressoDoLaudo(l([com('a', 12, 12), com('b', 0, 3)]))).toEqual({ ambientesCompletos: 1, ambientes: 2, percentual: 80 })
    })

    it('arredonda para baixo: 100% só com tudo avaliado', () => {
      // 199 de 200 é 99,5%: arredondado, a barra diria 100% com um item em branco.
      expect(progressoDoLaudo(l([com('a', 199, 200)])).percentual).toBe(99)
      expect(progressoDoLaudo(l([com('a', 200, 200)])).percentual).toBe(100)
    })

    it('laudo sem item nenhum é 0%, não divisão por zero', () => {
      expect(progressoDoLaudo(l([]))).toEqual({ ambientesCompletos: 0, ambientes: 0, percentual: 0 })
      expect(progressoDoLaudo(l([com('a', 0, 0)]))).toEqual({ ambientesCompletos: 1, ambientes: 1, percentual: 0 })
    })
  })
})
