import type { SupabaseClient } from '@supabase/supabase-js'
import { buscarContatoDoAnuncio } from '~~/server/repositories/classificados.repository'
import { contarCliquesWhatsapp, contarIpsDoAnuncio, desfazerCliqueWhatsapp, registrarEvento } from '~~/server/repositories/classificados-rastreio.repository'
import { alertarPicoUmaVez } from '~~/server/utils/classificados-pico'
import { visitanteDoDia } from '~~/server/utils/classificados-visitante'
import { portalOrigin } from '~~/server/utils/portal-origin'

/** Anúncios distintos por pessoa (IP) a cada 10 min: uso humano fica longe, raspar telefone em lote não. */
const LIMITE_CLIQUES = 20
/**
 * IPs distintos que levam o número de UM anúncio a cada 10 min antes de sair o alerta `classificados.contato.pico`.
 * É alerta, não bloqueio: a primeira versão respondia 429 a todo mundo acima do teto, e de 2 IPs, trocando o
 * user-agent, um concorrente fechava o WhatsApp do anúncio de outro indefinidamente (N1 da re-revisão / B-N1 da
 * auditoria de 17/12). Quem freia a raspagem é o limite por IP; o pico só avisa quem lê o log que um anúncio está
 * sendo coletado por muitos IPs (proxies, prefixos /64), para a equipe olhar. Um anúncio de dono numa cidade não
 * chega perto de 30 IPs em 10 min.
 */
const PICO_POR_ANUNCIO = 30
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
 * ainda é muito mais do que alguém abre de verdade. Por anúncio, só alerta
 * (`PICO_POR_ANUNCIO`): um teto que bloqueia vira negação de serviço contra o
 * anúncio do concorrente.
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
  } catch (e) {
    logWarn('classificados.contato.limite_falhou', { tenant: tenant.slug, propertyId: anuncio.propertyId, reason: errMessage(e) })
    throw createError({ statusCode: 503, statusMessage: 'Não foi possível abrir o contato agora. Tente novamente.' })
  }
  if (total > LIMITE_CLIQUES) {
    // O clique que levou 429 não é clique de verdade: sai da métrica de cliques (meta do painel). Só desfaz a
    // linha que ESTA requisição criou; repetição do mesmo anúncio no dia (23505) já era um clique contado antes.
    if (gravou) {
      await desfazerCliqueWhatsapp(db, tenant.id, { propertyId: anuncio.propertyId, visitante: v.visitante, dia: v.dia }).catch((e) =>
        logWarn('classificados.contato.desfazer_falhou', { tenant: tenant.slug, reason: errMessage(e) }),
      )
    }
    throw createError({ statusCode: 429, statusMessage: 'Muitos contatos em pouco tempo. Tente novamente em alguns minutos.' })
  }

  // Só para clique NOVO (quem reabre no mesmo dia não é IP novo). Falha aqui NÃO fecha o contato, ao contrário do
  // limite acima: é um alerta, e um alerta que falha não pode esconder o número de quem pediu.
  if (gravou) {
    try {
      const ips = await contarIpsDoAnuncio(db, tenant.id, anuncio.propertyId, new Date(Date.now() - JANELA_MS).toISOString())
      if (ips > PICO_POR_ANUNCIO && alertarPicoUmaVez(`${tenant.id}:${anuncio.propertyId}`, Date.now(), JANELA_MS)) {
        // Só o código público e a contagem: nem IP, nem hash, nem visitante.
        logWarn('classificados.contato.pico', { tenant: tenant.slug, codigo: codigo.toUpperCase(), ips })
      }
    } catch (e) {
      logWarn('classificados.contato.pico_falhou', { tenant: tenant.slug, reason: errMessage(e) })
    }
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
