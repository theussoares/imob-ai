import type { Tenant } from '~~/shared/models/tenant'
import { destinatariosDoAviso } from '~~/server/repositories/lead-alert.repository'
import { emailNovoNaFila } from '~~/server/utils/email-templates'
import { remetenteDoTenant } from '~~/server/utils/mail-sender'
import { enviarEmail } from '~~/server/utils/mailer'
import { portalOrigin } from '~~/server/utils/portal-origin'

/**
 * Teto de espera do aviso. Como em `avisarNovoLead`: o provedor travado não pode
 * segurar o anunciante diante de um formulário que já gravou.
 */
const TETO_MS = 4000

/** Tela da fila na /gestao do tenant de classificados. */
const CAMINHO_MODERACAO = '/gestao/classificados/moderacao'

/**
 * Avisa quem modera que entrou algo na fila: anúncio novo, edição de anúncio no ar
 * ou denúncia. Destinatários: os membros do tenant e o e-mail da imobiliária
 * (`destinatariosDoAviso`), o mesmo critério do aviso de lead; `classificados_config`
 * (0076) não tem campo de moderador. Alternativa descartada: uma variável de
 * ambiente com o endereço, que sairia do cadastro de membros e ficaria desatualizada.
 *
 * O e-mail leva só tipo, referência e link: nada do anunciante, que o moderador
 * lê na tela, atrás de login.
 *
 * Nunca lança: o anúncio JÁ está gravado quando isto roda, e a falha do e-mail não
 * pode virar erro para o anunciante. Pior caso, o item espera na fila até alguém abri-la.
 */
export async function avisarModeracao(tenant: Tenant, tipo: 'anuncio' | 'edicao' | 'denuncia', propertyId: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const teto = new Promise<'teto'>((ok) => {
    timer = setTimeout(() => ok('teto'), TETO_MS)
  })
  try {
    const r = await Promise.race([enviar(tenant, tipo, propertyId), teto])
    if (r === 'teto') logWarn('classificados.aviso.teto_de_tempo', { tenant: tenant.slug, propertyId })
  } catch (e) {
    logError('classificados.aviso.falhou', { tenant: tenant.slug, propertyId, reason: errMessage(e) })
  } finally {
    clearTimeout(timer)
  }
}

async function enviar(tenant: Tenant, tipo: 'anuncio' | 'edicao' | 'denuncia', propertyId: string): Promise<void> {
  const db = serviceSupabase()
  const para = await destinatariosDoAviso(db, tenant)
  if (!para.length) {
    logWarn('classificados.aviso.sem_destinatario', { tenant: tenant.slug, propertyId })
    return
  }
  const corpo = emailNovoNaFila({
    nomeSite: tenant.name,
    tipo,
    propertyId,
    link: `${await portalOrigin(db, tenant)}${CAMINHO_MODERACAO}`,
  })
  const remetente = { nome: tenant.name, endereco: await remetenteDoTenant(tenant), replyTo: null }
  // Um e-mail por destinatário: os membros não precisam ver o endereço uns dos outros.
  const resultados = await Promise.allSettled(
    para.map((endereco) => enviarEmail({ para: endereco, ...corpo, remetente, rotuloDeLog: 'classificados.moderacao' })),
  )
  const falhas = resultados.filter((r) => r.status === 'rejected').length
  if (falhas) logError('classificados.aviso.envio_falhou', { tenant: tenant.slug, propertyId, falhas, total: para.length })
}
