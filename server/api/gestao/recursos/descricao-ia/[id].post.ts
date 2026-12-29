import { permissoesImovel } from '~~/layers/gestao/domain/imoveis-acoes'
import { descricaoIaAtiva } from '~~/server/utils/entitlement'
import { anthropicClient, gerarTexto } from '~~/server/utils/ai'
import { sanitizarEntradaDescricao } from '~~/server/utils/descricao-prompt'
import { gerarDescricao } from '~~/server/utils/gerar-descricao'
import {
  concluirGeracao,
  contarNoMes,
  marcarFalha,
  reservarGeracao,
} from '~~/server/repositories/ai-generation.repository'
import { getPropertyById } from '~~/server/repositories/property.repository'
import { getAiTone } from '~~/server/repositories/tenant.repository'
import { requireGestaoMember } from '~~/server/utils/gestao-auth'

/**
 * Gera ou reescreve a descrição de um imóvel pelo painel de gestão.
 *
 * Irmão de `/api/admin/properties/[id]/descricao`, e carrega a mesma trava: este
 * endpoint NÃO grava a descrição. Devolve o texto; quem salva é o `PUT` do
 * imóvel, depois que a pessoa leu. É a defesa contra publicidade enganosa (a IA
 * pode inventar atributo a partir da foto) e só vale enquanto não existir
 * caminho que publique sem revisão humana.
 *
 * Por que um endpoint próprio, e não reaproveitar o do /admin: aquele abre por
 * `requireTenantMember` (`tenant_members`), e quem usa o gestão — corretor,
 * recepção — não herda o /admin. Aqui a identidade é `gestao_members`. A cota, o
 * entitlement e a ordem das guardas são os mesmos, porque moram em
 * `gerar-descricao.ts` e `entitlement.ts`.
 *
 * Permissão: a mesma do cadastro. Imóvel novo exige `criar`; existente, `editar`.
 * O vistoriador fica fora (nem vê o cadastro). Imóvel de outra imobiliária é 404.
 */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  const tenantId = ctx.tenant.id

  const perm = permissoesImovel(ctx.matriz, ctx.sessao)
  if (!perm.ver) throw createError({ statusCode: 403, statusMessage: 'Você não tem acesso ao cadastro de imóveis.' })

  // Entitlement antes de tocar no imóvel: sem o recurso contratado, nada aqui
  // confirma sequer que o id existe.
  if (!(await descricaoIaAtiva(tenantId))) {
    throw createError({
      statusCode: 403,
      statusMessage: 'A descrição por IA não está contratada para esta imobiliária.',
    })
  }

  const bruto = getRouterParam(event, 'id') ?? ''
  const propertyId = bruto === 'novo' ? null : idDeRota(bruto, 'Imóvel')

  if (propertyId ? !perm.editar : !perm.criar) {
    throw createError({ statusCode: 403, statusMessage: 'Você não pode alterar este imóvel.' })
  }

  const db = serviceSupabase()

  // Tenant do contexto, nunca do body: aceitar `tenantId` do request deixaria
  // qualquer membro gerar descrição no acervo de outra imobiliária.
  if (propertyId) {
    const existente = await getPropertyById(db, tenantId, propertyId)
    if (!existente) throw createError({ statusCode: 404, statusMessage: 'Imóvel não encontrado.' })
  }

  const config = useRuntimeConfig()
  const entrada = sanitizarEntradaDescricao(
    await readBody(event),
    segredoDeRuntime(config.public.supabaseUrl, 'SUPABASE_URL'),
  )
  const tom = await getAiTone(db, tenantId)

  return gerarDescricao(
    {
      reservarGeracao: (opts) => reservarGeracao(db, opts),
      concluirGeracao: (id, tid, dados) => concluirGeracao(db, id, tid, dados),
      marcarFalha: (id, tid) => marcarFalha(db, id, tid),
      contarNoMes: (tid, kind) => contarNoMes(db, tid, kind),
      gerarTexto,
      anthropicClient,
    },
    {
      tenantId,
      userId: ctx.membro.userId,
      propertyId,
      entrada,
      tom,
      model: config.aiModel,
    },
  )
})
