/**
 * Folha «Trocar contrato»: aberta/fechada e se há o que trocar, num lugar só.
 *
 * Existe porque dois pontos abrem a mesma folha: o botão do cabeçalho (`PortalTrocaContrato`, no layout) e o
 * «Abrir outro contrato» da tela de locação indisponível (`PortalPagina`). Alternativa descartada: a página
 * emitir um evento até o layout. Layout e página não se enxergam por props, e um segundo `GestaoFolha` na
 * página duplicaria a lista de rádios e a regra de troca. O `useState` compartilha só a bandeira; nada vai
 * para `localStorage` nem cookie (a seleção real mora na URL).
 *
 * `podeTrocar` é a regra do botão «Trocar contrato»: com um vínculo só não há o que escolher, e sem
 * selecionada não há o que mostrar no botão. Quem oferece a troca fora do cabeçalho usa a mesma regra, para
 * nunca prometer uma folha que o cabeçalho esconderia.
 */
export function usePortalTrocaContrato() {
  const { lista, selecionada } = usePortalLocacao()
  const aberta = useState<boolean>('portal-troca-aberta', () => false)
  const podeTrocar = computed(() => lista.value.length > 1 && !!selecionada.value)

  function abrir() {
    if (podeTrocar.value) aberta.value = true
  }

  return { aberta, podeTrocar, abrir }
}
