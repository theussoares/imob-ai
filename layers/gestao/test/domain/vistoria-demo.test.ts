import { describe, expect, it } from 'vitest'
import { locacoesSeed } from '../../domain/locacao-seed'
import { vistoriasDoDemo } from '../../domain/vistoria-demo'
import { estadoEfetivo } from '../../domain/vistoria-estados'
import { laudoVigente } from '../../domain/vistoria-laudo'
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
