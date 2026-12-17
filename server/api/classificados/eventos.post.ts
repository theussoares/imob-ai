import type { SupabaseClient } from '@supabase/supabase-js'
import { EVENTOS, type TipoEvento } from '~~/shared/models/classificados'
import { dominioDeReferencia, filtrosDeBusca, origemValida } from '~~/shared/utils/classificados-rastreio'
import { visitanteDoDia } from '~~/server/utils/classificados-visitante'
import {
  APARICOES_MAX,
  contarEventosDoIp,
  idsDeAnunciosNoAr,
  registrarEvento,
  somarAparicoes,
} from '~~/server/repositories/classificados-rastreio.repository'

/** O corpo legítimo tem poucas centenas de bytes (60 códigos de 7 caracteres são ~600). */
const CORPO_MAX_BYTES = 4096
/** Por IP e tenant, em 10 min. Uso normal fica longe (uma visita por página, aparições em lote). */
const LIMITE_EVENTOS = 120
const JANELA_MS = 10 * 60 * 1000
const CAMINHO_MAX = 200
const SEM_VISITA = /^\/(anunciar|gestao)/
const CODIGO = /^[A-Z0-9]{7}$/
/** Tipos que o navegador pode mandar. `clique_whatsapp` fica de fora: quem o grava é o redirect do servidor. */
const DO_NAVEGADOR: TipoEvento[] = ['visita', 'busca', 'aparicao', 'abertura', 'cadastro_inicio', 'cadastro_fotos', 'cadastro_concluido']

type Corpo = Record<string, unknown>

/** Só o path: query string e hash podem carregar nome, telefone ou token colado na URL. */
function caminhoLimpo(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.startsWith('/')) return null
  return raw.split(/[?#]/)[0]!.slice(0, CAMINHO_MAX)
}

const codigosValidos = (raw: unknown): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((c): c is string => typeof c === 'string' && CODIGO.test(c)))].slice(0, APARICOES_MAX) : []

/**
 * Rastreamento próprio, sem cookie. SEMPRE 204: o navegador não ganha nada
 * sabendo se contou (resposta diferente viraria sonda de quais anúncios existem),
 * e o rastreamento nunca pode quebrar a página.
 *
 * Barato por construção: corpo limitado a 4 KB, no máximo 60 códigos, filtros
 * reduzidos ao conjunto fechado (`filtrosDeBusca`), tipo desconhecido não grava.
 * Robô e recurso desligado também não gravam. O tenant vem do host, nunca do
 * corpo, e todo código de anúncio é resolvido DENTRO do tenant e só se estiver
 * no ar; desconhecido é descartado em silêncio.
 *
 * Do navegador não passa `clique_whatsapp`: o 302 de `/contato/[codigo]` o grava
 * no servidor, e aceitá-lo aqui deixaria qualquer um inflar a meta de cliques.
 *
 * O que fica em disco: hash do visitante (sal do dia), tipo, dia, origem
 * (slug curto), host de quem indicou e caminho sem query. Nem IP, nem
 * user-agent, nem URL completa.
 */
export default defineEventHandler(async (event) => {
  setResponseStatus(event, 204)
  const tenant = useTenantContext(event)
  try {
    if (Number(getHeader(event, 'content-length') ?? 0) > CORPO_MAX_BYTES) return
    // A flag vem do tenant em contexto (resolvido do banco e cacheado 60 s com ele): sem ida extra por requisição.
    if (!tenant.classificados) return

    // Corpo cru, conferido pelo tamanho real: `content-length` falta em requisição chunked.
    const bruto = await readRawBody(event, 'utf8')
    if (!bruto || Buffer.byteLength(bruto) > CORPO_MAX_BYTES) return
    // Parse isolado e sem log: o `SyntaxError.message` do Node cita um trecho da entrada, e o corpo pode ter dado
    // pessoal. JSON inválido é só 204.
    let corpo: Corpo
    try {
      corpo = JSON.parse(bruto) as Corpo
    } catch {
      return
    }
    const tipo = corpo?.tipo
    if (typeof tipo !== 'string' || !(EVENTOS as readonly string[]).includes(tipo)) return
    if (!DO_NAVEGADOR.includes(tipo as TipoEvento)) return

    const db = serviceSupabase() as unknown as SupabaseClient
    const v = await visitanteDoDia(event, db)
    if (!v) return
    const { visitante, dia, chaveIp } = v

    // Limite por IP (sem user-agent: trocá-lo não escapa). Silencioso, 204 como sempre, para não ser sonda.
    // Sem IP identificável o limite não roda; identificar errado seria pior (ver `clientIpFrom`).
    if (chaveIp) {
      const recentes = await contarEventosDoIp(db, tenant.id, chaveIp, new Date(Date.now() - JANELA_MS).toISOString())
      if (recentes >= LIMITE_EVENTOS) return
    } else {
      logWarn('classificados.rastreio.sem_ip', { tenant: tenant.slug })
    }

    switch (tipo as TipoEvento) {
      case 'visita': {
        const caminho = caminhoLimpo(corpo.caminho)
        if (!caminho || SEM_VISITA.test(caminho)) return
        const hostAtual = getHeader(event, 'host') ?? ''
        const referencia = typeof corpo.referencia === 'string' ? dominioDeReferencia(corpo.referencia, hostAtual) : null
        await registrarEvento(db, tenant.id, {
          tipo: 'visita',
          dia,
          visitante,
          chaveIp,
          caminho,
          origem: origemValida(corpo.origem),
          referencia: referencia?.slice(0, 100) ?? null,
        })
        return
      }
      case 'busca': {
        const resultados = corpo.resultados
        if (typeof resultados !== 'number' || !Number.isInteger(resultados) || resultados < 0 || resultados > 100000) return
        await registrarEvento(db, tenant.id, {
          tipo: resultados === 0 ? 'busca_sem_resultado' : 'busca',
          dia,
          visitante,
          chaveIp,
          filtros: filtrosDeBusca(corpo.filtros),
          resultados,
        })
        return
      }
      case 'aparicao': {
        const ids = await idsDeAnunciosNoAr(db, tenant.id, codigosValidos(corpo.codigos))
        if (!ids.length) return
        await somarAparicoes(db, tenant.id, dia, ids)
        // Uma linha por requisição: é o que o limite por IP conta, e os 60 contadores já foram somados na rpc.
        await registrarEvento(db, tenant.id, { tipo: 'aparicao', dia, visitante, chaveIp })
        return
      }
      case 'abertura': {
        const [propertyId] = await idsDeAnunciosNoAr(db, tenant.id, codigosValidos([corpo.codigo]))
        if (!propertyId) return
        await registrarEvento(db, tenant.id, { tipo: 'abertura', dia, visitante, chaveIp, propertyId })
        return
      }
      default:
        await registrarEvento(db, tenant.id, { tipo: tipo as TipoEvento, dia, visitante, chaveIp })
    }
  } catch (e) {
    // Sem corpo, IP nem user-agent no log: só o tenant e o motivo.
    logWarn('classificados.rastreio.falhou', { tenant: tenant.slug, reason: errMessage(e) })
  }
})
