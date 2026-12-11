import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  AtorEvento,
  EstadoVistoria,
  EventoVistoria,
  LaudoVistoria,
  MidiaVistoria,
  OcorrenciaVistoria,
  RemetenteMidia,
  VistoriaModulo,
} from '~~/layers/gestao/domain/types'
import {
  adendosSchema,
  estadoVistoria,
  laudoSchema,
  toCicloComPrazo,
  toEvento,
  toMidia,
  toOcorrencia,
  toVistoria,
  toVistoriaRow,
  type CicloComPrazoVencido,
  type GestaoVistoriaCicloRow,
  type GestaoVistoriaEventoRow,
  type GestaoVistoriaMidiaRow,
  type GestaoVistoriaOcorrenciaRow,
  type GestaoVistoriaRow,
  type VistoriaVersionada,
} from '~~/server/mappers/gestao-vistoria'

/**
 * `gestao_vistorias`, `gestao_vistoria_midias`, `gestao_vistoria_eventos` e `gestao_vistoria_ocorrencias` (0067).
 *
 * Client sem o tipo `Database`: `shared/types/database.types.ts` é gerado do banco e estas tabelas só passam a
 * existir nele depois que a migration for aplicada. O Zod do mapper faz o papel do tipo.
 *
 * Toda query leva `tenant_id` no where (ou na linha, no insert): o client é a service role, que ignora RLS, e
 * estas tabelas guardam fotos de dentro de casa habitada (CLAUDE.md, invariante 2). Colunas sempre listadas.
 *
 * O repository não decide quem pode o quê: o recorte do vistoriador, do inquilino e do proprietário mora no
 * serviço. Aqui só não existe caminho que leia sem o tenant.
 */

const COLUNAS_VISTORIA =
  'tenant_id, id, locacao_id, tipo, estado, vistoriador_member_id, origem_id, entrada_id, publicada_em, email_enviado_em, prazo_ate, laudo, adendos, versao, created_at'
const COLUNAS_MIDIA =
  'tenant_id, id, vistoria_id, locacao_id, alvo_tipo, alvo_id, tipo, storage_path, mime, tamanho, sha256, capturada_em, recebida_em, enviado_por_member, enviado_por_portal_user, confirmada, created_at'
const COLUNAS_EVENTO = 'tenant_id, id, vistoria_id, locacao_id, tipo, ator_member_id, ator_portal_user_id, ator_nome, dados, criado_em'
const COLUNAS_OCORRENCIA = 'tenant_id, id, locacao_id, texto, portal_user_id, criado_em, visto_por_member, visto_em'

/** Teto por lista: protege a resposta. Uma locação tem poucas vistorias; mídias por vistoria, centenas no máximo. */
export const LIMITE_LISTA_VISTORIAS = 200
export const LIMITE_LISTA_MIDIAS = 2000

function falha(error: { message?: string } | null, o: string): never {
  throw createError({ statusCode: 500, statusMessage: `Falha ao ${o}.`, message: error?.message })
}

// ---- Vistorias ---------------------------------------------------------------

export async function inserirVistoria(db: SupabaseClient, tenantId: string, v: VistoriaModulo, createdBy: string): Promise<VistoriaVersionada> {
  const { data, error } = await db
    .from('gestao_vistorias')
    .insert({ ...toVistoriaRow(v, tenantId), versao: 1, created_by: createdBy })
    .select(COLUNAS_VISTORIA)
    .single()
  if (error || !data) falha(error, 'criar a vistoria')
  return toVistoria(data as GestaoVistoriaRow)
}

export async function buscarVistoria(db: SupabaseClient, tenantId: string, id: string): Promise<VistoriaVersionada | null> {
  const { data, error } = await db.from('gestao_vistorias').select(COLUNAS_VISTORIA).eq('tenant_id', tenantId).eq('id', id).maybeSingle()
  if (error) falha(error, 'ler a vistoria')
  return data ? toVistoria(data as GestaoVistoriaRow) : null
}

export interface FiltroVistorias {
  estado?: EstadoVistoria
  locacaoId?: string
  /**
   * Ausente = qualquer vistoriador (visão da gestão). `null` explícito = membro sem vínculo de vistoriador:
   * lista vazia, nunca «todas» por esquecimento do filtro (mesma regra de `listarLocacoes`).
   */
  vistoriadorId?: string | null
  /**
   * Várias locações de uma vez (a lista da Área do Cliente marca as suas num só round-trip, em vez de uma
   * consulta por contrato). Lista vazia = nenhuma vistoria, nunca «todas».
   */
  locacaoIds?: string[]
}

export async function listarVistorias(db: SupabaseClient, tenantId: string, filtro: FiltroVistorias): Promise<VistoriaVersionada[]> {
  // '' também: um vínculo vazio não pode virar «sem filtro» no `if` abaixo.
  if (filtro.vistoriadorId === null || filtro.vistoriadorId === '') return []
  // Mesmo raciocínio do vistoriador: `.in('locacao_id', [])` não é «sem filtro» para quem lê o código, e uma
  // lista vazia por esquecimento não pode devolver as vistorias do tenant inteiro.
  if (filtro.locacaoIds && !filtro.locacaoIds.length) return []
  let q = db.from('gestao_vistorias').select(COLUNAS_VISTORIA).eq('tenant_id', tenantId)
  if (filtro.locacaoIds) q = q.in('locacao_id', filtro.locacaoIds)
  if (filtro.estado) q = q.eq('estado', filtro.estado)
  if (filtro.locacaoId) q = q.eq('locacao_id', filtro.locacaoId)
  if (filtro.vistoriadorId !== undefined) q = q.eq('vistoriador_member_id', filtro.vistoriadorId)
  const { data, error } = await q.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(LIMITE_LISTA_VISTORIAS)
  if (error) falha(error, 'listar as vistorias')
  return ((data ?? []) as GestaoVistoriaRow[]).map(toVistoria)
}

/**
 * Grava o LAUDO (só ele) se a versão no banco ainda for `versaoEsperada` e a vistoria ainda estiver no campo.
 * Zero linhas = alguém gravou antes (o aparelho do vistoriador e o revisor no escritório) ou a vistoria saiu do
 * campo no meio: `'conflito'`, e o serviço devolve 409. Erro do banco não vira conflito: um 409 faria o app
 * recarregar e tentar de novo uma escrita que nunca vai passar.
 *
 * Só o laudo, e não a linha inteira como antes: o resto da linha muda por `transicionarComEvento`, que grava o
 * evento junto. O `estado` no where repete o trigger `gestao_vistorias_trava_laudo` (0069), que recusa o laudo
 * fora do campo; aqui a recusa vira 409 em vez de 500.
 */
export async function gravarLaudoDaVistoria(
  db: SupabaseClient,
  tenantId: string,
  id: string,
  laudo: LaudoVistoria,
  versaoEsperada: number,
): Promise<'ok' | 'conflito'> {
  const { data, error } = await db
    .from('gestao_vistorias')
    .update({ laudo: laudoSchema.parse(laudo), versao: versaoEsperada + 1 })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .eq('versao', versaoEsperada)
    .in('estado', ['rascunho', 'devolvida'])
    .select('id')
  if (error) falha(error, 'gravar o laudo')
  return (data ?? []).length ? 'ok' : 'conflito'
}

export interface Transicao {
  id: string
  versaoEsperada: number
  /** Grava só se o estado no banco ainda for este (o decurso exige `publicada`). */
  estadoExigido?: EstadoVistoria
  /** Colunas do ciclo a gravar; chave ausente fica como está. */
  ciclo: Partial<Pick<VistoriaModulo, 'estado' | 'vistoriadorId' | 'publicadaEm' | 'emailEnviadoEm' | 'prazoAte'>>
  /** Só no adendo: a lista inteira, que o trigger da 0069 confere que só cresceu. */
  adendos?: VistoriaModulo['adendos']
  evento: { tipo: string; ator: AtorEvento; dados: Record<string, unknown> }
}

const COLUNA_DO_CICLO = {
  estado: 'estado',
  vistoriadorId: 'vistoriador_member_id',
  publicadaEm: 'publicada_em',
  emailEnviadoEm: 'email_enviado_em',
  prazoAte: 'prazo_ate',
} as const

/**
 * Muda o ciclo da vistoria E grava o evento, numa transação (`gestao_vistoria_transicao`, 0069). Antes eram duas
 * chamadas ao PostgREST, e o evento que falhava depois do estado ia só ao log: um aceite sem o evento `aceita`
 * saía no laudo impresso sem a data. O evento é a prova do ciclo; estado sem ele não pode existir.
 *
 * O banco acrescenta aos `dados` o SHA-256 do laudo e dos adendos como estão na linha gravada. `'conflito'` =
 * versão (ou estado exigido) mudou no meio, e nada foi gravado.
 */
export async function transicionarComEvento(db: SupabaseClient, tenantId: string, t: Transicao): Promise<'ok' | 'conflito'> {
  const campos: Record<string, unknown> = {}
  for (const [chave, coluna] of Object.entries(COLUNA_DO_CICLO)) {
    if (chave in t.ciclo) campos[coluna] = t.ciclo[chave as keyof typeof COLUNA_DO_CICLO] ?? null
  }
  if (campos.estado !== undefined) campos.estado = estadoVistoria.parse(campos.estado)
  if (t.adendos) campos.adendos = adendosSchema.parse(t.adendos)
  const { data, error } = await db.rpc('gestao_vistoria_transicao', {
    p_tenant_id: tenantId,
    p_id: t.id,
    p_versao: t.versaoEsperada,
    p_estado_exigido: t.estadoExigido ?? null,
    p_campos: campos,
    p_evento: linhaDoEvento(t.evento),
  })
  if (error) falha(error, 'gravar a vistoria')
  return data === true ? 'ok' : 'conflito'
}

const linhaDoEvento = (e: { tipo: string; ator: AtorEvento; dados: Record<string, unknown> }) => ({
  tipo: e.tipo,
  ator_member_id: e.ator.tipo === 'membro' ? e.ator.id : null,
  ator_portal_user_id: e.ator.tipo === 'portal_user' ? e.ator.id : null,
  ator_nome: e.ator.nome,
  dados: e.dados,
})

// ---- Decurso (cron) ----------------------------------------------------------

const COLUNAS_CICLO = 'tenant_id, id, locacao_id, estado, vistoriador_member_id, publicada_em, email_enviado_em, prazo_ate, versao'

/**
 * Publicadas de prazo vencido, de TODOS os tenants: a única leitura deste arquivo sem `tenant_id`, e só o cron
 * do decurso a chama (o cron não tem tenant, como em `locacoesParaExpurgo`). Toda escrita que vem depois usa o
 * `tenantId` devolvido aqui, que é o da linha.
 *
 * Cursor por id, e não «as N mais antigas»: a linha que o cron pula (tenant com a flag desligada, falha)
 * continuaria voltando no topo, e com N delas a vistoria N + 1 nunca decorreria. Sem o laudo: o decurso não o
 * lê, e um laudo malformado numa linha não pode impedir o prazo de valer.
 */
export async function ciclosComPrazoVencido(
  db: SupabaseClient,
  agora: string,
  depoisDe: string | null,
  limite: number,
): Promise<CicloComPrazoVencido[]> {
  let q = db.from('gestao_vistorias').select(COLUNAS_CICLO).eq('estado', 'publicada').lt('prazo_ate', agora)
  if (depoisDe) q = q.gt('id', depoisDe)
  const { data, error } = await q.order('id', { ascending: true }).limit(limite)
  if (error) falha(error, 'listar as vistorias de prazo vencido')
  return ((data ?? []) as GestaoVistoriaCicloRow[]).map(toCicloComPrazo)
}

// ---- Eventos -----------------------------------------------------------------

export interface NovoEvento {
  vistoriaId: string | null
  locacaoId: string
  tipo: string
  /** Sai da sessão no serviço, nunca do corpo da requisição. */
  ator: AtorEvento
  dados: Record<string, unknown>
}

/** Evento sem mudança de estado (abertura, criação, falha de e-mail, entrega). Com mudança, `transicionarComEvento`. */
export async function registrarEvento(db: SupabaseClient, tenantId: string, e: NovoEvento): Promise<void> {
  const { error } = await db.from('gestao_vistoria_eventos').insert({
    tenant_id: tenantId,
    vistoria_id: e.vistoriaId,
    locacao_id: e.locacaoId,
    ...linhaDoEvento(e),
  })
  if (error) falha(error, 'registrar o evento da vistoria')
}

/**
 * Como `registrarEvento`, para o evento que um índice único da 0069 limita a um por mensagem do provedor.
 * `false` = já existia (violação 23505, a corrida entre dois reenvios do mesmo aviso); outro erro propaga.
 */
export async function registrarEventoSeNovo(db: SupabaseClient, tenantId: string, e: NovoEvento): Promise<boolean> {
  const { error } = await db.from('gestao_vistoria_eventos').insert({
    tenant_id: tenantId,
    vistoria_id: e.vistoriaId,
    locacao_id: e.locacaoId,
    ...linhaDoEvento(e),
  })
  if (error && (error as { code?: string }).code === '23505') return false
  if (error) falha(error, 'registrar o evento da vistoria')
  return true
}

export async function listarEventos(db: SupabaseClient, tenantId: string, vistoriaId: string): Promise<EventoVistoria[]> {
  const { data, error } = await db
    .from('gestao_vistoria_eventos')
    .select(COLUNAS_EVENTO)
    .eq('tenant_id', tenantId)
    .eq('vistoria_id', vistoriaId)
    .order('criado_em', { ascending: true })
    .limit(LIMITE_LISTA_MIDIAS)
  if (error) falha(error, 'listar os eventos da vistoria')
  return ((data ?? []) as GestaoVistoriaEventoRow[]).map(toEvento)
}

// ---- Mídias ------------------------------------------------------------------

export interface MidiaPendente {
  id: string
  vistoriaId: string | null
  locacaoId: string
  alvoTipo: MidiaVistoria['alvoTipo']
  alvoId: string
  tipo: MidiaVistoria['tipo']
  storagePath: string
  mime: string
  tamanho: number
  capturadaEm: string | null
  enviadoPor: RemetenteMidia
}

/**
 * Reserva a linha da mídia antes do upload. `ignoreDuplicates`: o reenvio da fila offline (mesmo id do
 * aparelho) não pode sobrescrever a linha que já existe, nem desconfirmar uma mídia confirmada. Devolve
 * `'existente'` para o serviço reler a linha e decidir (mesmo dono? já confirmada?).
 */
export async function upsertMidiaPendente(db: SupabaseClient, tenantId: string, m: MidiaPendente): Promise<'criada' | 'existente'> {
  const { data, error } = await db
    .from('gestao_vistoria_midias')
    .upsert(
      {
        tenant_id: tenantId,
        id: m.id,
        vistoria_id: m.vistoriaId,
        locacao_id: m.locacaoId,
        alvo_tipo: m.alvoTipo,
        alvo_id: m.alvoId,
        tipo: m.tipo,
        storage_path: m.storagePath,
        mime: m.mime,
        tamanho: m.tamanho,
        capturada_em: m.capturadaEm,
        enviado_por_member: m.enviadoPor.tipo === 'membro' ? m.enviadoPor.id : null,
        enviado_por_portal_user: m.enviadoPor.tipo === 'portal_user' ? m.enviadoPor.id : null,
        confirmada: false,
      },
      { onConflict: 'tenant_id,id', ignoreDuplicates: true },
    )
    .select('id')
  if (error) falha(error, 'reservar a mídia')
  return (data ?? []).length ? 'criada' : 'existente'
}

export async function buscarMidia(db: SupabaseClient, tenantId: string, id: string): Promise<MidiaVistoria | null> {
  const { data, error } = await db.from('gestao_vistoria_midias').select(COLUNAS_MIDIA).eq('tenant_id', tenantId).eq('id', id).maybeSingle()
  if (error) falha(error, 'ler a mídia')
  return data ? toMidia(data as GestaoVistoriaMidiaRow) : null
}

/**
 * Confirma a mídia depois que o servidor abriu o objeto e calculou o hash. Só pega a pendente: confirmar de
 * novo não troca o `sha256` nem a `recebida_em` da primeira vez, que são a prova. `null` = não havia pendente
 * (já confirmada ou não existe); o serviço relê para saber qual.
 */
export async function confirmarMidia(db: SupabaseClient, tenantId: string, id: string, sha256: string, tamanho: number): Promise<MidiaVistoria | null> {
  const { data, error } = await db
    .from('gestao_vistoria_midias')
    .update({ confirmada: true, sha256, tamanho, recebida_em: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .eq('confirmada', false)
    .select(COLUNAS_MIDIA)
    .maybeSingle()
  if (error) falha(error, 'confirmar a mídia')
  return data ? toMidia(data as GestaoVistoriaMidiaRow) : null
}

/** Mídias confirmadas e pendentes da vistoria; o serviço escolhe o que mostrar. */
export async function listarMidias(db: SupabaseClient, tenantId: string, vistoriaId: string): Promise<MidiaVistoria[]> {
  const { data, error } = await db
    .from('gestao_vistoria_midias')
    .select(COLUNAS_MIDIA)
    .eq('tenant_id', tenantId)
    .eq('vistoria_id', vistoriaId)
    .order('created_at', { ascending: true })
    .limit(LIMITE_LISTA_MIDIAS)
  if (error) falha(error, 'listar as mídias')
  return ((data ?? []) as GestaoVistoriaMidiaRow[]).map(toMidia)
}

/**
 * Mídias dos problemas relatados: não têm vistoria (`vistoria_id` nulo), então `listarMidias` não as acha. O
 * filtro por `alvo_tipo` é o que impede um `alvo_id` de item de laudo com o mesmo texto de entrar aqui.
 */
export async function listarMidiasDasOcorrencias(db: SupabaseClient, tenantId: string, ocorrenciaIds: string[]): Promise<MidiaVistoria[]> {
  if (!ocorrenciaIds.length) return []
  const { data, error } = await db
    .from('gestao_vistoria_midias')
    .select(COLUNAS_MIDIA)
    .eq('tenant_id', tenantId)
    .eq('alvo_tipo', 'ocorrencia')
    .in('alvo_id', ocorrenciaIds)
    .order('created_at', { ascending: true })
    .limit(LIMITE_LISTA_MIDIAS)
  if (error) falha(error, 'listar as fotos dos problemas relatados')
  return ((data ?? []) as GestaoVistoriaMidiaRow[]).map(toMidia)
}

// ---- Ocorrências -------------------------------------------------------------

export interface NovaOcorrencia {
  locacaoId: string
  texto: string
  /** Sai da sessão da Área do Cliente, nunca do corpo. */
  portalUserId: string
}

export async function inserirOcorrencia(db: SupabaseClient, tenantId: string, o: NovaOcorrencia): Promise<OcorrenciaVistoria> {
  const { data, error } = await db
    .from('gestao_vistoria_ocorrencias')
    .insert({ tenant_id: tenantId, locacao_id: o.locacaoId, texto: o.texto, portal_user_id: o.portalUserId })
    .select(COLUNAS_OCORRENCIA)
    .single()
  if (error || !data) falha(error, 'registrar o problema')
  return toOcorrencia(data as GestaoVistoriaOcorrenciaRow)
}

export async function buscarOcorrencia(db: SupabaseClient, tenantId: string, id: string): Promise<OcorrenciaVistoria | null> {
  const { data, error } = await db.from('gestao_vistoria_ocorrencias').select(COLUNAS_OCORRENCIA).eq('tenant_id', tenantId).eq('id', id).maybeSingle()
  if (error) falha(error, 'ler o problema relatado')
  return data ? toOcorrencia(data as GestaoVistoriaOcorrenciaRow) : null
}

export async function listarOcorrencias(db: SupabaseClient, tenantId: string, filtro: { locacaoId?: string; naoVistas?: boolean }): Promise<OcorrenciaVistoria[]> {
  let q = db.from('gestao_vistoria_ocorrencias').select(COLUNAS_OCORRENCIA).eq('tenant_id', tenantId)
  if (filtro.locacaoId) q = q.eq('locacao_id', filtro.locacaoId)
  if (filtro.naoVistas) q = q.is('visto_em', null)
  const { data, error } = await q.order('criado_em', { ascending: false }).limit(LIMITE_LISTA_VISTORIAS)
  if (error) falha(error, 'listar os problemas relatados')
  return ((data ?? []) as GestaoVistoriaOcorrenciaRow[]).map(toOcorrencia)
}

/**
 * Marca visto só se ainda não foi: quem viu primeiro e quando é o que a vistoria de saída mostra, e um
 * segundo clique não pode trocar isso. `'nao_encontrada'` cobre também «já vista»; o serviço não distingue.
 */
export async function marcarOcorrenciaVista(db: SupabaseClient, tenantId: string, id: string, memberId: string): Promise<'ok' | 'nao_encontrada'> {
  const { data, error } = await db
    .from('gestao_vistoria_ocorrencias')
    .update({ visto_por_member: memberId, visto_em: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .is('visto_em', null)
    .select('id')
  if (error) falha(error, 'marcar o problema como visto')
  return (data ?? []).length ? 'ok' : 'nao_encontrada'
}

/**
 * Pastas do bucket que o expurgo da Área do Cliente precisa varrer: uma por vistoria e uma por problema relatado
 * da locação. Só os ids, e os dois antes de qualquer delete: são eles que levam aos arquivos, e se as linhas
 * saíssem primeiro uma falha do Storage deixaria a foto sem ninguém que soubesse onde ela está.
 */
export async function idsParaExpurgo(db: SupabaseClient, tenantId: string, locacaoId: string): Promise<{ vistorias: string[]; ocorrencias: string[] }> {
  const ids = async (tabela: string) => {
    const { data, error } = await db.from(tabela).select('id').eq('tenant_id', tenantId).eq('locacao_id', locacaoId)
    if (error) falha(error, 'consultar')
    return ((data ?? []) as { id: string }[]).map((r) => r.id)
  }
  return { vistorias: await ids('gestao_vistorias'), ocorrencias: await ids('gestao_vistoria_ocorrencias') }
}

/**
 * As quatro tabelas da locação, quem aponta antes do apontado: eventos e mídias apontam para a vistoria, e a
 * vistoria aponta para outra da mesma locação (`origem_id`, `entrada_id`) — por isso as vistorias saem num delete
 * só, onde a FK é conferida no fim do comando. O DELETE de eventos só passa pelo trigger append-only por causa da
 * exceção da 0068, que confere no banco que a locação venceu o prazo.
 */
export async function apagarVistoriasDaLocacao(db: SupabaseClient, tenantId: string, locacaoId: string): Promise<void> {
  for (const tabela of ['gestao_vistoria_eventos', 'gestao_vistoria_midias', 'gestao_vistorias', 'gestao_vistoria_ocorrencias']) {
    const { error } = await db.from(tabela).delete().eq('tenant_id', tenantId).eq('locacao_id', locacaoId)
    if (error) falha(error, 'apagar')
  }
}
