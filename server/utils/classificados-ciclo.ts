import type { SupabaseClient } from '@supabase/supabase-js'
import { RETENCAO_EVENTOS_DIAS, diaBrasilia, faixaPreco, type Anuncio } from '~~/shared/models/classificados'
import type { Tenant } from '~~/shared/models/tenant'
import { acoesDoCiclo } from '~~/shared/utils/classificados-ciclo'
import {
  apagarAnunciante,
  apagarAnuncio,
  apagarEventosAntes,
  apagarSalAntes,
  apagarTentativasAntes,
  atualizarImovelDoAnuncio,
  atualizarSituacao,
  contarAnunciosDoAnunciante,
  emailDoAnunciante,
  listarParaCiclo,
  tenantIdsComDadosDeClassificados,
  registrarEncerrado,
  resumirMetricasDoAnuncio,
  usuarioDoAnunciante,
} from '~~/server/repositories/classificados.repository'
import { temOutroPapel } from '~~/server/utils/classificados-conta'
import { getTenantById } from '~~/server/repositories/tenant.repository'
import { apagarFotosPublicas, descartarPendentes } from '~~/server/utils/classificados-fotos'
import { emailAnuncioApagado, emailAnuncioSaiuDoAr, type CorpoEmail } from '~~/server/utils/email-templates'
import { tenantIdsComClassificados } from '~~/server/utils/entitlement'
import { remetenteDoTenant } from '~~/server/utils/mail-sender'
import { enviarEmail, type Remetente } from '~~/server/utils/mailer'
import { portalOrigin } from '~~/server/utils/portal-origin'

type Db = SupabaseClient

/**
 * Teto de anúncios tratados por tenant e por execução. O cron é um só, diário, e cada anúncio custa leituras,
 * remoções no Storage e um e-mail: o primeiro dia depois do lançamento, ou um cron parado uma semana, acumularia
 * centenas de uma vez e a função seria morta no meio. O excedente não se perde: continua vencido e sai na
 * execução seguinte. Alternativa descartada, sem teto: o risco é parar no meio de um anúncio (arquivos apagados,
 * linha viva).
 */
export const MAX_ANUNCIOS_POR_TENANT = 200

export interface DepsCiclo {
  /**
   * Imobiliárias a varrer: TODAS as que têm dado de classificados, com `emailAtivo` dizendo se o recurso está
   * valendo (só ele libera e-mail). Falha lança: "nenhuma" e "não consegui ler" são coisas diferentes.
   */
  tenants: (db: Db, agora: Date) => Promise<{ tenant: Tenant; emailAtivo: boolean }[]>
  origem: (db: Db, tenant: Tenant) => Promise<string>
  remetente: (tenant: Tenant) => Promise<Remetente>
  enviar: (para: string, corpo: CorpoEmail, remetente: Remetente) => Promise<{ enviado: boolean }>
}

export const DEPS_CICLO_REAIS: DepsCiclo = {
  tenants: async (db, agora) => {
    const ids = new Set(await tenantsParaOCiclo(db, agora))
    // Falha ao ler a flag = sem e-mail, mas a retenção segue: não mandar aviso é seguro, deixar de apagar não é.
    let ligados = new Set<string>()
    try {
      ligados = new Set(await tenantIdsComClassificados())
    } catch (e) {
      logError('classificados.ciclo.recurso_ilegivel', { reason: errMessage(e) })
    }
    for (const id of ligados) ids.add(id)
    const achados = await Promise.all([...ids].map((id) => getTenantById(db, id)))
    return achados.filter((t): t is Tenant => !!t).map((tenant) => ({ tenant, emailAtivo: ligados.has(tenant.id) }))
  },
  origem: portalOrigin,
  remetente: async (t) => ({ nome: t.name, endereco: await remetenteDoTenant(t), replyTo: t.email }),
  enviar: (para, c, remetente) => enviarEmail({ para, ...c, remetente, rotuloDeLog: 'classificados.ciclo' }),
}

export interface ResultadoCiclo {
  tiradosDoAr: number
  apagados: number
  salApagado: number
  eventosApagados: number
}

const DIA_MS = 86_400_000

/** Quem tem dado a tratar (anúncio, evento ou tentativa vencidos), liga o recurso ou não. */
export function tenantsParaOCiclo(db: Db, agora: Date): Promise<string[]> {
  return tenantIdsComDadosDeClassificados(db, {
    agora,
    eventosAntesDoDia: diaBrasilia(new Date(agora.getTime() - RETENCAO_EVENTOS_DIAS * DIA_MS)),
    tentativasAntesDe: new Date(agora.getTime() - DIA_MS).toISOString(),
  })
}

/**
 * Ciclo diário dos anúncios (30 dias no ar, mais 30 fora do ar) e a retenção do rastreio. Pega carona no único
 * cron do projeto (`server/api/cron/leads-parados.get.ts`).
 *
 * Princípios:
 * - **Falha isolada.** Um anúncio, um e-mail ou um tenant que falha vai ao log (sem e-mail, telefone ou nome:
 *   só ids e o motivo) e o resto segue. Quem chama recebe o que foi feito, não a primeira exceção.
 * - **Idempotente.** A situação é gravada ANTES do e-mail: se o e-mail ou algo depois cai, a nova execução não
 *   vê mais o anúncio como vencido e não manda o aviso de novo. O custo é um aviso perdido, que é preferível a
 *   um aviso repetido todo dia. No apagamento, o resumo é gravado antes de apagar o imóvel (depois dele, as
 *   métricas se perdem); se o apagar falhar, o anúncio segue vencido e a nova tentativa grava outro resumo
 *   (id sorteado): aceito, é uma linha anônima a mais numa estatística, não dado de pessoa.
 * - **Data de segurança.** Anúncio fora do ar, encerrado ou recusado SEM a data que o prazo usa ganha "agora" na
 *   primeira vez que é visto, e é apagado 30 dias depois. Sem isto ficaria para sempre, com o dado do anunciante.
 * - **Todo tenant com dado, com o recurso ligado ou não.** Prazo, apagamento e retenção são dever de quem guarda o
 *   dado (LGPD) e a promessa da política de privacidade; não podem parar porque a flag comercial foi desligada ou a
 *   carência acabou, senão anúncio vencido (com e-mail e WhatsApp) e hash de IP ficariam para sempre. Só o ENVIO
 *   de e-mail depende do recurso. Alternativa descartada: varrer só `tenant_features` ligado, que era o desenho
 *   anterior. Todas as queries levam `tenant_id`; a exceção é o sal diário, que não tem tenant.
 */
export async function rodarCicloClassificados(db: Db, agora: Date, deps: DepsCiclo = DEPS_CICLO_REAIS): Promise<ResultadoCiclo> {
  const r: ResultadoCiclo = { tiradosDoAr: 0, apagados: 0, salApagado: 0, eventosApagados: 0 }
  const tenants = await deps.tenants(db, agora)

  for (const { tenant, emailAtivo } of tenants) {
    try {
      const feito = await cicloDoTenant(db, tenant, emailAtivo, agora, deps)
      r.tiradosDoAr += feito.tiradosDoAr
      r.apagados += feito.apagados
      r.eventosApagados += feito.eventosApagados
    } catch (e) {
      logError('classificados.ciclo.tenant_falhou', { tenant: tenant.slug, reason: errMessage(e) })
    }
  }

  // Sal do dia anterior (em Brasília) e antes. Sem isto "os dias não se ligam" deixa de ser verdade: com o sal
  // de ontem e os mesmos IP e navegador, o hash de ontem seria refeito. Fora do laço de tenants (a tabela não
  // tem tenant) e do try deles: um tenant com problema não pode deixar o sal vivo.
  try {
    r.salApagado = await apagarSalAntes(db, diaBrasilia(agora))
  } catch (e) {
    logError('classificados.ciclo.sal_falhou', { reason: errMessage(e) })
  }
  return r
}

async function cicloDoTenant(db: Db, tenant: Tenant, emailAtivo: boolean, agora: Date, deps: DepsCiclo): Promise<ResultadoCiclo> {
  const r: ResultadoCiclo = { tiradosDoAr: 0, apagados: 0, salApagado: 0, eventosApagados: 0 }
  const agoraIso = agora.toISOString()

  const anuncios = await listarParaCiclo(db, tenant.id)
  await darDataDeSeguranca(db, tenant, anuncios, agoraIso)
  const porId = new Map(anuncios.map((a) => [a.propertyId, a]))
  const acoes = acoesDoCiclo(anuncios, agora).slice(0, MAX_ANUNCIOS_POR_TENANT)

  // Montados só quando há o que enviar: leem banco (domínio do tenant) e o remetente.
  let envio: { origem: string; remetente: Remetente } | null = null
  const preparar = async () => (envio ??= { origem: await deps.origem(db, tenant), remetente: await deps.remetente(tenant) })
  const emails = new Map<string, string | null>()
  const enderecoDe = async (a: Anuncio) => {
    if (!emails.has(a.anuncianteId)) emails.set(a.anuncianteId, await emailDoAnunciante(db, tenant.id, a.anuncianteId))
    return emails.get(a.anuncianteId) ?? null
  }
  const avisar = async (a: Anuncio, corpo: (origem: string) => CorpoEmail) => {
    // Sem o recurso, o prazo e o apagamento valem do mesmo jeito (o dado é nosso para guardar ou apagar), mas ninguém é
    // contatado em nome de um serviço que a imobiliária não tem ligado.
    if (!emailAtivo) return
    try {
      const para = await enderecoDe(a)
      if (!para) return
      const { origem, remetente } = await preparar()
      await deps.enviar(para, corpo(origem), remetente)
    } catch (e) {
      // Sem o endereço, nem no motivo: o provedor às vezes devolve o destinatário na mensagem de erro.
      logError('classificados.ciclo.email_falhou', { tenant: tenant.slug, propertyId: a.propertyId, anuncianteId: a.anuncianteId, reason: semEmail(errMessage(e), emails.get(a.anuncianteId)) })
    }
  }

  for (const acao of acoes) {
    const a = porId.get(acao.propertyId)!
    try {
      if (acao.tipo === 'tirar_do_ar') {
        // Imóvel `draft` antes da situação: se a segunda escrita cair, o anúncio fica escondido, nunca exposto.
        await atualizarImovelDoAnuncio(db, tenant.id, a.propertyId, { status: 'draft' })
        // Edição pendente acaba aqui (e as fotos dela): sem apagar, o arquivo ficaria solto num bucket que o
        // prazo de 60 dias não alcança, já que o apagamento só olha o que ainda tem linha.
        await atualizarSituacao(db, tenant.id, a.propertyId, { situacao: 'fora_do_ar', saiuDoArEm: agoraIso, pendencia: null })
        await descartarPendentes(db, tenant.slug, a)
        r.tiradosDoAr++
        await avisar(a, (origem) =>
          emailAnuncioSaiuDoAr({
            nomeSite: tenant.name,
            codigo: a.code,
            linkRenovar: `${origem}/anunciar/${a.propertyId}?acao=renovar`,
            linkEncerrar: `${origem}/anunciar/${a.propertyId}?acao=encerrar`,
          }),
        )
      } else {
        if (acao.registrar) {
          const m = await resumirMetricasDoAnuncio(db, tenant.id, a.propertyId)
          const noAr = a.publicadoEm ? Math.floor(((a.saiuDoArEm ? new Date(a.saiuDoArEm).getTime() : agora.getTime()) - new Date(a.publicadoEm).getTime()) / DIA_MS) : null
          await registrarEncerrado(db, tenant.id, {
            tipo: a.campos.type,
            finalidade: a.campos.purpose,
            bairro: a.campos.neighborhood,
            faixaPreco: faixaPreco(a.campos.purpose, a.campos.price),
            diasNoAr: noAr === null ? null : Math.max(noAr, 0),
            encerramento: a.encerramento ?? 'expirou',
            peloSite: a.peloSite,
            ...m,
            // Só o dia (00:00 de Brasília): a hora exata em que o anúncio sumiu aproximaria o resumo da pessoa.
            encerradoEm: new Date(`${diaBrasilia(agora)}T00:00:00-03:00`).toISOString(),
          })
        }
        await apagarFotosPublicas(db, tenant.slug, [a.propertyId], { propertyId: a.propertyId })
        await descartarPendentes(db, tenant.slug, a)
        // E-mail lido ANTES de apagar, mas sem poder bloquear: o apagamento é a obrigação, o aviso é cortesia.
        // Falhou: marca "sem endereço" e o aviso é pulado.
        if (emailAtivo) {
          try {
            await enderecoDe(a)
          } catch (e) {
            emails.set(a.anuncianteId, null)
            logError('classificados.ciclo.email_ilegivel', { tenant: tenant.slug, propertyId: a.propertyId, anuncianteId: a.anuncianteId, reason: semEmail(errMessage(e), null) })
          }
        }
        await apagarAnuncio(db, tenant.id, a.propertyId)
        r.apagados++
        const contaApagada = await apagarContaSeFoiOUltimo(db, tenant, a)
        await avisar(a, (origem) =>
          emailAnuncioApagado({ nomeSite: tenant.name, codigo: a.code, link: `${origem}/anunciar${contaApagada ? '/cadastro' : ''}`, contaApagada }),
        )
      }
    } catch (e) {
      logError('classificados.ciclo.anuncio_falhou', { tenant: tenant.slug, propertyId: a.propertyId, anuncianteId: a.anuncianteId, acao: acao.tipo, reason: errMessage(e) })
    }
  }

  // Retenção do rastreio deste tenant. Cada passo no próprio try: apagar eventos velhos não depende do resto.
  try {
    r.eventosApagados = await apagarEventosAntes(db, tenant.id, diaBrasilia(new Date(agora.getTime() - RETENCAO_EVENTOS_DIAS * DIA_MS)))
  } catch (e) {
    logError('classificados.ciclo.eventos_falhou', { tenant: tenant.slug, reason: errMessage(e) })
  }
  try {
    // 24 h: o hash de IP só serve à janela do limite de cadastro e denúncia.
    await apagarTentativasAntes(db, tenant.id, new Date(agora.getTime() - DIA_MS).toISOString())
  } catch (e) {
    logError('classificados.ciclo.tentativas_falhou', { tenant: tenant.slug, reason: errMessage(e) })
  }
  return r
}

/**
 * Apagado o anúncio, a conta vai junto se não sobrou nenhum: nome, e-mail, WhatsApp e login de quem não anuncia
 * mais não têm por que ficar (a política promete prazo, não "para sempre"). Usuário do Auth só sai se não tiver
 * outro papel na plataforma (`temOutroPapel`); se tiver, sai só a linha de anunciante. Devolve se a conta saiu, para
 * o e-mail dizer a verdade.
 *
 * O gatilho é apagar o ÚLTIMO anúncio, não "conta sem anúncio": quem acabou de se cadastrar e ainda não anunciou não
 * é tocado. Alternativa descartada: varrer contas sem anúncio há N dias, que pediria um prazo novo na política e
 * apagaria quem só está demorando a publicar.
 *
 * Corrida: a conta é recontada logo antes do `deleteUser`, mas contar e apagar não são atômicos. Se o anunciante
 * criar um anúncio nesse intervalo (milissegundos, às 3h da manhã do cron), o cascade leva a lateral dele e o
 * imóvel fica órfão em rascunho, invisível. Aceito: fechar a janela pediria uma RPC com lock, migration só para isto.
 *
 * Falha nunca para o ciclo: vai ao log (só ids) e a conta fica para a próxima vez que um anúncio dela vencer, ou
 * para a exclusão pela própria pessoa. Ordem igual à de `excluirContaAnunciante`: Auth antes da linha, para uma
 * falha no Auth não deixar login sem como pedir a exclusão.
 */
async function apagarContaSeFoiOUltimo(db: Db, tenant: Tenant, a: Anuncio): Promise<boolean> {
  try {
    if ((await contarAnunciosDoAnunciante(db, tenant.id, a.anuncianteId)) > 0) return false
    const userId = await usuarioDoAnunciante(db, tenant.id, a.anuncianteId)
    const manterAuth = !userId || (await temOutroPapel(db, tenant.id, userId))
    if ((await contarAnunciosDoAnunciante(db, tenant.id, a.anuncianteId)) > 0) return false
    if (!manterAuth) {
      const { error } = await db.auth.admin.deleteUser(userId!)
      if (error) throw error
    }
    await apagarAnunciante(db, tenant.id, a.anuncianteId)
    logWarn('classificados.ciclo.conta_apagada', { tenant: tenant.slug, anuncianteId: a.anuncianteId, authApagado: !manterAuth })
    return true
  } catch (e) {
    logError('classificados.ciclo.conta_falhou', { tenant: tenant.slug, anuncianteId: a.anuncianteId, reason: semEmail(errMessage(e), null) })
    return false
  }
}

/**
 * `fora_do_ar`/`encerrado` sem `saiuDoArEm` (e `recusado` sem `recusadoEm`) nunca venceriam. Grava "agora" e deixa
 * o objeto igual ao banco, para `acoesDoCiclo` ver o anúncio como recém-saído do ar.
 */
async function darDataDeSeguranca(db: Db, tenant: Tenant, anuncios: Anuncio[], agoraIso: string): Promise<void> {
  for (const a of anuncios) {
    try {
      if ((a.situacao === 'fora_do_ar' || a.situacao === 'encerrado') && !a.saiuDoArEm) {
        await atualizarSituacao(db, tenant.id, a.propertyId, { saiuDoArEm: agoraIso })
        a.saiuDoArEm = agoraIso
      } else if (a.situacao === 'recusado' && !a.recusadoEm) {
        await atualizarSituacao(db, tenant.id, a.propertyId, { recusadoEm: agoraIso })
        a.recusadoEm = agoraIso
      }
    } catch (e) {
      logError('classificados.ciclo.data_de_seguranca_falhou', { tenant: tenant.slug, propertyId: a.propertyId, reason: errMessage(e) })
    }
  }
}

// Além do endereço conhecido, qualquer coisa com cara de e-mail: o Auth e o provedor às vezes devolvem o destinatário
// na mensagem, e no caminho da conta o endereço nem foi lido (não há o que procurar pelo nome).
const semEmail = (msg: string, email: string | null | undefined): string =>
  (email ? msg.split(email).join('[omitido]') : msg).replace(/[^\s@<>"'()]+@[^\s@<>"'()]+/g, '[omitido]')
