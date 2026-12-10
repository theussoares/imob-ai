import { assinaturaValida, avisoDoProvedor, registrarAvisoDeEntrega } from '~~/server/utils/vistoria-entrega'

/**
 * Webhook do provedor de e-mail: entrega e devolução das mensagens (lacuna L2, ver `server/utils/vistoria-entrega.ts`).
 * Rota pública: quem chama é o provedor, sem sessão. Um só endereço para a plataforma toda, porque a conta do
 * provedor é uma só (o remetente de cada imobiliária é só o nome exibido).
 *
 * A prova de origem é a assinatura do corpo bruto com o segredo do painel (`NUXT_RESEND_WEBHOOK_SECRET`). Sem
 * segredo configurado a rota recusa tudo: aceitar sem verificar deixaria qualquer um suspender o prazo de
 * ciência de uma vistoria com um POST.
 *
 * Respostas, no padrão do webhook do Asaas:
 *   - 401 para assinatura ausente, errada ou velha;
 *   - 200 para tudo que foi entendido, inclusive aviso repetido, de outro tipo de e-mail ou de vistoria que não
 *     reconhecemos: o provedor desliga o endpoint depois de falhas seguidas, e aí a entrega deixaria de ser
 *     registrada para todo mundo;
 *   - 500 só quando a gravação falhou: aí o reenvio do provedor é desejado.
 */
export default defineEventHandler(async (event) => {
  const segredo = segredoDeRuntime(useRuntimeConfig(event).resendWebhookSecret, 'RESEND_WEBHOOK_SECRET')
  const corpoBruto = (await readRawBody(event, 'utf8')) ?? ''
  const cab = {
    id: getHeader(event, 'svix-id') ?? '',
    timestamp: getHeader(event, 'svix-timestamp') ?? '',
    assinatura: getHeader(event, 'svix-signature') ?? '',
  }
  if (!segredo || !assinaturaValida(segredo, cab, corpoBruto, new Date())) {
    logWarn('email.webhook_recusado', { reason: segredo ? 'assinatura' : 'sem_segredo' })
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }

  let corpo: unknown
  try {
    corpo = JSON.parse(corpoBruto)
  } catch {
    return { ok: true, resultado: 'ignorado' }
  }
  const aviso = avisoDoProvedor(corpo)
  if (!aviso) return { ok: true, resultado: 'ignorado' }

  try {
    const resultado = await registrarAvisoDeEntrega(serviceSupabase(), aviso)
    // Antes do envio estar gravado: 503 faz o provedor tentar de novo em segundos (`JANELA_ADIANTADO_MS`).
    if (resultado === 'adiantado') throw createError({ statusCode: 503, statusMessage: 'Envio ainda não registrado' })
    return { ok: true, resultado }
  } catch (e) {
    if ((e as { statusCode?: number })?.statusCode === 503) throw e
    // O log leva a vistoria e o tipo, nunca o endereço: o corpo do provedor traz o destinatário.
    logError('email.webhook_falhou', { tenantId: aviso.tenantId, vistoriaId: aviso.vistoriaId, tipo: aviso.tipo, reason: errMessage(e) })
    throw createError({ statusCode: 500, statusMessage: 'Falha ao processar' })
  }
})
