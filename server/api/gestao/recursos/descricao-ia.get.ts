import { descricaoIaAtiva } from '~~/server/utils/entitlement'
import { requireGestaoMember } from '~~/server/utils/gestao-auth'
import { contarNoMes } from '~~/server/repositories/ai-generation.repository'
import { getAiTone } from '~~/server/repositories/tenant.repository'
import { saldoMensalDescricao } from '~~/shared/models/ai-generation'

/**
 * A descrição por IA está contratada para esta imobiliária, quanto resta do mês e
 * em que tom ela escreve? Uma chamada só, no momento em que o formulário de
 * imóvel abre, para o bloco já nascer com o saldo e o tom na tela — o /admin
 * precisava de três.
 *
 * Mesma escolha de `recursos/vistorias`: autenticado, sem cache (o suporte liga
 * o recurso e tem de valer na hora). Não é o controle de acesso: o POST de
 * geração repete a checagem. Sem o recurso devolve só `{ ativo: false }`; a
 * contagem de consumo não é assunto de quem não contratou.
 */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  setHeader(event, 'Cache-Control', 'no-store')
  if (!(await descricaoIaAtiva(ctx.tenant.id))) return { ativo: false as const }

  const db = serviceSupabase()
  const [usadas, tom] = await Promise.all([contarNoMes(db, ctx.tenant.id, 'descricao'), getAiTone(db, ctx.tenant.id)])
  return { ativo: true as const, restantes: saldoMensalDescricao(usadas).restantes, tom }
})
