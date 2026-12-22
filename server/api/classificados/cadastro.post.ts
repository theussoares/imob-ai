import type { SupabaseClient } from '@supabase/supabase-js'
import { buscarAnunciantePorEmail, criarAnunciante, usuarioDoAnunciante } from '~~/server/repositories/classificados.repository'
import { normalizarWhatsapp } from '~~/shared/models/classificados'
import { FORMATO_EMAIL } from '~~/shared/utils/portal-entrada'
import { linkDeAcesso } from '~~/server/utils/auth-link'
import { criadoNestaChamada, desfazerUsuarioCriado, emailJaRegistrado, marcoAntesDeCriar } from '~~/server/utils/classificados-conta'
import { emailConcluirCadastroAnunciante, emailConfirmarCadastroAnunciante, emailContaJaExiste, emailSenhaFraca, type CorpoEmail } from '~~/server/utils/email-templates'
import { remetenteDoTenant } from '~~/server/utils/mail-sender'
import { enviarEmail } from '~~/server/utils/mailer'
import { portalOrigin } from '~~/server/utils/portal-origin'
import { requestIpHash } from '~~/server/utils/request-ip-hash'
import { assertMaxLength, assertSubmitRateLimit } from '~~/server/utils/rate-limit'

/** Cadastros por IP a cada 10 min (janela padrão de `assertSubmitRateLimit`). */
const LIMITE_CADASTROS = 3
const SENHA_MIN = 8
// O bcrypt do GoTrue corta em 72 bytes: acima disso senhas diferentes valeriam a mesma.
const SENHA_MAX = 72

const invalido = (msg: string) => createError({ statusCode: 400, statusMessage: msg })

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
 * Limite de 3 por IP a cada 10 min, gravado e contado em `classificados_tentativas` (0083) e
 * aplicado a TODO corpo válido, e-mail novo ou existente: o caminho existente não grava
 * linha de anunciante, e sem a tentativa gravada ele seria uma máquina de mandar e-mail.
 * Sem IP identificável (`requestIpHash` nulo) o limite não roda, como nos outros
 * formulários públicos.
 *
 * Senha que o Auth ainda considere fraca também responde 202: um 400 só no caminho do
 * e-mail novo diria a quem testa endereços quais já têm conta. O motivo vai por e-mail.
 *
 * ⚠️ Usuário que esta chamada NÃO criou nunca é tocado (`criadoNestaChamada`): o GoTrue
 * devolve sucesso, com o id DELE, para e-mail existente e não confirmado. O rollback
 * antigo apagava esse id sem olhar e um POST anônimo derrubava a conta do proprietário
 * cadastrado pela equipe, levando junto os anúncios (o imóvel público ficava órfão). O
 * rollback que sobrou, para o usuário criado agora, passa por `desfazerUsuarioCriado`, o
 * mesmo do cadastro em nome, com as guardas de 23505, anunciante do tenant e outro papel.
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
  const cru = db as unknown as SupabaseClient

  const ipHash = requestIpHash(event)
  if (ipHash) {
    // Grava ANTES de contar, e a contagem inclui a própria linha (`max: LIMITE + 1`), como a denúncia e o contato.
    // "Contar e depois gravar" deixava uma rajada paralela inteira ver zero e mandar um e-mail cada à vítima. E aqui
    // falha FECHADO (gravação ou leitura): este caminho manda e-mail a endereço digitado por qualquer um, e o limite
    // é a única coisa entre o formulário e o bombardeio. Custo: com o banco degradado, ninguém se cadastra.
    const { error: eTentativa } = await cru.from('classificados_tentativas').insert({ tenant_id: tenant.id, acao: 'cadastro', ip_hash: ipHash })
    if (eTentativa) {
      logWarn('classificados.cadastro.tentativa_nao_gravada', { tenant: tenant.slug, reason: eTentativa.message })
      throw createError({ statusCode: 503, statusMessage: 'Não foi possível concluir o cadastro agora. Tente novamente em instantes.' })
    }
    await assertSubmitRateLimit(db, {
      table: 'classificados_tentativas',
      tenantId: tenant.id,
      column: 'ip_hash',
      value: ipHash,
      where: { acao: 'cadastro' },
      max: LIMITE_CADASTROS + 1,
      failClosed: true,
      message: 'Muitas tentativas de cadastro. Tente novamente em alguns minutos.',
    })
  } else {
    logWarn('classificados.cadastro.sem_ip', { tenant: tenant.slug })
  }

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

  const contaJaExiste = () =>
    enviar(email, emailContaJaExiste({ nomeSite: tenant.name, urlEntrar: `${origem}/anunciar/entrar`, urlRecuperar: `${origem}/anunciar/recuperar-senha` }))
  const aceito = () => {
    setResponseStatus(event, 202)
    return { ok: true }
  }

  // Proprietário cadastrado pela equipe, com convite pendente: o signup abaixo trocaria o token do usuário e mataria
  // o link de "assumir conta" que ele ainda não abriu. Nem chega ao Auth.
  // Leitura que falha para aqui (503), como a gravação da tentativa acima. Tratar o erro como "não existe" (a
  // primeira versão) mandava ao signup justamente quem esta busca existe para proteger. O 503 não depende de o
  // e-mail existir, então não revela conta.
  const doTenant = await buscarAnunciantePorEmail(cru, tenant.id, email).catch((e) => {
    logWarn('classificados.cadastro.leitura_falhou', { tenant: tenant.slug, reason: errMessage(e) })
    throw createError({ statusCode: 503, statusMessage: 'Não foi possível concluir o cadastro agora. Tente novamente em instantes.' })
  })
  if (doTenant?.criadoPor) {
    await contaJaExiste()
    return aceito()
  }

  // Anunciante deste tenant que se cadastrou sozinho e tenta de novo (não achou a confirmação, esqueceu que já tinha
  // conta). O signup do Auth não serve aqui: para e-mail não confirmado ele devolve o usuário antigo, e a senha que a
  // pessoa acabou de digitar não vale depois de confirmar (ela não entra e não entende por quê). E, se o GoTrue
  // trocasse a senha, seria pior: quem digita o e-mail de outra pessoa definiria a senha que o dono confirmaria sem
  // saber. O link de recuperação resolve os dois: ao ser aberto confirma o e-mail, e a senha é escolhida por quem
  // tem a caixa de entrada. Conta já confirmada, ou ilegível, recebe o "você já tem conta" de sempre.
  if (doTenant) {
    try {
      const userId = await usuarioDoAnunciante(cru, tenant.id, doTenant.id)
      const { data: lido } = userId ? await db.auth.admin.getUserById(userId) : { data: null }
      const pendente = lido?.user && !lido.user.email_confirmed_at
      if (pendente) {
        const destinoSenha = `${origem}/anunciar/recuperar-senha`
        const { data, error } = await db.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: destinoSenha } })
        const link = error ? null : linkDeAcesso(destinoSenha, data?.properties)
        if (link) {
          await enviar(email, emailConcluirCadastroAnunciante({ nomeSite: tenant.name, link }))
          return aceito()
        }
        logError('classificados.cadastro.link_conclusao_falhou', { tenant: tenant.slug, reason: error?.message })
      }
    } catch (e) {
      logWarn('classificados.cadastro.conclusao_ilegivel', { tenant: tenant.slug, reason: errMessage(e) })
    }
    await contaJaExiste()
    return aceito()
  }

  const marco = marcoAntesDeCriar()
  const { data, error } = await db.auth.admin.generateLink({ type: 'signup', email, password: senha, options: { redirectTo: destino } })

  if (error) {
    if (emailJaRegistrado(error)) {
      await contaJaExiste()
      return aceito()
    }
    // Sem e-mail no log. Outros erros (senha fraca, falha do Auth) não dependem de o e-mail existir.
    logError('classificados.cadastro.auth_falhou', { tenant: tenant.slug, code: (error as { code?: string }).code, reason: error.message })
    if ((error as { code?: string }).code === 'weak_password') {
      await enviar(email, emailSenhaFraca({ nomeSite: tenant.name, urlCadastro: `${origem}/anunciar/cadastro` }))
      return aceito()
    }
    throw createError({ statusCode: 500, statusMessage: 'Não foi possível concluir o cadastro. Tente novamente.' })
  }

  const user = data?.user
  const link = linkDeAcesso(destino, data?.properties)
  if (!user) {
    logError('classificados.cadastro.link_ausente', { tenant: tenant.slug })
    throw createError({ statusCode: 500, statusMessage: 'Não foi possível concluir o cadastro. Tente novamente.' })
  }

  // Usuário que JÁ existia (não confirmado, de outro papel, ou anunciante gravado por uma chamada concorrente depois
  // da busca acima): nunca recebe linha, nome, WhatsApp nem aceite daqui, nunca é apagado, e o link que o Auth acabou
  // de gerar não sai daqui. O anunciante deste tenant que tenta de novo já foi tratado acima, com link de senha.
  if (!criadoNestaChamada(user, marco)) {
    await contaJaExiste()
    return aceito()
  }

  if (!link) {
    logError('classificados.cadastro.link_ausente', { tenant: tenant.slug })
    await desfazerUsuarioCriado(cru, tenant, user.id, null, 'classificados.cadastro')
    throw createError({ statusCode: 500, statusMessage: 'Não foi possível concluir o cadastro. Tente novamente.' })
  }

  try {
    await criarAnunciante(cru, tenant.id, {
      userId: user.id,
      nome,
      email,
      whatsapp,
      termosAceitosEm: new Date().toISOString(),
      criadoPor: null,
      consentimentoVerbalEm: null,
    })
  } catch (e) {
    // 23505 = outra chamada com o mesmo e-mail gravou a linha antes (cadastro em dobro, rajada). A conta é dela; a
    // resposta é a mesma de qualquer e-mail existente, para não virar sinal observável de fora.
    if ((e as { code?: string }).code === '23505') {
      await contaJaExiste()
      return aceito()
    }
    logError('classificados.cadastro.anunciante_falhou', { tenant: tenant.slug, code: (e as { code?: string }).code })
    await desfazerUsuarioCriado(cru, tenant, user.id, e, 'classificados.cadastro')
    throw createError({ statusCode: 500, statusMessage: 'Não foi possível concluir o cadastro. Tente novamente.' })
  }

  await enviar(email, emailConfirmarCadastroAnunciante({ nomeSite: tenant.name, link }))
  return aceito()
})
