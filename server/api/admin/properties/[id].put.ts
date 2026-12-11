import type { PropertyInput } from '~~/shared/models/property'
import { getPropertyById, updateProperty } from '~~/server/repositories/property.repository'
import { erroCodigoNovo } from '~~/shared/utils/property-code'

/**
 * Atualiza um imóvel.
 *
 * Service role porque `updateProperty` termina em `getPropertyById`, que lê o
 * imóvel completo — com as colunas internas que a 0031 fechou para
 * `authenticated`.
 *
 * ⚠️ Sem RLS. Os dois filtros dentro de `updateProperty` (`tenant_id` e `id`)
 * são a única barreira: sem o de tenant, um id descoberto permitiria editar
 * imóvel de outra imobiliária. `tenant` vem de `requireTenantMember`.
 *
 * A trava de concorrência (`expectedUpdatedAt`) não muda de comportamento —
 * `updated_at` está entre as colunas públicas.
 */
export default defineEventHandler(async (event) => {
  const { tenant, user } = await requireTenantMember(event)
  const id = idDeRota(getRouterParam(event, 'id'))
  // `expectedUpdatedAt` viaja no body mas NÃO faz parte do PropertyInput: é a
  // versão que a tela carregou, usada só como condição do update. Fica fora do
  // tipo de propósito, para nunca ser confundido com campo gravável.
  const body = await readBody<PropertyInput & { expectedUpdatedAt?: string | null }>(event)
  assertPropertyInput(body)

  // Código legado ("LC 012") continua aceito enquanto não mudar: é o
  // `ListingID` do feed, e recusar a edição obrigaria a renomear (duplicando o
  // anúncio nos portais) só para trocar um preço. Código alterado segue o padrão.
  const atual = await getPropertyById(serviceSupabase(), tenant.id, id)
  if (atual && atual.code !== body.code) {
    const erroCodigo = erroCodigoNovo(body.code)
    if (erroCodigo) throw createError({ statusCode: 422, statusMessage: erroCodigo })
  }

  // Alinha o bairro ao canônico da imobiliária (alias, grafia já usada) e
  // recusa título de anúncio ou rua no campo. Ver `canonizarBairroDoCadastro`.
  body.neighborhood = await canonizarBairroDoCadastro(serviceSupabase(), tenant.id, body.neighborhood)

  const property = await updateProperty(
    serviceSupabase(),
    tenant.id,
    id,
    body,
    body.expectedUpdatedAt,
    user.id,
  )
  await invalidateTenantCache(tenant.id)
  return property
})
