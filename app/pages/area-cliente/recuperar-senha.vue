<script setup lang="ts">
import { ESPERA_NOVO_LINK_MS, FORMATO_EMAIL, relogioDaEspera } from '~~/shared/utils/portal-entrada'
/**
 * Recuperação de senha do cliente.
 *
 * O envio passa pelo servidor (`/api/portal/recuperar-senha`), e não por
 * `resetPasswordForEmail` no navegador, porque o SMTP do Supabase tem um
 * remetente global por projeto — o cliente veria um nome só, igual para todas as
 * imobiliárias. Pelo servidor, o e-mail sai com o nome desta imobiliária e o
 * Reply-To dela.
 */
// Mesma moldura do login (`PortalAuthShell`), sem o layout do portal.
definePageMeta({ layout: false })

const email = ref('')
const loading = ref(false)
const enviado = ref(false)
const error = ref('')
// Falha de rede não é culpa do que foi digitado: o campo só fica `aria-invalid` quando o erro é do e-mail,
// senão o leitor de tela diria «inválido» sobre um endereço certo e a pessoa o redigitaria à toa.
const erroDoCampo = ref(false)
const reenviando = ref(false)
const avisoReenvio = ref('')
const titulo = ref<HTMLElement | null>(null)

// O relógio vive só nesta página, em memória. Guardá-lo no navegador
// (localStorage) deixaria um rastro de quem pediu recuperação num aparelho
// compartilhado; recarregar zera a contagem, e o servidor continua ignorando
// pedido dentro dos 5 minutos de qualquer jeito, então nada se perde.
const ultimoPedido = ref(0)
const agora = ref(0)
const restante = computed(() => Math.max(0, ESPERA_NOVO_LINK_MS - (agora.value - ultimoPedido.value)))
const relogio = computed(() => relogioDaEspera(restante.value))

let intervalo: ReturnType<typeof setInterval> | null = null
function pararRelogio() {
  if (intervalo) clearInterval(intervalo)
  intervalo = null
}
function iniciarRelogio() {
  pararRelogio()
  ultimoPedido.value = agora.value = Date.now()
  intervalo = setInterval(() => {
    agora.value = Date.now()
    if (restante.value <= 0) pararRelogio()
  }, 1000)
}
onBeforeUnmount(pararRelogio)

const MSG_FALHA_REDE = 'Não foi possível enviar agora. Tente de novo.'

/** `false` só quando o pedido nem chegou ao servidor: aí não há link a caminho e o relógio não pode começar. */
async function pedirLink(): Promise<boolean> {
  try {
    // Chama o NOSSO endpoint, não `resetPasswordForEmail` direto: aquele faz o
    // Supabase enviar, com o remetente global do projeto. Pelo servidor o
    // e-mail sai com o nome e o Reply-To desta imobiliária.
    await $fetch('/api/portal/recuperar-senha', {
      method: 'POST',
      body: { email: email.value.trim() },
    })
  } catch {
    // Sem resposta do servidor não houve pedido: contar 5 minutos de espera por um e-mail que não saiu prenderia a pessoa.
    return false
  }
  // A resposta é a MESMA para e-mail cadastrado e não cadastrado. Dizer "este
  // e-mail não existe" transformaria esta tela num verificador de quem é
  // cliente desta imobiliária, para qualquer um que abrisse a página.
  iniciarRelogio()
  return true
}

async function falhouEnvio(msg: string, doCampo = true) {
  error.value = msg
  erroDoCampo.value = doCampo
  await nextTick()
  document.getElementById('email')?.focus()
}

async function enviar() {
  if (loading.value) return
  avisoReenvio.value = ''
  error.value = ''
  erroDoCampo.value = false
  const digitado = email.value.trim()
  if (!digitado) return falhouEnvio('Informe o e-mail cadastrado.')
  if (!FORMATO_EMAIL.test(digitado)) return falhouEnvio('Confira o e-mail: parece que falta algo, como o @ ou o domínio.')
  loading.value = true
  let chegou = false
  try {
    chegou = await pedirLink()
  } finally {
    loading.value = false
  }
  if (!chegou) return falhouEnvio(MSG_FALHA_REDE, false)
  enviado.value = true
  await nextTick()
  titulo.value?.focus()
}

/**
 * `aria-disabled` e não `disabled` no botão: o desabilitado sai da ordem do
 * Tab, e quem usa teclado ou leitor de tela nunca descobriria por que não pode
 * pedir de novo. Aqui ele segue focável e o motivo é lido via `aria-describedby`.
 */
async function pedirOutro() {
  if (relogio.value !== null || reenviando.value) return
  reenviando.value = true
  avisoReenvio.value = ''
  try {
    avisoReenvio.value = (await pedirLink()) ? 'Pedimos outro link. Confira o e-mail.' : MSG_FALHA_REDE
  } finally {
    reenviando.value = false
  }
}

async function corrigir() {
  enviado.value = false
  avisoReenvio.value = ''
  await nextTick()
  document.getElementById('email')?.focus()
}

useHead({
  title: 'Recuperar senha · Área do Cliente',
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
})
</script>

<template>
  <PortalAuthShell>
    <template v-if="enviado">
      <div role="status">
        <h1 ref="titulo" tabindex="-1">Confira seu e-mail</h1>
        <p class="pa-sub">O link para criar uma nova senha está a caminho.</p>
        <div class="pa-caixa destaque">
          <p>
            Se houver uma conta com esse e-mail, enviamos um link para criar uma
            nova senha. Verifique também a caixa de spam.
          </p>
          <p style="margin: 0">O link vale uma vez só e por pouco tempo.</p>
        </div>

        <p class="pa-digitado">
          E-mail digitado: <b>{{ email.trim() }}</b>
          <button type="button" class="pa-link pa-link-botao" @click="corrigir">Corrigir</button>
        </p>

        <button
          type="button"
          class="pa-btn-contorno"
          :aria-disabled="relogio !== null ? 'true' : undefined"
          :aria-describedby="relogio !== null ? 'espera-msg' : undefined"
          @click="pedirOutro"
        >Pedir outro link</button>
        <!-- `aria-live="off"`: o contador está dentro do `role="status"` e, sem
             isso, o leitor de tela anunciaria cada segundo. -->
        <p id="espera-msg" class="pa-espera" aria-live="off">
          <template v-if="relogio !== null">Não chegou? Você pode pedir outro em {{ relogio }}.</template>
          <template v-else>Não chegou? Peça outro link.</template>
        </p>
        <p class="pa-espera" role="status">{{ avisoReenvio }}</p>
      </div>

      <PortalAuthBarra rotulo="Confira seu e-mail">
        <NuxtLink to="/area-cliente/login" class="pa-btn-contorno">Voltar para o login</NuxtLink>
      </PortalAuthBarra>
    </template>

    <form v-else novalidate @submit.prevent="enviar">
      <h1>Recuperar senha</h1>
      <p class="pa-sub">Informe o e-mail cadastrado e enviaremos um link para você criar uma nova senha.</p>

      <label class="pa-lbl" for="email">E-mail</label>
      <div class="pa-campo">
        <AppIcon name="mail" class="pa-campo-ic" />
        <input
          id="email"
          v-model="email"
          class="pa-inp"
          type="email"
          autocomplete="username"
          inputmode="email"
          autocapitalize="off"
          placeholder="Digite seu e-mail"
          :aria-invalid="erroDoCampo ? 'true' : undefined"
          :aria-describedby="error ? 'email-erro' : undefined"
          required
        >
      </div>

      <p v-if="error" id="email-erro" class="pa-erro" role="alert">{{ error }}</p>

      <p class="pa-voltar">
        <NuxtLink to="/area-cliente/login" class="pa-link">Voltar para o login</NuxtLink>
      </p>

      <PortalAuthBarra rotulo="Recuperar senha">
        <button class="pa-btn" type="submit" :disabled="loading">
          {{ loading ? 'Enviando…' : 'Enviar link' }}
          <AppIcon v-if="!loading" name="arrow-right" />
        </button>
      </PortalAuthBarra>
    </form>
  </PortalAuthShell>
</template>

<style>
/* Alvo de 44px como o link equivalente do login (`.pa-linha-esquerda .pa-link`). */
.pa-voltar .pa-link {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
}
.pa-digitado {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  margin: 16px 0 12px;
  font-size: 14px;
  color: var(--ink-2);
}
.pa-digitado b {
  color: var(--ink);
  overflow-wrap: anywhere;
}
.pa-link-botao {
  min-height: 44px;
  padding: 0 4px;
  border: 0;
  background: none;
  cursor: pointer;
  font-family: inherit;
}
.pa-espera {
  margin: 8px 0 0;
  font-size: 13px;
  color: var(--muted);
  text-align: center;
}
</style>
