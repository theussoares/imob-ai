import type { SupabaseClient } from '@supabase/supabase-js'
import { MOTIVOS_DENUNCIA } from '~~/shared/models/classificados'
import { registrarDenuncia } from '~~/server/repositories/classificados.repository'
import { idsDeAnunciosNoAr } from '~~/server/repositories/classificados-rastreio.repository'
import { avisarModeracao } from '~~/server/utils/classificados-aviso'
import { assertMaxLength, assertSubmitRateLimit } from '~~/server/utils/rate-limit'
import { requestIpHash } from '~~/server/utils/request-ip-hash'

const TEXTO_MAX = 500
const LIMITE_DENUNCIAS = 3
const CODIGO = /^[A-Za-z0-9]{7}$/

const invalido = (msg: string) => createError({ statusCode: 400, statusMessage: msg })

/**
 * Denúncia de anúncio, aberta a qualquer visitante (sem login).
 *
 * Grava só tenant, anúncio, motivo e texto. Nada de IP, visitante ou contato de
 * quem denunciou: a tabela não tem a coluna (0081), e esta é a razão de ela não
 * ter. O texto é campo livre, então o formulário avisa para não colocar dado
 * pessoal e o limite é curto (500).
 *
 * ⚠️ Corpo válido com código desconhecido, em análise ou de outro tenant recebe o
 * MESMO 202, sem gravar e sem avisar a moderação. Um 404 aqui diria a quem testa
 * códigos quais anúncios existem, que é justo o que `/contato` também esconde.
 *
 * Limite de 3 por IP a cada 10 min, contado em `classificados_tentativas` (0083)
 * e gravado para TODO corpo válido, antes de contar e de olhar o código: senão testar códigos
 * inexistentes seria de graça. Sem IP identificável (`requestIpHash` nulo) o
 * limite não roda, como nos outros formulários públicos.
 *
 * O tenant vem do host; `tenantId` no corpo é ignorado.
 */
export default defineEventHandler(async (event) => {
  const tenant = useTenantContext(event)
  if (!tenant.classificados) throw createError({ statusCode: 404, statusMessage: 'Recurso não disponível.' })

  const body = await readBody<Record<string, unknown>>(event)
  const codigo = typeof body?.codigo === 'string' ? body.codigo.trim().toUpperCase() : ''
  const motivo = typeof body?.motivo === 'string' ? body.motivo : ''
  if (!CODIGO.test(codigo)) throw invalido('Anúncio inválido.')
  if (!(MOTIVOS_DENUNCIA as readonly string[]).includes(motivo)) throw invalido('Escolha um motivo da lista.')
  if (body?.texto != null && typeof body.texto !== 'string') throw invalido('Texto inválido.')
  const texto = typeof body?.texto === 'string' ? body.texto.trim() : ''
  assertMaxLength(texto, TEXTO_MAX, 'O texto')

  const db = serviceSupabase()
  const cru = db as unknown as SupabaseClient

  const ipHash = requestIpHash(event)
  if (ipHash) {
    // Grava a tentativa ANTES de contar, e a contagem a inclui (por isso `max: LIMITE + 1`: `assertSubmitRateLimit`
    // barra quando o total chega ao máximo). Contar e depois gravar deixava uma rajada passar toda pelo limite, e
    // cada uma gravava denúncia e mandava e-mail à moderação. A tentativa que leva 429 continua gravada: quem
    // insiste não ganha a janela de volta.
    const { error } = await cru.from('classificados_tentativas').insert({ tenant_id: tenant.id, acao: 'denuncia', ip_hash: ipHash })
    if (error) logWarn('classificados.denuncia.tentativa_nao_gravada', { tenant: tenant.slug, reason: error.message })
    await assertSubmitRateLimit(db, {
      table: 'classificados_tentativas',
      tenantId: tenant.id,
      column: 'ip_hash',
      value: ipHash,
      where: { acao: 'denuncia' },
      max: LIMITE_DENUNCIAS + 1,
      message: 'Muitas denúncias em pouco tempo. Tente novamente em alguns minutos.',
    })
  } else {
    logWarn('classificados.denuncia.sem_ip', { tenant: tenant.slug })
  }

  setResponseStatus(event, 202)

  // Falha daqui para baixo também é 202: um 500 só para código válido diria quais anúncios existem.
  try {
    const [propertyId] = await idsDeAnunciosNoAr(cru, tenant.id, [codigo])
    if (!propertyId) return { ok: true }
    await registrarDenuncia(cru, tenant.id, { propertyId, motivo, texto: texto || null })
    await avisarModeracao(tenant, 'denuncia', propertyId)
  } catch (e) {
    logWarn('classificados.denuncia.falhou', { tenant: tenant.slug, reason: errMessage(e) })
  }
  return { ok: true }
})
