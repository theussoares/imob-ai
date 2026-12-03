import { describe, expect, it } from 'vitest'
import { locacoesSeed } from '../../domain/locacao-seed'
import { vistoriasDoDemo, vistoriasDoPortalDemo } from '../../domain/vistoria-demo'
import { estadoEfetivo, eventosDoCiclo, transicionar } from '../../domain/vistoria-estados'
import { compararLaudos, laudoVigente } from '../../domain/vistoria-laudo'
import { contestacaoDoCiclo, inquilinoAbriu } from '../../domain/vistoria-respostas'
import { progressoDoAmbiente } from '../../domain/vistoria-modelo'

/**
 * O demo é o que a Olmi vê na reunião antes de existir vistoria de verdade. Duas ameaças: um seed montado à
 * mão num estado que a máquina não alcança (a tela mostra botão que o servidor recusaria, e alguém demonstra um
 * fluxo que não existe), e o prazo de ciência vencer sozinho com o passar dos dias, virando a contestada em
 * «aprovada por decurso» numa demonstração marcada para a semana seguinte.
 */
const agora = new Date('2026-12-02T15:00:00Z')
let n = 0
const gerarId = () => `id-${++n}`
const membro = { id: 'demo-membro', nome: 'Dono do demo' }
const semente = () => vistoriasDoDemo(locacoesSeed('2026-12-02'), agora, gerarId, membro)

describe('vistorias semeadas no demo', () => {
  it('na locação ativa: entrada aceita e preenchida, e a saída em rascunho comparando com ela', () => {
    const vs = semente()
    const ativa = locacoesSeed('2026-12-02').find((l) => l.status === 'Ativa')!
    const daAtiva = vs.filter((r) => r.vistoria.locacaoId === ativa.id)
    const entrada = daAtiva.find((r) => r.vistoria.tipo === 'entrada')!
    const saida = daAtiva.find((r) => r.vistoria.tipo === 'saida')!
    expect(estadoEfetivo(entrada.vistoria, agora)).toBe('aceita')
    expect(entrada.eventos.map((e) => e.tipo)).toEqual(['criada', 'publicada', 'email_enviado', 'aberta_pelo_inquilino', 'aceita'])
    for (const a of entrada.vistoria.laudo.ambientes) {
      const p = progressoDoAmbiente(a)
      expect(p.avaliados, a.nome).toBe(p.total)
    }
    expect(saida.vistoria.estado).toBe('rascunho')
    expect(saida.vistoria.entradaId).toBe(entrada.vistoria.id)
    expect(saida.vistoria.vistoriadorId).toBe(membro.id)
    const refs = new Set(entrada.vistoria.laudo.ambientes.flatMap((a) => a.itens.map((i) => i.id)))
    expect(saida.vistoria.laudo.ambientes.flatMap((a) => a.itens).every((i) => i.refEntradaId && refs.has(i.refEntradaId))).toBe(true)
  })

  it('a saída vem pela metade: parte dos ambientes completa, o resto por fazer', () => {
    const saida = semente().find((r) => r.vistoria.tipo === 'saida')!
    const prog = saida.vistoria.laudo.ambientes.map(progressoDoAmbiente)
    expect(prog.some((p) => p.avaliados === p.total)).toBe(true)
    expect(prog.some((p) => p.avaliados < p.total)).toBe(true)
  })

  it('em outra locação: entrada contestada e corrigida por adendo, de volta ao inquilino com o prazo aberto', () => {
    const vs = semente()
    const r = vs.find((x) => x.vistoria.adendos.length)!
    expect(r.vistoria.locacaoId).not.toBe(vs.find((x) => x.vistoria.tipo === 'saida')!.vistoria.locacaoId)
    expect(estadoEfetivo(r.vistoria, agora)).toBe('publicada')
    expect(new Date(r.vistoria.prazoAte!).getTime()).toBeGreaterThan(agora.getTime())
    const tipos = r.eventos.map((e) => e.tipo)
    expect(tipos).toEqual(['criada', 'publicada', 'email_enviado', 'aberta_pelo_inquilino', 'contestada', 'adendo_publicado', 'email_enviado'])
    // A contestação é história do ciclo anterior: a gestão não deve vê-la como pendente.
    expect(contestacaoDoCiclo(r.eventos)).toBeNull()
    expect(inquilinoAbriu(r.eventos)).toBeNull()
    const contestados = (r.eventos.find((e) => e.tipo === 'contestada')!.dados.itens as { itemId: string }[]).map((i) => i.itemId)
    const corrigido = r.vistoria.adendos[0]!.correcoes[0]!.itemId
    expect(contestados).toContain(corrigido)
    const vigente = laudoVigente(r.vistoria.laudo, r.vistoria.adendos)
    expect(vigente.ambientes.flatMap((a) => a.itens).find((i) => i.id === corrigido)!.origem.estado?.adendo).toBe(1)
  })

  it('sem locação em andamento não semeia nada', () => {
    const encerradas = locacoesSeed('2026-12-02').filter((l) => l.status === 'Encerrada')
    expect(vistoriasDoDemo(encerradas, agora, gerarId, membro)).toEqual([])
  })
})

/**
 * O cenário da Área do Cliente é outro: o cliente da demonstração só tem vínculo com a locação ativa, e as telas
 * que nunca tinham sido vistas (aceite, contestação, «O laudo foi corrigido», comparação) pedem nela uma vistoria
 * publicada de prazo aberto e uma entrada que já passou por adendo. Um rascunho não aparece no portal.
 */
describe('vistorias semeadas na Área do Cliente da demonstração', () => {
  const ativa = () => locacoesSeed('2026-12-02').find((l) => l.status === 'Ativa')!
  const portal = () => vistoriasDoPortalDemo(ativa(), agora, gerarId, membro)
  const inquilino = { tipo: 'inquilino' as const, portalUserId: 'portal-demo' }

  it('a entrada foi contestada, corrigida por adendo e aceita depois da correção', () => {
    const e = portal().find((r) => r.vistoria.tipo === 'entrada')!
    expect(estadoEfetivo(e.vistoria, agora)).toBe('aceita')
    expect(e.vistoria.adendos).toHaveLength(1)
    // O aceite é do ciclo do adendo: aceitar antes dele seria aceitar o laudo que o adendo corrigiu.
    expect(eventosDoCiclo(e.eventos).map((x) => x.tipo)).toEqual(['email_enviado', 'aberta_pelo_inquilino', 'aceita'])
    expect(e.eventos.some((x) => x.tipo === 'contestada')).toBe(true)
  })

  it('a saída está publicada, de prazo aberto, e o inquilino pode aceitar ou contestar', () => {
    const vs = portal()
    const e = vs.find((r) => r.vistoria.tipo === 'entrada')!
    const s = vs.find((r) => r.vistoria.tipo === 'saida')!
    expect(estadoEfetivo(s.vistoria, agora)).toBe('publicada')
    expect(new Date(s.vistoria.prazoAte!).getTime()).toBeGreaterThan(agora.getTime())
    expect(transicionar(s.vistoria, 'aceitar', inquilino, agora).ok).toBe(true)
    expect(transicionar(s.vistoria, 'contestar', inquilino, agora).ok).toBe(true)
    expect(s.vistoria.entradaId).toBe(e.vistoria.id)
    for (const a of s.vistoria.laudo.ambientes) {
      const p = progressoDoAmbiente(a)
      expect(p.avaliados, a.nome).toBe(p.total)
    }
  })

  it('a comparação da saída tem o que mostrar: itens iguais e itens que mudaram', () => {
    const vs = portal()
    const e = vs.find((r) => r.vistoria.tipo === 'entrada')!.vistoria
    const s = vs.find((r) => r.vistoria.tipo === 'saida')!.vistoria
    const tipos = compararLaudos(laudoVigente(e.laudo, e.adendos), s.laudo).flatMap((g) => g.itens.map((i) => i.tipo))
    expect(tipos).toContain('igual')
    expect(tipos.filter((t) => t === 'mudou').length).toBeGreaterThanOrEqual(2)
  })

  it('a saída parte do que a entrada registrou: só mudam os itens piorados de propósito', () => {
    // Preencher a saída do zero «melhorava» sozinho o piso que a entrada deixou regular: a comparação mostrava ao
    // inquilino um reparo que ninguém fez.
    const vs = portal()
    const e = vs.find((r) => r.vistoria.tipo === 'entrada')!.vistoria
    const s = vs.find((r) => r.vistoria.tipo === 'saida')!.vistoria
    const mudaram = compararLaudos(laudoVigente(e.laudo, e.adendos), s.laudo).flatMap((g) =>
      g.itens.filter((i) => i.tipo === 'mudou').map((i) => `${g.ambiente}/${i.saida!.nome}`),
    )
    expect(mudaram).toEqual(['Sala/Parede', 'Cozinha/Torneira', 'Dormitório 1/Porta'])
  })
})
