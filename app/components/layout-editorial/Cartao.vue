<script setup lang="ts">
import type { PropertyCard } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import { propertyPath } from '~~/shared/utils/property-url'
import { propertySpecs } from '~~/shared/utils/property-specs'
import { fotoDoCard } from '~~/shared/utils/editorial-vitrine'

/**
 * Cartão de imóvel do Editorial: foto grande, preço em tipo de título, nada de
 * carrossel nem selo sobre a foto.
 *
 * Não reaproveita `PropertyCard` de propósito: aquele é o cartão denso da
 * Vitrine (carrossel, selo, código, especificações em linha) e o Editorial
 * quer o oposto, "menos imóveis, mais desejo". Reaproveitados daqui: o mesmo
 * link canônico (`propertyPath`) e as mesmas especificações
 * (`propertySpecs`), para o número nunca divergir do da ficha.
 *
 * Estrutura fixa, de cima para baixo: foto (proporção única), preço, tipo,
 * local, medidas. Cada linha tem uma linha só (reticências) e altura reservada
 * mesmo vazia, então a grade nunca "pula" quando um imóvel não tem bairro ou
 * medida cadastrada. O título leva só o tipo: quartos e área já estão nas
 * medidas logo abaixo, e dizê-los nos dois lugares era a repetição que o dono
 * do produto apontou.
 *
 * O cartão inteiro é UM link (o título), com a área clicável esticada por
 * `::after`. Foto e título como dois links levariam ao mesmo lugar e o leitor
 * de tela anunciaria o imóvel duas vezes.
 */
const props = withDefaults(
  defineProps<{
    property: PropertyCard
    /** Cartão de abertura da grade 1+4: foto vertical, preço maior, foto grande. */
    grande?: boolean
    /** Candidato a LCP: carrega já, sem `lazy`. */
    prioridade?: boolean
  }>(),
  { grande: false, prioridade: false },
)

const p = computed(() => props.property)
const aluguel = computed(() => p.value.purpose === 'aluguel')
const local = computed(() =>
  [(p.value.neighborhood || '').trim(), (p.value.city || '').trim()].filter(Boolean).join(', '),
)
const tipo = computed(() => PROPERTY_TYPE_LABELS[p.value.type])
/**
 * Quartos, banheiros e área, nesta ordem e só se existirem. Vagas e suítes
 * ficam para a ficha: com quatro medidas a linha quebra a 320px, e a área
 * (a medida que todo tipo tem) era a primeira a ser cortada.
 */
const MEDIDAS_DO_CARTAO = ['bed', 'bath', 'area']
const medidas = computed(() =>
  propertySpecs(p.value).filter((m) => MEDIDAS_DO_CARTAO.includes(m.icon)),
)
const foto = computed(() => fotoDoCard(p.value, props.grande))
</script>

<template>
  <article class="ed-pc" :class="{ 'ed-pc--grande': grande }">
    <div class="ed-ph ed-pc-foto">
      <img
        v-if="foto"
        :src="foto"
        :alt="local ? `${tipo} em ${local}` : tipo"
        :loading="prioridade ? 'eager' : 'lazy'"
        :fetchpriority="prioridade ? 'high' : undefined"
        decoding="async"
      />
    </div>
    <div class="ed-pc-corpo">
      <p class="ed-pc-preco ed-d">
        {{ formatBRL(p.price) }}<small v-if="aluguel"> /mês</small>
      </p>
      <h3>
        <NuxtLink class="ed-pc-link" :to="propertyPath(p)">{{ tipo }}</NuxtLink>
      </h3>
      <p class="ed-pc-local">{{ local }}</p>
      <ul class="ed-pc-medidas" aria-label="Medidas do imóvel">
        <li v-for="m in medidas" :key="m.icon">
          <b>{{ m.value }}</b> {{ m.icon === 'area' ? 'm²' : m.long }}
        </li>
      </ul>
    </div>
  </article>
</template>

<style scoped>
.ed-pc {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
}
.ed-pc-foto {
  aspect-ratio: 4 / 3;
}
/* Na grade 1+4 o cartão de abertura ocupa duas linhas: a foto absorve a altura
   que sobra em vez de ganhar uma proporção própria, e o texto fica alinhado
   aos dos vizinhos. Abaixo de 900px a grade é de uma coluna e ele é um cartão
   como os outros. */
@media (min-width: 900px) {
  .ed-pc--grande .ed-pc-foto {
    flex: 1 1 auto;
    aspect-ratio: auto;
    min-height: 320px;
  }
}
.ed-pc-foto img {
  transition: transform 0.6s cubic-bezier(0.16, 1, 0.3, 1);
}
.ed-pc:hover .ed-pc-foto img {
  transform: scale(1.035);
}
.ed-pc-corpo {
  padding-top: 16px;
}
.ed-pc-corpo > * {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ed-pc-preco {
  margin: 0;
  font-size: 30px;
  line-height: 1.15;
}
.ed-pc--grande .ed-pc-preco {
  font-size: clamp(30px, 3vw, 38px);
}
.ed-pc-preco small {
  font: 500 14px var(--font-body);
  color: var(--ed-muted);
}
.ed-pc h3 {
  margin: 6px 0 0;
  font: 600 16px/1.4 var(--font-body);
}
/* Área clicável do cartão inteiro, sem segundo link. */
.ed-pc-link {
  color: inherit;
  text-decoration: none;
}
.ed-pc-link::after {
  content: '';
  position: absolute;
  inset: 0;
}
.ed-pc:hover .ed-pc-link {
  text-decoration: underline;
  text-underline-offset: 4px;
}
.ed-pc-link:focus-visible {
  outline: none;
}
.ed-pc:has(.ed-pc-link:focus-visible) {
  outline: 3px solid var(--brand);
  outline-offset: 4px;
}
.ed-pc-local {
  margin: 2px 0 0;
  min-height: 1.5em;
  color: var(--ed-muted);
  font-size: 14px;
  line-height: 1.5;
}
.ed-pc-medidas {
  display: flex;
  gap: 0 16px;
  margin: 8px 0 0;
  padding: 0;
  min-height: 1.5em;
  list-style: none;
  font-size: 14px;
  line-height: 1.5;
  color: var(--ed-muted);
}
.ed-pc-medidas li {
  flex: none;
}
.ed-pc-medidas b {
  color: var(--ed-ink);
  font-weight: 700;
}
</style>
