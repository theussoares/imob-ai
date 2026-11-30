import type { SupabaseClient } from '@supabase/supabase-js'
import { hojeISO } from '~~/layers/gestao/domain/avisos-locacao'
import { agoraNoFuso, rotuloQuando } from '~~/layers/gestao/domain/fuso'
import { corteAcessoPortal, corteRetencaoPortal, expurgarDadosDoCliente } from '~~/layers/gestao/domain/retencao-portal'
import { ehIdDeLocacao, ehUuid, type LocacaoVersionada } from '~~/server/mappers/gestao-locacao'
import { apagarDocumentosDoExpurgo, idsDosDocumentosDaLocacao } from '~~/server/repositories/gestao-documento.repository'
import { encerradasAntesDe, gravarLocacao, locacoesParaExpurgo } from '~~/server/repositories/gestao-locacao.repository'
import { removerVinculosDasLocacoes, vinculosEmLote } from '~~/server/repositories/gestao-portal-vinculo.repository'
import { BUCKET_GESTAO_DOCS } from '~~/server/utils/gestao-documento-regras'

/**
 * O prazo que a política de privacidade promete, cumprido pelo cron (`server/api/cron/leads-parados.get.ts`):
 *   - 90 dias depois do encerramento, o cliente perde a Área do Cliente (o vínculo é apagado);
 *   - 5 anos depois, a locação perde o que o portal trouxe para ela — boleto, comprovante do cliente, pedido
 *     de segunda via, CPF e contato do fiador — e os arquivos financeiros saem da tabela e do bucket.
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
async function listar(db: Db, pasta: string): Promise<{ name: string; id: string | null }[]> {
  const bucket = db.storage.from(BUCKET_GESTAO_DOCS)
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
 * Uma locação. A ordem segue a regra do gestão — quem aponta sai antes do apontado:
 *   1. lista a pasta da locação no bucket ANTES de ler as linhas: documento criado durante o expurgo não
 *      aparece nesta lista e, portanto, não é apagado;
 *   2. grava a locação sem as referências (concorrência otimista; conflito = pula, nada apagado, a próxima
 *      execução tenta de novo);
 *   3. apaga as linhas dos documentos financeiros e pendentes;
 *   4. apaga do bucket toda pasta de documento que não tem mais linha — as que acabaram de sair e as órfãs
 *      antigas (envio abandonado, compensação que falhou), com todas as versões.
 * Se 3 ou 4 falharem, sobra arquivo sem referência na locação: recuperável à mão. O contrário (locação
 * apontando para documento que já não existe) não seria.
 */
async function expurgarUma(db: Db, tenantId: string, item: LocacaoVersionada, hoje: string, quando: string): Promise<boolean> {
  const l = item.locacao
  const pasta = pastaDaLocacao(tenantId, l.id)
  const pastasDeDocumento = (await listar(db, pasta)).filter((p) => p.id === null && ehUuid(p.name)).map((p) => p.name)

  const r = await gravarLocacao(db, tenantId, expurgarDadosDoCliente(l, hoje, quando), item.versao)
  if (r === 'conflito') {
    logWarn('portal.retencao_conflito', { tenant: tenantId, locacaoId: l.id })
    return false
  }

  await apagarDocumentosDoExpurgo(db, tenantId, l.id)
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
    // A busca já filtra pelo jsonb; esta conferência é a segunda trava contra apagar duas vezes.
    if (item.locacao.expurgadaEm) continue
    try {
      if (await expurgarUma(db, tenantId, item, hoje, quando)) expurgadas++
    } catch (e) {
      logError('portal.retencao_locacao_falhou', { tenant: tenantId, locacaoId: item.locacao.id, reason: errMessage(e) })
    }
  }
  return expurgadas
}

export async function aplicarRetencaoPortal(db: Db, agora: Date): Promise<{ vinculosRevogados: number; locacoesExpurgadas: number }> {
  const vinculosRevogados = await revogarAcessos(db, corteAcessoPortal(agora))
  const locacoesExpurgadas = await expurgarVencidas(db, agora)
  return { vinculosRevogados, locacoesExpurgadas }
}
