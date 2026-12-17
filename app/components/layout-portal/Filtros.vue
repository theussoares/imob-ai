<script setup lang="ts">
import type { PropertyCard, PropertyType } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS, PROPERTY_TYPES } from '~~/shared/models/property'
import {
  contagemPorBairro,
  contagemPorTipo,
  filtrosPortalVazios,
  type FiltrosPortal,
  type ResumoDoBairro,
} from '~~/shared/utils/portal-layout'

/**
 * Painel de filtros da Busca (coluna lateral no desktop, gaveta no celular — a
 * gaveta e o foco preso são da Busca; aqui só o conteúdo).
 *
 * Só filtra o que o card do catálogo carrega: tipo, bairro, quartos, suítes,
 * vagas, área, preço e alto padrão. "Aceita pet", "mobiliado" e afins ficam de
 * fora — `features` não vem no card, e puxar a descrição de cada imóvel para
 * filtrar custaria o payload que o catálogo enxuto evita.
 *
 * Muta o objeto recebido em vez de emitir cada campo: é o mesmo `useState` que a
 * Busca guarda para o "voltar" reencontrar a lista como estava.
 */
const props = defineProps<{
  filtros: FiltrosPortal
  itens: PropertyCard[]
  bairros: ResumoDoBairro[]
  esconderFinalidade: boolean
  esconderTipo: boolean
  esconderBairro: boolean
}>()

const porTipo = computed(() => contagemPorTipo(props.itens, props.filtros))
const porBairro = computed(() => contagemPorBairro(props.itens, props.filtros))

const tiposPresentes = computed(() => {
  const s = new Set(props.itens.map((p) => p.type))
  return PROPERTY_TYPES.filter((t) => s.has(t))
})

function alternarTipo(t: PropertyType) {
  const i = props.filtros.tipos.indexOf(t)
  if (i >= 0) props.filtros.tipos.splice(i, 1)
  else props.filtros.tipos.push(t)
}
function alternarBairro(slug: string) {
  const i = props.filtros.bairros.indexOf(slug)
  if (i >= 0) props.filtros.bairros.splice(i, 1)
  else props.filtros.bairros.push(slug)
}

/** Passo "1+": tocar de novo no valor ligado desliga (volta a "qualquer"). */
function degrau(campo: 'quartos' | 'suites' | 'vagas', n: number) {
  props.filtros[campo] = props.filtros[campo] === n ? 0 : n
}

// Campo de preço digitado: vazio ou inválido é "sem limite", nunca NaN no filtro.
function numero(v: string): number {
  const n = Number(v.replace(/\D/g, ''))
  return Number.isSafeInteger(n) ? n : 0
}

function limpar() {
  Object.assign(props.filtros, { ...filtrosPortalVazios(), ordem: props.filtros.ordem })
}
defineExpose({ limpar })
</script>

<template>
  <div class="pl-f">
    <fieldset v-if="!esconderFinalidade" class="pl-fs">
      <legend>Finalidade</legend>
      <label class="pl-opt">
        <input v-model="filtros.finalidade" type="radio" value="" name="pl-fin" /> Venda e aluguel
      </label>
      <label class="pl-opt">
        <input v-model="filtros.finalidade" type="radio" value="venda" name="pl-fin" /> Comprar
      </label>
      <label class="pl-opt">
        <input v-model="filtros.finalidade" type="radio" value="aluguel" name="pl-fin" /> Alugar
      </label>
    </fieldset>

    <fieldset v-if="!esconderTipo && tiposPresentes.length > 1" class="pl-fs">
      <legend>Tipo de imóvel</legend>
      <label v-for="t in tiposPresentes" :key="t" class="pl-opt" :class="{ zero: !porTipo.get(t) }">
        <input type="checkbox" :checked="filtros.tipos.includes(t)" @change="alternarTipo(t)" />
        {{ PROPERTY_TYPE_LABELS[t] }}
        <small>{{ porTipo.get(t) ?? 0 }}</small>
      </label>
    </fieldset>

    <fieldset v-if="!esconderBairro && bairros.length > 1" class="pl-fs">
      <legend>Bairro</legend>
      <div class="pl-rolagem">
        <label v-for="b in bairros" :key="b.slug" class="pl-opt" :class="{ zero: !porBairro.get(b.slug) }">
          <input type="checkbox" :checked="filtros.bairros.includes(b.slug)" @change="alternarBairro(b.slug)" />
          {{ b.label }}
          <small>{{ porBairro.get(b.slug) ?? 0 }}</small>
        </label>
      </div>
    </fieldset>

    <fieldset class="pl-fs">
      <legend>Preço</legend>
      <div class="pl-rng">
        <div>
          <label class="pl-sr" for="pl-pmin">Preço mínimo</label>
          <input
            id="pl-pmin"
            type="text"
            inputmode="numeric"
            placeholder="Mín. (R$)"
            :value="filtros.precoMin || ''"
            @input="filtros.precoMin = numero(($event.target as HTMLInputElement).value)"
          />
        </div>
        <div>
          <label class="pl-sr" for="pl-pmax">Preço máximo</label>
          <input
            id="pl-pmax"
            type="text"
            inputmode="numeric"
            placeholder="Máx. (R$)"
            :value="filtros.precoMax || ''"
            @input="filtros.precoMax = numero(($event.target as HTMLInputElement).value)"
          />
        </div>
      </div>
    </fieldset>

    <fieldset v-for="c in [{ k: 'quartos', t: 'Quartos' }, { k: 'suites', t: 'Suítes' }, { k: 'vagas', t: 'Vagas' }] as const" :key="c.k" class="pl-fs">
      <legend>{{ c.t }}</legend>
      <div class="pl-stp">
        <button
          v-for="n in 4"
          :key="n"
          type="button"
          :aria-pressed="filtros[c.k] === n"
          :aria-label="`${c.t}: ${n} ou mais`"
          @click="degrau(c.k, n)"
        >
          {{ n }}+
        </button>
      </div>
    </fieldset>

    <fieldset class="pl-fs">
      <legend>Área mínima</legend>
      <label class="pl-sr" for="pl-area">Área mínima em metros quadrados</label>
      <input
        id="pl-area"
        class="pl-in"
        type="text"
        inputmode="numeric"
        placeholder="m²"
        :value="filtros.areaMin || ''"
        @input="filtros.areaMin = numero(($event.target as HTMLInputElement).value)"
      />
    </fieldset>

    <div class="pl-fs">
      <label class="pl-opt">
        <input v-model="filtros.altoPadrao" type="checkbox" /> Só alto padrão
      </label>
    </div>
  </div>
</template>

<style scoped>
.pl-fs {
  margin: 0;
  padding: 14px 16px;
  border: 0;
  border-bottom: 1px solid var(--pl-line);
  min-width: 0;
}
.pl-fs legend {
  float: left;
  width: 100%;
  padding: 0;
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--pl-ink);
}
.pl-fs legend + * {
  clear: left;
}
.pl-opt {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 32px;
  font-size: 14px;
  cursor: pointer;
}
.pl-opt input {
  flex: none;
  width: 18px;
  height: 18px;
  accent-color: var(--pl-primary);
}
.pl-opt small {
  margin-left: auto;
  color: var(--pl-ink3);
  font-variant-numeric: tabular-nums;
}
.pl-opt.zero {
  color: var(--pl-ink3);
}
.pl-rolagem {
  max-height: 220px;
  overflow: auto;
}
.pl-rng {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.pl-rng input,
.pl-in {
  width: 100%;
  height: 40px;
  padding: 0 10px;
  border: 1px solid var(--pl-line2);
  border-radius: var(--pl-r);
  font: inherit;
  font-size: 16px;
  background: #fff;
}
.pl-rng input::placeholder,
.pl-in::placeholder {
  color: var(--pl-ink3);
}
.pl-stp {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.pl-stp button {
  min-width: 46px;
  height: 40px;
  padding: 0 10px;
  border: 1px solid var(--pl-line2);
  border-radius: var(--pl-r);
  background: #fff;
  font: inherit;
  font-weight: 600;
  color: var(--pl-ink);
}
.pl-stp button[aria-pressed='true'] {
  background: var(--pl-primary);
  border-color: var(--pl-primary);
  color: #fff;
}
.pl-f :focus-visible {
  outline: 2px solid var(--pl-primary);
  outline-offset: 2px;
}
</style>
