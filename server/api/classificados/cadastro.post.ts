import { criarAnunciante } from '~~/server/repositories/classificados.repository'
import { normalizarWhatsapp } from '~~/shared/models/classificados'
import { FORMATO_EMAIL } from '~~/shared/utils/portal-entrada'
import { linkDeAcesso } from '~~/server/utils/auth-link'
import { emailConfirmarCadastroAnunciante, emailContaJaExiste, type CorpoEmail } from '~~/server/utils/email-templates'
import { remetenteDoTenant } from '~~/server/utils/mail-sender'
import { enviarEmail } from '~~/server/utils/mailer'
import { portalOrigin } from '~~/server/utils/portal-origin'
import { assertMaxLength } from '~~/server/utils/rate-limit'

const SENHA_MIN = 8
// O bcrypt do GoTrue corta em 72 bytes: acima disso senhas diferentes valeriam a mesma.
const SENHA_MAX = 72

const invalido = (msg: string) => createError({ statusCode: 400, statusMessage: msg })

/** O GoTrue recusa signup de e-mail existente com `email_exists`; a mensagem é o plano B de versões antigas. */
function jaRegistrado(e: { code?: string; message?: string }): boolean {
  return e.code === 'email_exists' || e.code === 'user_already_exists' || /already.*registered/i.test(e.message ?? '')
}

/**
 * Cadastro público de anunciante.
 *
 * ⚠️ Corpo válido = SEMPRE o mesmo 202 `{ ok: true }`, seja o e-mail novo ou já
 * registrado (inclusive membro do painel ou cliente da Área do Cliente, que dividem
 * o pool do Auth). Resposta diferente transformaria este endpoint num verificador de
 * quem tem conta na plataforma. Para e-mail existente nada é criado nem vinculado
 * aqui (vincular conta de painel/portal fica fora do MVP) e vai um e-mail SEM token
 * dizendo "você já tem conta": o dono do endereço fica sabendo, quem digitou não.
 *
 * O link do e-mail aponta para a NOSSA página com `token_hash` (`linkDeAcesso`), e a
 * origem sai do banco, não do header Host: ver `portalOrigin`.
 *
 * O tenant vem do host; `tenantId` no corpo é ignorado. Termos aceitos = agora: quem
 * preenche o formulário marcou o aceite (400 sem ele).
 *
 * Sem trava por IP neste commit: ver o relatório da tarefa (não há coluna para
 * contar tentativas sem gravar IP, e o caminho de e-mail existente não grava linha).
 */
export default defineEventHandler(async (event) => {
  const tenant = useTenantContext(event)
  await exigirClassificados(tenant.id)

  const body = await readBody<Record<string, unknown>>(event)
  const nome = typeof body?.nome === 'string' ? body.nome.trim() : ''
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
  const senha = typeof body?.senha === 'string' ? body.senha : ''
  const whatsapp = typeof body?.whatsapp === 'string' ? normalizarWhatsapp(body.whatsapp) : null

  if (!nome) throw invalido('Informe seu nome.')
  assertMaxLength(nome, 120, 'Nome')
  if (!FORMATO_EMAIL.test(email) || email.length > 254) throw invalido('E-mail inválido.')
  if (!whatsapp) throw invalido('WhatsApp inválido. Informe DDD e número.')
  if (senha.length < SENHA_MIN || senha.length > SENHA_MAX) throw invalido(`A senha deve ter de ${SENHA_MIN} a ${SENHA_MAX} caracteres.`)
  if (body?.aceiteTermos !== true) throw invalido('É preciso aceitar os termos.')

  const db = serviceSupabase()
  const origem = await portalOrigin(db, tenant)
  const destino = `${origem}/anunciar/confirmar`

  const enviar = async (para: string, corpo: CorpoEmail) => {
    try {
      await enviarEmail({
        para,
        assunto: corpo.assunto,
        html: corpo.html,
        texto: corpo.texto,
        remetente: { nome: tenant.name, endereco: await remetenteDoTenant(tenant), replyTo: tenant.email },
      })
    } catch (e) {
      // Falha de envio não muda a resposta (seria um sinal observável de fora); `enviarEmail` já logou a causa.
      logWarn('classificados.cadastro.envio_falhou', { tenant: tenant.slug, reason: errMessage(e) })
    }
  }

  const { data, error } = await db.auth.admin.generateLink({ type: 'signup', email, password: senha, options: { redirectTo: destino } })

  if (error) {
    if (jaRegistrado(error)) {
      await enviar(email, emailContaJaExiste({ nomeSite: tenant.name, urlEntrar: `${origem}/anunciar/entrar`, urlRecuperar: `${origem}/anunciar/recuperar-senha` }))
      setResponseStatus(event, 202)
      return { ok: true }
    }
    // Sem e-mail no log. Outros erros (senha fraca, falha do Auth) não dependem de o e-mail existir.
    logError('classificados.cadastro.auth_falhou', { tenant: tenant.slug, code: (error as { code?: string }).code, reason: error.message })
    if ((error as { code?: string }).code === 'weak_password') throw invalido('Senha fraca demais. Use uma mais longa e menos comum.')
    throw createError({ statusCode: 500, statusMessage: 'Não foi possível concluir o cadastro. Tente novamente.' })
  }

  const user = data?.user
  const link = linkDeAcesso(destino, data?.properties)
  if (!user || !link) {
    logError('classificados.cadastro.link_ausente', { tenant: tenant.slug })
    throw createError({ statusCode: 500, statusMessage: 'Não foi possível concluir o cadastro. Tente novamente.' })
  }

  try {
    await criarAnunciante(db, tenant.id, {
      userId: user.id,
      nome,
      email,
      whatsapp,
      termosAceitosEm: new Date().toISOString(),
      criadoPor: null,
      consentimentoVerbalEm: null,
    })
  } catch (e) {
    // Sem a linha o usuário do Auth ficaria preso: e-mail "já registrado" e nenhuma conta de anunciante.
    logError('classificados.cadastro.anunciante_falhou', { tenant: tenant.slug, reason: errMessage(e) })
    const { error: e2 } = await db.auth.admin.deleteUser(user.id)
    if (e2) logError('classificados.cadastro.desfazer_falhou', { tenant: tenant.slug, reason: e2.message })
    throw createError({ statusCode: 500, statusMessage: 'Não foi possível concluir o cadastro. Tente novamente.' })
  }

  await enviar(email, emailConfirmarCadastroAnunciante({ nomeSite: tenant.name, link }))
  setResponseStatus(event, 202)
  return { ok: true }
})
