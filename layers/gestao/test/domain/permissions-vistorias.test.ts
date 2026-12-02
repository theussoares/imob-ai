import { describe, expect, it } from 'vitest'
import {
  alterarPermissao,
  capacidades,
  DEFINICOES_PERMISSAO,
  locacoesArquivadas,
  locacoesVisiveis,
  matrizComPadrao,
  matrizPadrao,
  MENU,
  menuVisivel,
  ORDEM_PERFIS,
  processosArquivados,
  processosVisiveis,
  rotaInicial,
  sessaoDoPerfil,
  valorFixo,
} from '../../domain/permissions'
import { locacoesSeed } from '../../domain/locacao-seed'
import { processosSeed } from '../../domain/seed'
import type { MatrizPermissoes, PermChave, Perfil } from '../../domain/types'

const CHAVES_DE_VISTORIA: PermChave[] = ['vistorias', 'publicarVistoria']

describe('perfil vistoriador na matriz padrão', () => {
  it('vistorias: só recepção, jurídico e dono', () => {
    expect(matrizPadrao().vistorias).toEqual({ corretor: 'nao', recepcao: 'sim', juridico: 'sim', dono: 'sim', vistoriador: 'nao' })
  })

  it('publicarVistoria: ninguém pula a revisão por padrão, só quem já revisa', () => {
    expect(matrizPadrao().publicarVistoria).toEqual({ corretor: 'nao', recepcao: 'sim', juridico: 'sim', dono: 'sim', vistoriador: 'nao' })
  })

  it('vistoriador tem não em toda chave antiga, inclusive verTodos', () => {
    const m = matrizPadrao()
    for (const def of DEFINICOES_PERMISSAO.filter((d) => !CHAVES_DE_VISTORIA.includes(d.chave))) {
      expect(m[def.chave].vistoriador, def.chave).toBe('nao')
    }
  })

  it('vistoriador entra por último na ordem dos perfis', () => {
    expect(ORDEM_PERFIS).toEqual(['corretor', 'recepcao', 'juridico', 'dono', 'vistoriador'])
  })

  it('capacidades expõe vistorias e publicarVistoria', () => {
    const m = matrizPadrao()
    expect(capacidades(m, sessaoDoPerfil('recepcao')).vistorias).toBe(true)
    expect(capacidades(m, sessaoDoPerfil('recepcao')).publicarVistoria).toBe(true)
    expect(capacidades(m, sessaoDoPerfil('corretor')).vistorias).toBe(false)
    const v = capacidades(m, sessaoDoPerfil('vistoriador'))
    expect(v.vistorias).toBe(false)
    expect(v.publicarVistoria).toBe(false)
    expect(v.verTodos).toBe(false)
    expect(v.editar).toBe(false)
  })
})

describe('travas do vistoriador', () => {
  // O recorte do vistoriador é do perfil, não da matriz: se o Dono pudesse ligar `verTodos` ou `valores`
  // para ele, os endpoints que olham só a matriz serviriam locações inteiras a quem só devia ver endereço.
  it('Dono não liga chave antiga para o vistoriador', () => {
    const r = alterarPermissao(matrizPadrao(), 'valores', 'vistoriador', 'sim')
    expect(r.ok).toBe(false)
  })

  it('aceita gravar não em verTodos só para o vistoriador', () => {
    expect(alterarPermissao(matrizPadrao(), 'verTodos', 'vistoriador', 'nao').ok).toBe(true)
    expect(alterarPermissao(matrizPadrao(), 'verTodos', 'corretor', 'nao').ok).toBe(false)
  })

  it('vistorias (gerir: atribuir, revisar, publicar) fica travada em não para o vistoriador', () => {
    // Com ela ligada, o servidor da Fase 2 trataria o vistoriador como gestor: listaria as vistorias do tenant
    // inteiro e poderia reatribuí-las. O recorte «só as atribuídas» é do perfil (spec), não de uma célula.
    expect(valorFixo('vistorias', 'vistoriador')).toBe('nao')
    expect(alterarPermissao(matrizPadrao(), 'vistorias', 'vistoriador', 'sim').ok).toBe(false)
  })

  it('publicarVistoria do vistoriador é configurável', () => {
    const r = alterarPermissao(matrizPadrao(), 'publicarVistoria', 'vistoriador', 'sim')
    expect(r.ok && r.matriz.publicarVistoria.vistoriador).toBe('sim')
  })
})

describe('visibilidade sem corretor', () => {
  // Hoje a regra é `l.corretorId === sessao.corretorId`; o vistoriador tem corretorId = null, então
  // veria toda locação e todo processo sem corretor.
  const locacoes = locacoesSeed().map((l, i) => (i === 0 ? { ...l, corretorId: null as unknown as string } : l))
  const processos = processosSeed().map((p, i) => (i === 0 ? { ...p, corretorId: null as unknown as string } : p))
  const vist = sessaoDoPerfil('vistoriador')

  it('locacoesVisiveis devolve vazio para o vistoriador, inclusive locação sem corretor', () => {
    expect(locacoesVisiveis(matrizPadrao(), vist, locacoes)).toEqual([])
    expect(locacoesArquivadas(matrizPadrao(), vist, locacoes.map((l) => ({ ...l, arquivado: true })))).toEqual([])
  })

  it('processosVisiveis devolve vazio para o vistoriador, inclusive processo sem corretor', () => {
    expect(processosVisiveis(matrizPadrao(), vist, processos)).toEqual([])
    expect(processosArquivados(matrizPadrao(), vist, processos.map((p) => ({ ...p, arquivado: true })))).toEqual([])
  })

  it('perfil sem corretor e com verTodos = proprio também não vê o que não tem corretor', () => {
    const m = matrizPadrao()
    m.verTodos.recepcao = 'proprio'
    expect(locacoesVisiveis(m, sessaoDoPerfil('recepcao'), locacoes)).toEqual([])
  })
})

describe('menu e rota inicial', () => {
  it('vistoriador vê só Vistorias', () => {
    const m = matrizPadrao()
    expect(MENU.filter((i) => menuVisivel(m, 'vistoriador', i.chave)).map((i) => i.chave)).toEqual(['vistorias'])
  })

  it('Vistorias para a recepção depende da permissão vistorias', () => {
    const m = matrizPadrao()
    expect(menuVisivel(m, 'recepcao', 'vistorias')).toBe(true)
    m.vistorias.recepcao = 'nao'
    expect(menuVisivel(m, 'recepcao', 'vistorias')).toBe(false)
    expect(menuVisivel(m, 'corretor', 'vistorias')).toBe(false)
  })

  it('item de menu aponta para /gestao/vistorias', () => {
    expect(MENU.find((i) => i.chave === 'vistorias')).toEqual({ chave: 'vistorias', rotulo: 'Vistorias', rota: '/gestao/vistorias', pronto: true })
  })

  it('rota inicial do vistoriador é a lista de vistorias; dos demais, o painel', () => {
    expect(rotaInicial('vistoriador')).toBe('/gestao/vistorias')
    for (const p of ['corretor', 'recepcao', 'juridico', 'dono'] as Perfil[]) expect(rotaInicial(p)).toBe('/gestao')
  })
})

describe('matriz guardada antes do perfil existir', () => {
  it('matrizComPadrao preenche a coluna vistoriador e as chaves novas com o padrão', () => {
    const quatro = (c: string, r: string, j: string, d: string) => ({ corretor: c, recepcao: r, juridico: j, dono: d })
    const salva = { valores: quatro('nao', 'sim', 'sim', 'sim') } as unknown as Partial<MatrizPermissoes>
    const m = matrizComPadrao(salva)
    expect(m.valores).toEqual({ corretor: 'nao', recepcao: 'sim', juridico: 'sim', dono: 'sim', vistoriador: 'nao' })
    expect(m.vistorias).toEqual(matrizPadrao().vistorias)
  })
})
