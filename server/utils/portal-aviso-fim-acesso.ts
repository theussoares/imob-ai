import type { SupabaseClient } from '@supabase/supabase-js'
import { disponivelAtePortal, janelaAvisoFimAcesso } from '~~/layers/gestao/domain/retencao-portal'
import { locacaoFinal } from '~~/layers/gestao/domain/locacao-status'
import { encerradasNaJanela, buscarLocacoesPorIds } from '~~/server/repositories/gestao-locacao.repository'
import {
  desfazerAvisoFimAcesso,
  listarClientesPorIds,
  reservarAvisoFimAcesso,
  vinculosSemAvisoFimAcesso,
} from '~~/server/repositories/gestao-portal-vinculo.repository'
import { getTenantById } from '~~/server/repositories/tenant.repository'
import { emailFimDeAcesso, type CorpoEmail } from '~~/server/utils/email-templates'
import { areaClienteAtiva } from '~~/server/utils/entitlement'
import { remetenteDoTenant } from '~~/server/utils/mail-sender'
import { enviarEmail, type Remetente } from '~~/server/utils/mailer'
import { portalOrigin, urlContratoPortal } from '~~/server/utils/portal-origin'
import { LOTE_RETENCAO } from '~~/server/utils/portal-retencao'
import type { PapelPortal } from '~~/shared/models/portal-gestao'
import type { Tenant } from '~~/shared/models/tenant'
import { dataIsoParaBR } from '~~/shared/utils/data-iso-br'

type Db = SupabaseClient

/**
 * Aviso único, por pessoa e por locação, de que o acesso à Área do Cliente de uma locação encerrada termina em
 * até 15 dias. Chamado pelo cron diário (`server/api/cron/leads-parados.get.ts`) DEPOIS da revogação: quem acabou
 * de perder o acesso não recebe aviso de que vai perder.
 *
 * Manda e-mail a clientes reais de todas as imobiliárias, sozinho e com a service_role. O que isto garante:
 *
 * - **Marca antes de enviar** (`reservarAvisoFimAcesso`, condicional a `is null`): duas execuções ao mesmo tempo
 *   não enviam duas vezes. Se o envio falha, a marca é desfeita e o dia seguinte tenta de novo. Alternativa
 *   descartada, enviar e marcar depois: abre a janela do envio em dobro, que o cliente vê e o operador não.
 * - **Uma mensagem por pessoa e locação**, mesmo com dois papéis (inquilina e fiadora): os vínculos do grupo
 *   são reservados juntos. O link usa o papel de maior prioridade (inquilino, proprietário, fiador).
 * - **Tenant sempre da linha lida.** A varredura de vínculos é a única leitura sem `tenant_id`; tudo que vem
 *   depois (portal ligado, locações, clientes, reserva, desfazer) usa o `tenantId` do vínculo, e cada chamada
 *   recebe só ids daquele tenant (por isso o agrupamento por tenant vem antes de qualquer outra coisa).
 * - **Teto por execução.** O primeiro dia, ou um cron parado uma semana, acumularia centenas de avisos de uma
 *   vez (cota do provedor, tempo da função). Os mais antigos de encerramento saem primeiro, porque são os que
 *   chegam mais perto do corte; o resto fica sem marca e sai nos dias seguintes.
 * - **Cliente inativo ou sem e-mail é pulado SEM reservar**: se o cadastro for corrigido, o próximo dia avisa.
 * - **Nunca lança** e o log leva só ids (tenant, locação) e o motivo, sem e-mail, nome nem endereço do imóvel
 *   (`server/utils/log.ts`). A devolução do e-mail não é acompanhada: o envio vai sem as etiquetas de entrega de
 *   vistoria, e o webhook do provedor ignora (200) o evento sem elas.
 */

export const TETO_AVISOS_FIM_ACESSO = 100

/**
 * Orçamento de tempo do passo, medido do início da chamada. Os e-mails saem um atrás do outro e nada neste
 * projeto define `maxDuration` da função: se a Vercel a matar no meio, o grupo que já estava reservado fica
 * marcado SEM e-mail (silencioso, ninguém reenvia) e o que vem depois no cron é perdido. Depois do prazo o passo
 * não começa grupo novo; o resto sai no dia seguinte (a janela de aviso tem vários dias). Alternativa descartada,
 * subir `maxDuration`: não dá para conferir daqui o limite do plano, e confiar num teto que talvez não exista é
 * o mesmo risco com outro nome.
 */
export const PRAZO_AVISOS_FIM_ACESSO_MS = 20_000

export interface DepsFimAcesso {
  /** Mesma checagem do código de acesso: portal desligado = ninguém tem acesso, então ninguém é avisado. */
  portalAtivo: (tenantId: string) => Promise<boolean>
  tenant: (db: Db, id: string) => Promise<Tenant | null>
  origem: (db: Db, tenant: Tenant) => Promise<string>
  remetente: (tenant: Tenant) => Promise<Remetente>
  enviar: (para: string, corpo: CorpoEmail, remetente: Remetente) => Promise<{ enviado: boolean }>
  /** Relógio em ms, só para o teste do prazo andar sem timer real. Ausente = `Date.now`. */
  relogio?: () => number
}

export const DEPS_FIM_ACESSO_REAIS: DepsFimAcesso = {
  portalAtivo: areaClienteAtiva,
  tenant: getTenantById,
  origem: portalOrigin,
  remetente: async (t) => ({ nome: t.name, endereco: await remetenteDoTenant(t), replyTo: t.email }),
  enviar: (para, c, remetente) =>
    enviarEmail({ para, assunto: c.assunto, html: c.html, texto: c.texto, remetente, rotuloDeLog: 'aviso_fim_acesso' }),
}

const ORDEM_PAPEL: PapelPortal[] = ['inquilino', 'proprietario', 'fiador']

interface Grupo {
  tenantId: string
  locacaoId: string
  portalUserId: string
  vinculoIds: string[]
  papeis: Set<PapelPortal>
  encerradaEm: string
}

/** Varre os vínculos sem aviso, de todos os tenants, e devolve os grupos cuja locação encerrou dentro da janela. */
async function candidatos(db: Db, agora: Date, deps: DepsFimAcesso): Promise<Grupo[]> {
  const { de, ate } = janelaAvisoFimAcesso(agora)
  const grupos = new Map<string, Grupo>()
  // Uma consulta de portal por tenant por execução, inclusive quando falha (então fica desligado até amanhã).
  const portal = new Map<string, boolean>()
  // Tenants cuja leitura da janela falhou em algum lote. Os vínculos da mesma pessoa e locação podem cair em
  // lotes diferentes (a varredura é por id de vínculo, em lotes de 200); se só o lote que falhou sumisse, o grupo
  // dos outros lotes sairia INCOMPLETO: enviaria agora com parte dos vínculos e, no dia seguinte, o vínculo que
  // ficou sem marca formaria outro grupo e geraria um segundo e-mail à mesma pessoa. Por isso o tenant inteiro
  // fica de fora desta execução (a janela de 15 dias deixa sair amanhã). O portal desligado ou que falhou na
  // consulta já é consistente: o resultado fica em cache e vale para todos os lotes.
  const falhou = new Set<string>()
  let depoisDe: string | null = null

  for (;;) {
    const lote = await vinculosSemAvisoFimAcesso(db, depoisDe, LOTE_RETENCAO)
    if (!lote.length) break
    depoisDe = lote.at(-1)!.id

    const porTenant = new Map<string, typeof lote>()
    for (const v of lote) {
      if (!porTenant.has(v.tenantId)) porTenant.set(v.tenantId, [])
      porTenant.get(v.tenantId)!.push(v)
    }

    for (const [tenantId, vinculos] of porTenant) {
      try {
        if (!portal.has(tenantId)) {
          portal.set(tenantId, false)
          portal.set(tenantId, await deps.portalAtivo(tenantId))
        }
        if (!portal.get(tenantId)) continue
        const na = await encerradasNaJanela(db, tenantId, [...new Set(vinculos.map((v) => v.locacaoId))], de, ate)
        const encerradaEm = new Map(na.map((l) => [l.id, l.encerradaEm]))
        for (const v of vinculos) {
          const quando = encerradaEm.get(v.locacaoId)
          if (!quando) continue
          const chave = `${tenantId}|${v.locacaoId}|${v.portalUserId}`
          let g = grupos.get(chave)
          if (!g) {
            g = { tenantId, locacaoId: v.locacaoId, portalUserId: v.portalUserId, vinculoIds: [], papeis: new Set(), encerradaEm: quando }
            grupos.set(chave, g)
          }
          g.vinculoIds.push(v.id)
          g.papeis.add(v.papel)
        }
      } catch (e) {
        falhou.add(tenantId)
        logError('portal.aviso_fim_acesso', { tenantId, etapa: 'varredura', reason: errMessage(e) })
      }
    }
    if (lote.length < LOTE_RETENCAO) break
  }
  return [...grupos.values()].filter((g) => !falhou.has(g.tenantId))
}

/** Nada que identifique o cliente no log: o provedor pode devolver destinatário ou texto do e-mail dentro da mensagem de erro. */
const semPii = (msg: string, ...dados: string[]): string =>
  dados.filter(Boolean).reduce((m, d) => m.split(d).join('[omitido]'), msg)

/**
 * Quantos e-mails saíram, ou `null` se a varredura inteira falhou (ex.: coluna da 0071 ainda não aplicada): `0` é
 * «nada a enviar» e não pode se confundir com «o passo não rodou». Nunca lança.
 */
export async function avisarFimDeAcesso(
  db: Db,
  agora: Date,
  deps: DepsFimAcesso = DEPS_FIM_ACESSO_REAIS,
  teto: number = TETO_AVISOS_FIM_ACESSO,
  prazoMs: number = PRAZO_AVISOS_FIM_ACESSO_MS,
): Promise<number | null> {
  const relogio = deps.relogio ?? Date.now
  const inicio = relogio()
  // Só se olha o prazo ANTES de reservar um grupo; entre reservar e enviar nunca se para (marcado sem e-mail).
  const estourou = () => relogio() - inicio >= prazoMs
  let enviados = 0
  try {
    const todos = await candidatos(db, agora, deps)
    // `sort` é estável: empate de data mantém a ordem da varredura (id do vínculo), então o corte é repetível.
    const escolhidos = todos.sort((a, b) => a.encerradaEm.localeCompare(b.encerradaEm)).slice(0, teto)

    const porTenant = new Map<string, Grupo[]>()
    for (const g of escolhidos) {
      if (!porTenant.has(g.tenantId)) porTenant.set(g.tenantId, [])
      porTenant.get(g.tenantId)!.push(g)
    }

    for (const [tenantId, grupos] of porTenant) {
      if (estourou()) break
      try {
        const tenant = await deps.tenant(db, tenantId)
        if (!tenant) {
          logError('portal.aviso_fim_acesso', { tenantId, etapa: 'tenant', reason: 'tenant não encontrado' })
          continue
        }
        const origem = await deps.origem(db, tenant)
        const remetente = await deps.remetente(tenant)
        const locacoes = new Map(
          (await buscarLocacoesPorIds(db, tenantId, [...new Set(grupos.map((g) => g.locacaoId))])).map((v) => [v.locacao.id, v.locacao]),
        )
        const clientes = new Map(
          (await listarClientesPorIds(db, tenantId, [...new Set(grupos.map((g) => g.portalUserId))])).map((c) => [c.id, c]),
        )

        for (const g of grupos) {
          const locacao = locacoes.get(g.locacaoId)
          const cliente = clientes.get(g.portalUserId)
          const email = (cliente?.email ?? '').trim()
          // Sem reservar: o que falta (status, cadastro, e-mail) pode mudar, e amanhã a janela ainda cobre.
          if (!locacao || !locacaoFinal(locacao.status) || !cliente || !cliente.active || !email) continue

          if (estourou()) break
          const papel = ORDEM_PAPEL.find((p) => g.papeis.has(p)) ?? 'inquilino'
          let reservados: string[] = []
          try {
            reservados = await reservarAvisoFimAcesso(db, tenantId, g.vinculoIds)
            // Menos ids do que o grupo tem = outra execução ficou com parte dele e é quem envia. Enviar aqui
            // também seria o aviso em dobro; e desfazer a nossa parte reabriria o grupo para o dia seguinte, com a outra
            // execução já tendo enviado. Fica a marca: no pior caso (a outra falha e desfaz só a dela) o grupo sai amanhã.
            if (reservados.length < g.vinculoIds.length) {
              logError('portal.aviso_fim_acesso', { tenantId, locacaoId: g.locacaoId, etapa: 'reserva_parcial', reservados: reservados.length, esperados: g.vinculoIds.length })
              continue
            }
            const corpo = emailFimDeAcesso({
              nomeImobiliaria: remetente.nome,
              nomeCliente: cliente.name,
              imovel: locacao.imovel,
              disponivelAte: dataIsoParaBR(disponivelAtePortal(g.encerradaEm)),
              link: urlContratoPortal(origem, g.locacaoId, papel),
            })
            const r = await deps.enviar(email, corpo, remetente)
            if (!r.enviado) throw new Error('o provedor não enviou')
            enviados++
          } catch (e) {
            logError('portal.aviso_fim_acesso', { tenantId, locacaoId: g.locacaoId, reason: semPii(errMessage(e), email, locacao.imovel, cliente.name) })
            try {
              await desfazerAvisoFimAcesso(db, tenantId, reservados)
            } catch (e2) {
              logError('portal.aviso_fim_acesso', { tenantId, locacaoId: g.locacaoId, etapa: 'desfazer', reason: semPii(errMessage(e2), email, locacao.imovel, cliente.name) })
            }
          }
        }
      } catch (e) {
        logError('portal.aviso_fim_acesso', { tenantId, etapa: 'preparo', reason: errMessage(e) })
      }
    }
  } catch (e) {
    logError('portal.aviso_fim_acesso', { etapa: 'varredura', reason: errMessage(e) })
    return null
  }
  return enviados
}
