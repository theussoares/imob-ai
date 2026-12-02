import type { SupabaseClient } from '@supabase/supabase-js'
import { visivelPorPadrao } from '~~/layers/gestao/domain/documentos'
import type { CategoriaDocumento } from '~~/layers/gestao/domain/types'
import {
  COLUNAS_COM_CAMINHO,
  COLUNAS_DOCUMENTO,
  toDocumentoGestao,
  type DocumentoGestao,
  type GestaoDocumentoRow,
} from '~~/server/mappers/gestao-documento'
import type { AlvoTipo } from '~~/server/utils/gestao-documento-regras'

/**
 * Acesso a `gestao_documentos`. Toda query leva `tenant_id`: a service_role
 * ignora RLS, então o filtro é a única barreira entre as imobiliárias.
 *
 * Linha `pendente` (upload não confirmado) NUNCA aparece nas listas: o
 * navegador pode abandonar o envio no meio, e um item fantasma na tela de
 * documentos seria pior do que nenhum.
 */

/** Limite de lista da fase (plano): 200, mais recentes primeiro. */
export const LIMITE_LISTA = 200

export interface DocumentoComCaminho {
  doc: DocumentoGestao
  /** Interno: nunca vai para a resposta. */
  storagePath: string | null
  mime: string | null
}

export async function listarDocumentosDoAlvo(
  db: SupabaseClient,
  tenantId: string,
  alvo: { tipo: AlvoTipo; id: string },
  opcoes: { lixeira?: boolean } = {},
): Promise<DocumentoGestao[]> {
  let q = db
    .from('gestao_documentos')
    .select(COLUNAS_DOCUMENTO)
    .eq('tenant_id', tenantId)
    .eq('alvo_tipo', alvo.tipo)
    .eq('alvo_id', alvo.id)
    .not('estado', 'eq', 'pendente')
  q = opcoes.lixeira ? q.not('apagado_em', 'is', null) : q.is('apagado_em', null)
  const { data, error } = await q.order('updated_at', { ascending: false }).limit(LIMITE_LISTA)
  if (error) throw error
  return ((data ?? []) as unknown as GestaoDocumentoRow[]).map(toDocumentoGestao)
}

/**
 * Lixeira do tenant. `alvos` = ids visíveis a quem pergunta, por tipo; `null`
 * = vê tudo (perfil com `verTodos`). Lista vazia devolve vazio SEM ir ao banco —
 * `.in('alvo_id', [])` não é consulta que valha confiar.
 */
export async function listarLixeira(
  db: SupabaseClient,
  tenantId: string,
  alvos: { venda: string[]; locacao: string[] } | null,
): Promise<DocumentoGestao[]> {
  const base = () =>
    db
      .from('gestao_documentos')
      .select(COLUNAS_DOCUMENTO)
      .eq('tenant_id', tenantId)
      .not('estado', 'eq', 'pendente')
      .not('apagado_em', 'is', null)

  const consultas: { tipo: AlvoTipo | null; ids: string[] | null }[] = alvos
    ? (['venda', 'locacao'] as const).filter((t) => alvos[t].length).map((t) => ({ tipo: t, ids: alvos[t] }))
    : [{ tipo: null, ids: null }]

  const linhas: GestaoDocumentoRow[] = []
  for (const c of consultas) {
    let q = base()
    if (c.tipo) q = q.eq('alvo_tipo', c.tipo)
    if (c.ids) q = q.in('alvo_id', c.ids)
    const { data, error } = await q.order('updated_at', { ascending: false }).limit(LIMITE_LISTA)
    if (error) throw error
    linhas.push(...((data ?? []) as unknown as GestaoDocumentoRow[]))
  }
  return linhas
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, LIMITE_LISTA)
    .map(toDocumentoGestao)
}

/** Ids por consulta: o `in (...)` vai na URL, e milhares de uuid estouram o limite dela. */
const LOTE_IDS = 100
const BLOCO_DOCS = 1000

/**
 * Documentos `enviado` (ainda sem conferência) dos contratos `alvoIds`, para o número do
 * Dashboard. Recebe os ids que quem pergunta enxerga: o corretor não conta documento de
 * contrato alheio. Lista vazia não vai ao banco (`.in('alvo_id', [])` não vale confiar).
 *
 * É CONTAGEM, então não pode cortar em 200: lê todos, em lotes de ids e, dentro do lote, em
 * blocos de 1000 linhas (o corte do PostgREST).
 */
export async function listarParaConferir(db: SupabaseClient, tenantId: string, alvoIds: string[]): Promise<DocumentoGestao[]> {
  const linhas: GestaoDocumentoRow[] = []
  for (let i = 0; i < alvoIds.length; i += LOTE_IDS) {
    const lote = alvoIds.slice(i, i + LOTE_IDS)
    for (let de = 0; ; de += BLOCO_DOCS) {
      const { data, error } = await db
        .from('gestao_documentos')
        .select(COLUNAS_DOCUMENTO)
        .eq('tenant_id', tenantId)
        .eq('estado', 'enviado')
        .is('apagado_em', null)
        .in('alvo_id', lote)
        .order('updated_at', { ascending: false })
        .order('id', { ascending: false })
        .range(de, de + BLOCO_DOCS - 1)
      if (error) throw error
      const bloco = (data ?? []) as unknown as GestaoDocumentoRow[]
      linhas.push(...bloco)
      if (bloco.length < BLOCO_DOCS) break
    }
  }
  return linhas.map(toDocumentoGestao)
}

/** Teto da leitura que alimenta a tela Documentos (ela filtra e conta em memória; ver `paginaDeDocumentos`). */
export const LIMITE_DOCS_PAGINA = 5000

/**
 * Documentos de VENDA e LOCAÇÃO do tenant, dentro e fora da lixeira, sem os `pendente`. `alvoIds` presente
 * restringe aos contratos dele (corretor, ou `?processo=`), em lotes de 100 ids; ausente = o tenant inteiro
 * (quem chama descarta o que não for de contrato visível). Os ids são únicos entre os tipos (`V-…`/`L-…`). Lê em blocos de 1000 até `LIMITE_DOCS_PAGINA`;
 * `truncado` avisa que passou do teto.
 */
export async function listarDocumentosDosContratos(
  db: SupabaseClient,
  tenantId: string,
  alvoIds: string[] | null,
): Promise<{ docs: DocumentoGestao[]; truncado: boolean }> {
  const linhas: GestaoDocumentoRow[] = []
  const lotes = alvoIds === null ? [null] : Array.from({ length: Math.ceil(alvoIds.length / LOTE_IDS) }, (_, i) => alvoIds.slice(i * LOTE_IDS, (i + 1) * LOTE_IDS))
  for (const lote of lotes) {
    for (let de = 0; ; de += BLOCO_DOCS) {
      let q = db
        .from('gestao_documentos')
        .select(COLUNAS_DOCUMENTO)
        .eq('tenant_id', tenantId)
        .not('estado', 'eq', 'pendente')
      if (lote) q = q.in('alvo_id', lote)
      const { data, error } = await q.order('updated_at', { ascending: false }).order('id', { ascending: false }).range(de, de + BLOCO_DOCS - 1)
      if (error) throw error
      const bloco = (data ?? []) as unknown as GestaoDocumentoRow[]
      linhas.push(...bloco)
      if (linhas.length >= LIMITE_DOCS_PAGINA) return { docs: linhas.slice(0, LIMITE_DOCS_PAGINA).map(toDocumentoGestao), truncado: true }
      if (bloco.length < BLOCO_DOCS) break
    }
  }
  return { docs: linhas.map(toDocumentoGestao), truncado: false }
}

/** Uma linha por id, com o caminho — para confirmar, baixar, conferir e apagar. Inclui `pendente`. */
export async function obterDocumento(
  db: SupabaseClient,
  tenantId: string,
  id: string,
): Promise<DocumentoComCaminho | null> {
  const { data, error } = await db
    .from('gestao_documentos')
    .select(COLUNAS_COM_CAMINHO)
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const row = data as unknown as GestaoDocumentoRow
  return { doc: toDocumentoGestao(row), storagePath: row.storage_path, mime: row.mime }
}

export async function criarDocumentoPendente(
  db: SupabaseClient,
  tenantId: string,
  novo: {
    alvoTipo: AlvoTipo
    alvoId: string
    nome: string
    categoria: CategoriaDocumento
    requisito: string | null
    enviadoPor: string
  },
): Promise<string> {
  const { data, error } = await db
    .from('gestao_documentos')
    .insert({
      tenant_id: tenantId,
      alvo_tipo: novo.alvoTipo,
      alvo_id: novo.alvoId,
      nome: novo.nome,
      categoria: novo.categoria,
      requisito: novo.requisito,
      visivel_cliente: visivelPorPadrao({ alvoTipo: novo.alvoTipo, categoria: novo.categoria, requisito: novo.requisito }),
      enviado_por: novo.enviadoPor,
      estado: 'pendente',
      versao: 0,
    })
    .select('id')
    .single()
  if (error) throw error
  return (data as { id: string }).id
}

/**
 * Remove a linha de um envio que nunca virou documento (versão 0). Nunca toca em documento confirmado.
 * Devolve se a linha saiu: quem apaga também o objeto do Storage só o faz depois de saber que a linha foi.
 */
export async function descartarPendente(db: SupabaseClient, tenantId: string, id: string): Promise<boolean> {
  const { data, error } = await db
    .from('gestao_documentos')
    .delete()
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .eq('estado', 'pendente')
    .eq('versao', 0)
    .select('id')
  if (error) throw error
  return (data ?? []).length > 0
}

/**
 * Ids dos envios que `enviadoPor` começou nesta locação e nunca confirmou. A Área do Cliente descarta os
 * anteriores a cada envio novo: pendente não aparece em lista nenhuma do painel, então sem isto o lixo de um
 * cliente (linha mais objeto de até 15 MB) seria invisível e sem teto.
 */
export async function listarPendentesDoAutor(db: SupabaseClient, tenantId: string, locacaoId: string, enviadoPor: string): Promise<string[]> {
  const { data, error } = await db
    .from('gestao_documentos')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('alvo_tipo', 'locacao')
    .eq('alvo_id', locacaoId)
    .eq('enviado_por', enviadoPor)
    .eq('estado', 'pendente')
    .eq('versao', 0)
    .limit(50)
  if (error) throw error
  return ((data ?? []) as { id: string }[]).map((r) => r.id)
}

/**
 * Desfaz a confirmação de um envio cuja gravação na locação não aconteceu. Só apaga o que ainda é o primeiro
 * envio, do mesmo autor e não conferido: se o painel já mexeu no documento, ele fica.
 */
export async function descartarEnviado(db: SupabaseClient, tenantId: string, id: string, enviadoPor: string): Promise<boolean> {
  const { data, error } = await db
    .from('gestao_documentos')
    .delete()
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .eq('enviado_por', enviadoPor)
    .eq('estado', 'enviado')
    .eq('versao', 1)
    .select('id')
  if (error) throw error
  return (data ?? []).length > 0
}

/**
 * Grava a versão confirmada. `versao = versaoAnterior` no where é a concorrência
 * otimista: duas abas confirmando a mesma troca → a segunda não acerta linha e
 * recebe `conflito`. Substituir volta o estado para `enviado` (conferência
 * anterior era de outro arquivo), como `substituirDocumento` do domínio.
 */
export async function confirmarVersao(
  db: SupabaseClient,
  tenantId: string,
  id: string,
  versaoAnterior: number,
  v: { tamanho: number; mime: string; storagePath: string },
): Promise<'ok' | 'conflito'> {
  const { data, error } = await db
    .from('gestao_documentos')
    .update({
      versao: versaoAnterior + 1,
      tamanho: v.tamanho,
      mime: v.mime,
      storage_path: v.storagePath,
      estado: 'enviado',
      updated_at: new Date().toISOString(),
    })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .eq('versao', versaoAnterior)
    // Documento apagado entre a leitura e a gravação não ganha versão nova.
    .is('apagado_em', null)
    .select('id')
    .maybeSingle()
  if (error) throw error
  return data ? 'ok' : 'conflito'
}

async function atualizar(
  db: SupabaseClient,
  tenantId: string,
  id: string,
  versao: number,
  campos: Record<string, unknown>,
  condicao: (q: any) => any, // eslint-disable-line @typescript-eslint/no-explicit-any
): Promise<DocumentoGestao | null> {
  const q = db
    .from('gestao_documentos')
    .update({ ...campos, updated_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    // A versão lida pelo chamador: se outra aba trocou o arquivo no meio, não acerta linha (conflito).
    .eq('versao', versao)
    .not('estado', 'eq', 'pendente')
  // `maybeSingle`: zero linhas é 404 para o chamador, não 500 (ver portal-document.repository).
  const { data, error } = await condicao(q).select(COLUNAS_DOCUMENTO).maybeSingle()
  if (error) throw error
  return data ? toDocumentoGestao(data as unknown as GestaoDocumentoRow) : null
}

/** Só marca conferido o que está `enviado` e fora da lixeira. */
export const marcarConferido = (db: SupabaseClient, tenantId: string, id: string, versao: number) =>
  atualizar(db, tenantId, id, versao, { estado: 'conferido' }, (q) => q.eq('estado', 'enviado').is('apagado_em', null))

export const enviarParaLixeira = (db: SupabaseClient, tenantId: string, id: string, versao: number, quem: string) =>
  atualizar(db, tenantId, id, versao, { apagado_por: quem, apagado_em: new Date().toISOString() }, (q) =>
    q.is('apagado_em', null),
  )

export const restaurarDaLixeira = (db: SupabaseClient, tenantId: string, id: string, versao: number) =>
  atualizar(db, tenantId, id, versao, { apagado_por: null, apagado_em: null }, (q) => q.not('apagado_em', 'is', null))

/**
 * Liga ou desliga a chave de um documento de LOCAÇÃO confirmado. O `alvo_tipo` no where é a segunda
 * barreira: a venda não tem Área do Cliente, e a chave nunca deve ficar ligada numa linha de venda
 * nem por um chamador descuidado. `updated_at` não muda: a chave não é versão do arquivo, e mexer
 * nele reordenaria a lista de documentos a cada clique.
 */
export async function definirVisivelCliente(
  db: SupabaseClient,
  tenantId: string,
  id: string,
  visivel: boolean,
): Promise<DocumentoGestao | null> {
  const { data, error } = await db
    .from('gestao_documentos')
    .update({ visivel_cliente: visivel })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .eq('alvo_tipo', 'locacao')
    .not('estado', 'eq', 'pendente')
    .select(COLUNAS_DOCUMENTO)
    .maybeSingle()
  if (error) throw error
  return data ? toDocumentoGestao(data as unknown as GestaoDocumentoRow) : null
}

/**
 * O que a Área do Cliente pode listar de uma locação: confirmado (não `pendente`), fora da lixeira e
 * com a chave ligada. `financeiro` fica de fora MESMO ligado: boleto e comprovante chegam ao cliente
 * pela cobrança, com recorte próprio; a chave não pode virar atalho para vazar documento financeiro.
 * Colunas explícitas, sem `storage_path`: o download é por URL assinada, nunca pelo caminho.
 */
export async function listarVisiveisAoCliente(db: SupabaseClient, tenantId: string, locacaoId: string): Promise<DocumentoGestao[]> {
  const { data, error } = await db
    .from('gestao_documentos')
    .select(COLUNAS_DOCUMENTO)
    .eq('tenant_id', tenantId)
    .eq('alvo_tipo', 'locacao')
    .eq('alvo_id', locacaoId)
    .eq('visivel_cliente', true)
    .not('estado', 'eq', 'pendente')
    .not('categoria', 'eq', 'financeiro')
    .is('apagado_em', null)
    .order('updated_at', { ascending: false })
    .limit(LIMITE_LISTA)
  if (error) throw error
  return ((data ?? []) as unknown as GestaoDocumentoRow[]).map(toDocumentoGestao)
}

/** Ids por `in(...)`: o filtro vai na URL do PostgREST, e 100 uuids ainda cabem folgados nela. */
const BLOCO_IDS = 100

/**
 * Expurgo do prazo de guarda (cron de retenção): apaga desta locação os documentos `ids` — os que a locação
 * apontava como boleto ou comprovante do cliente (`documentosDoCliente`), dentro ou fora da lixeira — e todo
 * envio que ficou `pendente`, de qualquer categoria: nunca virou documento e não aparece em lista nenhuma,
 * então ninguém o apagaria. A categoria não entra: comprovante de pagamento ou de repasse que o painel subiu
 * também é `financeiro`, e é da imobiliária.
 *
 * Só as linhas: os objetos saem depois, por quem chama, a partir da pasta da locação no bucket. Idempotente:
 * rodar de novo com os mesmos ids não apaga mais nada.
 */
export async function apagarDocumentosDoExpurgo(db: SupabaseClient, tenantId: string, locacaoId: string, ids: string[]): Promise<number> {
  const daLocacao = () => db.from('gestao_documentos').delete().eq('tenant_id', tenantId).eq('alvo_tipo', 'locacao').eq('alvo_id', locacaoId)
  let total = 0
  for (let i = 0; i < ids.length; i += BLOCO_IDS) {
    const { data, error } = await daLocacao().in('id', ids.slice(i, i + BLOCO_IDS)).select('id')
    if (error) throw error
    total += (data ?? []).length
  }
  const { data, error } = await daLocacao().eq('estado', 'pendente').select('id')
  if (error) throw error
  return total + (data ?? []).length
}

/**
 * Ids de TODOS os documentos desta locação que ainda têm linha (qualquer estado, lixeira inclusive). O
 * expurgo só apaga do bucket a pasta de documento que não está aqui: por isso a lista não pode ser cortada
 * em 1000 pelo PostgREST — uma pasta viva fora da lista seria apagada.
 */
export async function idsDosDocumentosDaLocacao(db: SupabaseClient, tenantId: string, locacaoId: string): Promise<string[]> {
  const ids: string[] = []
  for (let de = 0; ; de += BLOCO_DOCS) {
    const { data, error } = await db
      .from('gestao_documentos')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('alvo_tipo', 'locacao')
      .eq('alvo_id', locacaoId)
      .order('id', { ascending: true })
      .range(de, de + BLOCO_DOCS - 1)
    if (error) throw error
    const bloco = (data ?? []) as { id: string }[]
    ids.push(...bloco.map((r) => r.id))
    if (bloco.length < BLOCO_DOCS) return ids
  }
}
