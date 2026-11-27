/**
 * A Área do Cliente está ligada para a imobiliária deste domínio? O /gestao pergunta antes de
 * mostrar «Liberar Área do Cliente» na locação.
 *
 * Endpoint à parte, e não um campo em `/api/gestao/locacoes/[id]/portal`: aquele GET devolve a
 * lista de pessoas e já é contrato fechado (Task 11); misturar «flag» e «lista» obrigaria a tela
 * a distinguir os dois formatos na mesma resposta. Mesmo molde de `recursos/gestao.get.ts`: só um
 * booleano, sem cache, porque o interruptor tem que valer na hora em que o suporte liga.
 *
 * Não é controle de acesso: quem barra o convite é o vínculo no servidor e a RLS do portal.
 */
export default defineEventHandler(async (event) => {
  const tenant = useTenantContext(event)
  setHeader(event, 'Cache-Control', 'no-store')
  // `portalEnabled` do tenant resolvido já é o efetivo (flag E entitlement): mesma fonte do servidor de acesso.
  return { ativo: tenant.portalEnabled === true }
})
