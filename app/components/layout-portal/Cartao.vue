<script setup lang="ts">
import type { PropertyCard } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS, temQuartos } from '~~/shared/models/property'
import { propertyPath } from '~~/shared/utils/property-url'
import { formatArea, formatPropertyCode } from '~~/shared/utils/property-specs'
import { cardQualifier, CARD_QUALIFIER_LABELS } from '~~/shared/utils/property-badges'

/**
 * Cartão do Portal: preço, quartos, banheiros, vagas e área SEMPRE nas mesmas
 * posições. Quem compara vinte imóveis lê em coluna; se o terreno pulasse a
 * linha de quartos, o olho perderia a coluna. Medida ausente vira "—", e não
 * some (o `PropertySpecs` da Vitrine omite, o que serve ao card isolado, não à
 * comparação).
 *
 * "—" não é "0": zero vaga cadastrada é dado não informado. Cada medida leva o
 * rótulo por extenso só para leitor de tela.
 *
 * A foto é uma `<img>` simples (a capa, derivada de 640px), sem o carrossel da
 * Vitrine: numa lista de comparação o carrossel custa DOM e swipe que atrapalha
 * a rolagem vertical, e quem quer mais fotos abre o imóvel.
 */
const props = withDefaults(
  defineProps<{ property: PropertyCard; index?: number; variante?: 'grade' | 'linha' }>(),
  { index: 99, variante: 'grade' },
)

const aluguel = computed(() => props.property.purpose === 'aluguel')
const tipo = computed(() => PROPERTY_TYPE_LABELS[props.property.type])
const local = computed(() =>
  [props.property.neighborhood, props.property.city]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(', '),
)
const capa = computed(() => props.property.images[0])
const selo = computed(() => cardQualifier(props.property))
const caminho = computed(() => propertyPath(props.property))
const tenant = useTenant()
const classificados = computed(() => tenant.value?.classificados === true)

const medidas = computed(() => {
  const p = props.property
  const q = temQuartos(p.type)
  const n = (v: number) => (q && v > 0 ? String(v) : '—')
  return [
    { icon: 'bed', valor: n(p.bedrooms), rotulo: 'quartos' },
    { icon: 'bath', valor: n(p.bathrooms), rotulo: 'banheiros' },
    { icon: 'car', valor: n(p.parking), rotulo: 'vagas' },
    { icon: 'area', valor: p.area > 0 ? formatArea(p.area) : '—', rotulo: 'm² de área', un: p.area > 0 ? 'm²' : '' },
  ]
})
</script>

<template>
  <article class="pl-c" :class="variante">
    <div class="pl-c-foto">
      <img
        v-if="capa"
        :src="capa.urlSm || capa.url"
        :alt="local ? `${tipo} em ${local}` : tipo"
        :loading="index < 3 ? 'eager' : 'lazy'"
        decoding="async"
      />
      <span v-else class="pl-c-sem" aria-hidden="true">{{ tipo }}</span>
      <span class="pl-c-selos">
        <ClassificadosSeloAnuncio v-if="classificados" />
        <span class="pl-c-selo">{{ aluguel ? 'Aluguel' : 'Venda' }}</span>
        <span v-if="selo" class="pl-c-selo claro">{{ CARD_QUALIFIER_LABELS[selo] }}</span>
      </span>
    </div>

    <div class="pl-c-corpo">
      <p class="pl-c-preco">
        {{ formatBRL(property.price) }}<small v-if="aluguel">/mês</small>
      </p>
      <ul class="pl-c-med">
        <li v-for="m in medidas" :key="m.icon">
          <AppIcon :name="m.icon" />
          <b>{{ m.valor }}</b><span v-if="m.un" aria-hidden="true">{{ m.un }}</span>
          <span class="pl-sr">{{ m.rotulo }}</span>
        </li>
      </ul>
      <h3 class="pl-c-tit">
        <NuxtLink :to="caminho">{{ property.title }}</NuxtLink>
      </h3>
      <p v-if="local" class="pl-c-loc"><AppIcon name="pin" />{{ local }}</p>
      <p class="pl-c-cod">{{ formatPropertyCode(property.code) }}</p>
    </div>
  </article>
</template>

<style scoped>
.pl-c {
  position: relative;
  display: flex;
  flex-direction: column;
  background: var(--pl-sf);
  border: 1px solid var(--pl-line);
  border-radius: var(--pl-r);
  overflow: hidden;
  transition: box-shadow 0.2s;
}
.pl-c:hover,
.pl-c:focus-within {
  box-shadow: var(--pl-sh);
}
.pl-c-foto {
  position: relative;
  aspect-ratio: 4 / 3;
  background: var(--pl-tint);
  overflow: hidden;
}
.pl-c-foto img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.pl-c-sem {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  color: #fff;
  font-weight: 600;
  background: linear-gradient(135deg, var(--pl-primary), color-mix(in srgb, var(--pl-primary) 60%, var(--pl-accent)));
}
.pl-c-selos {
  position: absolute;
  left: 10px;
  top: 10px;
  display: flex;
  gap: 6px;
}
.pl-c-selo {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 700;
  background: var(--pl-primary);
  color: #fff;
}
.pl-c-selo.claro {
  background: #fff;
  color: var(--pl-ink);
}
.pl-c-corpo {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  flex: 1;
}
.pl-c-preco {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}
.pl-c-preco small {
  margin-left: 2px;
  font-size: 13px;
  font-weight: 500;
  color: var(--pl-ink3);
  letter-spacing: 0;
}
.pl-c-med {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
  margin: 0;
  padding: 10px 0;
  list-style: none;
  border-top: 1px solid var(--pl-line);
  border-bottom: 1px solid var(--pl-line);
  font-size: 13px;
  color: var(--pl-ink2);
}
.pl-c-med li {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-variant-numeric: tabular-nums;
}
.pl-c-med svg {
  flex: none;
  width: 16px;
  height: 16px;
  color: var(--pl-ink3);
}
.pl-c-med b {
  color: var(--pl-ink);
  font-weight: 600;
}
.pl-c-tit {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.3;
}
/* O link do título cobre o cartão inteiro: uma parada de foco por imóvel. */
.pl-c-tit a {
  color: inherit;
  text-decoration: none;
}
.pl-c-tit a::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 1;
}
.pl-c-tit a:focus-visible {
  outline: none;
}
.pl-c-tit a:focus-visible::after {
  outline: 2px solid var(--pl-primary);
  outline-offset: -2px;
  border-radius: var(--pl-r);
}
.pl-c-loc {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: -6px 0 0;
  font-size: 13px;
  color: var(--pl-ink3);
}
.pl-c-loc svg {
  width: 14px;
  height: 14px;
  flex: none;
}
.pl-c-cod {
  margin: auto 0 0;
  font-size: 12px;
  letter-spacing: 0.02em;
  color: var(--pl-ink3);
  font-variant-numeric: tabular-nums;
}

/* Em linha (busca no desktop): foto à esquerda, mesma ordem de leitura. */
@media (min-width: 720px) {
  .pl-c.linha {
    display: grid;
    grid-template-columns: 240px 1fr;
  }
  .pl-c.linha .pl-c-foto {
    aspect-ratio: auto;
    min-height: 190px;
  }
  .pl-c.linha .pl-c-foto img,
  .pl-c.linha .pl-c-sem {
    position: absolute;
    inset: 0;
  }
}
</style>
