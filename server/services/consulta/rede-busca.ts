import { XMLParser } from 'fast-xml-parser'
import type { Produto, Restricao, SituacaoConsulta } from '~~/layers/gestao/domain/consulta'

/**
 * Adaptador da Rede Busca WS v1.00 (Rede Acerta 28, Rede Define 29).
 *
 * Cada imobiliária usa o PRÓPRIO login (quem paga a consulta é ela), então o adaptador
 * recebe a credencial por chamada, como o do Asaas recebe a chave.
 *
 * Três regras vêm do que a TI da Rede Busca confirmou em 14/12/2026 e custam dinheiro
 * se quebradas:
 *
 * - **Só POST.** O GET também funciona, mas leva login e senha na URL, que vai parar em
 *   log de proxy e de hospedagem (e a senha com «_» quebrava no GET).
 * - **Nunca repetir.** Cada código 0 é cobrado, mesmo para o mesmo documento, e não há
 *   como recuperar consulta antiga. No timeout a Rede Busca pode ter concluído e cobrado,
 *   então o timeout vira «não concluída» e quem decide repetir é a pessoa.
 * - **Nunca logar corpo, URL com parâmetros nem XML.** O corpo leva a credencial; o XML,
 *   nome, CPF e crédito da pessoa consultada.
 *
 * ⚠️ PENDENTE: documentação WS v1.00. A URL, os nomes dos campos do POST, o esquema do XML
 * e o código de credencial inválida abaixo são provisórios. Os testes usam
 * `test/fixtures/rede-busca/*.xml`, marcados PROVISÓRIO; trocar os dois juntos.
 */

// PENDENTE: documentação WS v1.00
export const REDE_BUSCA_URL = 'https://www.redebusca.com.br/ws/v1.00/consulta'

/** A Rede Busca não informou o tempo máximo de resposta; 30 s é o do handoff de 17/12. */
export const TIMEOUT_MS = 30_000

/** «Documento não disponível na base»: não cobrados (e-mail da Rede Busca, 14/12/2026). */
export const CODIGOS_SEM_DADOS = [811, 855, 899] as const

// PENDENTE: documentação WS v1.00
export const CODIGO_CREDENCIAL_INVALIDA = 100

export interface CredencialRedeBusca {
  login: string
  senha: string
}

export interface ResultadoRedeBusca {
  situacao: SituacaoConsulta
  /** nem todo produto devolve pontuação */
  score: number | null
  restricoes: Restricao[]
}

export type RespostaRedeBusca =
  | { tipo: 'concluida'; codigo: 0; xml: string; resultado: ResultadoRedeBusca }
  | { tipo: 'sem-dados' | 'credencial-invalida' | 'erro'; codigo: number; mensagem: string; xml: string }
  | { tipo: 'nao-concluida'; motivo: 'timeout' | 'rede' }

/**
 * Código usado quando a resposta nem é o XML esperado (página de erro do proxy, corpo vazio,
 * ou o formato real do WS v1.00 diferente do provisório). Exportado porque, para a cobrança,
 * ele NÃO é um erro comum: a Rede Busca pode ter concluído e cobrado (ver `desfecho`).
 */
export const CODIGO_RESPOSTA_INVALIDA = -1

const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  trimValues: true,
  // Lista que pode vir com um item só: o parser não pode transformá-la em objeto.
  isArray: (nome) => nome === 'restricao',
})

const texto = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v))

function numero(v: unknown): number | null {
  const t = texto(v).trim()
  if (!t) return null
  const n = Number(t.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/**
 * A mensagem vai para `mensagem_retorno`, em claro e sem expurgo (é a conferência da
 * fatura). Sem a documentação não se sabe se a Rede Busca repete o documento nela; se
 * repetir, o número inteiro ficaria no banco, contra a 0063. Corta CPF e CNPJ, com ou
 * sem pontuação — número de outro tamanho (o código do erro, por exemplo) passa.
 */
function semDocumento(m: string): string {
  return m.replace(/\b(\d{3}\.\d{3}\.\d{3}-\d{2}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{14}|\d{11})\b/g, '[documento]')
}

/**
 * A coluna `score` é `integer check (score between 0 and 1000)` (0063). Um valor que ela
 * recusa derrubava a gravação depois do código 0: consulta cobrada e resultado perdido.
 * Decimal arredonda; fora da faixa vira «sem pontuação», porque com o esquema provisório
 * um 1500 indica escala diferente, e não um número para cortar em 1000. O valor original
 * continua no XML cifrado da linha.
 */
function pontuacao(v: unknown): number | null {
  const n = numero(v)
  if (n === null) return null
  const inteiro = Math.round(n)
  return inteiro >= 0 && inteiro <= 1000 ? inteiro : null
}

export function interpretarXml(xml: string): Exclude<RespostaRedeBusca, { tipo: 'nao-concluida' }> {
  let raiz: { retorno?: { erro?: { codigo?: unknown; mensagem?: unknown }; consulta?: { score?: unknown; restricoes?: { restricao?: unknown[] } | string } } }
  try {
    raiz = parser.parse(xml)
  } catch {
    return { tipo: 'erro', codigo: CODIGO_RESPOSTA_INVALIDA, mensagem: 'Resposta da Rede Busca em formato inesperado.', xml }
  }
  const codigo = numero(raiz?.retorno?.erro?.codigo)
  if (codigo === null) {
    // Sem código não dá para saber se foi cobrada; tratar como «concluída» faria a
    // conferência contar uma consulta paga que talvez não exista.
    return { tipo: 'erro', codigo: CODIGO_RESPOSTA_INVALIDA, mensagem: 'Resposta da Rede Busca em formato inesperado.', xml }
  }
  const mensagem = semDocumento(texto(raiz.retorno?.erro?.mensagem))

  if (codigo === 0) {
    const consulta = raiz.retorno?.consulta
    const lista = typeof consulta?.restricoes === 'object' ? (consulta.restricoes.restricao ?? []) : []
    const restricoes: Restricao[] = lista.map((r) => {
      const x = r as { credor?: unknown; valor?: unknown; data?: unknown }
      return { credor: texto(x.credor), valor: numero(x.valor) ?? 0, desde: texto(x.data) }
    })
    return {
      tipo: 'concluida',
      codigo: 0,
      xml,
      resultado: { situacao: restricoes.length ? 'com-restricoes' : 'sem-restricoes', score: pontuacao(consulta?.score), restricoes },
    }
  }
  if ((CODIGOS_SEM_DADOS as readonly number[]).includes(codigo)) return { tipo: 'sem-dados', codigo, mensagem, xml }
  if (codigo === CODIGO_CREDENCIAL_INVALIDA) return { tipo: 'credencial-invalida', codigo, mensagem, xml }
  return { tipo: 'erro', codigo, mensagem: mensagem || `Erro ${codigo} da Rede Busca.`, xml }
}

export async function consultarRedeBusca(
  p: { credencial: CredencialRedeBusca; documento: string; produto: Produto; rastro?: { tenantId: string; consultaId: string } },
  deps: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<RespostaRedeBusca> {
  const f = deps.fetch ?? fetch
  const controle = new AbortController()
  const relogio = setTimeout(() => controle.abort(), deps.timeoutMs ?? TIMEOUT_MS)
  const inicio = Date.now()
  // Os testes reais só acontecem no uso da imobiliária (cada código 0 é cobrado; em teste, só
  // mock). O erro de produção precisa chegar ao log pronto para diagnóstico, sem reproduzir:
  // quem e qual consulta (`rastro`, que liga ao `xml_cifrado` da linha), o que voltou e quanto
  // demorou. Nunca o corpo do POST, a URL com dados, o XML ou o documento.
  const base = () => ({ ...p.rastro, produto: p.produto, duracaoMs: Date.now() - inicio })
  // PENDENTE: documentação WS v1.00 (nomes dos campos).
  const corpo = new URLSearchParams({
    login: p.credencial.login,
    senha: p.credencial.senha,
    documento: p.documento.replace(/\D/g, ''),
    consulta: String(p.produto),
  })
  try {
    const res = await f(REDE_BUSCA_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: corpo.toString(),
      signal: controle.signal,
    })
    const bruto = await res.text()
    const r = interpretarXml(bruto)
    if (r.tipo !== 'concluida' && r.tipo !== 'sem-dados') {
      // A mensagem já passou por `semDocumento`; o código -1 é a resposta que o parser não
      // reconheceu — o conteúdo dela fica cifrado na linha da consulta, não aqui.
      logError('rede_busca.retorno', {
        ...base(),
        codigo: r.codigo,
        http: res.status,
        contentType: res.headers.get('content-type') ?? '',
        bytes: Buffer.byteLength(bruto),
        mensagem: r.mensagem.slice(0, 200),
        ...(r.codigo === CODIGO_RESPOSTA_INVALIDA ? { formato: 'inesperado' } : {}),
      })
    }
    return r
  } catch (e) {
    const timeout = controle.signal.aborted
    // Só o tipo do erro e o código técnico da causa (ECONNRESET, UND_ERR_CONNECT_TIMEOUT…):
    // a MENSAGEM de erro de rede pode carregar a requisição, com a senha.
    const causa = (e as { cause?: { code?: unknown } } | null)?.cause?.code
    logError('rede_busca.nao_concluida', {
      ...base(),
      motivo: timeout ? 'timeout' : 'rede',
      erro: e instanceof Error ? e.name : typeof e,
      ...(typeof causa === 'string' ? { causa } : {}),
    })
    return { tipo: 'nao-concluida', motivo: timeout ? 'timeout' : 'rede' }
  } finally {
    clearTimeout(relogio)
  }
}
