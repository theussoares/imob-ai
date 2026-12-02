import { defineMock } from 'mocker-nuxt/utils'
import {
  BASE_PORTAL_DEMO,
  comprovanteDemo,
  detalheDemo,
  listaDemo,
  PDF_DEMO,
  podeBaixarDemo,
  segundaViaDemo,
  URL_ARQUIVO_DEMO,
} from './portal-demo.ts'

/**
 * As rotas `/api/portal/*` da Área do Cliente em modo demonstração. O `portalFetch` troca o prefixo por
 * `BASE_PORTAL_DEMO` só quando `portalEmDemo()` (ver `usePortalAuth.ts`); o resto do portal não sabe que
 * isto existe. A lógica fica em `portal-demo.ts`, que o teste importa sem o mocker.
 *
 * Toda recusa é 404, como no servidor real: a demonstração não pode ensinar à tela um erro que a produção
 * nunca devolve.
 */
type Req = { params: Record<string, string>; query: Record<string, unknown>; body?: unknown }
type Resposta = { status: number; body: unknown; headers?: Record<string, string> }

const naoEncontrada: Resposta = { status: 404, body: { statusCode: 404, statusMessage: 'Locação não encontrada.' } }
const ok = (body: unknown): Resposta => ({ status: 200, body })
const ouNaoEncontrada = (body: unknown): Resposta => (body ? ok(body) : naoEncontrada)
const corpo = (r: Req) => (r.body && typeof r.body === 'object' ? (r.body as Record<string, unknown>) : {})
const texto = (v: unknown) => (typeof v === 'string' ? v : '')
/** O inquilino da demonstração existe nesta locação? Boleto e comprovante só respondem a ele. */
const inquilino = (r: Req) => detalheDemo(r.params.id!, 'inquilino') !== null

const rota = (name: string, method: 'GET' | 'POST' | 'PUT', caminho: string, responder: (r: Req) => Resposta) =>
  defineMock({ name, route: `${BASE_PORTAL_DEMO}${caminho}`, method, strategy: 'static', response: (r: Req) => responder(r) })

const L = '/locacoes/:id'

export default [
  rota('portal.lista', 'GET', '/locacoes', () => ok(listaDemo())),
  rota('portal.detalhe', 'GET', L, (r) => ouNaoEncontrada(detalheDemo(r.params.id!, r.query.papel))),
  rota('portal.documento', 'POST', `${L}/documentos/:docId`, (r) =>
    podeBaixarDemo(r.params.id!, r.query.papel, r.params.docId!) ? ok({ url: URL_ARQUIVO_DEMO }) : naoEncontrada,
  ),
  // O que o servidor real confere a mais (o boleto daquela cobrança, o comprovante daquele envio) não muda
  // a tela, que só segue a URL.
  rota('portal.boleto', 'POST', `${L}/boleto`, (r) => (inquilino(r) ? ok({ url: URL_ARQUIVO_DEMO }) : naoEncontrada)),
  rota('portal.comprovante.baixar', 'POST', `${L}/comprovante/baixar`, (r) => (inquilino(r) ? ok({ url: URL_ARQUIVO_DEMO }) : naoEncontrada)),
  rota('portal.segunda-via', 'POST', `${L}/segunda-via`, (r) => ouNaoEncontrada(segundaViaDemo(r.params.id!, texto(corpo(r).cobrancaId)))),
  // Envio de comprovante em três passos, como o real: o início devolve a URL de upload, o PUT aceita e
  // descarta o arquivo, e a confirmação aplica o comprovante com o domínio do gestão.
  rota('portal.comprovante.inicio', 'POST', `${L}/comprovante`, (r) =>
    inquilino(r) ? ok({ documentoId: 'demo-comprovante', uploadUrl: `${BASE_PORTAL_DEMO}/upload` }) : naoEncontrada,
  ),
  rota('portal.upload', 'PUT', '/upload', () => ok({ Key: 'demo' })),
  rota('portal.comprovante.confirmar', 'POST', `${L}/comprovante/confirmar`, (r) => {
    const b = corpo(r)
    return ouNaoEncontrada(
      comprovanteDemo(r.params.id!, { cobrancaId: texto(b.cobrancaId), documentoId: texto(b.documentoId), valor: b.valor, data: texto(b.data) }),
    )
  }),
  rota('portal.arquivo', 'GET', '/arquivo.pdf', () => ({ status: 200, body: PDF_DEMO, headers: { 'content-type': 'application/pdf' } })),
]
