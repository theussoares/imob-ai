<script setup lang="ts">
import type { Property, PropertyCard, PropertyEncerrado } from "~~/shared/models/property";
import { redirectCanonicoDoImovel } from "~~/shared/utils/property-url";

const route = useRoute();
const requestFetch = useRequestFetch();
const code = computed(() => String(route.params.codigo));

// useRequestFetch (não $fetch): encaminha Host/cookies da requisição original, sem
// os quais a chamada interna no SSR não resolve o tenant e cai no fallback —
// servindo 404 ou, pior, o imóvel de outro tenant.
const { data: property, error } = await useAsyncData(
  `property:${code.value}`,
  () => requestFetch<Property>(`/api/properties/${code.value}`),
);

/**
 * Imóvel vendido, alugado ou em rascunho responde 410, não 404.
 *
 * O 404 diz ao Google "este endereço não existe", e o Search Console listava
 * cada anúncio encerrado como erro. 410 diz "existiu e saiu de vez", e quem
 * chega por um link antigo encontra o aviso e imóveis parecidos em vez da
 * página de erro. Mandar para a categoria com 301 foi descartado: o Google
 * trata redirecionar um item removido para uma lista como soft 404, e a pessoa
 * nem fica sabendo por que não vê o imóvel que procurava.
 *
 * A segunda busca só acontece quando a primeira falha, então o imóvel ativo,
 * que é quase todo o tráfego, não paga nada a mais.
 *
 * Sem o 301 de slug: o endereço encerrado não tem canônico para onde ir, e
 * qualquer primeiro segmento recebe o mesmo 410.
 */
let encerrado: { imovel: PropertyEncerrado; semelhantes: PropertyCard[] } | null = null;
if (error.value || !property.value) {
  const { data: fechado, error: erroFechado } = await useAsyncData(
    `encerrado:${code.value}`,
    () =>
      requestFetch<{ imovel: PropertyEncerrado; semelhantes: PropertyCard[] }>(
        `/api/properties/${code.value}/encerrado`,
      ),
  );
  if (erroFechado.value || !fechado.value) {
    throw createError({
      statusCode: 404,
      statusMessage: "Imóvel não encontrado.",
    });
  }
  encerrado = fechado.value;
  // Só no servidor: no navegador a resposta já foi entregue, e o status que
  // importa é o que o robô recebeu.
  if (import.meta.server) setResponseStatus(useRequestEvent()!, 410);
  // O Google não indexa 410, mas o noindex vale para quem não lê status
  // (prévia de link, buscador menor) e deixa a intenção explícita no HTML.
  useSeoMeta({ robots: "noindex" });
}

const ativo = encerrado ? null : property.value;
const layout = useSiteLayout();

if (ativo) {
  // O primeiro segmento é decorativo e envelhece quando o imóvel é editado. Em vez
  // de 404, manda para o canônico atual — link já divulgado continua valendo.
  // A query (fbclid, gclid, ...) vai junto: é o mesmo link de anúncio, só com o
  // slug desatualizado ou o código sem o zero à esquerda.
  const destino = redirectCanonicoDoImovel(String(route.params.slug), code.value, ativo);
  if (destino) {
    await navigateTo(
      { path: destino, query: route.query },
      { redirectCode: 301, replace: true },
    );
  }
  // Aqui, e não no componente da ficha: são três desenhos (um por layout) e um
  // SEO só. Ver o composable.
  useImovelAtivoSeo(ativo);
}
</script>

<template>
  <ImovelEncerrado
    v-if="encerrado"
    :imovel="encerrado.imovel"
    :semelhantes="encerrado.semelhantes"
  />
  <!-- Só a ficha ATIVA muda por layout. O SEO (redirect canônico, 410) é
       desta página e vale igual para os três. -->
  <LayoutEditorialImovel v-else-if="ativo && layout === 'editorial'" :property="ativo" />
  <LayoutPortalImovel v-else-if="ativo && layout === 'portal'" :property="ativo" />
  <ImovelAtivo v-else-if="ativo" :property="ativo" />
</template>
