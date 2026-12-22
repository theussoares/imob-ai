<script setup lang="ts">
import { DIAS_FORA_DO_AR, DIAS_NO_AR, FOTOS_ANUNCIO_MAX, LIMITE_ANUNCIOS, MOTIVO_DENUNCIA_LABELS } from '~~/shared/models/classificados'
/**
 * ⚠️ Termos de uso do site de classificados: pede revisão jurídica antes de ligar o recurso em produção.
 *
 * Este texto é de engenharia: descreve o que o sistema faz (a plataforma só exibe, a moderação é manual, o limite e os
 * prazos são os do código) e a forma como as responsabilidades foram desenhadas na spec
 * `docs/superpowers/specs/2026-12-16-classificados-design.md` ("Privacidade e termos"). Cláusula de responsabilidade,
 * foro, vedação de conteúdo e consequência de declaração falsa são redação jurídica e não foram revisadas.
 * `docs/runbooks/classificados-lancamento.md` lista isto como bloqueio do lançamento.
 *
 * 404 sem o recurso, como o "Quem somos": estes termos descrevem um serviço que só existe no tenant dos classificados, e
 * numa imobiliária comum seriam texto jurídico falso no domínio de um cliente. Sem `noindex`: é texto legal público,
 * e a /privacidade, a irmã dele, também é indexável.
 *
 * Os números vêm das constantes de `shared/models/classificados.ts`, as mesmas que o cadastro e o cron aplicam; o
 * guardrail (`test/server/privacidade-guardrail.test.ts`) confere isso.
 */
const tenant = useTenant()
const url = useRequestURL({ xForwardedHost: true, xForwardedProto: true })

if (!tenant.value?.classificados) {
  throw createError({ statusCode: 404, statusMessage: 'Página não encontrada.' })
}

const nome = computed(() => tenant.value?.name || 'o site')
const motivos = Object.values(MOTIVO_DENUNCIA_LABELS)

useHead(() => ({
  // Sem o nome do site: o `titleTemplate` do `app.vue` já o acrescenta.
  title: 'Termos de uso',
  link: [{ rel: 'canonical', href: `${url.origin}/termos` }],
}))
</script>

<template>
  <article class="doc">
    <h1>Termos de uso</h1>
    <p class="intro">As regras para anunciar e para usar o {{ nome }}.</p>

    <h2>O que é este site</h2>
    <p>
      O {{ nome }} é um espaço onde proprietários anunciam o próprio imóvel para alugar ou vender. A plataforma
      <b>apenas exibe</b> os anúncios: não participa da negociação, não cobra comissão por ela, não intermedeia o
      contrato nem garante o negócio. Quem fecha o negócio, e responde por ele, são o anunciante e o interessado.
    </p>

    <h2>Quem pode anunciar</h2>
    <p>
      Ao anunciar, você declara ser o <b>proprietário do imóvel ou ter autorização dele</b> para anunciá-lo, e que as
      informações e as fotos do anúncio são verdadeiras e suas, ou que você tem o direito de usá-las. O número de WhatsApp
      informado é o seu, ou de quem você autorizou, e será mostrado a quem pedir o contato do anúncio.
    </p>
    <p>
      Cada anunciante pode ter até <b>{{ LIMITE_ANUNCIOS }} anúncios</b> ao mesmo tempo, somando os que estão no ar e os
      que esperam conferência, e até {{ FOTOS_ANUNCIO_MAX }} fotos em cada um. Para anunciar mais, tire um do ar ou marque
      como alugado ou vendido.
    </p>

    <h2>Conferência dos anúncios</h2>
    <p>
      Todo anúncio novo, e toda alteração dos dados ou das fotos de um anúncio que já está no ar (só o preço vale na
      hora), passa por <b>moderação manual</b> da equipe antes de aparecer. A equipe também <b>confere o número de WhatsApp</b> informado. Ela pode recusar o anúncio, com o
      motivo, e pedir correção. A conferência não é garantia de que o anúncio é verdadeiro ou de que o anunciante é quem
      diz ser: é uma triagem.
    </p>
    <p>
      Se a equipe criar a conta em seu nome, a seu pedido, você aceita estes termos ao assumir a conta e definir a senha.
    </p>

    <h2>Denúncias</h2>
    <p>
      Qualquer pessoa pode denunciar um anúncio, sem cadastro, escolhendo um motivo ({{ motivos.join('; ').toLowerCase() }}).
      A equipe analisa e pode tirar o anúncio do ar. Quem denuncia não é identificado ao anunciante, e o site não guarda
      dado de quem denuncia.
    </p>

    <h2>Quanto tempo o anúncio fica</h2>
    <p>
      O anúncio fica no ar por <b>{{ DIAS_NO_AR }} dias</b>, contados da última aprovação ou renovação. Depois sai do ar e
      fica {{ DIAS_FORA_DO_AR }} dias fora, sem aparecer, e você pode renová-lo. No dia
      <b>{{ DIAS_NO_AR + DIAS_FORA_DO_AR }}</b> ele é apagado, com as fotos. Você pode tirar o anúncio do ar, ou marcá-lo
      como alugado ou vendido, quando quiser. Como os dados são tratados está em
      <NuxtLink to="/privacidade">Privacidade</NuxtLink>.
    </p>

    <h2>O que pode acontecer com o anúncio</h2>
    <p>
      A equipe pode recusar, tirar do ar ou apagar anúncio que descumpra estes termos, que pareça golpe, que seja de quem
      não é o proprietário nem tem autorização, ou que tenha conteúdo impróprio. Em caso de dúvida, ela pode pedir
      comprovação antes de manter o anúncio.
    </p>
  </article>
</template>

<style scoped>
.doc {
  max-width: 720px;
  width: 100%;
  margin: 0 auto;
  padding: 28px 16px 56px;
  line-height: 1.65;
}
h1 {
  font-size: var(--fs-title-lg);
  margin: 0 0 6px;
}
h2 {
  font-size: var(--fs-title-sm);
  margin: 28px 0 8px;
}
.intro {
  color: #6b7280;
  margin: 0 0 8px;
}
p {
  margin: 0 0 12px;
}
</style>
