<script setup lang="ts">
import { LIMITE_ANUNCIOS, contaParaLimite, type AnuncioDoAnunciante, type CamposAnuncio } from '~~/shared/models/classificados'
import { enviarFotosLocais, planoDeFotos, type FotoItem } from '~/utils/foto-anuncio'

/**
 * Criar anúncio: POST sem fotos, sobe cada foto, PUT com o plano. É esta a ordem porque a foto pendente mora numa
 * pasta com o id do imóvel, que só existe depois do POST (ver `criarAnuncioDaSessao`).
 *
 * Três etapas que podem cair no meio, e a tela precisa dizer onde parou: `criadoId` guarda o anúncio já criado para a
 * nova tentativa NÃO criar outro (gastaria uma das 3 vagas), e `fotos` é atualizado com o que já subiu para a
 * nova tentativa só enviar o que falta.
 */
definePageMeta({ middleware: 'anunciante' })

const rastreio = useClassificadosRastreio()
const conta = useAnuncianteConta()

const fotos = ref<FotoItem[]>([])
const enviando = ref(false)
const erro = ref('')
const criadoId = ref<string | null>(null)
const usados = ref<number | null>(null)
const falhaContagem = ref(false)
let registrouFotos = false

onMounted(async () => {
  try {
    const lista = await anuncianteFetch<AnuncioDoAnunciante[]>('/api/classificados/anuncios')
    usados.value = lista.filter((a) => contaParaLimite(a.situacao)).length
  } catch {
    // Sem a contagem a tela segue: o servidor recusa o 4º anúncio de qualquer jeito, com a mensagem do limite.
    falhaContagem.value = true
  }
})

const emailPendente = computed(() => !!conta.value && !conta.value.emailConfirmado && !conta.value.anunciante.criadoPor)
const noLimite = computed(() => usados.value !== null && usados.value >= LIMITE_ANUNCIOS && !criadoId.value)
const bloqueio = computed(() => {
  if (noLimite.value) return `Você já tem ${LIMITE_ANUNCIOS} anúncios no ar ou em análise. Tire um do ar ou marque-o como alugado ou vendido para criar outro.`
  if (emailPendente.value) return 'Confirme o seu e-mail para enviar o anúncio: procure o link na sua caixa de entrada (e no spam).'
  return ''
})

function aoAdicionarFotos() {
  if (registrouFotos) return
  registrouFotos = true
  rastreio.cadastro('fotos')
}

async function enviar(campos: CamposAnuncio) {
  enviando.value = true
  erro.value = ''
  try {
    // Nova tentativa: o anúncio já existe e o formulário pode ter mudado, então os campos vão por PUT (em análise,
    // vão direto ao imóvel) em vez de se perderem.
    const repetindo = !!criadoId.value
    if (!criadoId.value) {
      const criado = await anuncianteFetch<AnuncioDoAnunciante>('/api/classificados/anuncios', { method: 'POST', body: { campos } })
      criadoId.value = criado.propertyId
    }
    if (fotos.value.length) fotos.value = await enviarFotosLocais(criadoId.value, fotos.value, undefined, (parcial) => { fotos.value = parcial })
    if (repetindo || fotos.value.length) {
      await anuncianteFetch(`/api/classificados/anuncios/${criadoId.value}`, {
        method: 'PUT',
        body: { ...(repetindo ? { campos } : {}), ...(fotos.value.length ? { fotos: planoDeFotos(fotos.value) } : {}) },
      })
    }
    rastreio.cadastro('concluido')
    await navigateTo({ path: `/anunciar/${criadoId.value}`, query: { enviado: '1' } })
  } catch (e) {
    const parcial = criadoId.value
      ? ' O anúncio já foi criado: tente de novo para enviar o que faltou, ou abra-o em "Meus anúncios" e adicione as fotos por lá.'
      : ''
    erro.value = mensagemDoErro(e, 'Não foi possível enviar o anúncio agora. Tente de novo em instantes.') + parcial
  } finally {
    enviando.value = false
  }
}
</script>

<template>
  <ClassificadosAnuncianteMoldura titulo="Novo anúncio" largura="larga" painel>
    <p class="an-sub" role="status">
      <template v-if="usados !== null">Você tem {{ usados }} de {{ LIMITE_ANUNCIOS }} anúncios no ar ou em análise. </template>
      Depois de enviado, o anúncio é conferido por nossa equipe antes de ir ao ar.
    </p>
    <ClassificadosFormularioAnuncio
      v-model:fotos="fotos"
      :enviando="enviando"
      :erro="erro"
      :bloqueio="bloqueio"
      rotulo-enviar="Enviar para análise"
      @fotos-adicionadas="aoAdicionarFotos"
      @enviar="enviar"
    />
  </ClassificadosAnuncianteMoldura>
</template>
