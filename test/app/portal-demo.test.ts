import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { stripComments } from '../helpers/strip-comments'
import {
  BASE_PORTAL_DEMO,
  comprovanteDemo,
  detalheDemo,
  listaDemo,
  ocorrenciasDemo,
  podeBaixarDemo,
  relatarOcorrenciaDemo,
  responderVistoriaDemo,
  segundaViaDemo,
  vistoriaDemo,
  vistoriasDemo,
} from '~~/layers/gestao/mocks/portal-demo'
import { locacoesSeed } from '~~/layers/gestao/domain/locacao-seed'

/**
 * A Área do Cliente em modo demonstração entra SEM SENHA. É útil em `pnpm dev:gestao` e seria um portal
 * aberto em produção, para qualquer tenant, com a cara da Área do Cliente de verdade. O que segura isso é
 * uma linha só (`portalEmDemo`), e estes testes são o que impede alguém de simplificá-la.
 */

const raiz = process.cwd()
const ler = (...p: string[]) => readFileSync(join(raiz, ...p), 'utf8')

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (n === 'node_modules' || n.startsWith('.')) return []
    return statSync(p).isDirectory() ? arquivos(p) : /\.(ts|vue)$/.test(n) ? [p] : []
  })
}

describe('trava do modo demonstração', () => {
  test('portalEmDemo exige import.meta.dev, e não só a flag', () => {
    // A flag sozinha aceita override por `NUXT_PUBLIC_PORTAL_MOCK` no ambiente de produção.
    // `import.meta.dev` é constante de build: em produção o ramo de demonstração some do bundle.
    expect(stripComments(ler('app', 'composables', 'usePortalAuth.ts'))).toMatch(
      /export function portalEmDemo\(\): boolean \{\s*return import\.meta\.dev && useRuntimeConfig\(\)\.public\.portalMock === true\s*\}/,
    )
  })

  test('ninguém lê a flag por fora de portalEmDemo', () => {
    // Um segundo `public.portalMock` sem `import.meta.dev` reabriria a porta que a função fecha.
    const lidos = [...arquivos(join(raiz, 'app')), ...arquivos(join(raiz, 'layers'))]
      .filter((f) => !f.endsWith('nuxt.config.ts'))
      .filter((f) => /\bportalMock\b/.test(stripComments(readFileSync(f, 'utf8'))))
      .map((f) => relative(raiz, f))
    expect(lidos).toEqual(['app/composables/usePortalAuth.ts'])
  })

  test('a flag só nasce ligada quando o mocker está registrado', () => {
    expect(stripComments(ler('layers', 'gestao', 'nuxt.config.ts'))).toMatch(/portalMock: comMocks,/)
  })

  test('todo *.mock.ts está no registro que o Nitro empacota', () => {
    // O registro é à mão (ver `layers/gestao/mocks/registro.ts`): um mock novo fora dele simplesmente não
    // responde, e o painel cai no seed local sem aviso.
    const dir = join(raiz, 'layers', 'gestao', 'mocks')
    const registro = ler('layers', 'gestao', 'mocks', 'registro.ts')
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.mock.ts'))) expect(registro, f).toContain(`'./${f}'`)
    expect(stripComments(ler('layers', 'gestao', 'nuxt.config.ts'))).toMatch(/\['mocker-nuxt', mocksNoBundle\]/)
  })

  test('o app e a demonstração apontam para a mesma rota-base', () => {
    expect(ler('app', 'composables', 'usePortalAuth.ts')).toContain(`const BASE_PORTAL_DEMO = '${BASE_PORTAL_DEMO}'`)
  })
})

describe('dados da demonstração', () => {
  const HOJE = '2026-12-02'

  test('a pendência da lista vem do seed: vistoria para o inquilino, atraso para proprietário e fiador', () => {
    const agora = new Date(`${HOJE}T15:00:00Z`)
    const p = Object.fromEntries(listaDemo(HOJE, agora).map((l) => [`${l.id}:${l.papel}`, l.pendencia]))
    expect(p['L-2026-0001:inquilino']).toBe('vistoria')
    expect(p['L-2026-0001:proprietario']).toBe('atraso')
    expect(p['L-2026-0001:fiador']).toBe('atraso')
    expect(p['L-2026-0002:proprietario']).toBeNull()
  })

  test('lista um vínculo por papel, e o detalhe recusa papel que o cliente não tem', () => {
    const lista = listaDemo(HOJE)
    expect(lista.map((l) => `${l.id}:${l.papel}`)).toEqual([
      'L-2026-0001:inquilino',
      'L-2026-0001:proprietario',
      'L-2026-0001:fiador',
      'L-2026-0002:proprietario',
    ])
    expect(detalheDemo('L-2026-0002', 'inquilino', HOJE)).toBeNull()
    expect(detalheDemo('L-2026-0004', 'proprietario', HOJE)).toBeNull()
  })

  test('passa pelo mapper real: CPF e telefone do seed não chegam a nenhum papel', () => {
    // Se o mock montasse o payload à mão, esta seria a primeira coisa a vazar: o seed tem CPF de todo mundo.
    const cpfs = locacoesSeed(HOJE).flatMap((l) => [l.locador.cpf, l.locatario.cpf]).filter(Boolean)
    expect(cpfs.length).toBeGreaterThan(0)
    for (const { id, papel } of listaDemo(HOJE)) {
      const json = JSON.stringify(detalheDemo(id, papel, HOJE))
      for (const cpf of cpfs) expect(json, `${id}:${papel}`).not.toContain(cpf)
    }
  })

  test('o inquilino tem boleto para baixar, e só os documentos visíveis são baixáveis', () => {
    const d = detalheDemo('L-2026-0001', 'inquilino', HOJE)
    expect(JSON.stringify(d)).toContain('"boleto"')
    expect(d!.documentos.length).toBeGreaterThan(0)
    expect(podeBaixarDemo('L-2026-0001', 'fiador', d!.documentos[0]!.id)).toBe(true)
    expect(podeBaixarDemo('L-2026-0001', 'fiador', 'r0001-locatario-rg-cnh')).toBe(false)
    expect(podeBaixarDemo('L-2026-0002', 'inquilino', d!.documentos[0]!.id)).toBe(false)
  })

  test('o laudo de vistoria da demonstração não chega ao fiador, nem na lista nem no download', () => {
    // A demonstração é a cara da Área do Cliente de verdade: mostrar o laudo ao fiador seria vender o que a
    // política diz que não acontece.
    const laudo = 'demo-vistoria'
    expect(detalheDemo('L-2026-0001', 'inquilino', HOJE)!.documentos.map((d) => d.id)).toContain(laudo)
    expect(detalheDemo('L-2026-0001', 'fiador', HOJE)!.documentos.map((d) => d.id)).not.toContain(laudo)
    expect(detalheDemo('L-2026-0001', 'fiador', HOJE)!.documentos.length).toBeGreaterThan(0)
    expect(podeBaixarDemo('L-2026-0001', 'inquilino', laudo)).toBe(true)
    expect(podeBaixarDemo('L-2026-0001', 'fiador', laudo)).toBe(false)
  })

  test('segunda via e comprovante usam o domínio do gestão e devolvem o efeito', () => {
    const aberta = locacoesSeed(HOJE).find((l) => l.id === 'L-2026-0001')!.cobrancas.find((c) => !c.pago)!
    expect(segundaViaDemo('L-2026-0001', aberta.id, HOJE)?.pedidoEm).toBeTruthy()
    expect(segundaViaDemo('L-2026-0002', aberta.id, HOJE)).toBeNull()
    const depois = comprovanteDemo('L-2026-0001', { cobrancaId: aberta.id, documentoId: 'demo-comprovante', valor: aberta.valor, data: HOJE }, HOJE)
    const cobranca = depois!.cobrancas.find((c) => c.id === aberta.id)!
    expect(cobranca.situacao).toBe('em-conferencia')
    expect(cobranca.comprovantes.map((c) => c.estado)).toEqual(['pendente'])
  })
})

/**
 * Vistorias na demonstração: o mock não guarda estado, então lista e detalhe são recalculados a cada pedido e
 * precisam achar a mesma vistoria pelo mesmo id. E o recorte por papel é o do mapper real, não um JSON por papel.
 */
describe('vistorias da demonstração', () => {
  const ATIVA = 'L-2026-0001'
  const saidaDe = (papel: string) => vistoriasDemo(ATIVA, papel)!.find((v) => v.tipo === 'saida')!

  test('o inquilino e o proprietário veem saída e entrada, a mais recente primeiro; o fiador, nada', () => {
    expect(vistoriasDemo(ATIVA, 'inquilino')!.map((v) => [v.tipo, v.estado])).toEqual([
      ['saida', 'publicada'],
      ['entrada', 'aceita'],
    ])
    expect(vistoriasDemo(ATIVA, 'proprietario')).toHaveLength(2)
    expect(vistoriasDemo(ATIVA, 'fiador')).toEqual([])
    // Papel que o cliente não tem é o 404 do servidor, não lista vazia.
    expect(vistoriasDemo('L-2026-0002', 'inquilino')).toBeNull()
  })

  test('o id da lista abre o detalhe em outro pedido', () => {
    const id = saidaDe('inquilino').id
    expect(vistoriasDemo(ATIVA, 'inquilino')!.find((v) => v.tipo === 'saida')!.id).toBe(id)
    const v = vistoriaDemo(ATIVA, 'inquilino', id)!
    expect(v.tipo).toBe('saida')
    expect(v.entrada).toBeDefined()
    expect(vistoriaDemo(ATIVA, 'inquilino', 'outra')).toBeNull()
  })

  test('só o inquilino responde, e a entrada traz o adendo que corrigiu o laudo', () => {
    const v = vistoriaDemo(ATIVA, 'inquilino', saidaDe('inquilino').id)!
    expect(v.papel === 'inquilino' && v.podeResponder).toBe(true)
    const p = vistoriaDemo(ATIVA, 'proprietario', saidaDe('proprietario').id)!
    expect(p.papel).toBe('proprietario')
    expect(p).not.toHaveProperty('podeResponder')
    expect(p).not.toHaveProperty('contestacao')
    const entrada = vistoriasDemo(ATIVA, 'inquilino')!.find((x) => x.tipo === 'entrada')!
    expect(vistoriaDemo(ATIVA, 'inquilino', entrada.id)!.adendos).toHaveLength(1)
  })

  test('aceitar e contestar passam pela máquina de estados e devolvem a vistoria já respondida', () => {
    const id = saidaDe('inquilino').id
    const aceita = responderVistoriaDemo(ATIVA, id, 'aceitar', {})
    expect(aceita.ok && aceita.vistoria.estado).toBe('aceita')
    expect(aceita.ok && aceita.vistoria.papel === 'inquilino' && aceita.vistoria.podeResponder).toBe(false)

    const itemId = vistoriaDemo(ATIVA, 'inquilino', id)!.laudo.ambientes[0]!.itens[0]!.id
    const foto = '11111111-1111-4111-8111-111111111111'
    const c = responderVistoriaDemo(ATIVA, id, 'contestar', { itens: [{ itemId, texto: 'Já estava assim.', midiaIds: [foto] }] })
    expect(c.ok && c.vistoria.estado).toBe('contestada')
    expect(c.ok && c.vistoria.papel === 'inquilino' && c.vistoria.contestacao?.itens.map((i) => i.itemId)).toEqual([itemId])
    // A foto citada aparece, para a tela mostrar a prova anexada em vez de uma referência solta.
    expect(c.ok && c.vistoria.midias.map((m) => m.id)).toContain(foto)
  })

  test('as recusas são as do servidor: estado que não responde, item fora do laudo, texto vazio', () => {
    const entrada = vistoriasDemo(ATIVA, 'inquilino')!.find((x) => x.tipo === 'entrada')!
    expect(responderVistoriaDemo(ATIVA, entrada.id, 'aceitar', {})).toMatchObject({ ok: false, status: 409 })
    const id = saidaDe('inquilino').id
    expect(responderVistoriaDemo(ATIVA, id, 'contestar', { itens: [{ itemId: 'inexistente', texto: 'x', midiaIds: [] }] })).toMatchObject({ ok: false, status: 422 })
    const itemId = vistoriaDemo(ATIVA, 'inquilino', id)!.laudo.ambientes[0]!.itens[0]!.id
    expect(responderVistoriaDemo(ATIVA, id, 'contestar', { itens: [{ itemId, texto: '  ', midiaIds: [] }] })).toMatchObject({ ok: false, status: 422 })
    expect(responderVistoriaDemo(ATIVA, id, 'contestar', { itens: [] })).toMatchObject({ ok: false, status: 422 })
  })

  test('problemas no imóvel: só o inquilino, com um relato já visto pela imobiliária', () => {
    const lista = ocorrenciasDemo(ATIVA)!
    expect(lista.length).toBeGreaterThan(0)
    expect(lista.some((o) => o.vistaEm)).toBe(true)
    expect(ocorrenciasDemo('L-2026-0002')).toBeNull()
    const novo = relatarOcorrenciaDemo(ATIVA, { texto: '  Infiltração no teto do banheiro.  ' })
    expect(novo).toMatchObject({ ok: true, ocorrencia: { texto: 'Infiltração no teto do banheiro.', vistaEm: null, fotos: 0 } })
    expect(relatarOcorrenciaDemo(ATIVA, { texto: ' ' })).toMatchObject({ ok: false, status: 422 })
  })
})
