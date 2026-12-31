<script setup lang="ts">
import { resolveFooterPages, STATIC_FOOTER_PAGES } from '~~/shared/utils/footer-pages'
import { formatTenantAddress, googleMapsLink, hasStructuredAddress } from '~~/shared/utils/address'
import { qualifyingNeighborhoods } from '~~/shared/utils/neighborhood'
import { horariosEmTexto } from '~~/shared/utils/editorial-vitrine'
import { logoDoRodape } from '~~/shared/utils/logo-por-fundo'

/**
 * Rodapé do layout Editorial: marca, navegação, bairros e atendimento.
 *
 * Mesmas fontes do `AppFooter` da Vitrine (páginas do registro, links extras,
 * Área do Cliente, crédito do desenvolvedor), para trocar de layout não fazer
 * uma página legal ou o link da política de privacidade desaparecer.
 *
 * Fica sem o mapa embutido, de propósito: o iframe do Google Maps traz o
 * JavaScript do Maps inteiro e a Vitrine já pagou esse custo de TBT uma vez
 * (ver `AppFooter`). Aqui o endereço é texto e o mapa, um link — nenhum script
 * de terceiro é carregado.
 *
 * Na home o rodapé fica enxuto: o guia de bairros e o painel de contato do
 * atendimento já dizem o que as colunas "Bairros" e "Atendimento" diriam, e
 * repetir endereço, horário e WhatsApp a poucos pixels de distância era ruído.
 * Nas demais páginas (ficha, listagem, institucionais) essas colunas são o único
 * contato e voltam. O CRECI, na barra de baixo, fica sempre.
 *
 * Os bairros vêm do catálogo já em cache (`useCatalogCards` tem chave fixa); em
 * página que não carrega o catálogo, a coluna só faz a requisição que a home
 * faria de qualquer jeito.
 */
const tenant = useTenant()
const logo = computed(() => logoDoRodape(tenant.value, 'editorial'))
const { whatsappLink } = useContact()
const { data: cards } = useCatalogCards()
const route = useRoute()
const naHome = computed(() => route.path === '/')

const bairros = computed(() => qualifyingNeighborhoods(cards.value ?? []).slice(0, 6))
const endereco = computed(() =>
  tenant.value && hasStructuredAddress(tenant.value) ? formatTenantAddress(tenant.value) : '',
)
const mapa = computed(() => (tenant.value ? googleMapsLink(tenant.value) : null))
const horarios = computed(() => horariosEmTexto(tenant.value?.openingHours ?? []))

const texto = computed(() => {
  const proprio = tenant.value?.footerText?.trim()
  if (proprio) return proprio
  const cidade = tenant.value?.city
  const uf = tenant.value?.state ? `/${tenant.value.state}` : ''
  return cidade
    ? `Atendimento personalizado para compra, venda e locação de imóveis em ${cidade}${uf} e região.`
    : 'Atendimento personalizado para compra, venda e locação de imóveis.'
})

/**
 * "Quero vender ou alugar" vem do registro de páginas (antes saía também num
 * `<li>` fixo, e o link aparecia duas vezes na mesma coluna). A privacidade
 * sai daqui porque a barra de baixo já a linka, em toda página.
 */
const paginas = computed(() =>
  resolveFooterPages(STATIC_FOOTER_PAGES, tenant.value?.footerPages ?? {}, {
    about: tenant.value?.aboutEnabled === true,
  }).filter((p) => p.path !== '/privacidade'),
)
const links = computed(() => tenant.value?.footerLinks ?? [])
const interno = (href: string) => href.startsWith('/')
const perfis = computed(() =>
  [
    { label: 'Instagram', href: tenant.value?.instagram },
    { label: 'Perfil no Google', href: tenant.value?.googleBusinessUrl },
  ].filter((p): p is { label: string; href: string } => !!p.href),
)
const ano = new Date().getFullYear()
const { name: construidoPor, link: linkConstrutor } = useBuiltBy()
</script>

<template>
  <footer class="ed-ft ed-escuro">
    <div class="ed-wrap">
      <div class="ed-ft-g" :class="{ 'ed-ft-g--home': naHome }">
        <div>
          <img v-if="logo" class="ed-ft-logo" :src="logo" :alt="tenant?.name || 'Imóveis'" loading="lazy" />
          <p v-else class="ed-ft-marca ed-d">{{ tenant?.name || 'Imóveis' }}</p>
          <p class="ed-ft-txt">{{ texto }}</p>
        </div>

        <nav aria-label="Navegue">
          <h2>Navegue</h2>
          <ul>
            <li><NuxtLink to="/imoveis/a-venda">Imóveis à venda</NuxtLink></li>
            <li><NuxtLink to="/imoveis/para-alugar">Imóveis para alugar</NuxtLink></li>
            <li v-if="tenant?.portalEnabled"><NuxtLink to="/area-cliente">Área do Cliente</NuxtLink></li>
            <li v-for="p in paginas" :key="p.path"><NuxtLink :to="p.path">{{ p.label }}</NuxtLink></li>
            <li v-for="l in links" :key="l.href + l.label">
              <NuxtLink v-if="interno(l.href)" :to="l.href">{{ l.label }}</NuxtLink>
              <a v-else :href="l.href" target="_blank" rel="noopener">{{ l.label }}</a>
            </li>
          </ul>
        </nav>

        <nav v-if="!naHome && bairros.length" aria-label="Bairros">
          <h2>Bairros</h2>
          <ul>
            <li v-for="b in bairros" :key="b.slug">
              <NuxtLink :to="`/imoveis/bairro/${b.slug}`">{{ b.label }}</NuxtLink>
            </li>
          </ul>
        </nav>

        <!-- `data-nosnippet`: o Google já usou o e-mail do rodapé da Vitrine como
             descrição do resultado da marca; o atributo tira o bloco do snippet
             sem tirar o contato da página. -->
        <div v-if="!naHome" data-nosnippet>
          <h2>Atendimento</h2>
          <ul>
            <li v-if="tenant?.whatsapp">
              WhatsApp <a :href="whatsappLink()" target="_blank" rel="noopener">{{ tenant.whatsapp }}</a>
            </li>
            <li v-if="tenant?.email"><a :href="`mailto:${tenant.email}`">{{ tenant.email }}</a></li>
            <li v-if="endereco">
              {{ endereco }}
              <template v-if="mapa"><br /><a :href="mapa" target="_blank" rel="noopener">Abrir no Google Maps ↗</a></template>
            </li>
            <li v-else-if="tenant?.city">{{ tenant.city }}<template v-if="tenant.state"> · {{ tenant.state }}</template></li>
            <li v-for="h in horarios" :key="h">{{ h }}</li>
            <li v-for="p in perfis" :key="p.href">
              <a :href="p.href" target="_blank" rel="noopener">{{ p.label }}</a>
            </li>
          </ul>
        </div>
      </div>

      <div class="ed-ft-b">
        <span>
          © {{ ano }} {{ tenant?.name || 'Imóveis' }}<template v-if="tenant?.creci"> — CRECI {{ tenant.creci }}</template>
        </span>
        <NuxtLink to="/privacidade">Política de privacidade</NuxtLink>
        <span v-if="construidoPor">
          Desenvolvido por
          <a v-if="linkConstrutor" :href="linkConstrutor" target="_blank" rel="noopener">{{ construidoPor }}</a>
          <template v-else>{{ construidoPor }}</template>
        </span>
      </div>
    </div>
  </footer>
</template>

<style scoped>
.ed-ft {
  background: #151714;
  color: rgba(255, 255, 255, 0.88);
  padding: 56px 0 28px;
}
.ed-ft-g {
  display: grid;
  gap: 40px;
}
@media (min-width: 900px) {
  .ed-ft-g {
    grid-template-columns: 1.4fr 1fr 1fr 1.3fr;
  }
  .ed-ft-g--home {
    grid-template-columns: 1.4fr 1fr;
  }
}
.ed-ft h2 {
  margin: 0 0 14px;
  font: 700 13px var(--font-body);
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #fff;
}
.ed-ft ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.ed-ft li {
  margin: 8px 0;
  font-size: 15px;
}
.ed-ft a {
  color: inherit;
  text-underline-offset: 4px;
}
.ed-ft-marca {
  margin: 0 0 16px;
  font-size: 28px;
  color: #fff;
}
.ed-ft-txt {
  margin: 0;
  max-width: 36ch;
  font-size: 15px;
}
.ed-ft-b {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 28px;
  margin-top: 40px;
  padding-top: 20px;
  border-top: 1px solid rgba(255, 255, 255, 0.16);
  font-size: 13px;
}
.ed-ft-logo {
  display: block;
  height: 40px;
  max-width: 200px;
  margin: 0 0 16px;
  object-fit: contain;
  object-position: left center;
}
</style>
