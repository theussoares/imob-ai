<script setup lang="ts">
import { normalizarWhatsapp } from '~~/shared/models/classificados'
import { FORMATO_EMAIL } from '~~/shared/utils/portal-entrada'
import { MINIMO_DA_SENHA } from '~~/shared/utils/auth-credencial'

/**
 * Cadastro público. O servidor responde SEMPRE 202, com e-mail novo ou já registrado (para não virar verificador
 * de contas), e por isso a tela de sucesso diz só "se o e-mail for válido, você recebe uma mensagem": prometer
 * "enviamos o link" seria afirmar o que não sabemos para quem já tem conta.
 */
const rastreio = useClassificadosRastreio()

const form = reactive({ nome: '', email: '', whatsapp: '', senha: '', aceite: false })
const { display: whatsappVisivel, onInput: aoDigitarWhatsapp } = usePhoneInput(toRef(form, 'whatsapp'), 'whatsapp')

const enviando = ref(false)
const enviado = ref(false)
const erroGeral = ref('')
const erros = reactive<Record<string, string>>({})
const tituloEnviado = ref<HTMLElement | null>(null)
let abriu = false

/** O funil mede quem COMEÇOU a preencher, não quem abriu a página: no primeiro campo tocado. */
function comecou() {
  if (abriu) return
  abriu = true
  rastreio.cadastro('inicio')
}

function validar(): boolean {
  for (const k of Object.keys(erros)) delete erros[k]
  if (!form.nome.trim()) erros.nome = 'Informe seu nome.'
  if (!FORMATO_EMAIL.test(form.email.trim())) erros.email = 'Confira o e-mail: parece que falta algo, como o @ ou o domínio.'
  if (!normalizarWhatsapp(form.whatsapp)) erros.whatsapp = 'Informe o WhatsApp com DDD, por exemplo (67) 99999-9999.'
  if (form.senha.length < MINIMO_DA_SENHA) erros.senha = `A senha precisa ter pelo menos ${MINIMO_DA_SENHA} caracteres.`
  if (!form.aceite) erros.aceite = 'Para se cadastrar, aceite os termos.'
  return Object.keys(erros).length === 0
}

async function enviar() {
  erroGeral.value = ''
  if (!validar()) {
    await nextTick()
    const primeiro = ['nome', 'email', 'whatsapp', 'senha', 'aceite'].find((k) => erros[k])
    if (primeiro) document.getElementById(primeiro)?.focus()
    return
  }
  enviando.value = true
  try {
    await $fetch('/api/classificados/cadastro', {
      method: 'POST',
      body: { nome: form.nome.trim(), email: form.email.trim(), whatsapp: form.whatsapp, senha: form.senha, aceiteTermos: true },
    })
    enviado.value = true
    await nextTick()
    tituloEnviado.value?.focus()
  } catch (e) {
    erroGeral.value = mensagemDoErro(e, 'Não foi possível concluir o cadastro agora. Tente de novo em instantes.')
  } finally {
    enviando.value = false
  }
}
</script>

<template>
  <ClassificadosAnuncianteMoldura :titulo="enviado ? 'Confira seu e-mail' : 'Anuncie grátis'" :subtitulo="enviado ? undefined : 'Anuncie o seu imóvel direto, sem corretor no meio. Leva uns minutos.'">
    <div v-if="enviado" class="an-card" role="status">
      <h2 ref="tituloEnviado" class="an-h2" tabindex="-1">Falta só confirmar o e-mail</h2>
      <p class="an-sub">
        Se o endereço estiver correto, você vai receber uma mensagem com o link para confirmar o cadastro. Confira também a caixa de spam.
      </p>
      <div class="an-acoes">
        <NuxtLink to="/anunciar/entrar" class="an-btn an-btn-contorno">Já confirmei, quero entrar</NuxtLink>
      </div>
    </div>

    <form v-else class="an-card" novalidate @submit.prevent="enviar" @focusin="comecou">
      <div v-if="erroGeral" class="an-caixa an-caixa-erro" role="alert"><p>{{ erroGeral }}</p></div>

      <label class="an-lbl" for="nome" style="margin-top: 0">Seu nome</label>
      <input id="nome" v-model="form.nome" class="an-inp" type="text" autocomplete="name" maxlength="120" :aria-invalid="erros.nome ? 'true' : undefined" :aria-describedby="erros.nome ? 'erro-nome' : undefined">
      <p v-if="erros.nome" id="erro-nome" class="an-erro-campo">{{ erros.nome }}</p>

      <label class="an-lbl" for="email">E-mail</label>
      <input id="email" v-model="form.email" class="an-inp" type="email" inputmode="email" autocomplete="email" :aria-invalid="erros.email ? 'true' : undefined" :aria-describedby="erros.email ? 'erro-email' : undefined">
      <p v-if="erros.email" id="erro-email" class="an-erro-campo">{{ erros.email }}</p>

      <label class="an-lbl" for="whatsapp">WhatsApp</label>
      <input
        id="whatsapp"
        class="an-inp"
        type="tel"
        inputmode="tel"
        autocomplete="tel-national"
        :value="whatsappVisivel"
        :aria-invalid="erros.whatsapp ? 'true' : undefined"
        :aria-describedby="erros.whatsapp ? 'erro-whatsapp' : 'dica-whatsapp'"
        @input="aoDigitarWhatsapp"
      >
      <p id="dica-whatsapp" class="an-dica">É por ele que os interessados falam com você.</p>
      <p v-if="erros.whatsapp" id="erro-whatsapp" class="an-erro-campo">{{ erros.whatsapp }}</p>

      <label class="an-lbl" for="senha">Crie uma senha</label>
      <input id="senha" v-model="form.senha" class="an-inp" type="password" autocomplete="new-password" maxlength="72" :aria-invalid="erros.senha ? 'true' : undefined" :aria-describedby="erros.senha ? 'erro-senha' : 'dica-senha'">
      <p id="dica-senha" class="an-dica">Pelo menos {{ MINIMO_DA_SENHA }} caracteres.</p>
      <p v-if="erros.senha" id="erro-senha" class="an-erro-campo">{{ erros.senha }}</p>

      <label class="an-check" for="aceite">
        <input id="aceite" v-model="form.aceite" type="checkbox" :aria-invalid="erros.aceite ? 'true' : undefined" :aria-describedby="erros.aceite ? 'erro-aceite' : undefined">
        <span>Li e aceito a <NuxtLink to="/privacidade" target="_blank" class="an-link">política de privacidade</NuxtLink> e os <NuxtLink to="/termos" target="_blank" class="an-link">termos de uso</NuxtLink> e confirmo que sou o proprietário, ou tenho autorização dele, para anunciar o imóvel.</span>
      </label>
      <p v-if="erros.aceite" id="erro-aceite" class="an-erro-campo">{{ erros.aceite }}</p>

      <div class="an-acoes">
        <button class="an-btn an-btn-ipe" type="submit" :disabled="enviando">{{ enviando ? 'Enviando…' : 'Criar minha conta' }}</button>
      </div>
    </form>
    <p v-if="!enviado" class="an-sub" style="margin-top: 16px">
      Já tem conta? <NuxtLink to="/anunciar/entrar" class="an-link">Entrar</NuxtLink>
    </p>
  </ClassificadosAnuncianteMoldura>
</template>
