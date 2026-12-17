import type { SupabaseClient } from '@supabase/supabase-js'
import {
  DIAS_DO_PAINEL,
  METAS,
  diaBrasilia,
  type DesempenhoAnuncio,
  type DiasDoPainel,
  type PainelClassificados,
} from '~~/shared/models/classificados'
import { filtrosDeBusca, type FiltrosBusca } from '~~/shared/utils/classificados-rastreio'
import {
  contarAnunciantesSozinhos,
  contarAnunciosNoArDesde,
  contarAnunciosPorSituacao,
} from '~~/server/repositories/classificados.repository'
import {
  contarCliquesDesde,
  lerLancadoEm,
  listarAparicoesDoAnuncio,
  listarEventosDoPeriodo,
  type EventoDoPeriodo,
} from '~~/server/repositories/classificados-rastreio.repository'

type Client = SupabaseClient

const DIA_MS = 24 * 60 * 60 * 1000
const SEM_ORIGEM = 'direto'
const SEM_RESULTADO_TOP = 20

/** `?dias=` só aceita 7 ou 30 (vazio = 7). Qualquer outro valor é 400, em vez de virar uma janela arbitrária. */
export function lerDias(raw: unknown): DiasDoPainel {
  if (raw === undefined || raw === null || raw === '') return 7
  const n = Number(raw)
  if (!(DIAS_DO_PAINEL as readonly number[]).includes(n)) {
    throw createError({ statusCode: 400, statusMessage: 'Período inválido: use 7 ou 30 dias.' })
  }
  return n as DiasDoPainel
}

/** Os `dias` dias civis de Brasília terminando em `agora`, do mais antigo ao de hoje (todos presentes, com ou sem evento). */
export function diasDaJanela(agora: Date, dias: number): string[] {
  return Array.from({ length: dias }, (_, i) => diaBrasilia(new Date(agora.getTime() - (dias - 1 - i) * DIA_MS)))
}

/**
 * Meia-noite de Brasília do dia 'AAAA-MM-DD' como instante UTC. `lancado_em` é `date` e `publicado_em` é
 * `timestamptz`: comparar a data crua com o timestamp trataria o lançamento como 00:00 UTC, três horas antes
 * do dia começar em Brasília, e contaria anúncios da noite anterior.
 */
export function inicioDoDiaBrasilia(dia: string): string {
  return `${dia}T03:00:00.000Z`
}

const pct = (parte: number, total: number) => (total ? Math.round((parte / total) * 1000) / 10 : 0)

const distintos = (eventos: EventoDoPeriodo[]) => new Set(eventos.flatMap((e) => (e.visitante ? [e.visitante] : []))).size

/**
 * Painel do moderador. Os eventos são lidos com o hash do visitante só para contar visitantes DISTINTOS aqui
 * dentro; o objeto devolvido tem apenas contagens, e `semResultado` passa pelo mesmo `filtrosDeBusca` que o
 * endpoint de eventos usa, então o que o evento guardou além da lista fechada de filtros não tem como sair.
 */
export async function montarPainel(db: Client, tenantId: string, dias: DiasDoPainel, agora = new Date()): Promise<PainelClassificados> {
  const janela = diasDaJanela(agora, dias)
  const eventos = await listarEventosDoPeriodo(db, tenantId, janela[0]!, {
    tipos: ['visita', 'busca', 'busca_sem_resultado', 'clique_whatsapp', 'cadastro_inicio', 'cadastro_fotos', 'cadastro_concluido'],
  })

  const porDia = janela.map((dia) => {
    const doDia = eventos.filter((e) => e.dia === dia)
    return {
      dia,
      visitantes: distintos(doDia.filter((e) => e.tipo === 'visita')),
      buscas: doDia.filter((e) => e.tipo === 'busca' || e.tipo === 'busca_sem_resultado').length,
      cliques: doDia.filter((e) => e.tipo === 'clique_whatsapp').length,
    }
  })

  // Visitante distinto por origem NO PERÍODO inteiro (não por dia): o hash troca todo dia, então o mesmo
  // leitor em dois dias conta duas vezes. É a melhor aproximação que o sal diário permite.
  const origensVisitas = new Map<string, Set<string>>()
  const origensCliques = new Map<string, number>()
  for (const e of eventos) {
    const origem = e.origem ?? SEM_ORIGEM
    if (e.tipo === 'visita') {
      const set = origensVisitas.get(origem) ?? new Set<string>()
      if (e.visitante) set.add(`${e.dia}:${e.visitante}`)
      origensVisitas.set(origem, set)
    } else if (e.tipo === 'clique_whatsapp') {
      origensCliques.set(origem, (origensCliques.get(origem) ?? 0) + 1)
    }
  }
  const origens = [...new Set([...origensVisitas.keys(), ...origensCliques.keys()])]
    .map((origem) => ({ origem, visitantes: origensVisitas.get(origem)?.size ?? 0, cliques: origensCliques.get(origem) ?? 0 }))
    .sort((a, b) => b.visitantes + b.cliques - (a.visitantes + a.cliques))

  const grupos = new Map<string, { filtros: FiltrosBusca; vezes: number }>()
  for (const e of eventos) {
    if (e.tipo !== 'busca_sem_resultado') continue
    const filtros = filtrosDeBusca(e.filtros) ?? {}
    const chave = JSON.stringify(Object.entries(filtros).sort(([a], [b]) => a.localeCompare(b)))
    const g = grupos.get(chave)
    if (g) g.vezes++
    else grupos.set(chave, { filtros, vezes: 1 })
  }
  const semResultado = [...grupos.values()].sort((a, b) => b.vezes - a.vezes).slice(0, SEM_RESULTADO_TOP)

  const contar = (tipo: string) => eventos.filter((e) => e.tipo === tipo).length

  const lancadoEm = await lerLancadoEm(db, tenantId)
  const metas: PainelClassificados['metas'] = { lancadoEm, anunciosAtivos: 0, anunciantesSozinhos: 0, cliquesWhatsapp: 0, alvo: METAS }
  if (lancadoEm) {
    const desde = inicioDoDiaBrasilia(lancadoEm)
    metas.anunciosAtivos = await contarAnunciosNoArDesde(db, tenantId, desde)
    metas.anunciantesSozinhos = await contarAnunciantesSozinhos(db, tenantId, desde)
    metas.cliquesWhatsapp = await contarCliquesDesde(db, tenantId, lancadoEm)
  }

  return {
    metas,
    porDia,
    origens,
    semResultado,
    funilCadastro: { inicio: contar('cadastro_inicio'), fotos: contar('cadastro_fotos'), concluido: contar('cadastro_concluido') },
    situacoes: await contarAnunciosPorSituacao(db, tenantId),
  }
}

/**
 * Desempenho de um anúncio para o dono. Quem chama já conferiu (tenant + anunciante) que o anúncio é dele; aqui
 * as leituras repetem `tenant_id` e `property_id`. Origens em % das aberturas (a origem do clique vem da visita,
 * a da abertura também: é a que existe para todo visitante que abriu o anúncio).
 */
export async function montarDesempenho(db: Client, tenantId: string, propertyId: string, dias: DiasDoPainel, agora = new Date()): Promise<DesempenhoAnuncio> {
  const janela = diasDaJanela(agora, dias)
  const [aparicoesPorDia, eventos] = await Promise.all([
    listarAparicoesDoAnuncio(db, tenantId, propertyId, janela[0]!),
    listarEventosDoPeriodo(db, tenantId, janela[0]!, { propertyId, tipos: ['abertura', 'clique_whatsapp'] }),
  ])
  const aberturas = eventos.filter((e) => e.tipo === 'abertura')
  const cliques = eventos.filter((e) => e.tipo === 'clique_whatsapp')
  const aparicoes = aparicoesPorDia.reduce((soma, r) => soma + r.total, 0)

  const porOrigem = new Map<string, number>()
  for (const e of aberturas) porOrigem.set(e.origem ?? SEM_ORIGEM, (porOrigem.get(e.origem ?? SEM_ORIGEM) ?? 0) + 1)

  return {
    aparicoes,
    aberturas: aberturas.length,
    cliques: cliques.length,
    taxaAbertura: aparicoes ? aberturas.length / aparicoes : 0,
    taxaClique: aberturas.length ? cliques.length / aberturas.length : 0,
    origens: [...porOrigem].map(([origem, n]) => ({ origem, pct: pct(n, aberturas.length) })).sort((a, b) => b.pct - a.pct),
    porDia: janela.map((dia) => ({
      dia,
      aparicoes: aparicoesPorDia.filter((r) => r.dia === dia).reduce((soma, r) => soma + r.total, 0),
      aberturas: aberturas.filter((e) => e.dia === dia).length,
      cliques: cliques.filter((e) => e.dia === dia).length,
    })),
  }
}
