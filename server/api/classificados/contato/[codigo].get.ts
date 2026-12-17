import type { SupabaseClient } from '@supabase/supabase-js'
import { buscarContatoDoAnuncio } from '~~/server/repositories/classificados.repository'
import { contarCliquesDoAnuncio, contarCliquesWhatsapp, desfazerCliqueWhatsapp, registrarEvento } from '~~/server/repositories/classificados-rastreio.repository'
import { visitanteDoDia } from '~~/server/utils/classificados-visitante'
import { portalOrigin } from '~~/server/utils/portal-origin'

/** Anúncios distintos por pessoa (IP) a cada 10 min: uso humano fica longe, raspar telefone em lote não. */
const LIMITE_CLIQUES = 20
/**
 * Pessoas distintas que levam o número de UM anúncio a cada 10 min. Freia o raspador que troca de IP (proxies,
 * prefixos /64 de uma VPS), que o limite por IP não vê, e segura a inflação da métrica de cliques do anúncio. Um
 * anúncio de dono numa cidade não chega perto de 30 contatos novos em 10 min; se chegar, quem passou do teto espera
 * minutos, e quem já clicou hoje reabre sem gastar nada (o índice único não grava de novo).
 */
const LIMITE_POR_ANUNCIO = 30
const JANELA_MS = 10 * 60 * 1000
const CODIGO = /^[A-Za-z0-9]{7}$/
/** Onde o botão estava. Lista fechada: o valor vai para o banco e para o painel. */
const ORIGENS = ['imovel', 'barra_fixa']

const naoEncontrado = () => createError({ statusCode: 404, statusMessage: 'Anúncio não encontrado.' })

/**
 * Único caminho por onde o WhatsApp do anunciante sai do servidor: um 302 para
 * `wa.me`. O HTML, o JSON e o sitemap nunca o carregam; a ficha só tem um link
 * para cá, com o código. Quem quiser o número precisa passar pelo redirect, e o
 * redirect é freado e contado.
 *
 * ⚠️ Anúncio que não está `no_ar` (em análise, recusado, fora do ar, de outro
 * tenant, inexistente) e código malformado são o MESMO 404: resposta diferente
 * faria deste endpoint um detector de quais anúncios existem.
 *
 * Robô e prévia de link (WhatsApp, Facebook) também recebem 404: não há por que
 * entregar telefone a quem não é pessoa, e é o que o raspador mais simples faz.
 * Quem forja o user-agent cai no limite por IP, que não depende dele.
 *
 * Limite: 20 anúncios distintos por IP em 10 min, contados nos próprios cliques
 * gravados (`chave_ip`, sem user-agent). Alternativa descartada: contar só por
 * visitante, que trocar o user-agent zera. Custo da escolhida: quem divide IP
 * (rede móvel com CGNAT) divide também o limite; 20 anúncios distintos em 10 min
 * ainda é muito mais do que alguém abre de verdade. E um teto por anúncio
 * (`LIMITE_POR_ANUNCIO`), que a spec pede ao lado do por visitante.
 *
 * A mensagem do WhatsApp é montada aqui, do título e do endereço PÚBLICOS do
 * anúncio, e vai codificada. Nada vem da query string além da origem do clique.
 *
 * O que fica gravado: `clique_whatsapp` com o hash do visitante e a origem. O
 * número do anunciante nunca vai para log ou evento.
 */
export default defineEventHandler(async (event) => {
  // Antes de qualquer resposta, inclusive o 404 e o 429: nem cache nem índice guardam este caminho.
  setHeader(event, 'Cache-Control', 'no-store')
  setHeader(event, 'X-Robots-Tag', 'noindex')

  const tenant = useTenantContext(event)
  if (!tenant.classificados) throw naoEncontrado()

  const codigo = getRouterParam(event, 'codigo') ?? ''
  if (!CODIGO.test(codigo)) throw naoEncontrado()

  const db = serviceSupabase() as unknown as SupabaseClient
  const v = await visitanteDoDia(event, db)
  if (!v) throw naoEncontrado()

  const anuncio = await buscarContatoDoAnuncio(db, tenant.id, codigo.toUpperCase())
  if (!anuncio) throw naoEncontrado()

  const pedida = getQuery(event).o
  const origem = typeof pedida === 'string' && ORIGENS.includes(pedida) ? pedida : 'imovel'

  // ⚠️ Grava ANTES de contar, e a contagem inclui a linha recém-gravada. "Contar e depois gravar" deixava uma
  // rajada de requisições simultâneas ver todas `recentes < 20` e levar um telefone cada. Assim a rajada se
  // enxerga: quem conta depois de N escritas vê N. Alternativa descartada: RPC com contador atômico (migration
  // nova para um limite que o próprio evento já expressa). Custo da escolhida: com concorrência, mais requisições
  // do que o necessário podem levar 429, nunca o contrário.
  //
  // FALHA FECHADA: se a escrita ou a contagem falham, ninguém recebe o número. O limite é a proteção contra
  // raspagem; com o banco degradado ela não pode sumir (o inverso do formulário de lead, que é anti-flood).
  let gravou: boolean
  let total: number
  let doAnuncio = 0
  try {
    gravou = await registrarEvento(db, tenant.id, {
      tipo: 'clique_whatsapp',
      dia: v.dia,
      visitante: v.visitante,
      chaveIp: v.chaveIp,
      propertyId: anuncio.propertyId,
      origem,
    })
    // Sem IP identificável o limite cai para o visitante (hash do UA): fraco, mas identificar errado seria pior.
    total = await contarCliquesWhatsapp(db, tenant.id, { chaveIp: v.chaveIp, visitante: v.visitante }, new Date(Date.now() - JANELA_MS).toISOString())
    // Só para clique NOVO: quem já levou este número hoje (23505) não é pessoa nova, e barrá-lo esconderia um contato legítimo.
    if (gravou) doAnuncio = await contarCliquesDoAnuncio(db, tenant.id, anuncio.propertyId, new Date(Date.now() - JANELA_MS).toISOString())
  } catch (e) {
    logWarn('classificados.contato.limite_falhou', { tenant: tenant.slug, propertyId: anuncio.propertyId, reason: errMessage(e) })
    throw createError({ statusCode: 503, statusMessage: 'Não foi possível abrir o contato agora. Tente novamente.' })
  }
  const porAnuncio = doAnuncio > LIMITE_POR_ANUNCIO
  if (porAnuncio) logWarn('classificados.contato.limite_anuncio', { tenant: tenant.slug, propertyId: anuncio.propertyId })
  if (total > LIMITE_CLIQUES || porAnuncio) {
    // O clique que levou 429 não é clique de verdade: sai da métrica de cliques (meta do painel). Só desfaz a
    // linha que ESTA requisição criou; repetição do mesmo anúncio no dia (23505) já era um clique contado antes.
    if (gravou) {
      await desfazerCliqueWhatsapp(db, tenant.id, { propertyId: anuncio.propertyId, visitante: v.visitante, dia: v.dia }).catch((e) =>
        logWarn('classificados.contato.desfazer_falhou', { tenant: tenant.slug, reason: errMessage(e) }),
      )
    }
    throw createError({ statusCode: 429, statusMessage: 'Muitos contatos em pouco tempo. Tente novamente em alguns minutos.' })
  }

  // `portalOrigin` lê do banco (nunca do Host) e já loga se não houver endereço público; sem ele a mensagem sai sem o link.
  let link = ''
  try {
    link = ` ${await portalOrigin(serviceSupabase(), tenant)}${anuncio.caminho}`
  } catch {
    link = ''
  }
  const texto = `Olá! Vi o anúncio "${anuncio.titulo}" no ${tenant.name} e tenho interesse.${link}`

  return sendRedirect(event, `https://wa.me/${anuncio.whatsapp}?text=${encodeURIComponent(texto)}`, 302)
})
