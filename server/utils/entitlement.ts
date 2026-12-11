import { recursoAtivo } from '~~/shared/utils/portal-access'

/**
 * Recursos opcionais, pela chave gravada em `tenant_features.feature`.
 *
 * Mesmas strings do banco e do registro de páginas do rodapé
 * (`FooterPageFeature`): uma tradução no meio faria quem lê o código procurar
 * uma linha que não existe com aquele nome.
 */
export type RecursoOpcional = 'portal' | 'about' | 'ai' | 'crm' | 'cobranca' | 'gestao' | 'vistorias' | 'premium'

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
  try {
    const { data, error } = await serviceSupabase()
      .from('tenant_features')
      .select('enabled, grace_until')
      .eq('tenant_id', tenantId)
      .eq('feature', feature)
      .maybeSingle()

    if (error) {
      logError('entitlement.leitura_falhou', { tenant: tenantId, feature, reason: error.message })
      return false
    }

    // A MESMA função que o portal usa. A régua de carência não pode ter duas
    // implementações que discordam — já errou por um dia neste repositório.
    return recursoAtivo(data ? { enabled: data.enabled, graceUntil: data.grace_until } : null)
  } catch (e) {
    // `serviceSupabase()` lança quando a chave não está configurada. Sem este
    // catch, uma variável de ambiente ausente derrubaria a resolução de tenant
    // — ou seja, o site inteiro — em vez de esconder um item de menu.
    logError('entitlement.leitura_falhou', { tenant: tenantId, feature, reason: errMessage(e) })
    return false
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
 * O pacote premium do site (MCMV, avaliações, chamada do corretor, guia de
 * bairro — 0073) está valendo para esta imobiliária? Um recurso só para o
 * pacote; cada seção tem interruptor de conteúdo em `tenants.premium_site`.
 */
export function sitePremiumAtivo(tenantId: string): Promise<boolean> {
  return recursoLigado(tenantId, 'premium')
}
