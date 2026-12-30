/**
 * Planos e limites: a fonte única da landing, do chat e da trava no servidor.
 *
 * Ficava em `app/utils/moradi-roteiro.ts`, quando era só texto de venda. Saiu de
 * lá porque a trava não pode depender de um arquivo da landing, e duas tabelas
 * de números deixariam a página prometer um limite e o servidor cobrar outro.
 *
 * ⚠️ O Postgres tem uma cópia em `limites_do_plano()` (0084), porque quem conta
 * e recusa é um trigger. `test/server/limites-plano-migration.test.ts` cai se os
 * dois divergirem: mudar um limite aqui pede migration nova.
 */
export const PLANOS = ['corretor', 'essencial', 'imobiliaria', 'sob_medida'] as const
export type Plano = (typeof PLANOS)[number]

export const PLANO_NOMES: Record<Plano, string> = {
  corretor: 'Corretor',
  essencial: 'Imobiliária Essencial',
  imobiliaria: 'Imobiliária',
  sob_medida: 'Sob medida',
}

/**
 * Limites por plano. Imóvel "ativo" é o publicado no site. Valores de
 * 20/12/2026, escolhidos olhando Jetimob Essential (250 imóveis, 2 usuários) e
 * Kenlo Prime/K (2 e 7 usuários, 100 e 175 contratos); o Corretor é a porta de
 * entrada, sem contratos.
 */
export const LIMITES = {
  corretor: { imoveis: 30, usuarios: 1 },
  essencial: { imoveis: 150, usuarios: 3, contratos: 50 },
  imobiliaria: { imoveis: 500, usuarios: 8, contratos: 200 },
}

/** Adicionais do Essencial e da Imobiliária. O Corretor sobe de plano, não compra adicional. */
export const ADICIONAIS = {
  pacoteImoveis: { quantidade: 50, preco: 29.9 },
  usuarioExtra: { preco: 39.9 },
}

export const RECURSOS_LIMITADOS = ['imoveis', 'usuarios', 'contratos'] as const
export type RecursoLimitado = (typeof RECURSOS_LIMITADOS)[number]

export interface UsoRecurso {
  recurso: RecursoLimitado
  plano: Plano
  /** `null` = sem limite (Sob medida sem número combinado). */
  limite: number | null
  uso: number
}

const ROTULO: Record<RecursoLimitado, [singular: string, plural: string]> = {
  imoveis: ['imóvel ativo', 'imóveis ativos'],
  usuarios: ['usuário', 'usuários'],
  contratos: ['contrato ativo', 'contratos ativos'],
}

const SAIDA: Record<RecursoLimitado, string> = {
  imoveis: 'Salve como rascunho, despublique outro imóvel ou fale com a Moradi para ampliar o plano.',
  usuarios: 'Remova outro acesso ou convite pendente, ou fale com a Moradi para ampliar o plano.',
  contratos: 'Encerre um contrato que já terminou ou fale com a Moradi para ampliar o plano.',
}

const quantos = (r: RecursoLimitado, n: number) => `${n} ${ROTULO[r][n === 1 ? 0 : 1]}`

export const noLimite = (u: UsoRecurso): boolean => u.limite !== null && u.uso >= u.limite

/** A partir de 80%. Limite zero não avisa: o plano não tem o recurso, e "0 de 0" não informa nada. */
export const emAviso = (u: UsoRecurso): boolean => u.limite !== null && u.limite > 0 && u.uso * 100 >= u.limite * 80

/** Aviso das telas de lista. `null` quando não há o que avisar. */
export function textoAviso(u: UsoRecurso): string | null {
  if (!emAviso(u)) return null
  const base = `Você usa ${u.uso} de ${quantos(u.recurso, u.limite!)} do plano ${PLANO_NOMES[u.plano]}.`
  return noLimite(u) ? `${base} ${SAIDA[u.recurso]}` : base
}

/** Resposta de quem tentou passar do limite. */
export function mensagemLimite(u: UsoRecurso): string {
  const nome = PLANO_NOMES[u.plano]
  if (u.limite === 0) return `O plano ${nome} não inclui ${ROTULO[u.recurso][1].replace(' ativos', '')}. Fale com a Moradi para mudar de plano.`
  return `Seu plano ${nome} permite ${quantos(u.recurso, u.limite ?? 0)}, e você já tem ${u.uso}. ${SAIDA[u.recurso]}`
}
