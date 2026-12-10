import { describe, expect, test } from 'vitest'
import { hashCurtoDoBuild, rotuloVersao } from '~~/shared/versao-build'

/**
 * Versão do rodapé do /gestao.
 *
 * ⚠️ O risco é o rótulo mentir: mostrar o hash do repositório local num build da Vercel (o aparelho
 * pareceria atualizado sem estar) ou derrubar o build quando não há git. Quem lê esse número está
 * justamente tentando descobrir se o PWA pegou o deploy novo.
 */
describe('versao-build', () => {
  const gitQueNaoDeveRodar = () => {
    throw new Error('não devia chamar o git com o SHA da Vercel presente')
  }

  test('na Vercel vale o SHA do deploy, encurtado a 7', () => {
    expect(hashCurtoDoBuild({ VERCEL_GIT_COMMIT_SHA: '5d388f9a1b2c3d4e5f60718293a4b5c6d7e8f901' }, gitQueNaoDeveRodar)).toBe('5d388f9')
  })

  test('fora da Vercel usa o git local', () => {
    expect(hashCurtoDoBuild({}, () => 'abc1234\n')).toBe('abc1234')
  })

  test('sem git o build não quebra: cai em dev', () => {
    expect(
      hashCurtoDoBuild({}, () => {
        throw new Error('fatal: not a git repository')
      }),
    ).toBe('dev')
    expect(hashCurtoDoBuild({ VERCEL_GIT_COMMIT_SHA: '' }, () => '')).toBe('dev')
  })

  test('rótulo junta versão e hash; sem versão, só o hash', () => {
    expect(rotuloVersao('1.0.0', '5d388f9')).toBe('1.0.0 · 5d388f9')
    expect(rotuloVersao('', 'dev')).toBe('dev')
  })
})
