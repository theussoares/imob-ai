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
import { areaClienteAtiva } from '~~/server/utils/entitlement'
import { escopo } from '~~/server/utils/gestao-locacao-servico'
import { remetenteDoTenant } from '~~/server/utils/mail-sender'
import { enviarEmail } from '~~/server/utils/mailer'
import { portalOrigin, urlContratoPortal, urlDefinirSenha } from '~~/server/utils/portal-origin'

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
  convidar: (input: PortalUserInput, destino: { locacaoId: string; papel: PapelPortal }) => Promise<{ cliente: PortalUser; emailEnviado: boolean; motivoFalha: 'nao_configurado' | 'provedor' | null }>
  /** Aviso sem token para quem já tem conta: entra com a senha que já usa. `false` = não saiu. */
  avisarAcesso: (c: { nome: string; email: string; locacaoId: string; papel: PapelPortal }) => Promise<boolean>
  /** O tenant tem a Área do Cliente contratada (entitlement `portal`)? Lê `tenant_features`, por isso entra por aqui. */
  portalAtivo: (tenantId: string) => Promise<boolean>
}

/** GET e DELETE só precisam do entitlement; o padrão é o real. */
type DepsEntitlement = Pick<DepsPortal, 'portalAtivo'>
const ENTITLEMENT_REAL: DepsEntitlement = { portalAtivo: areaClienteAtiva }

export interface ResultadoLiberacao {
  acessos: AcessoPessoa[]
  /** O vínculo vale mesmo com `false`: o operador precisa saber que o cliente não foi avisado. */
  emailEnviado: boolean
  motivoFalha: string | null
}

const MSG_ORFAO = 'Esta pessoa não está mais na locação.'
const MSG_AVISO_FALHOU = 'O acesso foi liberado, mas o e-mail não foi enviado.'
const MSG_REVOGAR_ANTES = 'Revogue o acesso antigo desta posição antes de liberar esta pessoa.'
const MOTIVO_CONVITE = {
  nao_configurado: 'O acesso foi liberado, mas o envio de e-mail não está configurado na plataforma.',
  provedor: 'O acesso foi liberado, mas o provedor recusou o e-mail. Tente reenviar em instantes.',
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
    portalAtivo: areaClienteAtiva,
    async convidar(input, destino) {
      const { origem, remetente } = await contexto()
      return convidarClientePortal(ctx.db, ctx.membro.tenantId, remetente, input, urlDefinirSenha(origem), urlContratoPortal(origem, destino.locacaoId, destino.papel))
    },
    async avisarAcesso({ nome, email, locacaoId, papel }) {
      const { origem, remetente } = await contexto()
      const corpo = emailAcessoLiberado({ nomeCliente: nome, nomeImobiliaria: remetente.nome, urlPortal: urlContratoPortal(origem, locacaoId, papel) })
      return (await enviarEmail({ para: email, assunto: corpo.assunto, html: corpo.html, texto: corpo.texto, remetente })).enviado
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

/**
 * O vínculo é da POSIÇÃO (`pessoa_ref`), mas dá acesso à PESSOA que recebeu o convite. Se a
 * pessoa saiu da locação, ou outra passou a ocupar a posição, o vínculo continua valendo no
 * banco: por isso ele aparece à parte, revogável, em vez de sumir da tela e seguir dando acesso.
 *
 * Locatário e locador não mudam de posição, então trocar o e-mail deles é o mesmo cliente
 * (Review Focus 5). Fiador é posição em array: o mesmo e-mail é a única prova de que é a
 * mesma pessoa depois de remover ou reordenar.
 */
function ehOrfao(ref: PessoaRef, pessoa: Pessoa | undefined, cliente: PortalUser | undefined): boolean {
  if (!pessoa) return true
  if (!ref.startsWith('fiador') || !cliente) return false
  return emailDe(pessoa) !== (cliente.email ?? '').toLowerCase()
}

async function montar(ctx: ContextoGestao, locacao: Awaited<ReturnType<typeof carregar>>): Promise<AcessoPessoa[]> {
  const tenantId = ctx.membro.tenantId
  const vinculos = await listarVinculosDaLocacao(ctx.db, tenantId, locacao.id)
  const clientes = new Map((await listarClientesPorIds(ctx.db, tenantId, vinculos.map((v) => v.portalUserId))).map((c) => [c.id, c]))
  const pessoas = pessoasDaLocacao(locacao)

  const orfaos = vinculos.filter((v) => ehOrfao(v.pessoaRef, pessoas.find((p) => p.ref === v.pessoaRef)?.pessoa, clientes.get(v.portalUserId)))
  const linhas = pessoas.map(({ ref, pessoa }): AcessoPessoa => {
    const vinculo = vinculos.find((v) => v.pessoaRef === ref && !orfaos.includes(v))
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
  const deOrfaos = orfaos.map((v): AcessoPessoa => {
    const cliente = clientes.get(v.portalUserId)
    return { pessoaRef: v.pessoaRef, papel: v.papel, nome: cliente?.name ?? '', email: cliente?.email ?? null, vinculoId: v.id, motivoBloqueio: MSG_ORFAO }
  })
  return [...linhas, ...deOrfaos]
}

const MSG_PORTAL_INATIVO = 'A Área do Cliente não está ativa para esta imobiliária.'

/**
 * `requireGestaoMember` só confere o recurso `gestao`. Sem esta checagem, um membro com `convidar`
 * num tenant sem `portal` criaria conta, vínculo e e-mail chamando a API direto.
 * A condição é o ENTITLEMENT (`areaClienteAtiva`), e não `tenant.portalEnabled`: este é o interruptor do
 * LINK no site público. O portal funciona por entitlement (a RLS lê `tenant_features`), então quem
 * contratou e escondeu o link ainda precisa poder convidar.
 * Vem DEPOIS da permissão e ANTES de tocar o banco.
 */
async function exigirPortalLigado(ctx: ContextoGestao, d: DepsEntitlement): Promise<void> {
  if (!(await d.portalAtivo(ctx.membro.tenantId))) throw createError({ statusCode: 403, statusMessage: MSG_PORTAL_INATIVO })
}

export async function listarAcessos(ctx: ContextoGestao, locacaoId: string, d: DepsEntitlement = ENTITLEMENT_REAL): Promise<AcessoPessoa[]> {
  exigirPermissao(ctx, 'convidar')
  // Sem entitlement ninguém tem nem pode ter acesso: lista vazia, não erro (a tela só esconde o controle).
  if (!(await d.portalAtivo(ctx.membro.tenantId))) return []
  return montar(ctx, await carregar(ctx, locacaoId))
}

export async function liberarAcesso(ctx: ContextoGestao, locacaoId: string, pessoaRef: PessoaRef, deps?: DepsPortal): Promise<ResultadoLiberacao> {
  exigirPermissao(ctx, 'convidar')
  const d = deps ?? depsReais(ctx)
  await exigirPortalLigado(ctx, d)
  const locacao = await carregar(ctx, locacaoId)
  const tenantId = ctx.membro.tenantId
  const pessoa = pessoasDaLocacao(locacao).find((p) => p.ref === pessoaRef)?.pessoa
  if (!pessoa) throw createError({ statusCode: 404, statusMessage: 'Pessoa não encontrada nesta locação.' })

  // Antes de convidar: recusar depois deixaria conta criada e e-mail enviado sem vínculo.
  const atuais = await listarVinculosDaLocacao(ctx.db, tenantId, locacao.id)
  const naPosicao = atuais.find((v) => v.pessoaRef === pessoaRef)
  if (naPosicao) {
    // O unique é por posição: vínculo órfão (outra pessoa ocupa `fiador:n`) também barraria o
    // insert, e dizer «já tem acesso» seria enganoso — a pessoa nova não tem.
    const [dono] = await listarClientesPorIds(ctx.db, tenantId, [naPosicao.portalUserId])
    throw createError({ statusCode: 409, statusMessage: ehOrfao(pessoaRef, pessoa, dono) ? MSG_REVOGAR_ANTES : 'Esta pessoa já tem acesso à Área do Cliente.' })
  }
  const email = emailDe(pessoa)
  if (!email) throw createError({ statusCode: 422, statusMessage: MSG_SEM_EMAIL })

  const existente = await buscarClientePorEmail(ctx.db, tenantId, email)
  const papel = papelDaPessoa(pessoaRef)

  let cliente: PortalUser
  let emailEnviado = true
  let motivoFalha: string | null = null
  if (existente?.userId) {
    // Já tem conta neste tenant: convidar de novo geraria link de senha para quem já tem
    // senha (ver a nota em `convidarClientePortal`). Só o aviso, sem token.
    cliente = existente
    try {
      emailEnviado = await d.avisarAcesso({ nome: cliente.name, email, locacaoId: locacao.id, papel })
    } catch (e) {
      // O vínculo vale sem o e-mail; a pessoa entra com a conta que já tem.
      emailEnviado = false
      logWarn('gestao.portal_aviso_falhou', { tenant: tenantId, reason: errMessage(e) })
    }
    if (!emailEnviado) motivoFalha = MSG_AVISO_FALHOU
  } else {
    // Sem cadastro, ou cadastro sem acesso (0050): o convite cria/liga a conta e avisa.
    const r = await d.convidar({ name: pessoa.nome, email, doc: pessoa.cpf?.trim() || null, phone: pessoa.telefone?.trim() || null }, { locacaoId: locacao.id, papel })
    cliente = r.cliente
    emailEnviado = r.emailEnviado
    if (!emailEnviado) motivoFalha = MOTIVO_CONVITE[r.motivoFalha ?? 'provedor']
  }

  const criado = await criarVinculo(ctx.db, tenantId, {
    locacaoId: locacao.id,
    papel,
    pessoaRef,
    portalUserId: cliente.id,
    criadoPor: ctx.membro.userId,
  })
  if (criado === 'duplicado') throw createError({ statusCode: 409, statusMessage: 'Esta pessoa já tem acesso à Área do Cliente.' })

  await registrarEvento(ctx.db, tenantId, { atorUserId: ctx.membro.userId, atorNome: ctx.membro.nome, acao: 'portal.liberar', alvoTipo: 'locacao', alvoId: locacao.id })
  return { acessos: await montar(ctx, locacao), emailEnviado, motivoFalha }
}

export async function revogarAcesso(ctx: ContextoGestao, locacaoId: string, vinculoId: string, d: DepsEntitlement = ENTITLEMENT_REAL): Promise<AcessoPessoa[]> {
  exigirPermissao(ctx, 'convidar')
  await exigirPortalLigado(ctx, d)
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
