import { COR_APP_GESTAO, type FormaIcone } from '~~/shared/pwa-gestao-icone'
import { GLIFOS } from './gestao-icone-glifos'

/**
 * Ícone do app de vistoria (o /gestao instalado): prancheta amarela sobre o preto do app, com a letra do
 * nome curto da imobiliária. Escolhido entre três propostas em 12/2026. Ficaram de fora:
 * - prancheta na cor da imobiliária com o rótulo «Vistorias»: cor clara pedia outra regra de contraste, e
 *   quem atende duas imobiliárias via dois «Vistorias» separados só pela cor;
 * - a casa da Moradi, num arquivo só: dois ícones e dois rótulos idênticos nesse mesmo celular.
 *
 * Tinha de ser diferente dos outros dois ícones que podem estar na mesma tela:
 * - o do Painel, o «M» de `public/pwa-*.png`, que até aqui era também o deste app;
 * - o do site público, a inicial sobre a cor da imobiliária (`favicon.svg.get.ts`).
 *
 * Preto e amarelo são os do tema do /gestao (`gestao-tema.css`): o ícone repete o que o app mostra ao abrir.
 */
const AMARELO = '#facc15'

/** Corpo e presilha da prancheta. Os números batem com `scripts/glifos-icone-gestao.mjs`. */
const PRANCHETA =
  `<rect x="150" y="124" width="212" height="268" rx="34" fill="${AMARELO}"/>` +
  // O contorno na cor do fundo separa a presilha do corpo; sem ele os dois viram um bloco só.
  `<rect x="204" y="92" width="104" height="66" rx="22" fill="${AMARELO}" stroke="${COR_APP_GESTAO}" stroke-width="12"/>` +
  `<rect x="234" y="113" width="44" height="14" rx="7" fill="${COR_APP_GESTAO}"/>`

/** Sem letra (nome fora de A–Z e 0–9), um visto no lugar, para a prancheta não ficar em branco. */
const VISTO = `<path d="M198 268l42 42 78-86" fill="none" stroke="${COR_APP_GESTAO}" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>`

/**
 * SVG do ícone em 512×512.
 *
 * - `any`: cantos arredondados, para onde o sistema mostra o ícone como está (atalho no computador, tela
 *   de abertura).
 * - `maskable`: fundo até a borda e o desenho reduzido para dentro do círculo seguro (80%), porque o
 *   Android recorta o ícone no formato da máscara dele.
 * - `apple`: fundo até a borda e opaco. O iPhone aplica os cantos dele, e o que for transparente vira
 *   preto.
 *
 * A letra é contorno pronto (`GLIFOS`), não `<text>`: quem rasteriza é o sharp na Vercel, onde não há
 * fonte instalada.
 */
export function svgIconeGestao(letra: string | null, forma: FormaIcone): string {
  const desenho = PRANCHETA + (letra && GLIFOS[letra] ? `<path d="${GLIFOS[letra]}" fill="${COR_APP_GESTAO}"/>` : VISTO)
  const fundo =
    forma === 'any'
      ? `<rect width="512" height="512" rx="112" fill="${COR_APP_GESTAO}"/>`
      : `<rect width="512" height="512" fill="${COR_APP_GESTAO}"/>`
  // O ponto mais distante do centro, a ponta da presilha, fica a ~172 px; o círculo seguro tem 205. A
  // redução deixa folga para máscaras que não são círculo perfeito (a gota e o quadrado arredondado).
  const corpo = forma === 'maskable' ? `<g transform="translate(256 256) scale(0.82) translate(-256 -256)">${desenho}</g>` : desenho
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${fundo}${corpo}</svg>`
}
