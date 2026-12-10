import type { Locacao } from '~~/layers/gestao/domain/types'
import type { CorpoEmail } from '~~/server/utils/email-templates'
import { emailBoletoDisponivel, emailComprovanteAceito, emailPagamentoRegistrado, emailComprovanteRecusado } from '~~/server/utils/email-templates'
import { listarClientesPorIds, listarVinculosDaLocacao } from '~~/server/repositories/gestao-portal-vinculo.repository'
import type { ContextoGestao } from '~~/server/utils/gestao-auth'
import { areaClienteAtiva } from '~~/server/utils/entitlement'
import { enviarEmail, type Remetente } from '~~/server/utils/mailer'
import { remetenteDoTenant } from '~~/server/utils/mail-sender'
import { portalOrigin } from '~~/server/utils/portal-origin'

/**
 * Avisos por e-mail ao cliente inquilino quando o PAINEL age sobre a cobrança dele:
 * anexar boleto, aceitar e recusar comprovante. Chamado por `agir` depois que a
 * gravação deu certo.
 *
 * Três decisões que não se deduzem do código:
 *
 * - **Nunca lança.** O aviso é cortesia; a ação já valeu. Se falhasse para cima, o operador
 *   veria erro numa ação gravada, repetiria e tomaria 409. A falha vai para
 *   `logError('portal.aviso')`, sem texto do provedor na resposta.
 * - **`await`, não promessa solta.** Na Vercel a função congela quando a resposta sai; um
 *   envio sem `await` morre no meio. O custo é o operador esperar o provedor, e o volume
 *   (um inquilino, às vezes dois) torna isso aceitável.
 * - **Só as ações do painel.** O cliente agindo pelo portal (`portal-arquivos.ts`) não
 *   passa por aqui: avisar a pessoa do que ela mesma acabou de fazer seria ruído.
 */

export interface DepsAviso {
  /** Mesma checagem do código de acesso (`areaClienteAtiva`): portal desligado = ninguém tem acesso, então ninguém é avisado. */
  portalAtivo: (tenantId: string) => Promise<boolean>
  enviar: (para: string, corpo: CorpoEmail, remetente: Remetente, etiquetas?: Record<string, string>) => Promise<unknown>
  origem: (ctx: ContextoGestao) => Promise<string>
  remetente: (ctx: ContextoGestao) => Promise<Remetente>
}

export const DEPS_AVISO_REAIS: DepsAviso = {
  portalAtivo: areaClienteAtiva,
  enviar: (para, c, remetente, etiquetas) => enviarEmail({ para, assunto: c.assunto, html: c.html, texto: c.texto, remetente, etiquetas }),
  origem: (ctx) => portalOrigin(ctx.db, ctx.tenant),
  remetente: async (ctx) => ({ nome: ctx.tenant.name, endereco: await remetenteDoTenant(ctx.tenant), replyTo: ctx.tenant.email }),
}

/** AAAA-MM -> MM/AAAA */
const competenciaBr = (c: string): string => c.replace(/^(\d{4})-(\d{2})$/, '$2/$1')
/** AAAA-MM-DD -> DD/MM/AAAA */
const dataBr = (d: string): string => d.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1')

type Base = { nomeImobiliaria: string; link: string }
interface Dados { cobrancaId?: unknown; comprovanteId?: unknown }

/** Monta o e-mail da ação, ou `null` quando ela não tem aviso (ou o estado não é o esperado). */
function montar(acao: string, antes: Locacao, depois: Locacao, dados: Dados) {
  const cobrancaId = String(dados.cobrancaId ?? '')
  const nova = depois.cobrancas?.find((c) => c.id === cobrancaId)
  if (!nova) return null
  const competencia = competenciaBr(nova.competencia)

  if (acao === 'anexarBoleto') {
    // Sem boleto gravado não há o que avisar; o mesmo boleto reanexado não é novidade para o cliente.
    if (!nova.boleto) return null
    return (nomeCliente: string, base: Base) => emailBoletoDisponivel({ ...base, nomeCliente, competencia, vencimento: dataBr(nova.vencimento) })
  }

  if (acao === 'aceitarComprovanteCliente' || acao === 'recusarComprovanteCliente') {
    const id = String(dados.comprovanteId ?? '')
    const era = antes.cobrancas?.find((c) => c.id === cobrancaId)?.comprovantesCliente?.find((x) => x.id === id)
    const agora = nova.comprovantesCliente?.find((x) => x.id === id)
    // Só quando o comprovante saiu de «pendente» nesta ação: conferido antes, não há decisão nova a contar.
    if (era?.estado !== 'pendente' || !agora) return null
    if (acao === 'aceitarComprovanteCliente') {
      if (agora.estado !== 'aceito') return null
      // «Confirmado» só com a cobrança quitada (`pago`, o critério do domínio). O aceite parcial é comum:
      // pagar o nominal depois do vencimento deixa multa e juros em aberto, e dizer «confirmado» ali
      // faria o cliente achar que não deve mais nada.
      if (!nova.pago) return (nomeCliente: string, base: Base) => emailPagamentoRegistrado({ ...base, nomeCliente, competencia })
      return (nomeCliente: string, base: Base) => emailComprovanteAceito({ ...base, nomeCliente, competencia })
    }
    if (agora.estado !== 'recusado' || !agora.motivo) return null
    const motivo = agora.motivo
    return (nomeCliente: string, base: Base) => emailComprovanteRecusado({ ...base, nomeCliente, competencia, motivo })
  }
  return null
}

/**
 * Os inquilinos desta locação com cadastro ativo e e-mail. Vem do vínculo (e não do e-mail
 * digitado na locação) porque só o vínculo prova que a pessoa tem acesso ao portal; o mesmo
 * cliente em duas posições entra uma vez só, para não receber o aviso em dobro.
 */
export async function inquilinosParaAviso(ctx: ContextoGestao, locacaoId: string): Promise<{ portalUserId: string; nome: string; email: string }[]> {
  const tenantId = ctx.membro.tenantId
  const vinculos = await listarVinculosDaLocacao(ctx.db, tenantId, locacaoId)
  const ids = [...new Set(vinculos.filter((v) => v.papel === 'inquilino').map((v) => v.portalUserId))]
  if (!ids.length) return []
  const clientes = await listarClientesPorIds(ctx.db, tenantId, ids)
  const vistos = new Set<string>()
  const saida: { portalUserId: string; nome: string; email: string }[] = []
  for (const c of clientes) {
    const email = (c.email ?? '').trim()
    if (!c.active || !email || vistos.has(c.id)) continue
    vistos.add(c.id)
    saida.push({ portalUserId: c.id, nome: c.name, email })
  }
  return saida
}

export async function avisarCliente(
  ctx: ContextoGestao,
  acao: string,
  antes: Locacao,
  depois: Locacao,
  dados: unknown,
  deps: DepsAviso = DEPS_AVISO_REAIS,
): Promise<void> {
  try {
    if (acao !== 'anexarBoleto' && acao !== 'aceitarComprovanteCliente' && acao !== 'recusarComprovanteCliente') return
    // Antes de qualquer ida ao banco: só vale o trabalho se a ação produziu algo a contar.
    const montador = montar(acao, antes, depois, (dados && typeof dados === 'object' ? dados : {}) as Dados)
    if (!montador) return

    if (!(await deps.portalAtivo(ctx.membro.tenantId))) return
    const para = await inquilinosParaAviso(ctx, depois.id)
    if (!para.length) return
    const origem = await deps.origem(ctx)
    const remetente = await deps.remetente(ctx)
    const base = { nomeImobiliaria: remetente.nome, link: `${origem}/area-cliente/financeiro` }
    for (const p of para) {
      // Um endereço que falha não impede os demais; o log leva a ação e a locação, nunca o e-mail do cliente.
      try {
        await deps.enviar(p.email, montador(p.nome, base), remetente)
      } catch (e) {
        logError('portal.aviso', { acao, locacao: depois.id, etapa: 'envio', reason: errMessage(e) })
      }
    }
  } catch (e) {
    logError('portal.aviso', { acao, locacao: depois.id, etapa: 'preparo', reason: errMessage(e) })
  }
}
