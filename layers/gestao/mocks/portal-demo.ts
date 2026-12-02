import type { Documento, Locacao } from '../domain/types.ts'
import { visivelPorPadrao } from '../domain/documentos.ts'
import { enviarComprovanteCliente, pedirSegundaVia } from '../domain/acoes-cobranca-cliente.ts'
import { hojeISO } from '../domain/avisos-locacao.ts'
import { configuracoesPadrao, encargosDaConfig } from '../domain/configuracoes.ts'
import { documentosLocacaoSeed, locacoesSeed } from '../domain/locacao-seed.ts'
import { paraPapel, resumoParaPortal } from '../../../server/mappers/portal-locacao.mapper.ts'
import type { DocumentoPortal, LocacaoInquilino, LocacaoPortal, PapelPortal, ResumoLocacaoPortal } from '../../../shared/models/portal-gestao.ts'

/**
 * Dados da Área do Cliente em modo demonstração (`pnpm dev:gestao`), para ver as telas sem banco.
 *
 * Parte do MESMO seed do /gestao em mock e passa pelo MESMO mapper do servidor (`paraPapel`), em vez de um
 * JSON escrito à mão por papel. O que se quer validar aqui é justamente o recorte: um payload digitado
 * mostraria o que alguém achou que o inquilino vê, não o que o mapper entrega, e envelheceria calado no
 * primeiro campo novo de `Locacao`. O preço é este arquivo conhecer o seed (as locações e o boleto abaixo).
 *
 * Sem estado, como o resto do mocker 1.0.6: pedir segunda via ou enviar comprovante devolve a locação já alterada, a tela
 * mostra o efeito, e recarregar a página volta ao seed. Guardar estado no servidor de dev pediria um
 * armazém, para uma tela que se valida em minutos.
 */

/** Rota-base dos mocks do portal. Sob `/api/gestao` porque é o único `basePath` que o mocker intercepta (ver o nuxt.config do layer). */
export const BASE_PORTAL_DEMO = '/api/gestao/portal-demo'
/** Todo download da demonstração entrega o mesmo PDF: o que se valida é o caminho até ele, não o conteúdo. */
export const URL_ARQUIVO_DEMO = `${BASE_PORTAL_DEMO}/arquivo.pdf`

const ATIVA = 'L-2026-0001'
const ENCERRADA = 'L-2026-0002'

/**
 * Os vínculos do cliente da demonstração. A mesma pessoa em três papéis da locação ativa é o que deixa ver
 * os três recortes trocando só o seletor, sem três contas. O seed não tem fiador (a garantia da ativa é
 * seguro-fiança): o vínculo de fiador existe só para a tela do fiador ter o que mostrar, e o recorte dele
 * não lê a garantia.
 */
const VINCULOS: readonly { locacaoId: string; papel: PapelPortal }[] = [
  { locacaoId: ATIVA, papel: 'inquilino' },
  { locacaoId: ATIVA, papel: 'proprietario' },
  { locacaoId: ATIVA, papel: 'fiador' },
  { locacaoId: ENCERRADA, papel: 'proprietario' },
]

/**
 * O seed, com um boleto na cobrança em aberto da ativa. O /gestao em mock não anexa boleto a nenhuma
 * cobrança de exemplo, e sem ele o botão «Baixar boleto», que é metade da tela do inquilino, não aparece.
 */
function locacoes(hoje: string): Locacao[] {
  return locacoesSeed(hoje).map((l) => {
    if (l.id !== ATIVA) return l
    return {
      ...l,
      cobrancas: l.cobrancas.map((c) =>
        c.pago ? c : { ...c, boleto: { documentoId: 'demo-boleto', nome: 'Boleto.pdf', anexadoEm: '01/11/2026 09:00', anexadoPor: 'Imobiliária' } },
      ),
    }
  })
}

/**
 * Contrato assinado e laudo de vistoria da ativa, que o seed do /gestao não tem: ele só traz os documentos
 * das etapas (RG, renda, matrícula), todos pessoais e por isso fora do cliente. Sem estes dois a tela
 * Documentos abriria vazia. A visibilidade sai da regra de verdade (`visivelPorPadrao`), não de um `true`.
 */
const PUBLICADOS: Documento[] = [
  { nome: 'Contrato de locação assinado.pdf', categoria: 'locacao' as const, id: 'demo-contrato' },
  { nome: 'Laudo de vistoria de entrada.pdf', categoria: 'vistoria' as const, id: 'demo-vistoria' },
].map((d) => ({
  ...d,
  processoId: ATIVA,
  estado: 'conferido' as const,
  tamanho: 812_000,
  versoes: 1,
  enviadoPor: 'Imobiliária',
  requisito: null,
  visivelCliente: visivelPorPadrao({ alvoTipo: 'locacao', categoria: d.categoria, requisito: null }),
  apagado: null,
}))

/** Mesmo filtro de `listarVisiveisAoCliente`: visível, não pendente, não financeiro, não apagado. */
function documentosVisiveis(locacaoId: string): DocumentoPortal[] {
  return [...PUBLICADOS, ...documentosLocacaoSeed()]
    .filter((d) => d.processoId === locacaoId && d.visivelCliente && d.estado !== 'pendente' && d.categoria !== 'financeiro' && !d.apagado)
    .map((d) => ({ id: d.id, nome: d.nome, categoria: d.categoria, tamanho: d.tamanho }))
}

function recortar(l: Locacao, papel: PapelPortal, hoje: string): LocacaoPortal {
  return paraPapel(l, papel, {
    hoje,
    encargos: encargosDaConfig(configuracoesPadrao()),
    // Imóvel do seed não é do catálogo (o id não é uuid): o servidor real cai no mesmo texto, sem foto.
    imovel: { titulo: l.imovel, endereco: l.imovel, tipo: null, bairro: null, cidade: null, foto: null },
    documentos: documentosVisiveis(l.id),
  })
}

export function listaDemo(hoje = hojeISO()): ResumoLocacaoPortal[] {
  const porId = new Map(locacoes(hoje).map((l) => [l.id, l]))
  return VINCULOS.flatMap((v) => {
    const l = porId.get(v.locacaoId)
    return l ? [resumoParaPortal(l, v.papel)] : []
  })
}

/** `null` é o 404 do servidor real: locação sem vínculo, ou papel que o cliente não tem nela. */
export function detalheDemo(id: string, papel: unknown, hoje = hojeISO()): LocacaoPortal | null {
  const v = VINCULOS.find((x) => x.locacaoId === id && x.papel === papel)
  const l = v && locacoes(hoje).find((x) => x.id === id)
  return v && l ? recortar(l, v.papel, hoje) : null
}

/** Documento baixável pelo papel nesta locação: só os que a tela Documentos lista. */
export function podeBaixarDemo(id: string, papel: unknown, docId: string): boolean {
  return VINCULOS.some((v) => v.locacaoId === id && v.papel === papel) && documentosVisiveis(id).some((d) => d.id === docId)
}

const ATOR = { nome: 'Cliente da demonstração' }

/** Aplica uma ação do cliente com o MESMO domínio do servidor e devolve o recorte do inquilino, ou `null` (404/recusa). */
function agirComoInquilino(
  id: string,
  hoje: string,
  agir: (estado: { processos: []; documentos: []; locacoes: Locacao[] }) => ReturnType<typeof pedirSegundaVia>,
): Locacao | null {
  if (!VINCULOS.some((v) => v.locacaoId === id && v.papel === 'inquilino')) return null
  const l = locacoes(hoje).find((x) => x.id === id)
  if (!l) return null
  const r = agir({ processos: [], documentos: [], locacoes: [l] })
  return r.ok ? (r.estado.locacoes.find((x) => x.id === id) ?? null) : null
}

export function segundaViaDemo(id: string, cobrancaId: string, hoje = hojeISO()): { pedidoEm: string } | null {
  const l = agirComoInquilino(id, hoje, (e) => pedirSegundaVia(e, id, cobrancaId, ATOR))
  const pedidoEm = l?.cobrancas.find((c) => c.id === cobrancaId)?.segundaVia?.pedidoEm
  return pedidoEm ? { pedidoEm } : null
}

export function comprovanteDemo(
  id: string,
  b: { cobrancaId: string; documentoId: string; valor: unknown; data: string },
  hoje = hojeISO(),
): LocacaoInquilino | null {
  const l = agirComoInquilino(id, hoje, (e) =>
    enviarComprovanteCliente(e, id, b.cobrancaId, { documentoId: b.documentoId, nome: 'Comprovante.pdf', valor: b.valor, data: b.data }, ATOR),
  )
  return l ? (recortar(l, 'inquilino', hoje) as LocacaoInquilino) : null
}

/** O menor PDF válido que um navegador abre: uma página com uma linha de texto. */
export const PDF_DEMO = [
  '%PDF-1.4',
  '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
  '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj',
  '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj',
  '4 0 obj<</Length 66>>stream',
  'BT /F1 18 Tf 72 760 Td (Arquivo de demonstracao da Area do Cliente) Tj ET',
  'endstream endobj',
  '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj',
  'trailer<</Root 1 0 R>>',
  '%%EOF',
].join('\n')
