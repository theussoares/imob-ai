<script setup lang="ts">
import { FORMATO_EMAIL } from '~~/shared/utils/portal-entrada'
import { credencialDaUrl, linkRecusadoNaUrl, MINIMO_DA_SENHA, validarNovaSenha, type TipoDeLink } from '~~/shared/utils/auth-credencial'

/**
 * Duas telas na mesma rota, porque é um endereço só: o e-mail de "você já tem conta" leva aqui pedindo o link, e o
 * link de recuperação volta aqui trazendo o token.
 *
 * O pedido usa `resetPasswordForEmail` no navegador porque não existe endpoint de recuperação dos classificados
 * (o da Área do Cliente só atende `portal_users`). Custo conhecido: o e-mail sai pelo remetente global do projeto
 * Supabase, sem o nome do site. Um endpoint próprio, como o do portal, resolve e fica como melhoria.
 *
 * A resposta é a MESMA com ou sem conta: dizer "e-mail não encontrado" faria desta tela um verificador de contas.
 *
 * Como em `definir-senha.vue`, o `token_hash` só é verificado no clique em "Continuar".
 */
const email = ref('')
const erroEmail = ref('')
const erroGeral = ref('')
const enviando = ref(false)
const enviado = ref(false)

const modo = ref<'pedir' | 'verificando' | 'confirmar' | 'confirmando' | 'nova' | 'salvando' | 'invalido'>('pedir')
const pendente = ref<{ tokenHash: string; otp: TipoDeLink } | null>(null)
const senha = ref('')
const confirma = ref('')
const erroSenha = ref<{ campo: 'senha' | 'confirma'; texto: string } | null>(null)

watch([modo, enviado], async () => {
  await nextTick()
  document.getElementById('titulo-pagina')?.focus()
})
watch([senha, confirma], () => {
  erroSenha.value = null
})

onMounted(async () => {
  const href = window.location.href
  const credencial = credencialDaUrl(href)
  const temHash = /[#&?](access_token|error|error_code)=/.test(window.location.hash + window.location.search)
  if (!credencial && !temHash) return
  modo.value = 'verificando'
  if (!credencial && linkRecusadoNaUrl(href)) {
    modo.value = 'invalido'
    return
  }
  if (credencial?.tipo === 'token_hash') {
    pendente.value = { tokenHash: credencial.tokenHash, otp: credencial.otp }
    modo.value = 'confirmar'
    return
  }
  try {
    const sb = await getAnuncianteSupabase()
    if (credencial?.tipo === 'code') {
      const { error } = await sb.auth.exchangeCodeForSession(credencial.code)
      if (error) throw error
    } else if (credencial?.tipo === 'tokens') {
      const { error } = await sb.auth.setSession({ access_token: credencial.accessToken, refresh_token: credencial.refreshToken })
      if (error) throw error
    } else {
      modo.value = 'invalido'
      return
    }
    history.replaceState(null, '', window.location.pathname)
    modo.value = 'nova'
  } catch {
    modo.value = 'invalido'
  }
})

async function pedir() {
  erroEmail.value = ''
  erroGeral.value = ''
  const digitado = email.value.trim()
  if (!FORMATO_EMAIL.test(digitado)) {
    erroEmail.value = 'Confira o e-mail: parece que falta algo, como o @ ou o domínio.'
    document.getElementById('email')?.focus()
    return
  }
  enviando.value = true
  try {
    const sb = await getAnuncianteSupabase()
    const { error } = await sb.auth.resetPasswordForEmail(digitado, { redirectTo: `${window.location.origin}/anunciar/recuperar-senha` })
    // Só erro de rede/limite chega aqui; "e-mail inexistente" o Supabase não diferencia na resposta.
    if (error) throw error
    enviado.value = true
  } catch {
    erroGeral.value = 'Não foi possível enviar agora. Tente de novo em instantes.'
  } finally {
    enviando.value = false
  }
}

async function continuar() {
  if (!pendente.value) return
  modo.value = 'confirmando'
  try {
    const sb = await getAnuncianteSupabase()
    const { error } = await sb.auth.verifyOtp({ token_hash: pendente.value.tokenHash, type: pendente.value.otp })
    if (error) throw error
    history.replaceState(null, '', window.location.pathname)
    modo.value = 'nova'
  } catch {
    modo.value = 'invalido'
  }
}

async function salvar() {
  const problema = validarNovaSenha(senha.value, confirma.value)
  if (problema) {
    const campo = senha.value.length < MINIMO_DA_SENHA ? 'senha' : 'confirma'
    erroSenha.value = { campo, texto: problema }
    await nextTick()
    document.getElementById(campo)?.focus()
    return
  }
  modo.value = 'salvando'
  erroGeral.value = ''
  try {
    const sb = await getAnuncianteSupabase()
    const { error } = await sb.auth.updateUser({ password: senha.value })
    if (error) throw error
    await useAnuncianteAuth().init()
    await navigateTo('/anunciar')
  } catch (e) {
    erroGeral.value = friendlyErrorMessage(e, 'Não foi possível definir a senha.')
    modo.value = 'nova'
  }
}

const titulo = computed(() => {
  if (modo.value === 'pedir') return enviado.value ? 'Confira seu e-mail' : 'Recuperar senha'
  if (modo.value === 'invalido') return 'Este link não vale mais'
  if (modo.value === 'nova' || modo.value === 'salvando') return 'Crie uma senha nova'
  return 'Recuperar senha'
})
</script>

<template>
  <ClassificadosAnuncianteMoldura :titulo="titulo">
    <template v-if="modo === 'pedir'">
      <div v-if="enviado" class="an-card" role="status">
        <p class="an-sub">Se esse e-mail tiver cadastro, você vai receber um link para criar uma senha nova. Confira também a caixa de spam.</p>
        <div class="an-acoes"><NuxtLink to="/anunciar/entrar" class="an-btn an-btn-contorno">Voltar para entrar</NuxtLink></div>
      </div>
      <form v-else class="an-card" novalidate @submit.prevent="pedir">
        <p class="an-sub">Informe o e-mail do cadastro e enviaremos um link para criar uma senha nova.</p>
        <div v-if="erroGeral" class="an-caixa an-caixa-erro" role="alert"><p>{{ erroGeral }}</p></div>
        <label class="an-lbl" for="email" style="margin-top: 0">E-mail</label>
        <input id="email" v-model="email" class="an-inp" type="email" inputmode="email" autocomplete="email" :aria-invalid="erroEmail ? 'true' : undefined" :aria-describedby="erroEmail ? 'erro-email' : undefined">
        <p v-if="erroEmail" id="erro-email" class="an-erro-campo">{{ erroEmail }}</p>
        <div class="an-acoes">
          <button class="an-btn an-btn-ipe" type="submit" :disabled="enviando">{{ enviando ? 'Enviando…' : 'Enviar link' }}</button>
          <NuxtLink to="/anunciar/entrar" class="an-btn an-btn-contorno">Voltar</NuxtLink>
        </div>
      </form>
    </template>

    <div v-else-if="modo === 'verificando'" class="an-card"><p class="an-sub" role="status">Verificando o link…</p></div>

    <div v-else-if="modo === 'confirmar' || modo === 'confirmando'" class="an-card">
      <p class="an-sub">Falta um clique para você escolher a sua senha nova.</p>
      <div class="an-acoes">
        <button class="an-btn an-btn-ipe" type="button" :disabled="modo === 'confirmando'" @click="continuar">{{ modo === 'confirmando' ? 'Conferindo o link…' : 'Continuar' }}</button>
      </div>
    </div>

    <form v-else-if="modo === 'nova' || modo === 'salvando'" class="an-card" novalidate @submit.prevent="salvar">
      <div v-if="erroGeral" class="an-caixa an-caixa-erro" role="alert"><p>{{ erroGeral }}</p></div>
      <label class="an-lbl" for="senha" style="margin-top: 0">Nova senha</label>
      <input id="senha" v-model="senha" class="an-inp" type="password" autocomplete="new-password" maxlength="72" :aria-invalid="erroSenha?.campo === 'senha' ? 'true' : undefined" :aria-describedby="erroSenha?.campo === 'senha' ? 'regra-senha erro-senha' : 'regra-senha'">
      <p id="regra-senha" class="an-dica">Pelo menos {{ MINIMO_DA_SENHA }} caracteres.</p>
      <p v-if="erroSenha?.campo === 'senha'" id="erro-senha" class="an-erro-campo">{{ erroSenha.texto }}</p>
      <label class="an-lbl" for="confirma">Repita a senha</label>
      <input id="confirma" v-model="confirma" class="an-inp" type="password" autocomplete="new-password" maxlength="72" :aria-invalid="erroSenha?.campo === 'confirma' ? 'true' : undefined" :aria-describedby="erroSenha?.campo === 'confirma' ? 'erro-confirma' : undefined">
      <p v-if="erroSenha?.campo === 'confirma'" id="erro-confirma" class="an-erro-campo">{{ erroSenha.texto }}</p>
      <div class="an-acoes">
        <button class="an-btn an-btn-ipe" type="submit" :disabled="modo === 'salvando'">{{ modo === 'salvando' ? 'Salvando…' : 'Salvar e entrar' }}</button>
      </div>
    </form>

    <div v-else class="an-card">
      <p class="an-sub">Este link já foi usado ou passou do prazo. Peça um link novo: ele chega no seu e-mail em instantes.</p>
      <div class="an-acoes">
        <a href="/anunciar/recuperar-senha" class="an-btn an-btn-ipe">Pedir um link novo</a>
        <NuxtLink to="/anunciar/entrar" class="an-btn an-btn-contorno">Entrar</NuxtLink>
      </div>
    </div>
  </ClassificadosAnuncianteMoldura>
</template>
