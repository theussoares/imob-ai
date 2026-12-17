<script setup lang="ts">
import { normalizarWhatsapp, type Anunciante, type AnuncioDoAnunciante, type CamposAnuncio } from '~~/shared/models/classificados'
import { FORMATO_EMAIL } from '~~/shared/utils/portal-entrada'
import { enviarFotosLocais, planoDeFotos, type FotoItem } from '~/utils/foto-anuncio'

// Atendimento assistido: o moderador cadastra o proprietário e o primeiro anúncio dele. Três etapas, nesta ordem
// (cada uma depende do id da anterior): anunciante -> anúncio sem fotos -> fotos e plano. A tela guarda onde parou
// (`anunciante`, `criadoId`) para a nova tentativa NÃO criar de novo: o anúncio gasta uma das 3 vagas do proprietário
// e o anunciante repetido seria 409 de e-mail. O convite para ele assumir a conta sai por e-mail; o link nunca passa por aqui.
definePageMeta({ layout: 'gestao', middleware: 'gestao' })
useHead({ title: 'Cadastrar anunciante · Gestão' })

const api = useGestaoApi()
const toast = useToast()

const nome = ref('')
const email = ref('')
const whatsapp = ref('')
const consentiu = ref(false)
const erros = reactive<{ nome: string; email: string; whatsapp: string; consentimento: string }>({ nome: '', email: '', whatsapp: '', consentimento: '' })
const erroGeral = ref('')
const jaTemConta = ref(false)
const criandoConta = ref(false)

const anunciante = ref<Anunciante | null>(null)
const emailEnviado = ref(true)
const fotos = ref<FotoItem[]>([])
const criadoId = ref<string | null>(null)
const enviando = ref(false)
const erroAnuncio = ref('')
const reenviando = ref(false)

function validar(): boolean {
  erros.nome = nome.value.trim() ? '' : 'Informe o nome.'
  erros.email = FORMATO_EMAIL.test(email.value.trim()) ? '' : 'Informe um e-mail válido.'
  erros.whatsapp = normalizarWhatsapp(whatsapp.value) ? '' : 'Informe o WhatsApp com DDD, por exemplo (67) 99999-9999.'
  erros.consentimento = consentiu.value ? '' : 'Confirme que o proprietário consentiu na conversa.'
  return !erros.nome && !erros.email && !erros.whatsapp && !erros.consentimento
}

async function criarConta() {
  erroGeral.value = ''
  jaTemConta.value = false
  if (!validar()) return
  criandoConta.value = true
  try {
    const r = await api.post<{ anunciante: Anunciante; emailEnviado: boolean }>('/api/gestao/classificados/anunciantes', {
      nome: nome.value.trim(),
      email: email.value.trim(),
      whatsapp: whatsapp.value,
      consentimentoVerbal: true,
    })
    anunciante.value = r.anunciante
    emailEnviado.value = r.emailEnviado
  } catch (e) {
    if ((e as { status?: number }).status === 409) {
      // Quem chama é a equipe: diz com todas as letras, para ela orientar o proprietário. O cadastro público responde igual para qualquer e-mail, de propósito.
      jaTemConta.value = true
    } else {
      erroGeral.value = (e as Error).message || 'Não foi possível cadastrar agora. Tente de novo.'
    }
  } finally {
    criandoConta.value = false
  }
}

// O convite é de uso único e expira; o reenvio gera outro (o anterior deixa de valer) e vai ao e-mail gravado na conta.
async function reenviarConvite() {
  if (!anunciante.value) return
  reenviando.value = true
  try {
    const r = await api.post<{ emailEnviado: boolean }>(`/api/gestao/classificados/anunciantes/${anunciante.value.id}/convite`, {})
    emailEnviado.value = r.emailEnviado
    if (r.emailEnviado) toast.success('Convite reenviado.')
    else toast.error('O e-mail não saiu de novo. Tente mais tarde.')
  } catch (e) {
    toast.error((e as Error).message || 'Não foi possível reenviar o convite.')
  } finally {
    reenviando.value = false
  }
}

const urlFotos = (propertyId: string) => `/api/gestao/classificados/anunciantes/${anunciante.value!.id}/anuncios/${propertyId}/fotos`

async function enviar(campos: CamposAnuncio) {
  if (!anunciante.value) return
  enviando.value = true
  erroAnuncio.value = ''
  const base = `/api/gestao/classificados/anunciantes/${anunciante.value.id}/anuncios`
  try {
    const repetindo = !!criadoId.value
    if (!criadoId.value) {
      criadoId.value = (await api.post<AnuncioDoAnunciante>(base, { campos })).propertyId
    }
    if (fotos.value.length) fotos.value = await enviarFotosLocais(criadoId.value, fotos.value, (id, corpo, manter) => api.post(urlFotos(id), { fotos: corpo, manter }), (parcial) => { fotos.value = parcial })
    if (repetindo || fotos.value.length) {
      await api.put(`${base}/${criadoId.value}`, { ...(repetindo ? { campos } : {}), ...(fotos.value.length ? { fotos: planoDeFotos(fotos.value) } : {}) })
    }
    toast.success('Anúncio criado e enviado para a fila.')
    await navigateTo('/gestao/classificados/fila')
  } catch (e) {
    const parcial = criadoId.value ? ' O anúncio já foi criado: tente de novo para enviar o que faltou.' : ''
    erroAnuncio.value = ((e as Error).message || 'Não foi possível enviar o anúncio agora.') + parcial
  } finally {
    enviando.value = false
  }
}

const campo =
  'min-h-11 rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]'
const botaoPrincipal = 'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--ink)] bg-[var(--ink)] px-4 font-bold text-[var(--paper)] disabled:cursor-wait disabled:opacity-60'
</script>

<template>
  <section class="[display:grid] gap-4">
    <header>
      <h1 class="m-0 text-[length:var(--fs-title)] leading-tight font-bold">Cadastrar anunciante</h1>
      <p class="mt-1 text-[var(--ink-soft)]">Para o proprietário que não quer cadastrar sozinho: você cria a conta e o anúncio, e ele recebe um e-mail para assumir.</p>
    </header>

    <form v-if="!anunciante" class="[display:grid] max-w-xl gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--paper)] p-4" novalidate @submit.prevent="criarConta">
      <p v-if="jaTemConta" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[var(--danger)]" data-testid="cadastrar-ja-tem-conta">
        Esta pessoa já tem uma conta com este e-mail. Peça que ela entre e publique o anúncio por conta própria, ou que recupere o acesso pelo e-mail dela. Não é possível cadastrá-la de novo aqui.
      </p>
      <p v-if="erroGeral" role="alert" class="m-0 rounded-lg border border-[var(--danger-line)] bg-[var(--danger-ghost)] px-3 py-2 font-bold text-[var(--danger)]">{{ erroGeral }}</p>

      <label class="[display:grid] gap-1 font-semibold" for="cad-nome">
        Nome do proprietário
        <input id="cad-nome" v-model="nome" :class="campo" type="text" maxlength="120" autocomplete="off" :aria-invalid="erros.nome ? 'true' : undefined" :aria-describedby="erros.nome ? 'cad-nome-erro' : undefined">
        <span v-if="erros.nome" id="cad-nome-erro" class="font-normal text-[var(--danger)]">{{ erros.nome }}</span>
      </label>
      <label class="[display:grid] gap-1 font-semibold" for="cad-email">
        E-mail
        <input id="cad-email" v-model="email" :class="campo" type="email" maxlength="254" autocomplete="off" :aria-invalid="erros.email ? 'true' : undefined" :aria-describedby="erros.email ? 'cad-email-erro' : undefined">
        <span v-if="erros.email" id="cad-email-erro" class="font-normal text-[var(--danger)]">{{ erros.email }}</span>
      </label>
      <label class="[display:grid] gap-1 font-semibold" for="cad-whatsapp">
        WhatsApp
        <GestaoCampoTelefone id="cad-whatsapp" v-model="whatsapp" :classe="campo" :erro-externo="erros.whatsapp" />
      </label>
      <label class="flex min-h-11 items-start gap-2.5 font-semibold" for="cad-consentimento">
        <input id="cad-consentimento" v-model="consentiu" type="checkbox" class="mt-1 size-5" :aria-invalid="erros.consentimento ? 'true' : undefined">
        <span>O proprietário consentiu, na conversa, que eu cadastre os dados dele e o anúncio.</span>
      </label>
      <p v-if="erros.consentimento" class="m-0 text-[var(--danger)]">{{ erros.consentimento }}</p>

      <div><button type="submit" :class="botaoPrincipal" :disabled="criandoConta" data-testid="cadastrar-continuar">{{ criandoConta ? 'Cadastrando…' : 'Continuar para o anúncio' }}</button></div>
    </form>

    <template v-else>
      <p class="m-0 rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3.5 py-2.5" role="status" data-testid="cadastrar-conta-criada">
        Conta de {{ anunciante.nome }} criada.
        <template v-if="emailEnviado">O convite para assumir a conta foi enviado por e-mail.</template>
        <strong v-else> O e-mail de convite não saiu: use "Reenviar convite".</strong>
        Agora preencha o anúncio.
        <button type="button" class="ml-1 min-h-11 cursor-pointer font-bold text-[var(--ink)] underline disabled:cursor-wait disabled:opacity-60" :disabled="reenviando" data-testid="cadastrar-reenviar-convite" @click="reenviarConvite">
          {{ reenviando ? 'Reenviando…' : 'Reenviar convite' }}
        </button>
      </p>
      <!-- Mesmo formulário e mesmas fotos do painel do anunciante; `EstiloGestao` só dá a eles os estilos `.an-*`, no tom do /gestao. -->
      <ClassificadosEstiloGestao>
        <ClassificadosFormularioAnuncio v-model:fotos="fotos" :enviando="enviando" :erro="erroAnuncio" rotulo-enviar="Enviar para a fila" @enviar="enviar" />
      </ClassificadosEstiloGestao>
    </template>
  </section>
</template>
