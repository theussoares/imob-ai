import { enviarLembretesDeLeadsParados } from '~~/server/utils/lead-alert'
import { purgeOldWhatsappClicks } from '~~/server/repositories/whatsapp-click.repository'
import { purgeAcessoAntigo } from '~~/server/repositories/gestao-acesso.repository'
import { purgeStaleLeads } from '~~/server/repositories/lead.repository'
import { corteDeRetencaoDeLeads } from '~~/shared/models/lead'
import { avisarFimDeAcesso } from '~~/server/utils/portal-aviso-fim-acesso'
import { aplicarRetencaoPortal } from '~~/server/utils/portal-retencao'
import { aplicarDecurso } from '~~/server/utils/vistoria-decurso'
import { rodarCicloClassificados } from '~~/server/utils/classificados-ciclo'
import { aplicarRetencaoConsultas } from '~~/server/utils/consulta-retencao'

/**
 * Lembrete diário de leads parados, e a retenção dos cliques no WhatsApp e dos
 * leads. Chamado pelo cron da Vercel (ver
 * `nitro.vercel.config.crons` em nuxt.config.ts).
 *
 * A Vercel manda `Authorization: Bearer <CRON_SECRET>`. Sem conferir, esta URL
 * seria um botão público de "dispare e-mails para todas as imobiliárias" — e
 * cada disparo gasta a cota do provedor e ensina o cliente a ignorar o aviso.
 *
 * Sem `CRON_SECRET` configurado a rota RECUSA, em vez de rodar aberta: o
 * lembrete que não sai aparece no log do cron como 503; o que roda aberto não
 * aparece em lugar nenhum.
 */
export default defineEventHandler(async (event) => {
  const segredo = segredoDeRuntime(useRuntimeConfig().cronSecret, 'CRON_SECRET')
  if (!segredo) {
    logError('cron.segredo_ausente', { rota: 'leads-parados' })
    throw createError({ statusCode: 503, statusMessage: 'Cron não configurado.' })
  }

  if (!mesmoSegredo(getHeader(event, 'authorization') || '', `Bearer ${segredo}`)) {
    throw createError({ statusCode: 401, statusMessage: 'Não autorizado.' })
  }

  const resultado = await enviarLembretesDeLeadsParados()

  // Retenção dos cliques no WhatsApp (ver 0046), pegando carona no único cron
  // do projeto: um segundo cron só para isto seria mais um segredo e mais uma
  // linha de config para lembrar. Falha aqui não pode esconder o resultado
  // do lembrete, que é o que alguém vai conferir no painel da Vercel.
  let cliquesLimpos = true
  try {
    await purgeOldWhatsappClicks(
      serviceSupabase(),
      new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString(),
    )
  } catch (e) {
    cliquesLimpos = false
    logError('whatsapp_click.retencao_falhou', { reason: errMessage(e) })
  }

  // Expurgo de leads parados (LGPD arts. 15 e 16; prazo em LEAD_RETENCAO_MESES).
  // Mesma regra do bloco acima: falhar aqui não pode esconder o lembrete. E o
  // prazo que a política de privacidade promete depende deste bloco rodar, então
  // a falha grita no log.
  let leadsExpurgados: number | null = null
  try {
    const agora = new Date()
    leadsExpurgados = await purgeStaleLeads(serviceSupabase(), corteDeRetencaoDeLeads(agora), agora)
  } catch (e) {
    logError('lead.retencao_falhou', { reason: errMessage(e) })
  }

  // Códigos de 2º fator vencidos há mais de 1 dia e sessões verificadas há mais de 90 dias (/gestao).
  // Mesmo cron, mesma regra: falha grita no log mas não esconde o lembrete.
  let acessoLimpo = true
  try {
    const dia = 24 * 60 * 60 * 1000
    await purgeAcessoAntigo(serviceSupabase(), new Date(Date.now() - dia).toISOString(), new Date(Date.now() - 90 * dia).toISOString())
  } catch (e) {
    acessoLimpo = false
    logError('gestao.retencao_acesso_falhou', { reason: errMessage(e) })
  }

  // Fim do acesso à Área do Cliente 90 dias depois do encerramento e expurgo do que o portal trouxe para a
  // locação depois de 5 anos (PORTAL_ACESSO_DIAS_APOS_FIM / PORTAL_RETENCAO_ANOS, que a política lê). Mesma
  // regra dos blocos acima: a política promete o prazo, então a falha grita no log — sem esconder o lembrete.
  // `null` no retorno = o bloco caiu inteiro; falha de uma locação só fica no log dela.
  let retencaoPortal: Awaited<ReturnType<typeof aplicarRetencaoPortal>> | null = null
  try {
    retencaoPortal = await aplicarRetencaoPortal(serviceSupabase(), new Date())
  } catch (e) {
    logError('portal.retencao_falhou', { reason: errMessage(e) })
  }

  // Decurso do prazo de ciência das vistorias (spec 2026-12-02). A tela já mostra o decurso sozinha
  // (`estadoEfetivo`); este bloco grava o estado e o evento com a data, que o laudo impresso e o filtro do
  // painel leem. Atraso de um dia não muda o desfecho, só quando ele aparece gravado; por isso a falha vai ao
  // log sem esconder o lembrete. `null` = o bloco caiu inteiro; falha de uma vistoria só fica no log dela.
  let vistoriasDecorridas: number | null = null
  try {
    vistoriasDecorridas = (await aplicarDecurso(serviceSupabase(), new Date())).aprovadas
  } catch (e) {
    logError('gestao.vistoria.decurso_falhou', { reason: errMessage(e) })
  }

  // Consulta cadastral: o resultado some em CONSULTA_RETENCAO_MESES (prazo que a política de privacidade lê) e
  // reserva órfã vira «não concluída, cobrança a conferir». Mesma regra dos blocos acima: a política promete o
  // prazo, então a falha grita no log — sem esconder o lembrete. `null` = o bloco caiu inteiro.
  let consultasExpurgadas: number | null = null
  try {
    consultasExpurgadas = (await aplicarRetencaoConsultas(serviceSupabase(), new Date())).expurgadas
  } catch (e) {
    logError('gestao.consulta_retencao_falhou', { reason: errMessage(e) })
  }

  // Ciclo dos classificados (spec 2026-12-17): 30 dias no ar, mais 30 fora do ar, e a retenção do rastreio (sal do dia,
  // eventos de 180 dias, tentativas de 24 h). A política de privacidade e a promessa de que "os dias não se ligam"
  // dependem deste bloco, então a falha grita no log, sem esconder o lembrete. Fica ANTES do aviso de fim de
  // acesso, que é o último por mandar e-mails em série e poder ser cortado pelo tempo da função. `null` = o bloco
  // caiu inteiro (ex.: migrations 0081-0083 sem aplicar); falha de um anúncio ou tenant só fica no log dele.
  let classificados: Awaited<ReturnType<typeof rodarCicloClassificados>> | null = null
  try {
    classificados = await rodarCicloClassificados(serviceSupabase(), new Date())
  } catch (e) {
    logError('classificados.ciclo_falhou', { reason: errMessage(e) })
  }

  // Aviso de que o acesso à Área do Cliente de uma locação encerrada termina em até 15 dias (uma vez por pessoa e
  // locação). Fica por ÚLTIMO de propósito: manda e-mails um atrás do outro e, se a função for morta no meio, o
  // que ficaria sem rodar seria o decurso acima; aqui o pior caso é um grupo reservado sem e-mail, e o passo tem
  // orçamento de tempo próprio para isso não acontecer. Vem depois da revogação também: quem acabou de perder o
  // acesso não é avisado de que vai perder. Num `try` próprio porque não pode derrubar o resto. A função não lança:
  // `null` = a varredura inteira falhou (ex.: migration 0071 sem aplicar, sem a coluna `aviso_fim_acesso_em`) e
  // já foi ao log; `0` = nada a enviar; o número é quantos e-mails saíram.
  let avisosFimDeAcesso: number | null = null
  try {
    avisosFimDeAcesso = await avisarFimDeAcesso(serviceSupabase(), new Date())
  } catch (e) {
    logError('portal.aviso_fim_acesso_falhou', { reason: errMessage(e) })
  }

  return { ...resultado, cliquesLimpos, leadsExpurgados, acessoLimpo, retencaoPortal, avisosFimDeAcesso, vistoriasDecorridas, consultasExpurgadas, classificados }
})

