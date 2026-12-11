import { marcaCurta } from '~~/shared/utils/marca'

/** Marca curta da imobiliária para título e og (ver `marcaCurta`). Vazio sem tenant. */
export function useMarca() {
  const tenant = useTenant()
  return computed(() => marcaCurta(tenant.value?.name))
}
