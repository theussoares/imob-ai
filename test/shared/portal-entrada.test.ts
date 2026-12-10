import { describe, expect, test } from 'vitest'
import { ESPERA_NOVO_LINK_MS, RECURSOS_DO_PORTAL, loginDaSessaoExpirada, relogioDaEspera, rotuloDaVolta } from '~~/shared/utils/portal-entrada'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { abasDoPortal, itensDoMais } from '~~/shared/utils/portal-navegacao'
import { MINIMO_DA_SENHA, senhaTemOTamanho } from '~~/shared/utils/auth-credencial'

describe('portal-entrada', () => {
  test('relogioDaEspera arredonda para cima e some no fim', () => {
    expect(relogioDaEspera(ESPERA_NOVO_LINK_MS)).toBe('5:00')
    expect(relogioDaEspera(299_001)).toBe('5:00')
    expect(relogioDaEspera(299_000)).toBe('4:59')
    expect(relogioDaEspera(61_000)).toBe('1:01')
    expect(relogioDaEspera(9_000)).toBe('0:09')
    expect(relogioDaEspera(0)).toBeNull()
    expect(relogioDaEspera(-5)).toBeNull()
  })

  test('loginDaSessaoExpirada leva o caminho atual quando ele é da Área do Cliente', () => {
    expect(loginDaSessaoExpirada('/area-cliente/financeiro?l=L1&p=inquilino'))
      .toBe('/area-cliente/login?erro=sessao&volta=%2Farea-cliente%2Ffinanceiro%3Fl%3DL1%26p%3Dinquilino')
    expect(loginDaSessaoExpirada('/area-cliente')).toBe('/area-cliente/login?erro=sessao&volta=%2Farea-cliente')
    expect(loginDaSessaoExpirada('/area-cliente?l=L1&p=fiador')).toBe('/area-cliente/login?erro=sessao&volta=%2Farea-cliente%3Fl%3DL1%26p%3Dfiador')
    expect(loginDaSessaoExpirada('/area-cliente/x//y')).toBe('/area-cliente/login?erro=sessao')
  })

  test('rotuloDaVolta dá o nome da tela, e o fiador volta para «Situação»', () => {
    expect(rotuloDaVolta('/area-cliente')).toBe('Início')
    expect(rotuloDaVolta('/area-cliente?l=L1&p=inquilino')).toBe('Início')
    expect(rotuloDaVolta('/area-cliente/financeiro?l=L1&p=inquilino')).toBe('Financeiro')
    expect(rotuloDaVolta('/area-cliente/financeiro?l=L1&p=fiador')).toBe('Situação')
    expect(rotuloDaVolta('/area-cliente/documentos')).toBe('Documentos')
    expect(rotuloDaVolta('/area-cliente/imovel')).toBe('Meu imóvel')
    expect(rotuloDaVolta('/area-cliente/vistorias')).toBe('Vistorias')
    expect(rotuloDaVolta('/area-cliente/vistorias/abc?l=L1')).toBe('Vistorias')
    expect(rotuloDaVolta('/area-cliente/vistorias/abc/laudo')).toBe('Vistorias')
    expect(rotuloDaVolta('/area-cliente/vistorias/problemas')).toBe('Problemas no imóvel')
    expect(rotuloDaVolta('/area-cliente/solicitacoes')).toBe('Solicitações')
    expect(rotuloDaVolta('/area-cliente/ajuda')).toBe('Ajuda')
    expect(rotuloDaVolta('/area-cliente/desconhecida')).toBeNull()
    expect(rotuloDaVolta('https://outro.site/area-cliente')).toBeNull()
    expect(rotuloDaVolta(undefined)).toBeNull()
  })

  test('senhaTemOTamanho segue MINIMO_DA_SENHA', () => {
    expect(MINIMO_DA_SENHA).toBe(8)
    expect(senhaTemOTamanho('1234567')).toBe(false)
    expect(senhaTemOTamanho('12345678')).toBe(true)
  })

  test('os recursos do portal são os quatro de sempre', () => {
    expect(RECURSOS_DO_PORTAL.map((r) => r.t)).toEqual(['Seus contratos', '2ª via de boleto', 'Vistorias e recibos', 'Extrato de repasse'])
  })

  test('rotuloDaVolta bate com o rótulo da navegação, sem hífen suave', () => {
    // O comentário de `rotuloDaVolta` diz que os dois precisam andar juntos; renomear uma aba sem mexer aqui faria
    // o login prometer «Você volta para Pagamentos» a quem cai em «Financeiro».
    const semHifen = (t: string) => t.replace(/\u00ad/g, '')
    for (const papel of ['inquilino', 'proprietario', 'fiador'] as const) {
      const itens = [
        ...abasDoPortal(papel).filter((a) => a.rota).map((a) => ({ rota: a.rota!, rotulo: a.rotulo })),
        ...itensDoMais(papel, true).filter((i) => !i.hash).map((i) => ({ rota: i.rota, rotulo: i.rotulo })),
      ]
      for (const item of itens) {
        expect(rotuloDaVolta(`${item.rota}?p=${papel}`), `${papel} ${item.rota}`).toBe(semHifen(item.rotulo))
      }
    }
  })

  test('o endpoint de recuperação usa a mesma espera da tela, sem número próprio', () => {
    // Dentro do intervalo o servidor responde ok em silêncio (nunca 429): número diferente = «Pedimos outro link» falso.
    const fonte = readFileSync(join(process.cwd(), 'server', 'api', 'portal', 'recuperar-senha.post.ts'), 'utf8')
    expect(fonte).toMatch(/import \{[^}]*\bESPERA_NOVO_LINK_MS\b[^}]*\} from '~~\/shared\/utils\/portal-entrada'/)
    expect(fonte).not.toMatch(/\b\d+\s*\*\s*60\s*\*\s*1000/)
    expect(fonte).not.toContain('INTERVALO_MS')
  })
})
