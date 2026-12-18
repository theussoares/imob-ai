import type { SupabaseClient } from '@supabase/supabase-js'
import { buscarAnunciantePorEmail, usuarioDoAnunciante } from '~~/server/repositories/classificados.repository'
import { linkDeAcesso } from '~~/server/utils/auth-link'
import { emailJaRegistrado } from '~~/server/utils/classificados-conta'
import { emailAssumirConta, emailRecuperacaoSenhaAnunciante, type CorpoEmail } from '~~/server/utils/email-templates'
import { remetenteDoTenant } from '~~/server/utils/mail-sender'
import { enviarEmail } from '~~/server/utils/mailer'
import { portalOrigin } from '~~/server/utils/portal-origin'
import { assertSubmitRateLimit } from '~~/server/utils/rate-limit'
import { requestIpHash } from '~~/server/utils/request-ip-hash'
import { FORMATO_EMAIL } from '~~/shared/utils/portal-entrada'

/**
 * Pedido de nova senha de anunciante. Espelha `/api/portal/recuperar-senha`: o link sai de `generateLink` (que não
 * envia nada) e o e-mail vai pelo nosso mailer, com o nome do site. Pelo `resetPasswordForEmail` do navegador o
 * remetente seria o global do projeto Supabase, igual para todos os tenants.
 *
 * ⚠️ A resposta é SEMPRE o mesmo 202 `{ ok: true }`: e-mail desconhecido, de outro tenant, malformado ou com falha de
 * envio. Diferenciar faria deste endpoint um verificador de quem tem conta de anunciante.
 *
 * Só recebe link quem é anunciante DESTE tenant (busca por `tenant_id`). O pool do Auth é um só (painel, Área do
 * Cliente, classificados): sem isto, qualquer conta da plataforma poderia ser alvo de e-mail de recuperação daqui.
 *
 * Limite de 3 por IP a cada 10 min em `classificados_tentativas`, gravado e contado ANTES de consultar a conta e para todo
 * pedido de formato válido, existindo a conta ou não. O 429 não depende da conta, então não revela nada; contar só
 * as contas existentes revelaria. Sem IP identificável o limite não roda (como no cadastro). Alternativa descartada:
 * intervalo por conta (como o do portal, em `portal_users.last_recovery_at`), que pede coluna nova e deixaria um IP
 * varrer endereços sem limite.
 *
 * O link aponta para a NOSSA página com `token_hash`, e `verifyOtp` só roda no clique (a prévia do WhatsApp gastaria
 * o token). A origem sai do banco, nunca do header Host. Nada aqui registra o e-mail em log.
 */
/** Pedidos por IP a cada 10 min (janela padrão de `assertSubmitRateLimit`). */
const LIMITE_RECUPERACOES = 3

export default defineEventHandler(async (event) => {
  const tenant = useTenantContext(event)
  await exigirClassificados(tenant.id)

  const body = await readBody<{ email?: unknown }>(event)
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const resposta = { ok: true }
  setResponseStatus(event, 202)
  if (!email || email.length > 254 || !FORMATO_EMAIL.test(email)) return resposta

  const db = serviceSupabase()

  const ipHash = requestIpHash(event)
  if (ipHash) {
    // Grava antes de contar e falha fechado: mesma razão e mesmo custo do cadastro (`cadastro.post.ts`).
    const { error } = await (db as unknown as SupabaseClient)
      .from('classificados_tentativas')
      .insert({ tenant_id: tenant.id, acao: 'recuperacao', ip_hash: ipHash })
    if (error) {
      logWarn('classificados.recuperacao.tentativa_nao_gravada', { tenant: tenant.slug, reason: error.message })
      throw createError({ statusCode: 503, statusMessage: 'Não foi possível concluir agora. Tente novamente em instantes.' })
    }
    await assertSubmitRateLimit(db, {
      table: 'classificados_tentativas',
      tenantId: tenant.id,
      column: 'ip_hash',
      value: ipHash,
      where: { acao: 'recuperacao' },
      max: LIMITE_RECUPERACOES + 1,
      failClosed: true,
      message: 'Muitos pedidos de recuperação. Tente novamente em alguns minutos.',
    })
  } else {
    logWarn('classificados.recuperacao.sem_ip', { tenant: tenant.slug })
  }

  try {
    const anunciante = await buscarAnunciantePorEmail(db as unknown as SupabaseClient, tenant.id, email)
    if (!anunciante) return resposta

    const origem = await portalOrigin(db, tenant)
    let corpo: CorpoEmail | null = null

    // Conta criada pela equipe e ainda não assumida: recebe o convite de ASSUMIR, não o de recuperação. O link de
    // recuperação confirmava o e-mail e definia a senha sem passar pela tela de assumir, e a conta passava a ser
    // usada sem registro de aceite dos termos; depois disso, "reenviar convite" na fila respondia "já assumida". O
    // convite é o mesmo de `reenviarConvite` (inclusive a conferência de que o usuário do Auth é o do anunciante).
    // Se o GoTrue diz que o e-mail já está confirmado, não há convite a dar e segue a recuperação de sempre.
    if (anunciante.criadoPor && !anunciante.termosAceitosEm) {
      const destinoAssumir = `${origem}/anunciar/assumir`
      const { data, error } = await db.auth.admin.generateLink({ type: 'invite', email, options: { redirectTo: destinoAssumir } })
      if (!error) {
        const userId = await usuarioDoAnunciante(db as unknown as SupabaseClient, tenant.id, anunciante.id)
        const link = userId && data?.user?.id === userId ? linkDeAcesso(destinoAssumir, data?.properties) : null
        if (!link) {
          logError('classificados.recuperacao.convite_falhou', { tenant: tenant.slug, anuncianteId: anunciante.id })
          return resposta
        }
        corpo = emailAssumirConta({ nomeSite: tenant.name, link })
      } else if (!emailJaRegistrado(error)) {
        logError('classificados.recuperacao.convite_falhou', { tenant: tenant.slug, anuncianteId: anunciante.id, reason: error.message })
        return resposta
      }
    }

    if (!corpo) {
      const destino = `${origem}/anunciar/recuperar-senha`
      const { data, error } = await db.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: destino } })
      const link = linkDeAcesso(destino, data?.properties)
      if (error || !link) {
        logError('classificados.recuperacao.link_falhou', { tenant: tenant.slug, reason: error?.message })
        return resposta
      }
      corpo = emailRecuperacaoSenhaAnunciante({ nomeSite: tenant.name, link })
    }

    await enviarEmail({
      para: email,
      assunto: corpo.assunto,
      html: corpo.html,
      texto: corpo.texto,
      remetente: { nome: tenant.name, endereco: await remetenteDoTenant(tenant), replyTo: tenant.email },
    })
  } catch (e) {
    // Falha de envio ou de leitura não muda a resposta (seria um sinal observável de fora); `enviarEmail` já logou a causa.
    logWarn('classificados.recuperacao.falhou', { tenant: tenant.slug, reason: errMessage(e) })
  }
  return resposta
})
