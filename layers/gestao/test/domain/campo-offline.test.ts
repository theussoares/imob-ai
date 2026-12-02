import { describe, expect, it } from 'vitest'
import { VALIDADE_MARCA_MS, apagarMarcaNoLogin, copiaParaAparelho, lembrarVistoria, lerMarca, reconectarSessao, rotaSemRede } from '../../domain/campo-offline'
import type { Sessao } from '../../domain/types'
import type { VistoriaDaGestao } from '../../domain/vistoria-respostas'

/**
 * Sem rede, o /gestao não consegue perguntar se o recurso está ligado nem renovar a sessão: o app reaberto no
 * subsolo cairia em «Página não encontrada» ou no login, com a vistoria inteira guardada no aparelho. A marca
 * diz o que este aparelho já abriu COM rede, por quem, e até quando isso vale. As ameaças: abrir sem rede o
 * que nunca foi aberto com rede, abrir em nome de quem saiu há dias, e uma marca adulterada virar sessão.
 */
const T0 = 1_000_000_000
const VISTORIADOR: Sessao = { perfil: 'vistoriador', nome: 'Vistoriador Exemplo', corretorId: null }
const lembrar = (marca: ReturnType<typeof lerMarca>, vistoriaId: string, membroId = 'membro-a', agora = T0) =>
  lembrarVistoria(marca, { membroId, sessao: VISTORIADOR, vistoria: { id: vistoriaId, rotulo: `Entrada · ${vistoriaId}` } }, agora)

describe('o que abre sem rede', () => {
  it('a vistoria aberta com rede, e a lista dela', () => {
    const m = lembrar(null, 'v-1')
    expect(rotaSemRede(m, '/gestao/vistorias/v-1/campo', T0 + 1)).toBe(true)
    expect(rotaSemRede(m, '/gestao/vistorias', T0 + 1)).toBe(true)
  })

  it('não abre vistoria que este aparelho nunca abriu com rede, nem outra tela do gestão', () => {
    const m = lembrar(null, 'v-1')
    expect(rotaSemRede(m, '/gestao/vistorias/v-2/campo', T0 + 1)).toBe(false)
    expect(rotaSemRede(m, '/gestao/vistorias/v-1', T0 + 1)).toBe(false)
    expect(rotaSemRede(m, '/gestao/locacao', T0 + 1)).toBe(false)
  })

  it('vence: depois da validade, só com rede', () => {
    const m = lembrar(null, 'v-1')
    expect(rotaSemRede(m, '/gestao/vistorias/v-1/campo', T0 + VALIDADE_MARCA_MS + 1)).toBe(false)
  })

  it('sem marca, nada', () => {
    expect(rotaSemRede(null, '/gestao/vistorias', T0)).toBe(false)
  })
})

describe('marca', () => {
  it('outro membro no mesmo aparelho começa do zero', () => {
    const m = lembrar(lembrar(null, 'v-1'), 'v-2', 'membro-b')
    expect(m.membroId).toBe('membro-b')
    expect(m.vistorias.map((v) => v.id)).toEqual(['v-2'])
  })

  it('reabrir com rede renova a validade sem duplicar a vistoria', () => {
    const m = lembrar(lembrar(null, 'v-1'), 'v-1', 'membro-a', T0 + 1000)
    expect(m.vistorias).toHaveLength(1)
    expect(m.ate).toBe(T0 + 1000 + VALIDADE_MARCA_MS)
  })

  it('texto adulterado ou de outro formato não vira marca', () => {
    expect(lerMarca(null)).toBeNull()
    expect(lerMarca('{')).toBeNull()
    expect(lerMarca(JSON.stringify({ membroId: 'x', vistorias: [], ate: T0 }))).toBeNull()
    expect(lerMarca(JSON.stringify({ ...lembrar(null, 'v-1'), sessao: { ...VISTORIADOR, perfil: 'dono' } }))).toBeNull()
  })

  it('lê de volta o que gravou', () => {
    const m = lembrar(null, 'v-1')
    expect(lerMarca(JSON.stringify(m))).toEqual(m)
  })
})

// Achado da revisão (médio): A abre o campo e fecha o app sem «Sair»; B entra no mesmo aparelho. Sem rede, a
// marca de A reabria o app como A, e o que quem segura o aparelho fotografava entrava na fila com dono A —
// subindo com o token de A no próximo login dele, como se fosse dele.
describe('login de outra pessoa no aparelho', () => {
  it('apaga a marca de outro membro', () => {
    expect(apagarMarcaNoLogin(JSON.stringify(lembrar(null, 'v-1', 'membro-a')), 'membro-b')).toBe(true)
  })

  it('mantém a marca do próprio membro (o F5 com rede não pode esquecer o campo)', () => {
    expect(apagarMarcaNoLogin(JSON.stringify(lembrar(null, 'v-1', 'membro-a')), 'membro-a')).toBe(false)
  })

  it('apaga marca ilegível; sem marca não há o que apagar', () => {
    expect(apagarMarcaNoLogin('{', 'membro-a')).toBe(true)
    expect(apagarMarcaNoLogin(null, 'membro-a')).toBe(false)
  })
})

/**
 * A volta da rede com a aba em sessão da marca. Achados da revisão (baixos): (1) a renovação guardava o token
 * de quem é dono do cookie ANTES de conferir o membro, e a tela de A seguia chamando o servidor como B;
 * (2) a conferência aceitava o membro da marca mesmo quando a aba mostrava outro — com a marca regravada por
 * outra aba, esta virava C sem aviso.
 */
describe('reconectar', () => {
  const resposta = (id: string) => ({ membro: { id }, sessao: VISTORIADOR, matriz: {} })
  const deps = (o: Partial<Parameters<typeof reconectarSessao>[0]> = {}) => {
    const soltos: string[] = []
    return {
      soltos,
      d: {
        membroDaTela: 'membro-a',
        renovar: async () => 'ok' as const,
        lerSessao: async () => resposta('membro-a'),
        soltarToken: () => void soltos.push('x'),
        ...o,
      },
    }
  }

  it('mesmo membro: devolve a sessão do servidor', async () => {
    const { d, soltos } = deps()
    expect(await reconectarSessao(d)).toEqual({ resultado: 'ok', resposta: resposta('membro-a') })
    expect(soltos).toEqual([])
  })

  it('o cookie é de outra pessoa: manda entrar e solta o token dela', async () => {
    const { d, soltos } = deps({ lerSessao: async () => resposta('membro-b') })
    expect(await reconectarSessao(d)).toEqual({ resultado: 'entrar' })
    expect(soltos).toHaveLength(1)
  })

  it('confere contra a aba, não contra a marca: sem membro na tela, não reconecta ninguém', async () => {
    const { d, soltos } = deps({ membroDaTela: null })
    expect(await reconectarSessao(d)).toEqual({ resultado: 'entrar' })
    expect(soltos).toHaveLength(1)
  })

  it('renovação recusada manda entrar; sem rede, espera', async () => {
    expect(await reconectarSessao(deps({ renovar: async () => 'recusada' }).d)).toEqual({ resultado: 'entrar' })
    expect(await reconectarSessao(deps({ renovar: async () => 'sem-rede' }).d)).toEqual({ resultado: 'sem-rede' })
  })

  it('a leitura da sessão sem resposta espera; com resposta de erro manda entrar e solta o token', async () => {
    expect(await reconectarSessao(deps({ lerSessao: async () => Promise.reject(new TypeError('fetch')) }).d)).toEqual({ resultado: 'sem-rede' })
    const { d, soltos } = deps({ lerSessao: async () => Promise.reject(Object.assign(new Error('401'), { response: { status: 401 } })) })
    expect(await reconectarSessao(d)).toEqual({ resultado: 'entrar' })
    expect(soltos).toHaveLength(1)
  })
})

// Achado da revisão (baixo): a cópia offline gravava a resposta inteira. Para um gestor que abre o campo pela
// URL, isso punha no IndexedDB, sem prazo, o histórico de eventos (com nome de membros e, no futuro, do
// inquilino), adendos e datas de e-mail. O campo só precisa do que o vistoriador já recebe.
describe('cópia da vistoria no aparelho', () => {
  it('guarda só os campos da visão do vistoriador, mesmo vindo da gestão', () => {
    const daGestao = {
      id: 'v-1', tipo: 'entrada', estado: 'rascunho', locacaoId: 'l-1', imovel: { endereco: 'Rua Exemplo, 1' },
      laudo: { ambientes: [] }, versao: 3, podeEditar: true, acoes: ['publicar'],
      vistoriadorId: 'm-1', vistoriadorNome: 'Fulano Exemplo', publicadaEm: null, emailEnviadoEm: null, prazoAte: null,
      adendos: [], criadaEm: '2026-12-01T00:00:00Z', eventos: [{ tipo: 'criada', ator: { nome: 'Dono Exemplo' } }],
    } as unknown as VistoriaDaGestao
    expect(Object.keys(copiaParaAparelho(daGestao)).sort()).toEqual(['acoes', 'estado', 'id', 'imovel', 'laudo', 'locacaoId', 'podeEditar', 'tipo', 'versao'])
  })

  it('mantém a entrada da comparação e o motivo da devolução do vistoriador', () => {
    const c = copiaParaAparelho({
      id: 'v-2', tipo: 'saida', estado: 'devolvida', locacaoId: 'l-1', imovel: { endereco: 'Rua Exemplo, 1' }, laudo: { ambientes: [] },
      versao: 1, podeEditar: true, acoes: [], motivoDevolucao: 'Falta a cozinha', entradaVigente: { laudo: { ambientes: [] } } as never,
    })
    expect(c.motivoDevolucao).toBe('Falta a cozinha')
    expect(c.entradaVigente).toBeDefined()
  })
})
