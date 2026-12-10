import type { SupabaseClient } from '@supabase/supabase-js'
import { hojeISO } from '~~/layers/gestao/domain/avisos-locacao'
import { agoraNoFuso, rotuloQuando } from '~~/layers/gestao/domain/fuso'
import { concluirExpurgo, corteAcessoPortal, corteRetencaoPortal, presumirEncerramento, tirarDadosDoCliente } from '~~/layers/gestao/domain/retencao-portal'
import type { Locacao } from '~~/layers/gestao/domain/types'
import { ehIdDeLocacao, ehUuid, type LocacaoVersionada } from '~~/server/mappers/gestao-locacao'
import { apagarDocumentosDoExpurgo, idsDosDocumentosDaLocacao } from '~~/server/repositories/gestao-documento.repository'
import { encerradasAntesDe, gravarLocacao, locacoesParaExpurgo, paradasAntesDoContrato } from '~~/server/repositories/gestao-locacao.repository'
import { removerVinculosDasLocacoes, vinculosEmLote } from '~~/server/repositories/gestao-portal-vinculo.repository'
import { apagarVistoriasDaLocacao, idsParaExpurgo } from '~~/server/repositories/gestao-vistoria.repository'
import { BUCKET_GESTAO_DOCS } from '~~/server/utils/gestao-documento-regras'
import { BUCKET_GESTAO_VISTORIAS } from '~~/server/utils/gestao-vistoria-midias'

/**
 * O prazo que a política de privacidade promete, cumprido pelo cron (`server/api/cron/leads-parados.get.ts`):
 *   - 90 dias depois do encerramento, o cliente perde a Área do Cliente (o vínculo é apagado);
 *   - 5 anos depois, a locação perde o que o portal trouxe para ela — boleto, comprovante do cliente, pedido
 *     de segunda via, CPF e contato do fiador — e os arquivos financeiros saem da tabela e do bucket; as
 *     vistorias saem inteiras: laudo, fotos, contestação, histórico e problemas relatados.
 *
 * Não é handler do portal: roda sem cliente e sem tenant, com a service_role. As duas buscas que abrem cada
 * etapa são as únicas sem `tenant_id` (é o que um cron que serve todas as imobiliárias precisa); TODA escrita
 * que vem depois usa o tenant da linha lida, nunca um parâmetro.
 *
 * Lotes de `LOTE_RETENCAO`: uma execução não pode ficar presa no limite de tempo da função da Vercel no dia
 * em que a fila acumular (primeiro dia, cron parado uma semana). O que sobrar vai na execução seguinte.
 */

type Db = SupabaseClient

export const LOTE_RETENCAO = 200
/** O Storage lista 100 por padrão; a pasta de uma locação tem um item por documento. */
const BLOCO_LISTA = 1000

/**
 * Corte do acesso. Parte dos vínculos, e não das locações encerradas: a lista de encerradas só cresce, e
 * relê-la todo dia para achar meia dúzia de vínculos vivos seria custo sem fim. Vínculo apagado some da
 * próxima leitura, então a varredura fica do tamanho do acesso que ainda existe.
 */
async function revogarAcessos(db: Db, corte: string): Promise<number> {
  let revogados = 0
  let depoisDe: string | null = null
  for (;;) {
    const lote = await vinculosEmLote(db, depoisDe, LOTE_RETENCAO)
    if (!lote.length) return revogados
    depoisDe = lote.at(-1)!.id
    const porTenant = new Map<string, Set<string>>()
    for (const v of lote) {
      if (!porTenant.has(v.tenantId)) porTenant.set(v.tenantId, new Set())
      porTenant.get(v.tenantId)!.add(v.locacaoId)
    }
    for (const [tenantId, ids] of porTenant) {
      const vencidas = await encerradasAntesDe(db, tenantId, [...ids], corte)
      revogados += await removerVinculosDasLocacoes(db, tenantId, vencidas)
    }
    if (lote.length < LOTE_RETENCAO) return revogados
  }
}

/** Nomes de um nível da pasta, em blocos (o Storage pagina por `limit`/`offset`). */
async function listar(db: Db, pasta: string, nomeBucket = BUCKET_GESTAO_DOCS): Promise<{ name: string; id: string | null }[]> {
  const bucket = db.storage.from(nomeBucket)
  const itens: { name: string; id: string | null }[] = []
  for (let offset = 0; ; offset += BLOCO_LISTA) {
    const { data, error } = await bucket.list(pasta, { limit: BLOCO_LISTA, offset })
    if (error) throw error
    itens.push(...(data ?? []))
    if ((data ?? []).length < BLOCO_LISTA) return itens
  }
}

/**
 * Pasta da locação no bucket, montada como `caminhoDoDocumento` monta o caminho do arquivo. A forma do tenant e
 * do id é conferida de novo aqui porque o que vem depois é `remove` em massa: um id malformado (`..`, vazio)
 * subiria um nível e apagaria a pasta de outra locação, ou do tenant inteiro.
 */
function pastaDaLocacao(tenantId: string, locacaoId: string): string {
  if (!ehUuid(tenantId) || !ehIdDeLocacao(locacaoId)) throw new Error('pasta da locação: id inválido')
  return `${tenantId}/locacao/${locacaoId}`
}

/**
 * Vistorias da locação: arquivos primeiro, linhas depois. Os ids das linhas são o único caminho até as pastas
 * (`<tenant>/<vistoria>/` e `<tenant>/ocorrencias/<relato>/`, montados como em `gestao-vistoria-midias.ts`); se
 * as linhas saíssem antes e o Storage falhasse, a próxima execução não acharia mais as fotos de dentro da casa.
 * Assim, uma falha do Storage deixa tudo de pé e a locação na fila, e a retomada recomeça daqui.
 *
 * A pasta é listada inteira, não só o que `gestao_vistoria_midias` aponta: o envio abandonado (arquivo subiu,
 * linha nunca confirmada) também é foto de dentro da casa. Só arquivos — nada de subpasta — e os ids conferidos
 * com `ehUuid` antes de montar o prefixo, pelo mesmo motivo de `pastaDaLocacao`: um id vazio apagaria o tenant.
 */
async function expurgarVistorias(db: Db, tenantId: string, locacaoId: string): Promise<void> {
  const { vistorias, ocorrencias } = await idsParaExpurgo(db, tenantId, locacaoId)
  if (!vistorias.length && !ocorrencias.length) return
  if (!ehUuid(tenantId) || ![...vistorias, ...ocorrencias].every(ehUuid)) throw new Error('pasta da vistoria: id inválido')
  const pastas = [...vistorias.map((v) => `${tenantId}/${v}`), ...ocorrencias.map((o) => `${tenantId}/ocorrencias/${o}`)]
  const caminhos: string[] = []
  for (const pasta of pastas) {
    for (const a of await listar(db, pasta, BUCKET_GESTAO_VISTORIAS)) if (a.id !== null) caminhos.push(`${pasta}/${a.name}`)
  }
  for (let i = 0; i < caminhos.length; i += BLOCO_LISTA) {
    const { error } = await db.storage.from(BUCKET_GESTAO_VISTORIAS).remove(caminhos.slice(i, i + BLOCO_LISTA))
    if (error) throw error
  }
  await apagarVistoriasDaLocacao(db, tenantId, locacaoId)
}

/** Precisa da primeira gravação? Primeira vez, ou algo do cliente reapareceu entre uma tentativa e outra. */
const temDadosParaTirar = (l: Locacao, quando: string): boolean =>
  l.expurgoDocumentos === undefined || JSON.stringify(tirarDadosDoCliente(l, quando)) !== JSON.stringify(l)

/**
 * Uma locação, em duas gravações para a limpeza ser retomável. A ordem segue a regra do gestão — quem aponta
 * sai antes do apontado:
 *   1. lista a pasta da locação no bucket ANTES de mexer nas linhas: documento criado durante o expurgo não
 *      aparece nesta lista e, portanto, não é apagado;
 *   2. grava a locação sem os dados do cliente e com os documentos a apagar em `expurgoDocumentos`, ainda SEM
 *      `expurgadaEm` (concorrência otimista; conflito = pula, nada apagado). Numa retomada já foi feita e não
 *      se repete;
 *   3. apaga as linhas desses documentos e dos envios pendentes;
 *   4. apaga do bucket toda pasta de documento que não tem mais linha — as que acabaram de sair e as órfãs
 *      antigas (envio abandonado, compensação que falhou), com todas as versões;
 *   5. apaga as vistorias da locação, arquivos antes de linhas (`expurgarVistorias`);
 *   6. só então grava `expurgadaEm`, que tira a locação da fila.
 * Se 3 a 6 falharem — Storage fora do ar, tempo da função esgotado no meio do lote —, a locação continua
 * na fila e a próxima execução retoma de 3, pelos ids anotados (a locação já não aponta para eles). Marcar
 * `expurgadaEm` junto com 2 deixaria os PDFs para sempre, sem nada que fizesse alguém voltar a eles.
 */
async function expurgarUma(db: Db, tenantId: string, item: LocacaoVersionada, hoje: string, quando: string): Promise<boolean> {
  let l = item.locacao
  let versao = item.versao
  const pasta = pastaDaLocacao(tenantId, l.id)
  const pastasDeDocumento = (await listar(db, pasta)).filter((p) => p.id === null && ehUuid(p.name)).map((p) => p.name)

  if (temDadosParaTirar(l, quando)) {
    const semDados = tirarDadosDoCliente(l, quando)
    if ((await gravarLocacao(db, tenantId, semDados, versao)) === 'conflito') {
      logWarn('portal.retencao_conflito', { tenant: tenantId, locacaoId: l.id })
      return false
    }
    l = semDados
    versao++
  }

  await apagarDocumentosDoExpurgo(db, tenantId, l.id, l.expurgoDocumentos ?? [])
  const vivos = new Set(await idsDosDocumentosDaLocacao(db, tenantId, l.id))
  const caminhos: string[] = []
  for (const doc of pastasDeDocumento) {
    if (vivos.has(doc)) continue
    // Só arquivos de versão (`1`, `2`…), como `caminhoDoDocumento` grava: nada de subpasta nem nome estranho.
    for (const v of await listar(db, `${pasta}/${doc}`)) if (v.id !== null && /^\d+$/.test(v.name)) caminhos.push(`${pasta}/${doc}/${v.name}`)
  }
  for (let i = 0; i < caminhos.length; i += BLOCO_LISTA) {
    const { error } = await db.storage.from(BUCKET_GESTAO_DOCS).remove(caminhos.slice(i, i + BLOCO_LISTA))
    if (error) throw error
  }
  await expurgarVistorias(db, tenantId, l.id)

  if ((await gravarLocacao(db, tenantId, concluirExpurgo(l, hoje), versao)) === 'conflito') {
    // Linhas e arquivos já saíram; falta só a marca. Fica na fila e a próxima execução conclui.
    logWarn('portal.retencao_conflito', { tenant: tenantId, locacaoId: l.id })
    return false
  }
  return true
}

/**
 * Locação a locação, cada uma no seu `try`: uma linha que não grava (schema, conflito, Storage fora do ar)
 * não pode impedir as outras de cumprirem o prazo. O erro fica no log com tenant e id, sem dado pessoal.
 */
async function expurgarVencidas(db: Db, agora: Date): Promise<number> {
  const hoje = hojeISO(agoraNoFuso(agora))
  const quando = rotuloQuando(agora.toISOString())
  let expurgadas = 0
  for (const { tenantId, item } of await locacoesParaExpurgo(db, corteRetencaoPortal(agora), LOTE_RETENCAO)) {
    // A busca já filtra pelo jsonb e pela coluna; esta conferência é a segunda trava contra mexer numa já
    // concluída, ou numa em disputa cuja coluna-espelho tenha divergido do jsonb.
    if (item.locacao.expurgadaEm || item.locacao.guardaSuspensa) continue
    try {
      if (await expurgarUma(db, tenantId, item, hoje, quando)) expurgadas++
    } catch (e) {
      logError('portal.retencao_locacao_falhou', { tenant: tenantId, locacaoId: item.locacao.id, reason: errMessage(e) })
    }
  }
  return expurgadas
}

/**
 * Dá data de encerramento à locação que parou antes do contrato há mais de 5 anos (`presumirEncerramento`). Roda
 * antes do expurgo, que a pega na mesma execução: a data presumida já é anterior ao corte. Conflito de versão =
 * alguém mexeu agora, e a locação deixou de estar parada; pula.
 */
async function presumirEncerramentos(db: Db, agora: Date): Promise<number> {
  const quando = rotuloQuando(agora.toISOString())
  let presumidas = 0
  for (const { tenantId, item, ultimaGravacao } of await paradasAntesDoContrato(db, corteRetencaoPortal(agora), LOTE_RETENCAO)) {
    if (item.locacao.encerradaEm || item.locacao.guardaSuspensa) continue
    try {
      if ((await gravarLocacao(db, tenantId, presumirEncerramento(item.locacao, ultimaGravacao, quando), item.versao)) === 'ok') presumidas++
    } catch (e) {
      logError('portal.retencao_presuncao_falhou', { tenant: tenantId, locacaoId: item.locacao.id, reason: errMessage(e) })
    }
  }
  return presumidas
}

export async function aplicarRetencaoPortal(
  db: Db,
  agora: Date,
): Promise<{ encerramentosPresumidos: number; vinculosRevogados: number; locacoesExpurgadas: number }> {
  const encerramentosPresumidos = await presumirEncerramentos(db, agora)
  const vinculosRevogados = await revogarAcessos(db, corteAcessoPortal(agora))
  const locacoesExpurgadas = await expurgarVencidas(db, agora)
  return { encerramentosPresumidos, vinculosRevogados, locacoesExpurgadas }
}
