import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { stripComments } from '../helpers/strip-comments'

/**
 * A marca de pendência da lista de contratos precisa sumir depois que a pessoa age. Sem teste de componente
 * no repositório (ver vitest.config.ts), a trava é de fonte: o que quebra aqui quebra em silêncio, com a
 * marca velha na tela.
 */
const ler = (...p: string[]) => readFileSync(join(process.cwd(), ...p), 'utf8')

describe('recarregarLista do usePortalLocacao', () => {
  const fonte = stripComments(ler('app', 'composables', 'usePortalLocacao.ts'))
  const inicio = fonte.indexOf('async function recarregarLista')
  const corpo = fonte.slice(inicio, fonte.indexOf('\n  }\n', inicio))

  test('só troca a lista, sem estado de carga, erro nem detalhe', () => {
    expect(inicio).toBeGreaterThan(-1)
    expect(corpo).toContain('lista.value =')
    for (const proibido of ['pendente', 'erro', 'falhaLista', 'carregarDetalhe']) expect(corpo).not.toContain(proibido)
  })

  test('é devolvida pelo composable', () => {
    expect(fonte).toMatch(/return \{[^}]*\brecarregarLista\b/)
  })
})

describe('quem chama recarregarLista depois de agir', () => {
  test('financeiro.vue, ao enviar o comprovante', () => {
    const f = stripComments(ler('app', 'pages', 'area-cliente', 'financeiro.vue'))
    const corpo = f.slice(f.indexOf('function aoEnviar'), f.indexOf('</script>'))
    expect(corpo).toContain('void recarregarLista()')
  })

  test('a vistoria, depois de aceitar e de contestar, recarrega a lista de contratos', () => {
    const f = stripComments(ler('app', 'pages', 'area-cliente', 'vistorias', '[vistoriaId]', 'index.vue'))
    expect(f).toMatch(/recarregarLista: recarregarListaContratos\b[^}]*\} = usePortalLocacao\(\)/)
    const chamadas = f.match(/void recarregarListaContratos\(\)/g) ?? []
    expect(chamadas.length).toBeGreaterThanOrEqual(2)
    const aceitar = f.slice(f.indexOf('async function aceitar'))
    expect(aceitar.slice(0, aceitar.indexOf('catch'))).toContain('recarregarListaContratos()')
    const iniContestar = f.indexOf('/contestar`')
    const contestar = f.slice(iniContestar, f.indexOf('catch', iniContestar))
    expect(contestar).toContain('recarregarListaContratos()')
  })

  test('a vistoria, ao cair na saída «prazo», também recarrega a lista de contratos', () => {
    const f = stripComments(ler('app', 'pages', 'area-cliente', 'vistorias', '[vistoriaId]', 'index.vue'))
    const ramos = f.split("f.saida === 'prazo'").slice(1)
    expect(ramos).toHaveLength(2)
    for (const r of ramos) expect(r.slice(0, r.indexOf('} else {'))).toContain('void recarregarListaContratos()')
  })
})

describe('guarda de geração da lista do usePortalLocacao', () => {
  const fonte = stripComments(ler('app', 'composables', 'usePortalLocacao.ts'))

  test('limpar incrementa a geração e as duas buscas só atribuem se ela ainda for a atual', () => {
    const limpar = fonte.slice(fonte.indexOf('function limpar'))
    expect(limpar.slice(0, limpar.indexOf('\n  }\n'))).toContain('geracaoLista++')
    expect(fonte.match(/\+\+geracaoLista/g) ?? []).toHaveLength(2)
    expect(fonte.match(/if \(geracao === geracaoLista\) lista\.value = /g) ?? []).toHaveLength(2)
    expect(fonte.match(/lista\.value = /g) ?? []).toHaveLength(3) // as duas buscas + o zerar do limpar
  })
})
