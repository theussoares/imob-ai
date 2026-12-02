import { describe, expect, it } from 'vitest'
import { MockGestaoRepository } from '../../app/services/MockGestaoRepository'
import { armazemEmMemoria } from '../helpers/servidor-falso'

/**
 * O mock despacha por NOME as mesmas ações que o servidor (`ACOES_LOCACAO`). Sem estas entradas a tela
 * funcionaria em `http` e responderia «Ação desconhecida.» no demo, que é onde o painel é apresentado.
 */
const montar = () => {
  const banco = armazemEmMemoria()
  const repo = new MockGestaoRepository(banco, () => ({ nome: 'Helena' }), async () => { throw new Error('sem semente') }, () => '25/11/2026 10:00')
  const aberta = () => {
    const l = banco.atual().locacoes.find((x) => x.cobrancas.some((c) => !c.pago))!
    return { locacaoId: l.id, cobrancaId: l.cobrancas.find((c) => !c.pago)!.id }
  }
  return { repo, banco, aberta }
}

describe('mock: boleto, comprovante do cliente e visibilidade', () => {
  it('anexa o boleto pela mesma ação do servidor e o selo lê o campo', async () => {
    const { repo, aberta } = montar()
    const { locacaoId, cobrancaId } = aberta()
    const r = await repo.executar('locacao', locacaoId, 'anexarBoleto', { cobrancaId, documentoId: 'd-boleto', nome: 'boleto.pdf' })
    expect(r.ok && r.locacao!.cobrancas.find((c) => c.id === cobrancaId)!.boleto).toMatchObject({ documentoId: 'd-boleto', nome: 'boleto.pdf', anexadoPor: 'Helena' })
  })

  it('recusar e aceitar passam pelas funções do domínio (comprovante inexistente é recusado)', async () => {
    const { repo, aberta } = montar()
    const { locacaoId, cobrancaId } = aberta()
    const recusa = await repo.executar('locacao', locacaoId, 'recusarComprovanteCliente', { cobrancaId, comprovanteId: 'nao-existe', motivo: 'Valor ilegível' })
    expect(recusa).toEqual({ ok: false, erro: 'Comprovante não encontrado.' })
    const aceite = await repo.executar('locacao', locacaoId, 'aceitarComprovanteCliente', { cobrancaId, comprovanteId: 'nao-existe', valor: 100, data: '2026-11-24', forma: 'PIX' })
    expect(aceite).toEqual({ ok: false, erro: 'Comprovante não encontrado.' })
  })

  it('a chave «Visível ao cliente» liga e desliga o documento da locação', async () => {
    const { repo, aberta } = montar()
    const { locacaoId } = aberta()
    const env = await repo.enviarDocumento({ tipo: 'locacao', id: locacaoId }, { name: 'rg.pdf', size: 1000 }, { categoria: 'pessoas' })
    const doc = env.ok ? env.documento! : (() => { throw new Error('envio falhou') })()
    expect(doc.visivelCliente).toBe(false)
    const ligado = await repo.alterarVisibilidadeDocumento(doc, true)
    expect(ligado.ok && ligado.documento!.visivelCliente).toBe(true)
  })

  it('documento financeiro (boleto) não ganha a chave: mesma recusa do servidor', async () => {
    const { repo, aberta } = montar()
    const env = await repo.enviarDocumento({ tipo: 'locacao', id: aberta().locacaoId }, { name: 'boleto.pdf', size: 1000 }, { categoria: 'financeiro' })
    expect(await repo.alterarVisibilidadeDocumento(env.ok ? env.documento! : (() => { throw new Error('envio falhou') })(), true))
      .toEqual({ ok: false, erro: 'Boletos e comprovantes chegam ao cliente pela cobrança, não por aqui.' })
  })

  it('documento de venda não ganha a chave: 422 com a frase do servidor', async () => {
    const { repo, banco } = montar()
    const doc = banco.atual().documentos.find((d) => d.processoId.startsWith('V-'))!
    expect(await repo.alterarVisibilidadeDocumento(doc, true)).toEqual({ ok: false, erro: 'Só documentos de locação aparecem na Área do Cliente.' })
  })
})
