import type { Documento, Locacao } from '../domain/types.ts'
import { documentoServeAoPapel, visivelPorPadrao } from '../domain/documentos.ts'
import { enviarComprovanteCliente, pedirSegundaVia } from '../domain/acoes-cobranca-cliente.ts'
import { hojeISO } from '../domain/avisos-locacao.ts'
import { configuracoesPadrao, encargosDaConfig } from '../domain/configuracoes.ts'
import { documentosLocacaoSeed, locacoesSeed } from '../domain/locacao-seed.ts'
import { paraPapel, resumoParaPortal } from '../../../server/mappers/portal-locacao.mapper.ts'
import type { DocumentoPortal, LocacaoInquilino, LocacaoPortal, PapelPortal, ResumoLocacaoPortal } from '../../../shared/models/portal-gestao.ts'
import type { MidiaVistoria } from '../domain/types.ts'
import { vistoriasDoPortalDemo, type VistoriaSemeada } from '../domain/vistoria-demo.ts'
import { transicionar, type AtorVistoria } from '../domain/vistoria-estados.ts'
import { laudoVigente } from '../domain/vistoria-laudo.ts'
import { resumoVistoriaParaPortal, vistoriaParaPortal } from '../../../server/mappers/portal-vistoria.mapper.ts'
import { MAX_FOTOS_POR_ITEM, type OcorrenciaPortal, type ResumoVistoriaPortal, type VistoriaPortal } from '../../../shared/models/portal-vistoria.ts'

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
/** Toda foto de vistoria da demonstração: um `<img>` não abre o PDF acima, e a tela mostraria imagem quebrada. */
export const URL_FOTO_DEMO = `${BASE_PORTAL_DEMO}/foto.svg`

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

/**
 * Mesmo filtro de `listarVisiveisAoCliente` (visível, não pendente, não financeiro, não apagado) e o mesmo corte
 * por papel de `recortarLocacao` e `urlDoDocumento`: o laudo de vistoria não chega ao fiador.
 */
function documentosVisiveis(locacaoId: string, papel: PapelPortal): DocumentoPortal[] {
  return [...PUBLICADOS, ...documentosLocacaoSeed()]
    .filter((d) => d.processoId === locacaoId && d.visivelCliente && d.estado !== 'pendente' && d.categoria !== 'financeiro' && !d.apagado)
    .filter((d) => documentoServeAoPapel(d.categoria, papel))
    .map((d) => ({ id: d.id, nome: d.nome, categoria: d.categoria, tamanho: d.tamanho }))
}

function recortar(l: Locacao, papel: PapelPortal, hoje: string): LocacaoPortal {
  return paraPapel(l, papel, {
    hoje,
    encargos: encargosDaConfig(configuracoesPadrao()),
    // Imóvel do seed não é do catálogo (o id não é uuid): o servidor real cai no mesmo texto, sem foto.
    imovel: { titulo: l.imovel, endereco: l.imovel, tipo: null, bairro: null, cidade: null, foto: null },
    documentos: documentosVisiveis(l.id, papel),
  })
}

/**
 * Na demo a marca de pendência não some depois de agir (conferir a vistoria, pagar): nada é gravado, então o
 * estado volta ao do seed. Locação fictícia nova só para o atraso foi descartada: o seed já deixa a ativa com
 * aluguel vencido há 3 dias, o que acende «atraso» para proprietário e fiador.
 */
export function listaDemo(hoje = hojeISO(), agora = new Date()): ResumoLocacaoPortal[] {
  const porId = new Map(locacoes(hoje).map((l) => [l.id, l]))
  return VINCULOS.flatMap((v) => {
    const l = porId.get(v.locacaoId)
    if (!l) return []
    // Só o inquilino confere vistoria; para os outros papéis o booleano nem entra na regra.
    const temVistoriaParaConferir = v.papel === 'inquilino' && (vistoriasDemo(v.locacaoId, 'inquilino', agora)?.some((x) => x.estado === 'publicada') ?? false)
    return [resumoParaPortal(l, v.papel, { hoje, temVistoriaParaConferir })]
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
  const v = VINCULOS.find((x) => x.locacaoId === id && x.papel === papel)
  return !!v && documentosVisiveis(id, v.papel).some((d) => d.id === docId)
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

// ---- Vistorias --------------------------------------------------------------------------------------------------

/** Quem responde na demonstração. O id entra no recorte: a foto de contestação só volta para quem a enviou. */
const PORTAL_USER = 'portal-demo'
const INQUILINO: AtorVistoria = { tipo: 'inquilino', portalUserId: PORTAL_USER }

/**
 * As vistorias da locação ativa, recalculadas a cada pedido. Os ids saem de um contador e não de
 * `crypto.randomUUID()`: sem estado no servidor, a lista e o detalhe são dois pedidos que precisam chegar ao
 * mesmo id. E têm formato de uuid porque o servidor real recusa outro (`ehUuid`) antes de procurar.
 */
function semente(agora: Date): VistoriaSemeada[] {
  const l = locacoes(hojeISO(agora)).find((x) => x.id === ATIVA)
  if (!l) return []
  let n = 0
  const gerarId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`
  return vistoriasDoPortalDemo(l, agora, gerarId, { id: 'demo-imobiliaria', nome: 'Imobiliária' })
}

/**
 * Duas fotos de item na saída, que o seed do painel não tem (o laudo do demo é só texto). Sem elas, a galeria do
 * laudo e o «ver foto» da comparação nunca apareceriam na demonstração.
 */
function fotosDoLaudo(r: VistoriaSemeada): MidiaVistoria[] {
  if (r.vistoria.tipo !== 'saida') return []
  const itens = r.vistoria.laudo.ambientes.flatMap((a) => a.itens).filter((i) => i.observacao)
  return itens.slice(0, 2).map((i, k) => midiaDemo(`00000000-0000-4000-9000-${String(k + 1).padStart(12, '0')}`, r.vistoria, 'item', i.id, { tipo: 'membro', id: 'demo-imobiliaria' }))
}

function midiaDemo(id: string, v: VistoriaSemeada['vistoria'], alvoTipo: MidiaVistoria['alvoTipo'], alvoId: string, enviadoPor: MidiaVistoria['enviadoPor']): MidiaVistoria {
  return {
    id,
    vistoriaId: v.id,
    locacaoId: v.locacaoId,
    alvoTipo,
    alvoId,
    tipo: 'foto',
    storagePath: '',
    mime: 'image/jpeg',
    tamanho: 1,
    sha256: null,
    capturadaEm: v.publicadaEm,
    recebidaEm: v.publicadaEm,
    enviadoPor,
    confirmada: true,
  }
}

/** O vínculo do cliente, ou `null` (404). O papel aqui é o da query, como no servidor real. */
const vinculo = (id: string, papel: unknown) => VINCULOS.find((v) => v.locacaoId === id && v.papel === papel) ?? null

function montar(r: VistoriaSemeada, papel: 'inquilino' | 'proprietario', agora: Date, extras: MidiaVistoria[] = []): VistoriaPortal {
  const v = r.vistoria
  const entrada = v.tipo === 'saida' ? semente(agora).find((x) => x.vistoria.id === v.entradaId)?.vistoria : undefined
  return vistoriaParaPortal(v, papel, {
    endereco: locacoes(hojeISO(agora)).find((l) => l.id === v.locacaoId)?.imovel ?? '',
    entrada: entrada ? laudoVigente(entrada.laudo, entrada.adendos) : undefined,
    midias: [...fotosDoLaudo(r), ...extras],
    eventos: r.eventos,
    portalUserId: PORTAL_USER,
    podeResponder: papel === 'inquilino' && transicionar(v, 'aceitar', INQUILINO, agora).ok,
    agora,
  })
}

/** Mesmo recorte de `listarVistoriasPortal`: fiador recebe lista vazia, e só o que foi publicado aparece. */
export function vistoriasDemo(id: string, papel: unknown, agora = new Date()): ResumoVistoriaPortal[] | null {
  const vin = vinculo(id, papel)
  if (!vin) return null
  if (vin.papel === 'fiador') return []
  return semente(agora)
    .map((r) => r.vistoria)
    .filter((v) => v.locacaoId === id && v.publicadaEm)
    .sort((a, b) => (b.publicadaEm ?? '').localeCompare(a.publicadaEm ?? ''))
    .map((v) => resumoVistoriaParaPortal(v, agora))
}

function achar(id: string, papel: unknown, vistoriaId: string, agora: Date): { r: VistoriaSemeada; papel: 'inquilino' | 'proprietario' } | null {
  const vin = vinculo(id, papel)
  if (!vin || vin.papel === 'fiador') return null
  const r = semente(agora).find((x) => x.vistoria.id === vistoriaId && x.vistoria.locacaoId === id && x.vistoria.publicadaEm)
  return r ? { r, papel: vin.papel } : null
}

export function vistoriaDemo(id: string, papel: unknown, vistoriaId: string, agora = new Date()): VistoriaPortal | null {
  const a = achar(id, papel, vistoriaId, agora)
  return a ? montar(a.r, a.papel, agora) : null
}

/** A foto existe nesta vistoria (laudo da saída, ou o da entrada que ela compara)? */
export function fotoDaVistoriaDemo(id: string, papel: unknown, vistoriaId: string, midiaId: string, agora = new Date()): boolean {
  const a = achar(id, papel, vistoriaId, agora)
  // A foto de contestação recém-enviada não está em lugar nenhum (sem estado): o id com formato de uuid basta.
  return !!a && /^[0-9a-f-]{36}$/.test(midiaId)
}

export type RespostaDemo = { ok: true; vistoria: VistoriaPortal } | { ok: false; status: number; erro: string }

const recusa = (erro: string, status = 422): RespostaDemo => ({ ok: false, status, erro })

/**
 * Aceite e contestação com a MESMA máquina de estados do servidor (`transicionar`) e as mesmas recusas de corpo
 * da contestação. A resposta é a vistoria já respondida; recarregar volta ao seed, como o resto da demonstração.
 * O que o servidor confere a mais na foto anexada (dono, alvo, confirmação) depende do banco e fica de fora:
 * aqui ela entra como foto confirmada do próprio inquilino, para a tela mostrar a prova anexada.
 */
export function responderVistoriaDemo(id: string, vistoriaId: string, acao: 'aceitar' | 'contestar', corpo: unknown, agora = new Date()): RespostaDemo {
  const a = achar(id, 'inquilino', vistoriaId, agora)
  if (!a) return recusa('Locação não encontrada.', 404)
  const t = transicionar(a.r.vistoria, acao, INQUILINO, agora)
  if (!t.ok) return recusa(t.erro, t.status)
  const r: VistoriaSemeada = { ...a.r, vistoria: { ...a.r.vistoria, ...t.ciclo }, eventos: [...a.r.eventos] }
  const evento = (tipo: string, dados: Record<string, unknown> = {}) =>
    r.eventos.push({ id: `demo-${tipo}`, vistoriaId, locacaoId: id, tipo, ator: { tipo: 'portal_user', id: PORTAL_USER, nome: 'Cliente da demonstração' }, dados, criadoEm: agora.toISOString() })
  if (acao === 'aceitar') {
    evento('aceita')
    return { ok: true, vistoria: montar(r, 'inquilino', agora) }
  }

  const itens = (corpo as { itens?: unknown } | null)?.itens
  if (!Array.isArray(itens) || !itens.length) return recusa('Escolha ao menos um item para contestar.')
  const doLaudo = new Set(laudoVigente(r.vistoria.laudo, r.vistoria.adendos).ambientes.flatMap((x) => x.itens.map((i) => i.id)))
  const lidos: { itemId: string; texto: string; midiaIds: string[] }[] = []
  for (const i of itens as { itemId?: unknown; texto?: unknown; midiaIds?: unknown }[]) {
    const texto = typeof i.texto === 'string' ? i.texto.trim() : ''
    if (!texto) return recusa('Descreva o que você contesta em cada item.')
    if (typeof i.itemId !== 'string' || !doLaudo.has(i.itemId)) return recusa('Um dos itens não está no laudo.')
    const midiaIds = Array.isArray(i.midiaIds) ? i.midiaIds.filter((m): m is string => typeof m === 'string') : []
    if (midiaIds.length > MAX_FOTOS_POR_ITEM) return recusa(`Até ${MAX_FOTOS_POR_ITEM} fotos por item.`)
    lidos.push({ itemId: i.itemId, texto, midiaIds })
  }
  if (new Set(lidos.map((i) => i.itemId)).size !== lidos.length) return recusa('Cada item aparece uma vez só na contestação.')
  evento('contestada', { itens: lidos })
  const anexadas = lidos.flatMap((i) => i.midiaIds.map((m) => midiaDemo(m, r.vistoria, 'contestacao', i.itemId, { tipo: 'portal_user', id: PORTAL_USER })))
  return { ok: true, vistoria: montar(r, 'inquilino', agora, anexadas) }
}

/** Problemas no imóvel: só do inquilino, como no servidor. Um relato antigo, já visto, para a lista não abrir vazia. */
export function ocorrenciasDemo(id: string, agora = new Date()): OcorrenciaPortal[] | null {
  if (!vinculo(id, 'inquilino')) return null
  const dias = (n: number) => new Date(agora.getTime() - n * 24 * 60 * 60 * 1000).toISOString()
  return [{ id: '00000000-0000-4000-a000-000000000001', texto: 'A descarga do banheiro fica correndo depois de dar descarga.', criadaEm: dias(20), vistaEm: dias(19), fotos: 1 }]
}

export function relatarOcorrenciaDemo(id: string, corpo: unknown, agora = new Date()): { ok: true; ocorrencia: OcorrenciaPortal } | { ok: false; status: number; erro: string } {
  if (!vinculo(id, 'inquilino')) return { ok: false, status: 404, erro: 'Locação não encontrada.' }
  const t = (corpo as { texto?: unknown } | null)?.texto
  const texto = typeof t === 'string' ? t.trim() : ''
  if (!texto) return { ok: false, status: 422, erro: 'Descreva o problema.' }
  // O relato novo some ao recarregar a lista (sem estado): a tela mostra o aviso de enviado, e a lista volta ao seed.
  return { ok: true, ocorrencia: { id: '00000000-0000-4000-a000-000000000002', texto, criadaEm: agora.toISOString(), vistaEm: null, fotos: 0 } }
}

/** Placeholder de foto: um SVG com o texto, para a tela não mostrar imagem quebrada nem foto de alguém. */
export const FOTO_DEMO = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">',
  '<rect width="640" height="480" fill="#d9d6cf"/>',
  '<text x="320" y="248" font-family="sans-serif" font-size="28" text-anchor="middle" fill="#55524c">Foto de demonstração</text>',
  '</svg>',
].join('')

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
