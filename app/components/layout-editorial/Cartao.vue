<script setup lang="ts">
import type { PropertyCard } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS, temQuartos } from '~~/shared/models/property'
import { propertyPath } from '~~/shared/utils/property-url'
import { formatArea, propertySpecs } from '~~/shared/utils/property-specs'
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
const titulo = computed(() => {
  if (temQuartos(p.value.type) && p.value.bedrooms > 0) {
    return `${tipo.value} · ${p.value.bedrooms} ${p.value.bedrooms === 1 ? 'quarto' : 'quartos'}`
  }
  return p.value.area > 0 ? `${tipo.value} · ${formatArea(p.value.area)} m²` : tipo.value
})
/** Até quatro medidas: o cartão é vitrine, a lista completa fica na ficha. */
const medidas = computed(() => propertySpecs(p.value).slice(0, 4))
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
        <NuxtLink class="ed-pc-link" :to="propertyPath(p)">{{ titulo }}</NuxtLink>
      </h3>
      <p v-if="local" class="ed-pc-local">{{ local }}</p>
      <ul v-if="medidas.length" class="ed-pc-medidas" aria-label="Medidas do imóvel">
        <li v-for="m in medidas" :key="m.icon">
          <b>{{ m.value }}</b> {{ m.long }}
        </li>
      </ul>
    </div>
  </article>
</template>

<style scoped>
.ed-pc {
  position: relative;
  display: block;
}
.ed-pc-foto {
  aspect-ratio: 4 / 3;
}
.ed-pc--grande .ed-pc-foto {
  aspect-ratio: 4 / 5;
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
.ed-pc-preco {
  margin: 0;
  font-size: 30px;
  line-height: 1.1;
}
.ed-pc--grande .ed-pc-preco {
  font-size: 40px;
}
.ed-pc-preco small {
  font: 500 14px var(--font-body);
  color: var(--ed-muted);
}
.ed-pc h3 {
  margin: 6px 0 0;
  font: 600 16px/1.35 var(--font-body);
}
.ed-pc--grande h3 {
  font-size: 19px;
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
  color: var(--ed-muted);
  font-size: 14px;
}
.ed-pc-medidas {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
  font-size: 14px;
  color: var(--ed-muted);
}
.ed-pc-medidas b {
  color: var(--ed-ink);
  font-weight: 700;
}
</style>
