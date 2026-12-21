import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { RESERVA_EXPIRA_MS } from '~~/layers/gestao/domain/consulta'
import { consultarRedeBusca, interpretarXml, TIMEOUT_MS } from '~~/server/services/consulta/rede-busca'

/**
 * O cliente da Rede Busca tem três jeitos de custar caro, e cada teste abaixo cobre um:
 *
 * - repetir a chamada: cada código 0 é cobrado, então nenhum caminho (timeout, erro de
 *   rede) tenta de novo sozinho;
 * - vazar a credencial: o login e a senha da imobiliária vão no CORPO de um POST, nunca na
 *   URL (que aparece em log de proxy e de hospedagem) nem em log nosso;
 * - classificar errado: só o código 0 é cobrado; 811/855/899 são «documento não
 *   disponível», grátis, e não podem virar «erro» nem «concluída».
 *
 * Os XMLs de `test/fixtures/rede-busca` são PROVISÓRIOS até a documentação do WS v1.00.
 */

const xml = (nome: string) => readFileSync(join(process.cwd(), 'test/fixtures/rede-busca', nome), 'utf8')
const CREDENCIAL = { login: 'imob123', senha: 'ab_c' }
const DOC = '529.982.247-25'

function resposta(corpo: string) {
  return new Response(corpo, { status: 200, headers: { 'content-type': 'text/xml; charset=utf-8' } })
}

describe('interpretarXml', () => {
  test('código 0 com restrições é consulta concluída, com score e restrições', () => {
    const r = interpretarXml(xml('acerta-ok.xml'))
    expect(r).toMatchObject({ tipo: 'concluida', codigo: 0, resultado: { situacao: 'com-restricoes', score: 720 } })
    expect(r.tipo === 'concluida' && r.resultado.restricoes).toEqual([
      { credor: 'Loja Exemplo', valor: 350, desde: '2025-03-15' },
      { credor: 'Banco Exemplo', valor: 1200.5, desde: '2024-11-02' },
    ])
  })

  test('código 0 sem restrições e sem score é concluída «sem restrições», score nulo', () => {
    expect(interpretarXml(xml('define-ok.xml'))).toMatchObject({
      tipo: 'concluida',
      resultado: { situacao: 'sem-restricoes', score: null, restricoes: [] },
    })
  })

  test.each([
    ['550,5', 551],
    ['612.4', 612],
    ['1000', 1000],
    ['0', 0],
    ['1500', null],
    ['-3', null],
  ])('score %s vira %s: só inteiro de 0 a 1000 cabe na coluna (0063)', (bruto, esperado) => {
    // A coluna é `integer check (score between 0 and 1000)`. Um score fora disso derrubava a
    // gravação DEPOIS do código 0 — consulta cobrada, resultado perdido. O formato do score é
    // PROVISÓRIO; fora da faixa ele não é confiável, e o XML cifrado guarda o valor original.
    const r = interpretarXml(xml('acerta-ok.xml').replace('<score>720</score>', `<score>${bruto}</score>`))
    expect(r).toMatchObject({ tipo: 'concluida', resultado: { score: esperado } })
  })

  test.each([811, 855, 899])('código %i é «documento não disponível», grátis', (codigo) => {
    const r = interpretarXml(xml('sem-dados-811.xml').replace('<codigo>811<', `<codigo>${codigo}<`))
    expect(r).toMatchObject({ tipo: 'sem-dados', codigo })
  })

  test('credencial inválida é reconhecida', () => {
    expect(interpretarXml(xml('credencial-invalida.xml'))).toMatchObject({ tipo: 'credencial-invalida' })
  })

  test('outro código diferente de 0 é erro, com a mensagem da Rede Busca', () => {
    expect(interpretarXml(xml('erro-generico.xml'))).toMatchObject({
      tipo: 'erro',
      codigo: 123,
      mensagem: 'Servico temporariamente indisponivel',
    })
  })

  test('a mensagem da Rede Busca perde qualquer CPF/CNPJ antes de sair daqui', () => {
    // A mensagem vai para `mensagem_retorno`, em claro e sem expurgo (é a conferência da fatura).
    // Se a Rede Busca repetir o documento nela, o número inteiro ficaria no banco — o que a 0063
    // proíbe. Sem a documentação não dá para saber se repete; então não se confia.
    const com = (m: string) => `<retorno><erro><codigo>123</codigo><mensagem>${m}</mensagem></erro></retorno>`
    for (const doc of ['529.982.247-25', '52998224725', '12.345.678/0001-95', '12345678000195']) {
      const r = interpretarXml(com(`Documento ${doc} bloqueado`)) as { mensagem: string }
      expect(r.mensagem).toBe('Documento [documento] bloqueado')
    }
    expect((interpretarXml(com('Erro 899 na base')) as { mensagem: string }).mensagem).toBe('Erro 899 na base')
  })

  test('resposta que não é o XML esperado é erro, nunca «concluída» (que seria cobrada na conferência)', () => {
    expect(interpretarXml('<html>502 Bad Gateway</html>')).toMatchObject({ tipo: 'erro' })
    expect(interpretarXml('')).toMatchObject({ tipo: 'erro' })
  })
})

describe('consultarRedeBusca', () => {
  let logs: unknown[][]
  beforeEach(() => {
    logs = []
    vi.stubGlobal('logError', (...a: unknown[]) => logs.push(a))
    vi.spyOn(console, 'error').mockImplementation((...a) => void logs.push(a))
    vi.spyOn(console, 'log').mockImplementation((...a) => void logs.push(a))
    vi.spyOn(console, 'warn').mockImplementation((...a) => void logs.push(a))
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  const nadaVazou = () => {
    const tudo = JSON.stringify(logs)
    expect(tudo).not.toContain('ab_c')
    expect(tudo).not.toContain('52998224725')
    expect(tudo).not.toContain('529.982.247-25')
    expect(tudo).not.toContain('<retorno>')
  }

  test('o timeout padrão é 30 s', () => {
    expect(TIMEOUT_MS).toBe(30_000)
  })

  test('POST com credencial e documento no corpo; nada disso na URL; senha com «_» intacta', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => resposta(xml('acerta-ok.xml')))
    const r = await consultarRedeBusca({ credencial: CREDENCIAL, documento: DOC, produto: 28 }, { fetch: fetch as unknown as typeof globalThis.fetch })
    expect(r.tipo).toBe('concluida')
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]!
    expect(init?.method).toBe('POST')
    expect(url).not.toMatch(/imob123|ab_c|52998224725|login|senha/i)
    const corpo = String(init?.body)
    expect(new URLSearchParams(corpo).get('senha')).toBe('ab_c')
    expect(new URLSearchParams(corpo).get('login')).toBe('imob123')
    // Só dígitos: a máscara não vai ao provedor.
    expect(new URLSearchParams(corpo).get('documento')).toBe('52998224725')
    expect(new URLSearchParams(corpo).get('consulta')).toBe('28')
  })

  test('timeout: «não concluída», UMA chamada só, nada vaza no log', async () => {
    const fetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_, rejeita) => init?.signal?.addEventListener('abort', () => rejeita(new DOMException('abortado', 'AbortError')))),
    )
    const r = await consultarRedeBusca({ credencial: CREDENCIAL, documento: DOC, produto: 29 }, { fetch: fetch as unknown as typeof globalThis.fetch, timeoutMs: 20 })
    expect(r).toEqual({ tipo: 'nao-concluida', motivo: 'timeout' })
    expect(fetch).toHaveBeenCalledTimes(1)
    nadaVazou()
  })

  test('falha de rede: «não concluída», UMA chamada só, nada vaza no log', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('fetch failed: login=imob123&senha=ab_c')
    })
    const r = await consultarRedeBusca({ credencial: CREDENCIAL, documento: DOC, produto: 28 }, { fetch: fetch as unknown as typeof globalThis.fetch })
    expect(r).toEqual({ tipo: 'nao-concluida', motivo: 'rede' })
    expect(fetch).toHaveBeenCalledTimes(1)
    nadaVazou()
  })

  test('erro da Rede Busca não vaza XML, documento nem senha no log', async () => {
    const fetch = vi.fn(async () => resposta(xml('erro-generico.xml')))
    const r = await consultarRedeBusca({ credencial: CREDENCIAL, documento: DOC, produto: 28 }, { fetch: fetch as unknown as typeof globalThis.fetch })
    expect(r.tipo).toBe('erro')
    nadaVazou()
  })

  // Os testes reais só acontecem quando a imobiliária usar de verdade (cada código 0 é cobrado;
  // em teste, só mock). Então o erro de produção tem de chegar ao log já com o suficiente para
  // entender o problema sem reproduzir: quem, qual consulta, o que voltou e quanto demorou.
  const RASTRO = { tenantId: 't-1', consultaId: 'C-0042' }
  const ultimoLog = () => logs.at(-1) as [string, Record<string, unknown>]

  test('erro da Rede Busca: o log diz quem, qual consulta, o que voltou e quanto demorou', async () => {
    const fetch = vi.fn(async () => resposta(xml('erro-generico.xml')))
    await consultarRedeBusca({ credencial: CREDENCIAL, documento: DOC, produto: 28, rastro: RASTRO }, { fetch: fetch as unknown as typeof globalThis.fetch })
    const [evento, d] = ultimoLog()
    expect(evento).toBe('rede_busca.retorno')
    expect(d).toMatchObject({ tenantId: 't-1', consultaId: 'C-0042', produto: 28, codigo: 123, http: 200, mensagem: 'Servico temporariamente indisponivel' })
    expect(d.contentType).toMatch(/xml/)
    expect(d.bytes).toBeGreaterThan(0)
    expect(typeof d.duracaoMs).toBe('number')
    nadaVazou()
  })

  test('resposta fora do formato: o log marca o formato e o tamanho, sem o conteúdo', async () => {
    // É o erro mais provável no primeiro uso real, com o parser ainda provisório. O conteúdo
    // fica cifrado na linha da consulta (`xml_cifrado`); o log só aponta para ela.
    const fetch = vi.fn(async () => new Response('<html>Manutenção 52998224725</html>', { status: 503, headers: { 'content-type': 'text/html' } }))
    await consultarRedeBusca({ credencial: CREDENCIAL, documento: DOC, produto: 29, rastro: RASTRO }, { fetch: fetch as unknown as typeof globalThis.fetch })
    const [, d] = ultimoLog()
    expect(d).toMatchObject({ consultaId: 'C-0042', codigo: -1, http: 503, contentType: 'text/html', formato: 'inesperado' })
    nadaVazou()
  })

  test('falha de rede: o log leva o tipo e o código técnico da causa, nunca a mensagem', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('fetch failed: login=imob123&senha=ab_c', { cause: Object.assign(new Error('x senha=ab_c'), { code: 'ECONNRESET' }) })
    })
    await consultarRedeBusca({ credencial: CREDENCIAL, documento: DOC, produto: 28, rastro: RASTRO }, { fetch: fetch as unknown as typeof globalThis.fetch })
    const [evento, d] = ultimoLog()
    expect(evento).toBe('rede_busca.nao_concluida')
    expect(d).toMatchObject({ tenantId: 't-1', consultaId: 'C-0042', produto: 28, motivo: 'rede', erro: 'TypeError', causa: 'ECONNRESET' })
    expect(typeof d.duracaoMs).toBe('number')
    nadaVazou()
  })

  test('HTTP 500 sem XML é erro (não tenta de novo)', async () => {
    const fetch = vi.fn(async () => new Response('Internal Server Error', { status: 500 }))
    const r = await consultarRedeBusca({ credencial: CREDENCIAL, documento: DOC, produto: 28 }, { fetch: fetch as unknown as typeof globalThis.fetch })
    expect(r.tipo).toBe('erro')
    expect(fetch).toHaveBeenCalledTimes(1)
    nadaVazou()
  })
})

describe('duração máxima da função na Vercel', () => {
  // A chamada à Rede Busca espera até TIMEOUT_MS e depois ainda grava o resultado. Se a Vercel
  // matar a função antes (o padrão do plano é menor que 30 s), a consulta pode ter sido cobrada
  // e a linha fica órfã, sem resultado nem XML. O teto também tem limite: até RESERVA_EXPIRA_MS
  // uma reserva `em-andamento` é tratada como viva; passou disso, a função tem de estar morta,
  // senão o servidor encerraria como órfã uma chamada que ainda vai responder.
  const config = readFileSync(join(process.cwd(), 'nuxt.config.ts'), 'utf8')
  const segundos = Number(config.match(/maxDuration:\s*(\d+)/)?.[1])

  test('passa do timeout da Rede Busca e não passa da expiração da reserva', () => {
    expect(segundos * 1000).toBeGreaterThan(TIMEOUT_MS)
    expect(segundos * 1000).toBeLessThanOrEqual(RESERVA_EXPIRA_MS)
  })
})
