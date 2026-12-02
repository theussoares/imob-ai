import { runInNewContext } from 'node:vm'
import { describe, expect, test } from 'vitest'
import { GESTAO_SPLASH_HTML } from '~~/server/utils/gestao-splash'
import { CHAVE_TEMA_GESTAO, SCRIPT_TEMA_GESTAO } from '~~/shared/tema-gestao'

/** Roda o script do `<head>` num "navegador" mínimo e devolve se a classe escura ficou no <html>. */
function escuroDepoisDoScript(opcoes: { guardado?: string | null; sistemaEscuro?: boolean; armazenamentoLanca?: boolean }) {
  const classes = new Set<string>()
  runInNewContext(SCRIPT_TEMA_GESTAO, {
    localStorage: {
      getItem: (k: string) => {
        if (opcoes.armazenamentoLanca) throw new Error('SecurityError')
        return k === CHAVE_TEMA_GESTAO ? (opcoes.guardado ?? null) : null
      },
    },
    matchMedia: () => ({ matches: !!opcoes.sistemaEscuro }),
    document: { documentElement: { classList: { add: (c: string) => classes.add(c) } } },
  })
  return classes.has('gestao-escuro')
}

describe('SCRIPT_TEMA_GESTAO', () => {
  test('escolha explícita vence o sistema, nos dois sentidos', () => {
    expect(escuroDepoisDoScript({ guardado: 'escuro', sistemaEscuro: false })).toBe(true)
    expect(escuroDepoisDoScript({ guardado: 'claro', sistemaEscuro: true })).toBe(false)
  })

  test('sem escolha guardada, segue o sistema', () => {
    expect(escuroDepoisDoScript({ sistemaEscuro: true })).toBe(true)
    expect(escuroDepoisDoScript({ sistemaEscuro: false })).toBe(false)
  })

  // Navegação privada e política de armazenamento fazem o localStorage lançar. O script roda no <head>,
  // antes de tudo: se lançasse, o erro derrubaria o resto do bloco e o tema nunca seria aplicado.
  test('armazenamento bloqueado não lança e deixa o tema claro', () => {
    expect(() => escuroDepoisDoScript({ armazenamentoLanca: true, sistemaEscuro: true })).not.toThrow()
    expect(escuroDepoisDoScript({ armazenamentoLanca: true, sistemaEscuro: true })).toBe(false)
  })
})

// O esqueleto do /gestao foi o primeiro dono desse script. Se alguém voltar a colar uma cópia ali, o
// painel e o portal passam a decidir o tema por critérios diferentes.
test('o esqueleto do /gestao embute o mesmo script', () => {
  expect(GESTAO_SPLASH_HTML).toContain(`<script>${SCRIPT_TEMA_GESTAO}</script>`)
})
