import type { PropertyInput } from '~~/shared/models/property'
import { createProperty } from '~~/server/repositories/property.repository'
import { erroCodigoNovo } from '~~/shared/utils/property-code'

/**
 * Cria um imóvel.
 *
 * Service role porque `createProperty` termina lendo o imóvel completo de volta
 * (`select('*')` + `getPropertyById`), para devolver o modelo com os campos
 * internos que a tela acabou de gravar. Pelo client do usuário isso falharia
 * desde a 0031, que fechou essas colunas para `authenticated`.
 *
 * ⚠️ Sem RLS. O `tenant.id` do `requireTenantMember` é gravado na linha e usado
 * em todo filtro subsequente — é o que mantém o imóvel dentro da imobiliária
 * certa. Nunca aceitar tenant do body.
 */
export default defineEventHandler(async (event) => {
  const { tenant, user } = await requireTenantMember(event)
  const body = await readBody<PropertyInput>(event)
  assertPropertyInput(body)
  const erroCodigo = erroCodigoNovo(body.code)
  if (erroCodigo) throw createError({ statusCode: 422, statusMessage: erroCodigo })

  // Alinha o bairro ao canônico da imobiliária (alias, grafia já usada) e
  // recusa título de anúncio ou rua no campo. Ver `canonizarBairroDoCadastro`.
  body.neighborhood = await canonizarBairroDoCadastro(serviceSupabase(), tenant.id, body.neighborhood)

  const property = await createProperty(serviceSupabase(), tenant.id, body, user.id)
  await invalidateTenantCache(tenant.id)
  return property
})
