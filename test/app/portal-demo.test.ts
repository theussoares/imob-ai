import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { stripComments } from '../helpers/strip-comments'
import { BASE_PORTAL_DEMO, comprovanteDemo, detalheDemo, listaDemo, podeBaixarDemo, segundaViaDemo } from '~~/layers/gestao/mocks/portal-demo'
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
