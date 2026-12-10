import { createHmac } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { EventoVistoria } from '~~/layers/gestao/domain/types'
import { ehUuid } from '~~/shared/utils/uuid'
import { buscarVistoria, listarEventos, registrarEventoSeNovo, transicionarComEvento } from '~~/server/repositories/gestao-vistoria.repository'
import { mesmoSegredo } from '~~/server/utils/segredo'

/**
 * Entrega e devolução do e-mail de vistoria (lacuna L2 do parecer jurídico, docs/juridico/2026-12-09-vistorias-clausulas.md).
 *
 * O prazo de ciência corre do `email_enviado`, e «enviado» quer dizer que o provedor ACEITOU a mensagem, não que
 * ela chegou. Uma caixa inexistente fazia o prazo correr e virar aprovação por decurso sobre um e-mail que voltou:
 * exatamente o caso em que o inquilino diria, com razão, que nunca foi avisado. Aqui o provedor avisa o destino de
 * cada mensagem, e:
 *   - entrega vira o evento `email_entregue` (a prova que faltava);
 *   - devolução vira `email_devolvido` e, se TODAS as mensagens do envio que abriu o prazo voltaram, o prazo é
 *     suspenso (`prazo_suspenso`): `email_enviado_em` e `prazo_ate` voltam a nulo, a tela da gestão mostra
 *     «reenviar», e o decurso não acontece. Com um coinquilino que recebeu, o prazo segue: a cláusula fala em
 *     aviso ao locatário, e um deles foi avisado.
 *
 * Suspender e não «prorrogar»: o prazo novo depende de um e-mail que chegue, e só o reenvio sabe quando é isso.
 */

const SISTEMA = { tipo: 'sistema' as const, id: null, nome: 'Sistema (entrega de e-mail)' }

/** Svix (o assinador do provedor) recusa assinaturas com mais de 5 minutos: é o que impede reenviar um aviso antigo. */
const TOLERANCIA_MS = 5 * 60 * 1000

/**
 * HMAC-SHA256 de `id.timestamp.corpo` com o segredo do painel do provedor (`whsec_<base64>`), comparado em tempo
 * constante. O corpo tem de ser o BRUTO: reserializar o JSON muda espaços e ordem, e a assinatura não bate.
 */
export function assinaturaValida(
  segredo: string,
  cab: { id: string; timestamp: string; assinatura: string },
  corpoBruto: string,
  agora: Date,
): boolean {
  if (!segredo.startsWith('whsec_') || !cab.id || !cab.timestamp || !cab.assinatura) return false
  const ts = Number(cab.timestamp)
  if (!Number.isFinite(ts) || Math.abs(agora.getTime() - ts * 1000) > TOLERANCIA_MS) return false
  const chave = Buffer.from(segredo.slice('whsec_'.length), 'base64')
  const esperada = createHmac('sha256', chave).update(`${cab.id}.${cab.timestamp}.${corpoBruto}`).digest('base64')
  // O cabeçalho traz uma lista (`v1,<b64> v1,<b64>`) durante a troca de segredo no painel.
  return cab.assinatura.split(' ').some((p) => {
    const [versao, valor] = p.split(',')
    return versao === 'v1' && !!valor && mesmoSegredo(valor, esperada)
  })
}

export interface AvisoDeEntrega {
  tipo: 'entregue' | 'devolvido'
  mensagemId: string
  tenantId: string
  vistoriaId: string
  quando: string
  /** Na devolução: o tipo que o provedor deu (Permanent, Transient…). Nunca o endereço nem o texto do servidor. */
  motivo?: string
}

const TIPOS = { 'email.delivered': 'entregue', 'email.bounced': 'devolvido' } as const

/** As etiquetas chegam como objeto ou como lista de `{ name, value }`, conforme o evento. */
function etiquetas(t: unknown): Record<string, string> {
  if (Array.isArray(t)) {
    return Object.fromEntries(t.filter((x) => typeof x?.name === 'string' && typeof x?.value === 'string').map((x) => [x.name, x.value]))
  }
  if (t && typeof t === 'object') return Object.fromEntries(Object.entries(t).filter(([, v]) => typeof v === 'string')) as Record<string, string>
  return {}
}

/**
 * Só o que interessa: entrega ou devolução de um e-mail de vistoria (as etiquetas `tenant` e `vistoria` que
 * `avisarPublicacao` põe). Convite, recuperação de senha e qualquer outro evento devolvem null e recebem 200.
 */
export function avisoDoProvedor(corpo: unknown): AvisoDeEntrega | null {
  const c = corpo as { type?: unknown; created_at?: unknown; data?: Record<string, unknown> } | null
  const tipo = TIPOS[String(c?.type) as keyof typeof TIPOS]
  if (!tipo || !c?.data) return null
  const tags = etiquetas(c.data.tags)
  const mensagemId = c.data.email_id
  if (typeof mensagemId !== 'string' || !mensagemId || !ehUuid(tags.tenant ?? '') || !ehUuid(tags.vistoria ?? '')) return null
  const bounce = c.data.bounce as { type?: unknown } | undefined
  return {
    tipo,
    mensagemId: mensagemId.slice(0, 128),
    tenantId: tags.tenant!,
    vistoriaId: tags.vistoria!,
    quando: typeof c.created_at === 'string' && !Number.isNaN(Date.parse(c.created_at)) ? new Date(c.created_at).toISOString() : new Date().toISOString(),
    ...(tipo === 'devolvido' && typeof bounce?.type === 'string' ? { motivo: bounce.type.slice(0, 64) } : {}),
  }
}

type Envio = { portalUserId: string; mensagemId: string | null }
const enviosDe = (e: EventoVistoria): Envio[] => (Array.isArray(e.dados.envios) ? (e.dados.envios as Envio[]) : [])
const TIPO_EVENTO = { entregue: 'email_entregue', devolvido: 'email_devolvido' } as const

export type ResultadoEntrega = 'registrado' | 'repetido' | 'desconhecido' | 'suspenso' | 'adiantado'

/**
 * Quanto tempo um aviso de mensagem ainda não registrada é tratado como adiantado, e não como estranho. A recusa
 * imediata do servidor de destino volta em segundos, enquanto `avisarPublicacao` ainda manda para o outro
 * inquilino ou grava o `email_enviado` (com nova tentativa no conflito). Responder 200 nesse intervalo fazia o
 * provedor desistir, e a devolução que a L2 existe para pegar se perdia. Com erro ele tenta de novo (segundos,
 * depois minutos) e acha o envio gravado. Depois de 1 h, a mensagem que nunca apareceu é de fato desconhecida
 * (outro envio, outra conta) e recebe 200, para o provedor não insistir por dias.
 */
const JANELA_ADIANTADO_MS = 60 * 60 * 1000

/**
 * O tenant e a vistoria vêm das etiquetas, que só o servidor escreve e que chegam dentro do corpo assinado. Mesmo
 * assim a mensagem precisa constar num `email_enviado` DESTA vistoria: é a segunda chave, e sem ela um aviso de
 * outra conta do provedor (ou uma etiqueta trocada) gravaria evento na vistoria errada.
 *
 * Idempotente: o provedor reenvia o mesmo aviso até receber 200, e o evento repetido não é gravado de novo. A
 * suspensão é reavaliada mesmo no repetido: se ela falhou na primeira vez (conflito de versão), o reenvio a faz.
 */
export async function registrarAvisoDeEntrega(db: SupabaseClient, aviso: AvisoDeEntrega, agora: Date = new Date()): Promise<ResultadoEntrega> {
  const achada = await buscarVistoria(db, aviso.tenantId, aviso.vistoriaId)
  if (!achada) return 'desconhecido'
  const v = achada.vistoria
  const eventos = await listarEventos(db, aviso.tenantId, v.id)
  const envio = eventos.filter((e) => e.tipo === 'email_enviado').findLast((e) => enviosDe(e).some((x) => x.mensagemId === aviso.mensagemId))
  if (!envio) return agora.getTime() - new Date(aviso.quando).getTime() < JANELA_ADIANTADO_MS ? 'adiantado' : 'desconhecido'

  const tipo = TIPO_EVENTO[aviso.tipo]
  let repetido = eventos.some((e) => e.tipo === tipo && e.dados.mensagemId === aviso.mensagemId)
  if (!repetido) {
    const portalUserId = enviosDe(envio).find((x) => x.mensagemId === aviso.mensagemId)!.portalUserId
    // A leitura acima não basta contra dois reenvios simultâneos: quem decide é o índice único da 0069.
    repetido = !(await registrarEventoSeNovo(db, aviso.tenantId, {
      vistoriaId: v.id,
      locacaoId: v.locacaoId,
      tipo,
      ator: SISTEMA,
      dados: { mensagemId: aviso.mensagemId, portalUserId, quando: aviso.quando, ...(aviso.motivo ? { motivo: aviso.motivo } : {}) },
    }))
  }
  if (aviso.tipo !== 'devolvido') return repetido ? 'repetido' : 'registrado'

  // Só o envio que abriu o prazo de agora conta: a devolução de um e-mail antigo não suspende o prazo do reenvio.
  const ultimoEnvio = eventos.filter((e) => e.tipo === 'email_enviado').at(-1)
  if (ultimoEnvio?.id !== envio.id || v.estado !== 'publicada' || v.prazoAte === null) return repetido ? 'repetido' : 'registrado'
  // Relê DEPOIS de gravar: as devoluções dos dois inquilinos chegam juntas, e cada requisição, com a leitura de
  // antes, só veria a própria; nenhuma concluiria «todas voltaram» e o prazo seguiria. Relendo, ao menos a que
  // gravou por último vê as duas. Se as duas virem, a segunda perde na versão da RPC e o reenvio do aviso sai cedo.
  const depois = await listarEventos(db, aviso.tenantId, v.id)
  const devolvidas = new Set(depois.filter((e) => e.tipo === 'email_devolvido').map((e) => e.dados.mensagemId))
  if (!enviosDe(envio).every((x) => x.mensagemId !== null && devolvidas.has(x.mensagemId))) return repetido ? 'repetido' : 'registrado'

  const gravou = await transicionarComEvento(db, aviso.tenantId, {
    id: v.id,
    versaoEsperada: achada.versao,
    estadoExigido: 'publicada',
    ciclo: { emailEnviadoEm: null, prazoAte: null },
    evento: { tipo: 'prazo_suspenso', ator: SISTEMA, dados: { motivo: 'email_devolvido', prazoAte: v.prazoAte, mensagemIds: enviosDe(envio).map((x) => x.mensagemId) } },
  })
  // Conflito: a gestão ou o inquilino gravaram no meio. Erro faz o provedor reenviar o aviso, e a próxima
  // tentativa relê a vistoria (o evento já está gravado e não se repete).
  if (gravou === 'conflito') throw new Error('conflito de versão ao suspender o prazo')
  return 'suspenso'
}
