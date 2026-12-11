import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/shared/types/database.types'
import type { Tenant } from '~~/shared/models/tenant'
import type { DocumentoPortal, ImovelPortal, LocacaoPortal, PapelPortal, ResumoLocacaoPortal } from '~~/shared/models/portal-gestao'
import { encargosDaConfig } from '~~/layers/gestao/domain/configuracoes'
import { documentoServeAoPapel } from '~~/layers/gestao/domain/documentos'
import { hojeISO } from '~~/layers/gestao/domain/avisos-locacao'
import type { Locacao } from '~~/layers/gestao/domain/types'
import { acessoPortalEncerrado } from '~~/layers/gestao/domain/retencao-portal'
import { ehIdDeLocacao, ehUuid, type LocacaoVersionada } from '~~/server/mappers/gestao-locacao'
import type { VinculoPortal } from '~~/server/mappers/gestao-portal-vinculo'
import { paraPapel, resumoParaPortal } from '~~/server/mappers/portal-locacao.mapper'
import { listarVisiveisAoCliente } from '~~/server/repositories/gestao-documento.repository'
import { buscarLocacao, buscarLocacoesPorIds } from '~~/server/repositories/gestao-locacao.repository'
import { buscarVinculoDoCliente, listarVinculosDoCliente } from '~~/server/repositories/gestao-portal-vinculo.repository'
import { lerSettings } from '~~/server/repositories/gestao-settings.repository'
import { imovelParaPortal } from '~~/server/repositories/property.repository'
import { listarVistorias } from '~~/server/repositories/gestao-vistoria.repository'
import { estadoEfetivo } from '~~/layers/gestao/domain/vistoria-estados'
import { gestaoAtiva, vistoriasAtiva } from '~~/server/utils/entitlement'
import { errMessage, logError } from '~~/server/utils/log'
import { agoraBrasil } from '~~/server/utils/gestao-tempo'

/**
 * Locações do /gestao na Área do Cliente: lista e detalhe, só a partir do vínculo.
 *
 * O portal está exposto ao público e o client aqui é a service_role (as tabelas do gestão não têm policy de
 * portal), então a autorização inteira é o código desta função: `tenant_id` sai de `requirePortalUser`, o
 * cliente sai do token, e a locação só chega até o mapper depois de achar um vínculo que case os quatro:
 * tenant, cliente, locação e papel. Nada disso vem da URL além do id e do papel pedidos, e os dois são
 * apenas o que o cliente QUER ver, conferido contra o banco.
 */

type Client = SupabaseClient<Database>

export interface CtxPortal {
  db: Client
  tenant: Tenant
  portalUserId: string
  nome: string
  /** O tenant tem o /gestao contratado? Sem isto não há locação para mostrar: a lista vem vazia e o resto é 404. */
  temGestao: boolean
}

/**
 * Uma frase para tudo o que o cliente não pode ver: locação inexistente, de outro cliente, em outro papel,
 * de outro tenant, id malformado, papel inválido e tenant sem `gestao`. Mensagens diferentes dariam a quem
 * sonda o id uma forma de descobrir quais locações existem.
 */
export const MSG_LOCACAO_NAO_ENCONTRADA = 'Locação não encontrada.'
const naoEncontrada = () => createError({ statusCode: 404, statusMessage: MSG_LOCACAO_NAO_ENCONTRADA })

const PAPEIS: readonly PapelPortal[] = ['inquilino', 'proprietario', 'fiador']
const ehPapel = (v: unknown): v is PapelPortal => typeof v === 'string' && (PAPEIS as readonly string[]).includes(v)

/**
 * `requirePortalUser` (token, tenant do host, entitlement `portal`, cliente ativo) mais o entitlement
 * `gestao`. A ausência de `gestao` NÃO é 403: a lista vem vazia e a tela mostra «nenhum contrato
 * disponível», porque a imobiliária pode usar a Área do Cliente sem nunca ter ligado o gestão.
 */
export async function contextoPortal(event: H3Event): Promise<CtxPortal> {
  const { tenant, portalUserId, portalUserName } = await requirePortalUser(event)
  return { db: serviceSupabase(), tenant, portalUserId, nome: portalUserName, temGestao: await gestaoAtiva(tenant.id) }
}

/**
 * O vínculo do cliente da sessão com esta locação, neste papel, e a locação. 404 igual para qualquer falha.
 * A ordem importa: forma do id e do papel antes de qualquer ida ao banco, vínculo antes de ler a locação
 * (quem não tem vínculo nem causa a leitura de `gestao_locacoes`).
 */
export async function exigirVinculo(
  ctx: CtxPortal,
  locacaoId: string,
  papel: unknown,
): Promise<{ vinculo: VinculoPortal; item: LocacaoVersionada }> {
  if (!ctx.temGestao || !ehIdDeLocacao(locacaoId) || !ehPapel(papel)) throw naoEncontrada()
  const vinculo = await buscarVinculoDoCliente(ctx.db, ctx.tenant.id, ctx.portalUserId, locacaoId, papel)
  if (!vinculo) throw naoEncontrada()
  // Sem `escopo.corretorId`: o corretor é um filtro do painel, o cliente não tem corretor.
  const item = await buscarLocacao(ctx.db, ctx.tenant.id, vinculo.locacaoId)
  // O corte de 90 dias vale já na leitura, e não só quando o cron apaga o vínculo: com o cron parado (falha,
  // deploy, primeiro dia) o cliente continuaria entrando além do que a política promete. Mesmo 404 de
  // locação inexistente — é para quem perdeu o acesso o que ela passou a ser.
  if (!item || acessoPortalEncerrado(item.locacao.encerradaEm, new Date())) throw naoEncontrada()
  return { vinculo, item }
}

/**
 * Locações (entre as do inquilino) com vistoria publicada ainda por conferir. Só inquilino conta: é o único
 * papel que vê a vistoria (a spec tira o laudo do proprietário e do fiador), e proprietário/fiador nem
 * disparam a consulta nem a checagem da flag.
 *
 * Falha aqui NÃO derruba a lista: sem ela o cliente não chega a nenhum contrato, e isso inclui a troca de
 * contrato, que é por onde ele fugiria de um erro de vistoria. Alternativa descartada: propagar o erro (500
 * na lista inteira por causa de um selo). O custo é a marca sumir em silêncio, por isso o `logError`.
 */
async function locacoesComVistoriaParaConferir(ctx: CtxPortal, idsDeInquilino: string[], agora: Date): Promise<Set<string>> {
  if (!idsDeInquilino.length) return new Set()
  try {
    if (!(await vistoriasAtiva(ctx.tenant.id))) return new Set()
    const vistorias = await listarVistorias(ctx.db, ctx.tenant.id, { estado: 'publicada', locacaoIds: idsDeInquilino })
    return new Set(vistorias.map((x) => x.vistoria).filter((v) => v.publicadaEm && estadoEfetivo(v, agora) === 'publicada').map((v) => v.locacaoId))
  } catch (e) {
    logError('portal.locacoes.vistoria_falhou', { tenantId: ctx.tenant.id, motivo: errMessage(e) })
    return new Set()
  }
}

/** Uma entrada por vínculo: quem é inquilino e fiador da mesma locação a vê duas vezes, cada uma no seu papel. */
export async function minhasLocacoes(ctx: CtxPortal): Promise<ResumoLocacaoPortal[]> {
  if (!ctx.temGestao) return []
  const vinculos = await listarVinculosDoCliente(ctx.db, ctx.tenant.id, ctx.portalUserId)
  if (!vinculos.length) return []
  const ids = [...new Set(vinculos.map((v) => v.locacaoId))]
  const porId = new Map((await buscarLocacoesPorIds(ctx.db, ctx.tenant.id, ids)).map((x) => [x.locacao.id, x.locacao]))
  // Vínculo cuja locação sumiu fica de fora, em vez de virar linha vazia.
  // Dois vínculos do mesmo cliente com a mesma locação e papel (`fiador:0` e `fiador:1`) são uma entrada só.
  // Encerrada há mais de 90 dias some da lista pelo mesmo motivo de `exigirVinculo`: não depende do cron.
  const vistos = new Set<string>()
  const agora = new Date()
  const hoje = hojeISO(agoraBrasil())
  const comVistoria = await locacoesComVistoriaParaConferir(
    ctx,
    [...new Set(vinculos.filter((v) => v.papel === 'inquilino' && porId.has(v.locacaoId)).map((v) => v.locacaoId))],
    agora,
  )
  return vinculos.flatMap((v) => {
    const chave = `${v.locacaoId}|${v.papel}`
    const l = porId.get(v.locacaoId)
    if (!l || vistos.has(chave) || acessoPortalEncerrado(l.encerradaEm, agora)) return []
    vistos.add(chave)
    // A pendência é calculada no papel do vínculo desta linha: quem é inquilino e fiador da mesma locação vê
    // «vistoria» numa e «atraso» na outra. `temVistoriaParaConferir` só é verdadeiro no papel de inquilino (o conjunto vem só dos ids dele).
    return [resumoParaPortal(l, v.papel, { hoje, temVistoriaParaConferir: v.papel === 'inquilino' && comVistoria.has(v.locacaoId) })]
  })
}

const documentoParaPortal = (d: { id: string; nome: string; categoria: string; tamanho: number }): DocumentoPortal => ({
  id: d.id,
  nome: d.nome,
  categoria: d.categoria,
  tamanho: d.tamanho,
})

/**
 * Recorte da locação para um papel, com imóvel, documentos visíveis e encargos. É a montagem do `detalhe`,
 * separada para quem acabou de gravar (comprovante) devolver a locação NOVA já recortada, sem outra leitura
 * da locação e sem reimplementar o recorte: o que o cliente recebe depois de agir é o mesmo objeto que a
 * tela de detalhe mostra.
 */
export async function recortarLocacao(ctx: CtxPortal, l: Locacao, papel: PapelPortal): Promise<LocacaoPortal> {
  const tenantId = ctx.tenant.id

  // Imóvel apagado do catálogo (ou id que não é uuid, de locação antiga): a locação continua legível pelo
  // texto que o painel digitou, e sem foto.
  const doCatalogo = l.imovelId && ehUuid(l.imovelId) ? await imovelParaPortal(ctx.db, tenantId, l.imovelId) : null
  const imovel: ImovelPortal = doCatalogo
    ? { ...doCatalogo, endereco: l.imovel }
    : { titulo: l.imovel, endereco: l.imovel, tipo: null, bairro: null, cidade: null, foto: null }

  const [documentos, settings] = await Promise.all([
    listarVisiveisAoCliente(ctx.db, tenantId, l.id),
    lerSettings(ctx.db, tenantId),
  ])

  return paraPapel(l, papel, {
    hoje: hojeISO(agoraBrasil()),
    encargos: encargosDaConfig(settings.config),
    imovel,
    // A query lista o que a imobiliária liberou para a LOCAÇÃO; o corte por papel (o laudo de vistoria não vai ao
    // fiador) é este filtro, o mesmo do download em `urlDoDocumento`.
    documentos: documentos.filter((d) => documentoServeAoPapel(d.categoria, papel)).map(documentoParaPortal),
  })
}

export async function detalhe(ctx: CtxPortal, locacaoId: string, papel: unknown): Promise<LocacaoPortal> {
  const { vinculo, item } = await exigirVinculo(ctx, locacaoId, papel)
  return recortarLocacao(ctx, item.locacao, vinculo.papel)
}
