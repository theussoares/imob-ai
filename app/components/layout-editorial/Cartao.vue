<script setup lang="ts">
import type { PropertyCard } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import { propertyPath } from '~~/shared/utils/property-url'
import { fotoDoCard, localDoCartao, medidasDoCartao, type AberturaDaLista } from '~~/shared/utils/editorial-vitrine'

/**
 * Cartão de imóvel do Editorial: foto grande, preço em tipo de título, nada de
 * carrossel nem selo sobre a foto. Com mouse, a segunda foto surge por cima da
 * capa: mostra mais um ambiente sem setas nem bolinhas para operar.
 *
 * Não reaproveita `PropertyCard` de propósito: aquele é o cartão denso da
 * Vitrine (carrossel, selo, código, especificações em linha) e o Editorial
 * quer o oposto, "menos imóveis, mais desejo". Reaproveitados daqui: o mesmo
 * link canônico (`propertyPath`) e as mesmas especificações
 * (`propertySpecs`, por `medidasDoCartao`), para o número nunca divergir do da ficha.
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
    /** Abre a lista de busca: a forma muda com a largura (ver `aberturaDaLista`). */
    abertura?: { tres: AberturaDaLista; duas: AberturaDaLista } | null
    /** A lista inteira é da mesma cidade: o cartão mostra só o bairro. */
    semCidade?: boolean
    /** A foto se revela ao rolar. Só na lista, abaixo da primeira fila. */
    revela?: boolean
  }>(),
  { grande: false, prioridade: false, abertura: null, semCidade: false, revela: false },
)

const p = computed(() => props.property)
const aluguel = computed(() => p.value.purpose === 'aluguel')
const local = computed(() => localDoCartao(p.value, props.semCidade))
const tipo = computed(() => PROPERTY_TYPE_LABELS[p.value.type])
const medidas = computed(() => medidasDoCartao(p.value))
const foto = computed(() => fotoDoCard(p.value, props.grande))
/**
 * A derivada de 1600px, só para a abertura e só nas larguras em que ela é desenhada
 * grande. O primeiro cartão sempre recebe `abertura`, mas a forma pode ser `comum`
 * (lista ordenada por preço, por exemplo): ali a de 640px basta.
 */
const fontesGrandes = computed(() => {
  const grande = p.value.images[0]?.url
  const a = props.abertura
  if (!a || !grande) return []
  const srcset = `${foto.value} 640w, ${grande} 1600w`
  const out: { media: string; sizes: string; srcset: string }[] = []
  if (a.tres !== 'comum')
    out.push({ media: '(min-width: 1100px)', sizes: a.tres === 'dupla' ? '590px' : '800px', srcset })
  if (a.duas !== 'comum')
    out.push({ media: '(min-width: 700px) and (max-width: 1099.98px)', sizes: '60vw', srcset })
  return out
})

/**
 * A segunda foto só entra no DOM quando o mouse passa pela primeira vez: são até
 * 12 cartões, e baixar todas de antemão dobraria o peso da lista para um efeito
 * que quem está no celular nunca vê. `pointerType` barra o toque, que também
 * dispara `pointerenter`. Ela só aparece depois de carregada; se falhar, a capa fica.
 */
const segunda = ref<string | null>(null)
const segundaPronta = ref(false)
function chegou(e: PointerEvent) {
  if (e.pointerType === 'mouse') segunda.value ??= p.value.images[1]?.url ?? null
}
</script>

<template>
  <article
    class="ed-pc"
    :class="[
      { 'ed-pc--grande': grande, 'ed-pc--abre': abertura, 'ed-pc--revela': revela },
      abertura && `ed-pc--tres-${abertura.tres} ed-pc--duas-${abertura.duas}`,
    ]"
    @pointerenter="chegou"
  >
    <div class="ed-ph ed-pc-foto" :class="{ 'ed-pc-foto--tem': foto }">
      <picture v-if="foto">
        <!-- Abaixo de 700px a abertura é um cartão comum: a de 640px basta. Com
             `srcset` direto no `<img>`, tela de densidade 3 baixaria a de 1600px. -->
        <source
          v-for="f in fontesGrandes"
          :key="f.media"
          :media="f.media"
          :srcset="f.srcset"
          :sizes="f.sizes"
        />
        <img
          class="ed-pc-capa"
          :src="foto"
          :alt="local ? `${tipo} em ${local}` : tipo"
          :loading="prioridade ? 'eager' : 'lazy'"
          :fetchpriority="prioridade ? 'high' : undefined"
          decoding="async"
        />
      </picture>
      <img
        v-if="segunda"
        class="ed-pc-segunda"
        :class="{ pronta: segundaPronta }"
        :src="segunda"
        alt=""
        decoding="async"
        @load="segundaPronta = true"
      />
      <span class="ed-pc-ver ed-seta" aria-hidden="true">Ver imóvel</span>
    </div>
    <div class="ed-pc-corpo">
      <p class="ed-pc-preco ed-d">
        <template v-if="p.price > 0">{{ formatBRL(p.price) }}<small v-if="aluguel"> /mês</small></template>
        <template v-else>Sob consulta</template>
      </p>
      <h3>
        <NuxtLink class="ed-pc-link" :to="propertyPath(p)">{{ tipo }}</NuxtLink
        ><span v-if="p.highStandard" class="ed-pc-alto"> · Alto padrão</span>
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
/* Enquanto a foto carrega, um tom do papel. O degradê da marca (de `.ed-ph`) fica
   só para imóvel sem foto: ao filtrar, a grade inteira piscava na cor da marca. */
.ed-pc-foto--tem {
  background: var(--ed-paper-2);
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
  transition:
    transform 0.9s var(--ed-ease),
    opacity 0.35s;
}
.ed-pc-segunda {
  opacity: 0;
}
.ed-pc-ver {
  position: absolute;
  left: 0;
  bottom: 0;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 18px;
  background: var(--ed-paper);
  color: var(--ed-ink);
  font-size: 14px;
  font-weight: 600;
  translate: 0 101%;
  transition: translate 0.35s var(--ed-ease);
}
@media (hover: hover) {
  .ed-pc:hover .ed-pc-foto img {
    transform: scale(1.035);
  }
  .ed-pc:hover .ed-pc-segunda.pronta {
    opacity: 1;
  }
  .ed-pc:hover .ed-pc-ver {
    translate: none;
  }
  .ed-pc:hover .ed-pc-link {
    background-size: 100% 1px;
  }
}
/* Quem chega por teclado recebe a mesma dica de que o cartão abre. */
.ed-pc:has(.ed-pc-link:focus-visible) .ed-pc-ver {
  translate: none;
}

/* ---------- Abertura da lista ---------- */
/* Começa um pouco maior e assenta. Sem opacidade: é a candidata a LCP da página. */
@keyframes ed-abre {
  from {
    scale: 1.05;
  }
}
.ed-pc--abre .ed-pc-capa {
  animation: ed-abre 900ms var(--ed-ease);
}
@media (min-width: 700px) and (max-width: 1099.98px) {
  .ed-pc--duas-linha {
    flex-direction: row;
    align-items: center;
    gap: 32px;
  }
  .ed-pc--duas-linha .ed-pc-foto {
    flex: 0 0 60%;
    aspect-ratio: 16 / 10;
  }
}
@media (min-width: 1100px) {
  .ed-pc--tres-linha {
    flex-direction: row;
    align-items: center;
    gap: 40px;
  }
  .ed-pc--tres-linha .ed-pc-foto {
    flex: 0 0 66%;
    aspect-ratio: 16 / 10;
  }
  .ed-pc--tres-quadro .ed-pc-foto {
    flex: 1 1 auto;
    aspect-ratio: auto;
    min-height: 320px;
  }
  .ed-pc--tres-quadro .ed-pc-preco,
  .ed-pc--tres-linha .ed-pc-preco {
    font-size: clamp(38px, 3.6vw, 48px);
  }
}
/* A linha do tempo é do contêiner e o corte é na foto: medir pelo `<img>` pegaria o
   `overflow: hidden` do contêiner como caixa de rolagem, e cortar o contêiner
   deixaria um buraco no lugar do tom de fundo. O intervalo passa da entrada na tela
   de propósito: terminando nela, a parte cortada ficava sempre abaixo da borda e
   ninguém via o movimento. Sem suporte (ou com movimento reduzido), a foto
   simplesmente está lá. */
@supports (animation-timeline: view()) {
  @media (min-width: 900px) and (prefers-reduced-motion: no-preference) {
    @keyframes ed-revela {
      from {
        clip-path: inset(0 0 55% 0);
      }
      to {
        clip-path: inset(0);
      }
    }
    .ed-pc--revela .ed-pc-foto {
      view-timeline: --ed-foto block;
    }
    .ed-pc--revela .ed-pc-foto img {
      animation: ed-revela linear both;
      animation-timeline: --ed-foto;
      animation-range: entry 20% cover 35%;
    }
  }
}
.ed-pc-corpo {
  padding-top: 16px;
  min-width: 0;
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
  padding-bottom: 2px;
  background: linear-gradient(currentColor, currentColor) 0 100% / 0 1px no-repeat;
  transition: background-size 0.35s var(--ed-ease);
}
.ed-pc-alto {
  color: var(--ed-muted);
  font-weight: 500;
}
.ed-pc-link::after {
  content: '';
  position: absolute;
  inset: 0;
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
