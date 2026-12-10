import { rotuloQuando } from '~~/layers/gestao/domain/fuso'
import type { VistoriaModulo } from '~~/layers/gestao/domain/types'
import { prazoDe, transicionar, type AtorVistoria } from '~~/layers/gestao/domain/vistoria-estados'
import type { Tenant } from '~~/shared/models/tenant'
import { buscarLocacao } from '~~/server/repositories/gestao-locacao.repository'
import { buscarVistoria, registrarEvento, transicionarComEvento } from '~~/server/repositories/gestao-vistoria.repository'
import { emailAvisoVistoriaImobiliaria, emailVistoriaPublicada, type CorpoEmail } from '~~/server/utils/email-templates'
import type { ContextoGestao } from '~~/server/utils/gestao-auth'
import { enviarEmail, type Remetente } from '~~/server/utils/mailer'
import { remetenteDoTenant } from '~~/server/utils/mail-sender'
import { DEPS_AVISO_REAIS, inquilinosParaAviso, type DepsAviso } from '~~/server/utils/portal-avisos'
import { errMessage, logError } from '~~/server/utils/log'
import { portalOrigin } from '~~/server/utils/portal-origin'
import { serviceSupabase } from '~~/server/utils/supabase'

/**
 * E-mails do módulo de vistorias. O de publicação não é cortesia como os de `portal-avisos.ts`: é ele que
 * abre o prazo de ciência. A regra que decorre disso: o prazo só é gravado depois que o provedor ACEITOU o
 * e-mail. Gravar no clique de publicar (a alternativa óbvia) faria o prazo correr para quem nunca foi
 * avisado, e o decurso viraria aceite de quem nem sabia; é o que o juiz perguntaria primeiro.
 *
 * Nada aqui lança. A publicação já valeu quando isto roda; a falha vira evento `email_falhou` (a gestão vê e
 * reenvia) e log sem o texto do provedor.
 */

/**
 * O mesmo ator que `gestao-vistorias.ts` monta (lá ele é privado, e importar de lá fecharia um ciclo com o
 * módulo que chama este). `registrarEmail` volta a conferir a PERMISSÃO (gerir ou publicar direto), não a
 * autoria: quem pode publicar pode reabrir o envio que falhou.
 */
function atorDaSessao(ctx: ContextoGestao): AtorVistoria {
  const perfil = ctx.membro.perfil
  return {
    tipo: 'membro',
    id: ctx.membro.id,
    podeGerir: perfil !== 'vistoriador' && ctx.matriz.vistorias?.[perfil] === 'sim',
    podePublicarDireto: ctx.matriz.publicarVistoria?.[perfil] === 'sim',
  }
}

async function evento(ctx: ContextoGestao, v: VistoriaModulo, tipo: string, dados: Record<string, unknown>): Promise<void> {
  try {
    const ator = { tipo: 'membro' as const, id: ctx.membro.id, nome: ctx.membro.nome }
    await registrarEvento(ctx.db, ctx.membro.tenantId, { vistoriaId: v.id, locacaoId: v.locacaoId, tipo, ator, dados })
  } catch (e) {
    logError('gestao.vistoria.evento', { tipo, vistoria: v.id, erro: errMessage(e) })
  }
}

/**
 * Quem recebeu o aviso e por qual mensagem: ids da Área do Cliente e do provedor, nunca o endereço. O id da
 * mensagem é o que liga a entrega ou a devolução que o provedor avisa depois (`server/api/webhooks/email.post.ts`)
 * a este envio; sem ele, «e-mail enviado» só provaria que o provedor aceitou a mensagem.
 */
export interface EnvioDoAviso {
  envios: { portalUserId: string; mensagemId: string | null }[]
  falhas: string[]
}

/**
 * Grava `email_enviado_em` e `prazo_ate` pela máquina de estados, com o MESMO instante usado no texto do
 * e-mail: o prazo que o inquilino leu é o prazo do banco. Estado e evento vão juntos: o evento `email_enviado` é
 * o que o laudo impresso cita como início do prazo. Uma segunda tentativa em conflito de versão (a gestão
 * editando ao mesmo tempo). Se ainda falhar, o e-mail saiu sem prazo: fica no log e a gestão pode reenviar,
 * o que é melhor do que um prazo gravado que ninguém recebeu.
 */
async function registrarEnvio(ctx: ContextoGestao, id: string, agora: Date, envio: EnvioDoAviso): Promise<boolean> {
  const t = ctx.membro.tenantId
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const atual = await buscarVistoria(ctx.db, t, id)
    if (!atual) return false
    // Duplo clique em «reenviar»: o outro pedido já gravou o prazo com o envio dele. O e-mail deste saiu também
    // (o inquilino recebe dois, com o mesmo prazo salvo a virada de minuto); dizer «falhou» à gestão seria falso.
    if (atual.vistoria.prazoAte !== null) return true
    const r = transicionar(atual.vistoria, 'registrarEmail', atorDaSessao(ctx), agora)
    if (!r.ok) {
      logError('gestao.vistoria.email_sem_prazo', { vistoria: id, erro: r.erro })
      return false
    }
    const nova = { ...atual.vistoria, ...r.ciclo }
    const gravou = await transicionarComEvento(ctx.db, t, {
      id,
      versaoEsperada: atual.versao,
      ciclo: { emailEnviadoEm: nova.emailEnviadoEm, prazoAte: nova.prazoAte },
      evento: {
        tipo: 'email_enviado',
        ator: { tipo: 'membro', id: ctx.membro.id, nome: ctx.membro.nome },
        dados: { prazoAte: nova.prazoAte, envios: envio.envios, falhas: envio.falhas },
      },
    })
    if (gravou === 'ok') return true
  }
  logError('gestao.vistoria.email_sem_prazo', { vistoria: id, erro: 'conflito de versão' })
  return false
}

export async function avisarPublicacao(ctx: ContextoGestao, vistoria: VistoriaModulo, deps: DepsAviso = DEPS_AVISO_REAIS): Promise<{ enviado: boolean }> {
  const t = ctx.membro.tenantId
  let motivo = 'erro'
  try {
    // Relido: um reenvio concorrente pode já ter aberto o prazo, e mandar de novo diria ao inquilino um prazo
    // diferente do gravado.
    const atual = await buscarVistoria(ctx.db, t, vistoria.id)
    if (!atual || atual.vistoria.estado !== 'publicada' || atual.vistoria.prazoAte !== null) return { enviado: false }
    const v = atual.vistoria

    if (!(await deps.portalAtivo(t))) motivo = 'area_cliente_desligada'
    else {
      const para = await inquilinosParaAviso(ctx, v.locacaoId)
      if (!para.length) motivo = 'sem_destinatario'
      else {
        const loc = await buscarLocacao(ctx.db, t, v.locacaoId)
        const origem = await deps.origem(ctx)
        const remetente = await deps.remetente(ctx)
        const agora = new Date()
        const corpo = emailVistoriaPublicada({
          imobiliaria: remetente.nome,
          imovel: loc?.locacao.imovel ?? 'o imóvel da sua locação',
          tipo: v.tipo,
          prazoAte: rotuloQuando(prazoDe(agora.toISOString())),
          // A página é da Fase 3 (Área do Cliente); o link já nasce no endereço definitivo.
          link: `${origem}/area-cliente/vistorias/${v.id}`,
          // Com adendo, o prazo que este e-mail abre é sobre a correção mais recente (reenvio incluído).
          ...(v.adendos.length ? { adendo: Math.max(...v.adendos.map((a) => a.numero)) } : {}),
        })
        const envio: EnvioDoAviso = { envios: [], falhas: [] }
        for (const p of para) {
          // O log leva a vistoria, nunca o endereço do inquilino.
          try {
            // O mailer sem chave (dev) não lança: devolve `enviado: false` e só escreve no log. Contar isso como
            // envio abriria prazo real sem e-mail (develop e produção dividem o banco).
            const r = (await deps.enviar(p.email, corpo, remetente, { tenant: t, vistoria: v.id })) as { enviado?: unknown; id?: unknown } | undefined
            if (r?.enviado === false) throw new Error('e-mail não enviado pelo provedor')
            envio.envios.push({ portalUserId: p.portalUserId, mensagemId: typeof r?.id === 'string' ? r.id : null })
          } catch (e) {
            envio.falhas.push(p.portalUserId)
            logError('gestao.vistoria.email', { vistoria: v.id, etapa: 'envio', reason: errMessage(e) })
          }
        }
        if (envio.envios.length) return { enviado: await registrarEnvio(ctx, v.id, agora, envio) }
        motivo = 'provedor'
      }
    }
  } catch (e) {
    logError('gestao.vistoria.email', { vistoria: vistoria.id, etapa: 'preparo', reason: errMessage(e) })
  }
  // Só o código do motivo: o texto do provedor pode trazer o endereço do destinatário.
  await evento(ctx, vistoria, 'email_falhou', { motivo })
  return { enviado: false }
}

export interface DepsAvisoImobiliaria {
  enviar: (para: string, corpo: CorpoEmail, remetente: Remetente) => Promise<unknown>
  origem: (tenant: Tenant) => Promise<string>
  remetente: (tenant: Tenant) => Promise<Remetente>
}

// Chamado de endpoints da Área do Cliente (Fases 3 e 4), onde não há sessão do gestão: por isso o tenant e
// não o ctx, e a service_role só para ler o domínio do tenant.
const DEPS_IMOBILIARIA_REAIS: DepsAvisoImobiliaria = {
  enviar: (para, c, remetente) => enviarEmail({ para, assunto: c.assunto, html: c.html, texto: c.texto, remetente }),
  origem: (tenant) => portalOrigin(serviceSupabase(), tenant),
  // Sem replyTo: a resposta iria para a própria imobiliária.
  remetente: async (tenant) => ({ nome: tenant.name, endereco: await remetenteDoTenant(tenant), replyTo: null }),
}

/** Contestação ou problema relatado pelo inquilino. Vai ao e-mail de contato da imobiliária; sem ele, só o painel avisa. */
export async function avisarImobiliaria(
  tenant: Tenant,
  aviso: { tipo: 'contestacao' | 'ocorrencia'; locacaoId: string; imovel: string },
  deps: DepsAvisoImobiliaria = DEPS_IMOBILIARIA_REAIS,
): Promise<void> {
  const para = (tenant.email ?? '').trim()
  if (!para) return
  try {
    const origem = await deps.origem(tenant)
    const corpo = emailAvisoVistoriaImobiliaria({ tipo: aviso.tipo, imovel: aviso.imovel, link: `${origem}/gestao/locacao/${aviso.locacaoId}` })
    await deps.enviar(para, corpo, await deps.remetente(tenant))
  } catch (e) {
    logError('gestao.vistoria.aviso_imobiliaria', { tipo: aviso.tipo, locacao: aviso.locacaoId, reason: errMessage(e) })
  }
}
