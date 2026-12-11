import { PREMIUM_SECTIONS, PREMIUM_SECTION_FEATURE, type PremiumFeature, type PremiumSection } from '~~/shared/models/premium-site'
import type { SecoesAtivas } from '~~/shared/utils/premium-site'
import { SITE_SECTIONS, SITE_SECTION_FEATURE, type SiteSection, type SiteSectionFeature, type SiteSections } from '~~/shared/models/site-sections'
import { recursoAtivo } from '~~/shared/utils/portal-access'

/**
 * Recursos opcionais, pela chave gravada em `tenant_features.feature`.
 *
 * Mesmas strings do banco e do registro de páginas do rodapé
 * (`FooterPageFeature`): uma tradução no meio faria quem lê o código procurar
 * uma linha que não existe com aquele nome.
 */
export type RecursoOpcional =
  | 'portal' | 'about' | 'ai' | 'crm' | 'cobranca' | 'gestao' | 'vistorias'
  | PremiumFeature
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
  return (await recursosLigados(tenantId, [feature]))[feature]
}

/**
 * Vários recursos numa consulta só (as seções premium são lidas juntas a cada
 * resolução de tenant). É a MESMA leitura de `recursoLigado` — aquela agora
 * passa por aqui —, com o mesmo tratamento de erro: falha fecha todos.
 */
async function recursosLigados<F extends RecursoOpcional>(tenantId: string, features: readonly F[]): Promise<Record<F, boolean>> {
  const fechado = Object.fromEntries(features.map((f) => [f, false])) as Record<F, boolean>
  if (!features.length) return fechado
  try {
    const { data, error } = await serviceSupabase()
      .from('tenant_features')
      .select('feature, enabled, grace_until')
      .eq('tenant_id', tenantId)
      .in('feature', [...features])

    if (error) {
      logError('entitlement.leitura_falhou', { tenant: tenantId, feature: features.join(','), reason: error.message })
      return fechado
    }

    const out = { ...fechado }
    for (const linha of data ?? []) {
      const f = linha.feature as F
      // A MESMA função que o portal usa. A régua de carência não pode ter duas
      // implementações que discordam — já errou por um dia neste repositório.
      if (f in out) out[f] = recursoAtivo({ enabled: linha.enabled, graceUntil: linha.grace_until })
    }
    return out
  } catch (e) {
    // `serviceSupabase()` lança quando a chave não está configurada. Sem este
    // catch, uma variável de ambiente ausente derrubaria a resolução de tenant
    // — ou seja, o site inteiro — em vez de esconder um item de menu.
    logError('entitlement.leitura_falhou', { tenant: tenantId, feature: features.join(','), reason: errMessage(e) })
    return fechado
  }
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
 * Quais seções premium do site (MCMV, avaliações, chamada do corretor, guia de
 * bairro — 0073) estão valendo para esta imobiliária. Cada uma é um recurso
 * avulso; `secoes` limita a consulta às que interessam (a resolução de tenant
 * só pergunta pelas que a imobiliária ligou).
 */
export async function secoesPremiumAtivas(
  tenantId: string,
  secoes: readonly PremiumSection[] = PREMIUM_SECTIONS,
): Promise<SecoesAtivas> {
  const lidos = await recursosLigados(tenantId, secoes.map((s) => PREMIUM_SECTION_FEATURE[s]))
  return Object.fromEntries(
    PREMIUM_SECTIONS.map((s) => [s, secoes.includes(s) && lidos[PREMIUM_SECTION_FEATURE[s]] === true]),
  ) as SecoesAtivas
}

/**
 * Quais seções opcionais do site (fase 3 — 0074) a plataforma liberou para esta
 * imobiliária. Mesma regra das premium: um recurso por seção, `secoes` limita a
 * consulta.
 */
export async function secoesDoSiteLiberadas(
  tenantId: string,
  secoes: readonly SiteSection[] = SITE_SECTIONS,
): Promise<SiteSections> {
  return (await recursosDoSite(tenantId, [], secoes)).site
}

/**
 * Premium e seções do site numa consulta só: a resolução de tenant precisa das
 * duas, e é o caminho mais quente do site — duas idas ao banco em sequência
 * (ou em paralelo, duas conexões) por cache frio, para a mesma tabela, à toa.
 */
export async function recursosDoSite(
  tenantId: string,
  premium: readonly PremiumSection[],
  site: readonly SiteSection[],
): Promise<{ premium: SecoesAtivas; site: SiteSections }> {
  const lidos = await recursosLigados(tenantId, [
    ...premium.map((s) => PREMIUM_SECTION_FEATURE[s]),
    ...site.map((s) => SITE_SECTION_FEATURE[s]),
  ])
  return {
    premium: Object.fromEntries(
      PREMIUM_SECTIONS.map((s) => [s, premium.includes(s) && lidos[PREMIUM_SECTION_FEATURE[s]] === true]),
    ) as SecoesAtivas,
    site: Object.fromEntries(
      SITE_SECTIONS.map((s) => [s, site.includes(s) && lidos[SITE_SECTION_FEATURE[s]] === true]),
    ) as SiteSections,
  }
}
