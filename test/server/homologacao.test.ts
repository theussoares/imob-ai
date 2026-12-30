import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { motivoParaNaoPublicar, nomeDoPrint } from '../../hmg/evidencia.mjs'
import { diferencas } from '../../hmg/hmg.mjs'
import { exigirLocal } from '../../hmg/local.mjs'

/**
 * A ameaça: um teste automático gravar no banco dos clientes. Até 29/12/2026 o
 * E2E fazia isso por desenho. O que está aqui segura a volta desse caminho.
 */
describe('exigirLocal', () => {
  it.each(['http://127.0.0.1:54321', 'http://localhost:54321', 'http://[::1]:54321'])('aceita %s', (url) => {
    expect(exigirLocal(url)).toBe(url)
  })

  it.each([
    'https://exemplo.supabase.co',
    'https://banco.usemoradi.com.br',
    // Parecem locais numa comparação por texto.
    'https://localhost.exemplo.com',
    'https://exemplo.com/localhost',
    'http://localhost@exemplo.com',
    '',
    undefined,
  ])('recusa %s', (url) => {
    expect(() => exigirLocal(url)).toThrow('Recusado')
  })
})

describe('o E2E não alcança produção', () => {
  it('lê .env.hmg, passa pela trava e não usa a porta do dev comum', () => {
    const config = readFileSync('playwright.config.ts', 'utf8')
    expect(config).toContain("loadEnvFile('.env.hmg')")
    expect(config).not.toContain("loadEnvFile('.env')")
    expect(config).toContain('exigirLocal(process.env.SUPABASE_URL)')
    expect(config).not.toContain('localhost:3000')
  })

  it('o client que cria e apaga também passa pela trava', () => {
    expect(readFileSync('e2e/support/supabase.ts', 'utf8')).toContain('createClient(exigirLocal(url)')
  })
})

describe('retrato da produção', () => {
  const estrutura = readFileSync('hmg/estrutura.sql', 'utf8')

  it('não leva linha de tabela do app: o repositório é público', () => {
    expect(estrutura).not.toMatch(/^COPY /m)
    // Bucket é configuração; qualquer outro insert no nível de cima seria dado.
    const inserts = estrutura.split('\n').filter((l) => /^insert into/i.test(l))
    expect(inserts.length).toBeGreaterThan(0)
    expect(inserts.every((l) => l.startsWith('insert into storage.buckets '))).toBe(true)
  })

  it('não traz o cron, que chama a função da produção por URL fixa', () => {
    expect(estrutura).not.toMatch(/cron\.schedule|net\.http_post|supabase\.co/)
  })

  it('só lista como aplicada migration que existe', () => {
    const pasta = new Set(readdirSync('supabase/migrations'))
    const lista = readFileSync('hmg/aplicadas.txt', 'utf8').split('\n').filter((l) => l && !l.startsWith('#'))
    expect(lista.filter((f) => !pasta.has(f))).toEqual([])
  })

  it('a comparação aponta o que falta, sobra e difere', () => {
    expect(diferencas({ a: '1', b: '1', c: '1' }, { a: '1', b: '2', d: '1' })).toEqual(['b: diferente', 'c: falta', 'd: sobra'])
  })
})

/**
 * A ameaça: `--publicar` cria commits sozinho. Na branch errada, escreve direto na
 * `develop`; com a gravação pela metade, o dono aprova sem ver uma das telas.
 */
describe('publicar a evidência de tela', () => {
  const completa = [
    { nome: 'video-celular.gif', bytes: 1000 },
    { nome: 'video-computador.gif', bytes: 1000 },
    { nome: 'inicio-celular.png', bytes: 1000 },
  ]

  it('aceita a gravação completa na branch do PR', () => {
    expect(motivoParaNaoPublicar('feat/tela', completa)).toBeNull()
  })

  it.each(['main', 'develop', ''])('recusa a branch "%s"', (branch) => {
    expect(motivoParaNaoPublicar(branch, completa)).toContain('branch do PR')
  })

  it.each([
    ['nada gravado', [], 'video-celular.gif'],
    ['roteiro que caiu no computador', completa.filter((a) => a.nome !== 'video-computador.gif'), 'video-computador.gif'],
    ['sem print', completa.slice(0, 2), 'Nenhum print'],
    ['arquivo pesado', [...completa, { nome: 'x.png', bytes: 6 * 1024 * 1024 }], 'x.png'],
  ])('recusa %s', (_caso, arquivos, trecho) => {
    expect(motivoParaNaoPublicar('feat/tela', arquivos)).toContain(trecho)
  })

  it('tira o acento do nome em vez de comer a letra', () => {
    expect(nomeDoPrint('Início: ação', 'celular')).toBe('Inicio-acao-celular.png')
  })
})
