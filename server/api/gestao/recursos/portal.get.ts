import { areaClienteAtiva } from '~~/server/utils/entitlement'

/**
 * A Área do Cliente está contratada para a imobiliária do membro? O /gestao pergunta antes de mostrar
 * «Liberar Área do Cliente» na locação.
 *
 * Autenticado (`requireGestaoMember`) de propósito: o entitlement é informação comercial e não pode
 * ser distinguível de fora. Um endpoint público (versão anterior, em `/api/recursos`) o entregava a
 * qualquer visitante. Também não é `tenant.portalEnabled`, que é só o interruptor do LINK no site.
 *
 * Sem cache: o interruptor tem que valer na hora em que o suporte liga. Não é o controle de acesso (o
 * servidor de acesso repete a checagem em GET/POST/DELETE); serve para a tela não oferecer o que falharia.
 */
export default defineEventHandler(async (event) => {
  const ctx = await requireGestaoMember(event)
  setHeader(event, 'Cache-Control', 'no-store')
  return { ativo: await areaClienteAtiva(ctx.membro.tenantId) }
})
