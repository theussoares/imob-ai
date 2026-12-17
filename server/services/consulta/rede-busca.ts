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

/** Código usado quando a resposta nem é o XML esperado (página de erro do proxy, corpo vazio). */
const CODIGO_RESPOSTA_INVALIDA = -1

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
      resultado: { situacao: restricoes.length ? 'com-restricoes' : 'sem-restricoes', score: numero(consulta?.score), restricoes },
    }
  }
  if ((CODIGOS_SEM_DADOS as readonly number[]).includes(codigo)) return { tipo: 'sem-dados', codigo, mensagem, xml }
  if (codigo === CODIGO_CREDENCIAL_INVALIDA) return { tipo: 'credencial-invalida', codigo, mensagem, xml }
  return { tipo: 'erro', codigo, mensagem: mensagem || `Erro ${codigo} da Rede Busca.`, xml }
}

export async function consultarRedeBusca(
  p: { credencial: CredencialRedeBusca; documento: string; produto: Produto },
  deps: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<RespostaRedeBusca> {
  const f = deps.fetch ?? fetch
  const controle = new AbortController()
  const relogio = setTimeout(() => controle.abort(), deps.timeoutMs ?? TIMEOUT_MS)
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
    const r = interpretarXml(await res.text())
    // Só o que identifica a chamada: produto, código e status HTTP. A mensagem da Rede
    // Busca também fica de fora — não sabemos se ela ecoa o documento.
    if (r.tipo !== 'concluida' && r.tipo !== 'sem-dados') logError('rede_busca.retorno', { produto: p.produto, codigo: r.codigo, http: res.status })
    return r
  } catch (e) {
    const timeout = controle.signal.aborted
    // `e` NÃO vai ao log: a mensagem de erro de rede pode carregar a requisição.
    logError('rede_busca.nao_concluida', { produto: p.produto, motivo: timeout ? 'timeout' : 'rede' })
    return { tipo: 'nao-concluida', motivo: timeout ? 'timeout' : 'rede' }
  } finally {
    clearTimeout(relogio)
  }
}
