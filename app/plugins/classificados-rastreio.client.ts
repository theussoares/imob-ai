/**
 * Visita por rota no tenant dos classificados (ver `useClassificadosRastreio`).
 *
 * `afterEach` dispara também na navegação inicial. `origem` (`?origem=`) vai a
 * cada visita que a traz; o referrer, só na primeira, porque nas seguintes é
 * a própria página do site. O servidor guarda só o slug da origem e o host do
 * referrer, nunca a URL.
 */
export default defineNuxtPlugin(() => {
  const rastreio = useClassificadosRastreio()
  let primeira = true
  useRouter().afterEach((to) => {
    const origem = typeof to.query.origem === 'string' ? to.query.origem : undefined
    rastreio.visita(to.path, {
      ...(origem ? { origem } : {}),
      ...(primeira && document.referrer ? { referencia: document.referrer } : {}),
    })
    primeira = false
  })
})
