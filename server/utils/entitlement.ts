import { recursoAtivo } from '~~/shared/utils/portal-access'
import { SITE_SECTIONS, SITE_SECTION_FEATURE, type SiteSectionFeature, type SiteSections } from '~~/shared/models/site-sections'

/**
 * Recursos opcionais, pela chave gravada em `tenant_features.feature`.
 *
 * Mesmas strings do banco e do registro de páginas do rodapé
 * (`FooterPageFeature`): uma tradução no meio faria quem lê o código procurar
 * uma linha que não existe com aquele nome.
 */
export type RecursoOpcional =
  | 'portal' | 'about' | 'ai' | 'crm' | 'cobranca' | 'gestao' | 'vistorias' | 'classificados'
  | SiteSectionFeature

/**
 * Este recurso está valendo para esta imobiliária?
 *
 * Fonte única do entitlement no servidor. Existe para não haver duas leituras
 * de `tenant_features` com tratamentos de erro diferentes — que foi o achado da
 * revisão do PR #27: `features.get.ts` pegava só `data` do destructuring, e uma
 * leitura que FALHASSE (grant revogado, mudança de schema, conexão) ficava
 * indistinguível de "não há linha". O recurso sumia para toda imobiliária que
 * paga, sem rastro nenhum, e o primeiro sinal seria uma ligação do cliente.
 *
 * Duas regras, e as duas são deliberadas:
 *
 * **Falha fechado.** Recurso pago erra para o lado de não oferecer. Mostrar a
 * tela e deixar a RLS recusar depois é pior: a pessoa cadastra um cliente e
 * descobre no fim que não podia.
 *
 * **Falha ruidosa.** É a convenção que `assertSubmitRateLimit` já estabeleceu
 * neste repositório — "senão a proteção pode estar desligada há semanas sem
 * ninguém ver". Aqui o risco espelha: o recurso pode estar escondido há semanas
 * sem ninguém ver.
 *
 * Service role porque `tenant_features` não tem policy de leitura para
 * `authenticated` nem grant para `anon` — é assim que ela fica fora do alcance
 * de quem não deve mexer no que é cobrado.
 *
 * ⚠️ É a ÚNICA leitura de `tenant_features` do servidor, e continua tendo que
 * ser: um recurso novo que trouxesse a própria consulta traria junto o próprio
 * tratamento de erro, que foi exatamente o defeito descrito acima.
 */
async function recursoLigado(tenantId: string, feature: RecursoOpcional): Promise<boolean> {
  return (await recursosLigados(tenantId, [feature]))[feature] === true
}

/**
 * A leitura de `tenant_features` (a ÚNICA, ver aviso acima). Com `tenantId`, as linhas do tenant; sem ele, as de
 * todos (só o cron de classificados, que precisa saber quem varrer). Quem chama decide o que fazer com o erro.
 */
function lerTenantFeatures(features: readonly RecursoOpcional[], tenantId?: string) {
  const q = serviceSupabase()
    .from('tenant_features')
    .select('tenant_id, feature, enabled, grace_until')
    .in('feature', [...features])
  return tenantId ? q.eq('tenant_id', tenantId) : q
}

/**
 * Vários recursos numa leitura só, com o MESMO tratamento de erro de
 * `recursoLigado` (falha fechado e ruidosa). Existe para a resolução de tenant,
 * o caminho mais quente do site: uma ida ao banco por seção, em cache frio,
 * somaria latência à toa para a mesma tabela.
 */
async function recursosLigados(
  tenantId: string,
  features: readonly RecursoOpcional[],
): Promise<Partial<Record<RecursoOpcional, boolean>>> {
  const fechado = Object.fromEntries(features.map((f) => [f, false])) as Record<RecursoOpcional, boolean>
  if (features.length === 0) return fechado
  try {
    const { data, error } = await lerTenantFeatures(features, tenantId)

    if (error) {
      logError('entitlement.leitura_falhou', { tenant: tenantId, feature: features.join(','), reason: error.message })
      return fechado
    }

    // A MESMA função que o portal usa. A régua de carência não pode ter duas
    // implementações que discordam — já errou por um dia neste repositório.
    const linhas = new Map((data ?? []).map((r) => [r.feature, r]))
    return Object.fromEntries(
      features.map((f) => {
        const r = linhas.get(f)
        return [f, recursoAtivo(r ? { enabled: r.enabled, graceUntil: r.grace_until } : null)]
      }),
    )
  } catch (e) {
    // `serviceSupabase()` lança quando a chave não está configurada. Sem este
    // catch, uma variável de ambiente ausente derrubaria a resolução de tenant
    // — ou seja, o site inteiro — em vez de esconder um item de menu.
    logError('entitlement.leitura_falhou', { tenant: tenantId, feature: features.join(','), reason: errMessage(e) })
    return fechado
  }
}

/**
 * Quais seções opcionais do site a plataforma liberou para esta imobiliária
 * (0072). Uma consulta para todas as seções.
 */
export async function secoesDoSiteLiberadas(tenantId: string): Promise<SiteSections> {
  return (await recursosDoSite(tenantId)).siteSections
}

/**
 * O que a resolução de tenant precisa de `tenant_features` sem interruptor do cliente: as seções do site e a flag
 * dos classificados, numa leitura só. Ler cada uma por conta própria punha mais uma ida ao banco em toda resolução
 * com cache frio, inclusive nos tenants que nunca vão ter classificados.
 */
export async function recursosDoSite(tenantId: string): Promise<{ siteSections: SiteSections; classificados: boolean }> {
  const lidos = await recursosLigados(tenantId, [...SITE_SECTIONS.map((s) => SITE_SECTION_FEATURE[s]), 'classificados'])
  const siteSections = Object.fromEntries(SITE_SECTIONS.map((s) => [s, lidos[SITE_SECTION_FEATURE[s]] === true])) as SiteSections
  return { siteSections, classificados: lidos.classificados === true }
}

/** A Área do Cliente está valendo para esta imobiliária? */
export function areaClienteAtiva(tenantId: string): Promise<boolean> {
  return recursoLigado(tenantId, 'portal')
}

/**
 * A página "Quem somos" está valendo para esta imobiliária?
 *
 * Recurso separado do portal e não um "extra" dele: são coisas que uma
 * imobiliária contrata em momentos diferentes, e amarrar as duas na mesma linha
 * faria desligar uma derrubar a outra.
 */
export function quemSomosAtiva(tenantId: string): Promise<boolean> {
  return recursoLigado(tenantId, 'about')
}

/**
 * A descrição por IA está valendo para esta imobiliária?
 *
 * Reusa `recursoLigado` — a leitura de `tenant_features` continua sendo a ÚNICA
 * do servidor, que é o que o aviso no topo deste arquivo exige. Um recurso novo
 * com a própria consulta traria o próprio tratamento de erro, que foi
 * exatamente o defeito do PR #27.
 */
export function descricaoIaAtiva(tenantId: string): Promise<boolean> {
  return recursoLigado(tenantId, 'ai')
}

/**
 * O CRM (histórico do lead, agenda, roleta — 0049) está valendo para esta
 * imobiliária? Sem ele, o painel fica como era antes da 0049: anotação e
 * retorno direto na ficha do contato. Ver 0054.
 */
export function crmAtivo(tenantId: string): Promise<boolean> {
  return recursoLigado(tenantId, 'crm')
}

/**
 * A cobrança (boleto e Pix pelo Asaas, repasse ao proprietário — 0041/0051)
 * está valendo para esta imobiliária? Recurso separado de `portal` porque há
 * imobiliária usando a Área do Cliente em produção sem ter contratado cobrança.
 * Ver 0055.
 */
export function cobrancaAtiva(tenantId: string): Promise<boolean> {
  return recursoLigado(tenantId, 'cobranca')
}

/**
 * Recusa a operação de cobrança de quem não tem o recurso. 404, como a rota que
 * não existe: para esta imobiliária o recurso não existe.
 *
 * Diferente do resto dos recursos, esta checagem mora TAMBÉM no servidor: é
 * dinheiro. Um membro que chamasse a API direto conectaria uma conta do Asaas
 * ou geraria cobrança num recurso que a imobiliária não contratou.
 */
export async function exigirCobranca(tenantId: string): Promise<void> {
  if (!(await cobrancaAtiva(tenantId))) {
    throw createError({ statusCode: 404, statusMessage: 'Cobrança não está ativa para esta imobiliária.' })
  }
}

/**
 * O painel de Gestão (/gestao, contratos de venda e locação) está valendo para
 * esta imobiliária? Ver 0056. Falha fechado como os outros: sem confirmação, o
 * painel responde 404.
 */
export function gestaoAtiva(tenantId: string): Promise<boolean> {
  return recursoLigado(tenantId, 'gestao')
}

/**
 * O módulo de vistorias está valendo para esta imobiliária? Flag própria (0067) e não `gestao`: a Olmi já tem
 * `gestao` ligada em produção, e develop e produção dividem o banco; reusar mostraria o módulo pela metade a
 * ela enquanto é construído. Ligado só na demo até o módulo ficar pronto.
 */
export function vistoriasAtiva(tenantId: string): Promise<boolean> {
  return recursoLigado(tenantId, 'vistorias')
}

/**
 * O site de classificados (anúncios de proprietário, sem imobiliária) está valendo para este tenant? Flag
 * própria (0081) porque o classificado é um tenant especial da plataforma: ligar só nele evita que qualquer
 * imobiliária ganhe, no payload, o comportamento de "sem Vercel Analytics, WhatsApp pelo redirect".
 */
export function classificadosAtivo(tenantId: string): Promise<boolean> {
  return recursoLigado(tenantId, 'classificados')
}

/**
 * Imobiliárias com os classificados valendo, para o cron diário. Fica AQUI, e não no cron, porque este arquivo é a
 * única leitura de `tenant_features` (ver aviso no topo) e a régua de carência é a de `recursoAtivo`. Diferente de
 * `recursoLigado`, a falha LANÇA: o cron precisa saber que não varreu ninguém, e "lista vazia" esconderia isso.
 */
export async function tenantIdsComClassificados(): Promise<string[]> {
  const { data, error } = await lerTenantFeatures(['classificados'])
  if (error) throw error
  return (data ?? []).filter((r) => recursoAtivo({ enabled: r.enabled, graceUntil: r.grace_until })).map((r) => r.tenant_id)
}

/**
 * Recusa a rota de classificados de quem não tem o recurso. 404, como a rota que não existe: a flag vale no
 * servidor e não só no menu, senão um membro de outra imobiliária chamaria a API direto.
 */
export async function exigirClassificados(tenantId: string): Promise<void> {
  if (!(await classificadosAtivo(tenantId))) {
    throw createError({ statusCode: 404, statusMessage: 'Classificados não está ativo para esta imobiliária.' })
  }
}
