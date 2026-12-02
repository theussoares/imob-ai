/**
 * Tempos da abertura da Área do Cliente (spec 2026-12-02, «Abertura animada») e a conta do valor que sobe
 * no cartão de destaque.
 *
 * Os tempos ficam aqui, e não só no CSS, porque o JavaScript precisa saber quando a saída começa para
 * soltar a entrada da Visão geral no mesmo instante. ⚠️ Mudou aqui, mude os `animation-delay` de
 * `PortalAbertura.vue`: o CSS não importa TypeScript.
 */
export const ABERTURA_MS = {
  /** a casa desenhada, a porta aberta, a marca e o olho já no lugar */
  inicioSaida: 1250,
  /** o círculo de luz cresce até cobrir a tela */
  saida: 600,
  /** saída quando o cliente pula: curta, mas não um corte seco */
  saidaRapida: 260,
} as const

/** Duração da contagem do valor no cartão de destaque. */
export const CONTAGEM_MS = 900

/**
 * O valor exibido na contagem, no `progresso` de 0 a 1.
 *
 * Desacelera no fim (cúbica), como quem chega no número, e não linear: na linear os centavos giram iguais
 * até o último quadro e o número «para de repente». Arredonda em centavos para o `dinheiroBR` nunca mostrar
 * meio centavo, e devolve o alvo EXATO a partir de 1 — o último quadro tem de bater com o valor do servidor,
 * e um arredondamento de ponto flutuante deixaria R$ 1.999,99 na tela.
 */
export function valorContado(alvo: number, progresso: number): number {
  if (!Number.isFinite(alvo)) return 0
  if (!(progresso > 0)) return 0
  if (progresso >= 1) return alvo
  const suave = 1 - (1 - progresso) ** 3
  return Math.round(alvo * suave * 100) / 100
}
