<script setup lang="ts">
import { resolveFooterPages, STATIC_FOOTER_PAGES } from '~~/shared/utils/footer-pages'
import { formatTenantAddress, googleMapsLink, hasStructuredAddress } from '~~/shared/utils/address'
import { logoDoRodape } from '~~/shared/utils/logo-por-fundo'

/**
 * Rodapé do layout Portal.
 *
 * Não busca o catálogo, de propósito: ele está em TODA página, inclusive a do
 * imóvel, que evita pôr o catálogo no HTML (ver `ImovelAtivo.vue`). Por isso
 * não há coluna "Bairros" com links gerados — os bairros têm link na home e na
 * busca, onde o catálogo já está carregado.
 *
 * Mapa embutido (iframe do Google) também fica de fora: o `AppFooter` o abre só
 * sob clique por custo de TBT, e aqui basta o link "Abrir no Google Maps".
 *
 * A política de privacidade vem do registro de páginas (`obrigatoria`): o
 * cliente pode renomeá-la, não escondê-la — LGPD art. 9º.
 */
const tenant = useTenant()
const logo = computed(() => logoDoRodape(tenant.value, 'portal'))
const { whatsappLink } = useContact()
const { name: builtByName, link: builtByLinkOrNull } = useBuiltBy()

const endereco = computed(() =>
  tenant.value && hasStructuredAddress(tenant.value) ? formatTenantAddress(tenant.value) : '',
)
const mapaLink = computed(() =>
  tenant.value && hasStructuredAddress(tenant.value) ? googleMapsLink(tenant.value) : null,
)
const texto = computed(() => {
  const proprio = tenant.value?.footerText?.trim()
  if (proprio) return proprio
  const cidade = tenant.value?.city
  const uf = tenant.value?.state ? `/${tenant.value.state}` : ''
  return cidade
    ? `Atendimento personalizado para compra, venda e locação de imóveis em ${cidade}${uf} e região.`
    : 'Atendimento personalizado para compra, venda e locação de imóveis.'
})
const paginas = computed(() =>
  resolveFooterPages(STATIC_FOOTER_PAGES, tenant.value?.footerPages ?? {}, {
    about: tenant.value?.aboutEnabled === true,
  }),
)
const extras = computed(() => tenant.value?.footerLinks ?? [])
const perfis = computed(() =>
  [
    { icon: 'instagram', label: 'Instagram', href: tenant.value?.instagram },
    { icon: 'world', label: 'Site', href: tenant.value?.website },
  ].filter((p): p is { icon: string; label: string; href: string } => !!p.href),
)
const interno = (href: string) => href.startsWith('/')
const ano = new Date().getFullYear()
</script>

<template>
  <footer class="pl-ft">
    <div class="pl-wrap pl-ft-g">
      <div class="pl-ft-marca">
        <img v-if="logo" class="pl-ft-logo" :src="logo" :alt="tenant?.name || 'Imóveis'" loading="lazy" />
        <p v-else class="pl-ft-nome">{{ tenant?.name || 'Imóveis' }}</p>
        <p>{{ texto }}</p>
      </div>

      <nav aria-label="Imóveis">
        <h2>Imóveis</h2>
        <ul>
          <li><NuxtLink to="/imoveis/a-venda">Comprar</NuxtLink></li>
          <li><NuxtLink to="/imoveis/para-alugar">Alugar</NuxtLink></li>
          <li><NuxtLink to="/quero-vender">Anunciar meu imóvel</NuxtLink></li>
        </ul>
      </nav>

      <nav aria-label="Links do rodapé">
        <h2>A imobiliária</h2>
        <ul>
          <li v-if="tenant?.portalEnabled"><NuxtLink to="/area-cliente">Área do Cliente</NuxtLink></li>
          <li v-for="p in paginas" :key="p.path">
            <NuxtLink :to="p.path">{{ p.label }}</NuxtLink>
          </li>
          <li v-for="l in extras" :key="l.href + l.label">
            <NuxtLink v-if="interno(l.href)" :to="l.href">{{ l.label }}</NuxtLink>
            <a v-else :href="l.href" target="_blank" rel="noopener">{{ l.label }}</a>
          </li>
        </ul>
      </nav>

      <!-- data-nosnippet: o Google chegou a usar o e-mail do rodapé como descrição do resultado da marca. -->
      <div data-nosnippet>
        <h2>Contato</h2>
        <ul>
          <li v-if="tenant?.whatsapp">
            <a :href="whatsappLink()" target="_blank" rel="noopener"><AppIcon name="wa" /> WhatsApp</a>
          </li>
          <li v-if="tenant?.phone">
            <a :href="`tel:${tenant.phone}`"><AppIcon name="phone" /> {{ tenant.phone }}</a>
          </li>
          <li v-if="tenant?.email">
            <a :href="`mailto:${tenant.email}`"><AppIcon name="mail" /> {{ tenant.email }}</a>
          </li>
          <li v-if="endereco" class="pl-ft-end">
            <AppIcon name="pin" /> {{ endereco }}
            <a v-if="mapaLink" :href="mapaLink" target="_blank" rel="noopener">Abrir no Google Maps ↗</a>
          </li>
          <li v-else-if="tenant?.city" class="pl-ft-end">
            <AppIcon name="pin" /> {{ tenant.city }}<template v-if="tenant.state"> · {{ tenant.state }}</template>
          </li>
          <li v-for="p in perfis" :key="p.href">
            <a :href="p.href" target="_blank" rel="noopener"><AppIcon :name="p.icon" /> {{ p.label }}</a>
          </li>
        </ul>
      </div>
    </div>

    <div class="pl-wrap pl-ft-nota">
      <span>
        © {{ ano }} {{ tenant?.name || 'Imóveis' }}<template v-if="tenant?.creci"> — CRECI {{ tenant.creci }}</template>
      </span>
      <span v-if="builtByName">
        Desenvolvido por
        <a v-if="builtByLinkOrNull" :href="builtByLinkOrNull" target="_blank" rel="noopener">{{ builtByName }}</a>
        <template v-else>{{ builtByName }}</template>
      </span>
    </div>
  </footer>
</template>

<style scoped>
.pl-ft {
  background: #10181b;
  color: #c6d0d5;
  margin-top: 40px;
  /* Folga para o botão flutuante da home não cobrir a última linha. */
  padding: 44px 0 88px;
  font-size: 14px;
}
.pl-ft-g {
  display: grid;
  gap: 28px;
  grid-template-columns: 1fr 1fr;
}
.pl-ft-marca {
  grid-column: 1 / -1;
}
@media (min-width: 900px) {
  .pl-ft-g {
    grid-template-columns: 1.4fr 1fr 1fr 1.2fr;
  }
  .pl-ft-marca {
    grid-column: auto;
  }
}
.pl-ft-nome {
  color: #fff;
  font-weight: 700;
  font-size: 17px;
  margin: 0 0 10px;
}
.pl-ft p {
  margin: 0;
  max-width: 44ch;
}
.pl-ft h2 {
  color: #fff;
  font-size: 14px;
  margin: 0 0 12px;
}
.pl-ft ul {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.pl-ft a {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 24px;
  color: inherit;
  text-decoration: none;
}
.pl-ft a:hover {
  color: #fff;
  text-decoration: underline;
}
.pl-ft a:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 2px;
}
.pl-ft-end {
  display: grid;
  gap: 4px;
}
.pl-ft-nota {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px 16px;
  margin-top: 28px;
  padding-top: 18px;
  border-top: 1px solid rgba(255, 255, 255, 0.12);
  color: #9ba8ae;
}
.pl-ft-logo {
  display: block;
  height: 40px;
  max-width: 200px;
  margin: 0 0 10px;
  object-fit: contain;
  object-position: left center;
}
</style>
