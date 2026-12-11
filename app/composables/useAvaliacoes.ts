import type { PublicReview } from '~~/shared/models/review'

/**
 * Avaliações publicadas, com a mesma chave na home e no Quem somos (navegar
 * entre as duas não refaz a requisição). Sem a seção ligada nem pede: a
 * maioria das imobiliárias não tem o pacote, e a home é a página mais aberta.
 */
export function useAvaliacoes() {
  const tenant = useTenant()
  const requestFetch = useRequestFetch()
  return useAsyncData(
    'avaliacoes',
    () =>
      tenant.value?.premiumSite?.sections.reviews
        ? requestFetch<PublicReview[]>('/api/reviews').catch(() => [] as PublicReview[])
        : Promise.resolve([] as PublicReview[]),
    { default: () => [] as PublicReview[] },
  )
}
