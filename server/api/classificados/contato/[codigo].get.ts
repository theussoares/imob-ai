import type { SupabaseClient } from '@supabase/supabase-js'
import { buscarContatoDoAnuncio } from '~~/server/repositories/classificados.repository'
import { contarCliquesWhatsapp, registrarEvento } from '~~/server/repositories/classificados-rastreio.repository'
import { visitanteDoDia } from '~~/server/utils/classificados-visitante'
import { portalOrigin } from '~~/server/utils/portal-origin'

/** Anúncios distintos por pessoa (IP) a cada 10 min: uso humano fica longe, raspar telefone em lote não. */
const LIMITE_CLIQUES = 20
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
 * ainda é muito mais do que alguém abre de verdade.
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

  // Sem IP identificável o limite cai para o visitante (hash do UA): fraco, mas identificar errado seria pior.
  const desde = new Date(Date.now() - JANELA_MS).toISOString()
  let recentes = 0
  try {
    recentes = await contarCliquesWhatsapp(db, tenant.id, { chaveIp: v.chaveIp, visitante: v.visitante }, desde)
  } catch (e) {
    // Como `assertSubmitRateLimit`: o limite é anti-abuso, e o banco com problema não pode mudar o 302 para 500.
    logWarn('classificados.contato.limite_falhou', { tenant: tenant.slug, reason: errMessage(e) })
  }
  if (recentes >= LIMITE_CLIQUES) {
    throw createError({ statusCode: 429, statusMessage: 'Muitos contatos em pouco tempo. Tente novamente em alguns minutos.' })
  }

  const pedida = getQuery(event).o
  const origem = typeof pedida === 'string' && ORIGENS.includes(pedida) ? pedida : 'imovel'
  try {
    await registrarEvento(db, tenant.id, {
      tipo: 'clique_whatsapp',
      dia: v.dia,
      visitante: v.visitante,
      chaveIp: v.chaveIp,
      propertyId: anuncio.propertyId,
      origem,
    })
  } catch (e) {
    // Contar é secundário: quem clicou continua indo para o WhatsApp.
    logWarn('classificados.contato.evento_falhou', { tenant: tenant.slug, propertyId: anuncio.propertyId, reason: errMessage(e) })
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
