import type { Pessoa } from '~~/layers/gestao/domain/types'
import type { PortalUser, PortalUserInput } from '~~/shared/models/portal'
import type { PapelPortal } from '~~/shared/models/portal-gestao'
import { ehUuid } from '~~/server/mappers/gestao-locacao'
import { papelDaPessoa, type PessoaRef } from '~~/server/mappers/gestao-portal-vinculo'
import { registrarEvento } from '~~/server/repositories/gestao-evento.repository'
import { buscarLocacao } from '~~/server/repositories/gestao-locacao.repository'
import {
  buscarClientePorEmail,
  criarVinculo,
  listarClientesPorIds,
  listarVinculosDaLocacao,
  removerVinculo,
} from '~~/server/repositories/gestao-portal-vinculo.repository'
import { convidarClientePortal } from '~~/server/repositories/portal-invite.repository'
import { emailAcessoLiberado } from '~~/server/utils/email-templates'
import { exigirPermissao, type ContextoGestao } from '~~/server/utils/gestao-auth'
import { escopo } from '~~/server/utils/gestao-locacao-servico'
import { remetenteDoTenant } from '~~/server/utils/mail-sender'
import { enviarEmail } from '~~/server/utils/mailer'
import { portalOrigin, urlDefinirSenha, urlLoginPortal } from '~~/server/utils/portal-origin'

/**
 * Libera e revoga a Área do Cliente por PESSOA da locação (locatário, locador, fiadores),
 * a partir do /gestao. `tenant_id` sai de `ctx.membro`, nunca do corpo; a pessoa é
 * resolvida sobre a locação carregada com o escopo do corretor — locação alheia é 404.
 */

export interface AcessoPessoa {
  pessoaRef: PessoaRef
  papel: PapelPortal
  nome: string
  email: string | null
  vinculoId: string | null
  motivoBloqueio: string | null
}

/**
 * As duas saídas de rede entram por parâmetro. Convidar cria conta no Auth e manda
 * e-mail, e o teste não pode depender de nenhum dos dois; o par real vem de `depsReais`.
 */
export interface DepsPortal {
  convidar: (input: PortalUserInput) => Promise<{ cliente: PortalUser }>
  /** Aviso sem token para quem já tem conta: entra com a senha que já usa. */
  avisarAcesso: (c: { nome: string; email: string }) => Promise<void>
}

const MSG_SEM_EMAIL = 'Cadastre o e-mail para liberar o acesso.'
const naoEncontrada = () => createError({ statusCode: 404, statusMessage: 'Locação não encontrada.' })

function depsReais(ctx: ContextoGestao): DepsPortal {
  const { tenant } = ctx
  // Só resolvido quando alguém convida de fato: origem e remetente leem o banco.
  const contexto = async () => ({
    origem: await portalOrigin(ctx.db, tenant),
    remetente: { nome: tenant.name, endereco: await remetenteDoTenant(tenant), replyTo: tenant.email },
  })
  return {
    async convidar(input) {
      const { origem, remetente } = await contexto()
      return convidarClientePortal(ctx.db, ctx.membro.tenantId, remetente, input, urlDefinirSenha(origem), urlLoginPortal(origem))
    },
    async avisarAcesso({ nome, email }) {
      const { origem, remetente } = await contexto()
      const corpo = emailAcessoLiberado({ nomeCliente: nome, nomeImobiliaria: remetente.nome, urlPortal: urlLoginPortal(origem) })
      await enviarEmail({ para: email, assunto: corpo.assunto, html: corpo.html, texto: corpo.texto, remetente })
    },
  }
}

/** As pessoas que podem ter acesso, na ordem da tela. Fiador só existe se a garantia o lista. */
function pessoasDaLocacao(l: { locatario: Pessoa; locador: Pessoa; garantia?: { fiadores?: Pessoa[] } }): { ref: PessoaRef; pessoa: Pessoa }[] {
  const fiadores = (l.garantia?.fiadores ?? []).slice(0, 3).map((pessoa, i) => ({ ref: `fiador:${i}` as PessoaRef, pessoa }))
  return [{ ref: 'locatario', pessoa: l.locatario }, { ref: 'locador', pessoa: l.locador }, ...fiadores]
}

const emailDe = (p: Pessoa): string => (p.email ?? '').trim().toLowerCase()

async function carregar(ctx: ContextoGestao, locacaoId: string) {
  exigirPermissao(ctx, 'convidar')
  const item = await buscarLocacao(ctx.db, ctx.membro.tenantId, locacaoId, escopo(ctx))
  if (!item) throw naoEncontrada()
  return item.locacao
}

async function montar(ctx: ContextoGestao, locacao: Awaited<ReturnType<typeof carregar>>): Promise<AcessoPessoa[]> {
  const tenantId = ctx.membro.tenantId
  const vinculos = await listarVinculosDaLocacao(ctx.db, tenantId, locacao.id)
  const clientes = new Map((await listarClientesPorIds(ctx.db, tenantId, vinculos.map((v) => v.portalUserId))).map((c) => [c.id, c]))

  return pessoasDaLocacao(locacao).map(({ ref, pessoa }) => {
    const vinculo = vinculos.find((v) => v.pessoaRef === ref)
    // Com vínculo, o que vale é a conta que recebeu o acesso: o e-mail da locação pode ter
    // sido trocado depois, e mostrar o novo faria parecer que o acesso migrou com ele.
    const cliente = vinculo ? clientes.get(vinculo.portalUserId) : undefined
    const email = cliente ? cliente.email : emailDe(pessoa) || null
    return {
      pessoaRef: ref,
      papel: papelDaPessoa(ref),
      nome: cliente?.name ?? pessoa.nome,
      email,
      vinculoId: vinculo?.id ?? null,
      motivoBloqueio: vinculo || email ? null : MSG_SEM_EMAIL,
    }
  })
}

export async function listarAcessos(ctx: ContextoGestao, locacaoId: string): Promise<AcessoPessoa[]> {
  return montar(ctx, await carregar(ctx, locacaoId))
}

export async function liberarAcesso(ctx: ContextoGestao, locacaoId: string, pessoaRef: PessoaRef, deps?: DepsPortal): Promise<AcessoPessoa[]> {
  const locacao = await carregar(ctx, locacaoId)
  const tenantId = ctx.membro.tenantId
  const pessoa = pessoasDaLocacao(locacao).find((p) => p.ref === pessoaRef)?.pessoa
  if (!pessoa) throw createError({ statusCode: 404, statusMessage: 'Pessoa não encontrada nesta locação.' })

  // Antes de convidar: recusar depois deixaria conta criada e e-mail enviado sem vínculo.
  const atuais = await listarVinculosDaLocacao(ctx.db, tenantId, locacao.id)
  if (atuais.some((v) => v.pessoaRef === pessoaRef)) {
    throw createError({ statusCode: 409, statusMessage: 'Esta pessoa já tem acesso à Área do Cliente.' })
  }
  const email = emailDe(pessoa)
  if (!email) throw createError({ statusCode: 422, statusMessage: MSG_SEM_EMAIL })

  const d = deps ?? depsReais(ctx)
  const existente = await buscarClientePorEmail(ctx.db, tenantId, email)

  let cliente: PortalUser
  if (existente?.userId) {
    // Já tem conta neste tenant: convidar de novo geraria link de senha para quem já tem
    // senha (ver a nota em `convidarClientePortal`). Só o aviso, sem token.
    cliente = existente
    try {
      await d.avisarAcesso({ nome: cliente.name, email })
    } catch (e) {
      // O vínculo vale sem o e-mail; a pessoa entra com a conta que já tem.
      logWarn('gestao.portal_aviso_falhou', { tenant: tenantId, reason: errMessage(e) })
    }
  } else {
    // Sem cadastro, ou cadastro sem acesso (0050): o convite cria/liga a conta e avisa.
    cliente = (await d.convidar({ name: pessoa.nome, email, doc: pessoa.cpf?.trim() || null, phone: pessoa.telefone?.trim() || null })).cliente
  }

  const criado = await criarVinculo(ctx.db, tenantId, {
    locacaoId: locacao.id,
    papel: papelDaPessoa(pessoaRef),
    pessoaRef,
    portalUserId: cliente.id,
    criadoPor: ctx.membro.userId,
  })
  if (criado === 'duplicado') throw createError({ statusCode: 409, statusMessage: 'Esta pessoa já tem acesso à Área do Cliente.' })

  await registrarEvento(ctx.db, tenantId, { atorUserId: ctx.membro.userId, atorNome: ctx.membro.nome, acao: 'portal.liberar', alvoTipo: 'locacao', alvoId: locacao.id })
  return montar(ctx, locacao)
}

export async function revogarAcesso(ctx: ContextoGestao, locacaoId: string, vinculoId: string): Promise<AcessoPessoa[]> {
  exigirPermissao(ctx, 'convidar')
  if (!ehUuid(vinculoId)) throw createError({ statusCode: 404, statusMessage: 'Acesso não encontrado.' })
  const locacao = await carregar(ctx, locacaoId)
  const tenantId = ctx.membro.tenantId
  // Só o vínculo: o `portal_user` pode ter outros contratos, e o cadastro é da imobiliária.
  if (!(await removerVinculo(ctx.db, tenantId, locacao.id, vinculoId))) {
    throw createError({ statusCode: 404, statusMessage: 'Acesso não encontrado.' })
  }
  await registrarEvento(ctx.db, tenantId, { atorUserId: ctx.membro.userId, atorNome: ctx.membro.nome, acao: 'portal.revogar', alvoTipo: 'locacao', alvoId: locacao.id })
  return montar(ctx, locacao)
}
