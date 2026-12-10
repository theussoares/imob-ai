import { describe, expect, it } from 'vitest'
import { temAcaoNaCaixa, type AcaoNaTela } from '~~/layers/gestao/domain/vistoria-respostas'

/**
 * A caixa de ações da vistoria só existe se tiver botão dentro. Na contestada a única ação é o adendo, que
 * tem botão na seção da contestação, e a caixa aparecia vazia: uma moldura sem nada, que o gestor lia como
 * tela quebrada ou ação que não carregou.
 */
const p = (acoes: AcaoNaTela[], podeEditar = false) => ({ podeEditar, acoes })

describe('caixa de ações da vistoria', () => {
  it('some quando só sobram ações com botão em outra parte da tela', () => {
    expect(temAcaoNaCaixa(p(['publicarAdendo']))).toBe(false)
    expect(temAcaoNaCaixa(p(['reatribuir']))).toBe(false)
    expect(temAcaoNaCaixa(p(['reatribuir', 'publicarAdendo']))).toBe(false)
    expect(temAcaoNaCaixa(p([]))).toBe(false)
  })

  it('aparece com uma ação que ela mesma oferece, ou para salvar o laudo', () => {
    for (const a of ['enviarRevisao', 'devolver', 'publicar', 'reenviarEmail'] as const) {
      expect(temAcaoNaCaixa(p([a, 'publicarAdendo']))).toBe(true)
    }
    expect(temAcaoNaCaixa(p([], true))).toBe(true)
  })
})
