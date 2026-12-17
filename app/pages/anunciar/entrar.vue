<script setup lang="ts">
import { voltaSegura } from '~~/shared/utils/classificados-painel'
import type { ContaAnunciante } from '~/composables/useAnuncianteAuth'

/**
 * Sem o middleware `anunciante`: quem chega aqui não tem sessão, e proteger a própria tela de login criaria laço.
 * A conta (papel) é conferida logo depois do login, aqui, e não deixada para o middleware: assim a pessoa lê o
 * motivo na tela em que digitou a senha, em vez de ver a página piscar e voltar.
 */
const { user, init, signIn, signOut } = useAnuncianteAuth()
const conta = useAnuncianteConta()
const route = useRoute()

const MENSAGENS: Record<string, string> = {
  'nao-anunciante': 'Esta conta não tem cadastro de anunciante neste site. Faça o cadastro para anunciar.',
  sessao: 'Sua sessão expirou. Entre novamente para continuar.',
}

const email = ref('')
const senha = ref('')
const carregando = ref(false)
const erro = ref('')
const blocoErro = ref<HTMLElement | null>(null)
const aviso = computed(() => (route.query.erro === 'sessao' ? MENSAGENS.sessao : ''))
const motivoDaVolta = typeof route.query.erro === 'string' ? route.query.erro : ''
if (motivoDaVolta === 'nao-anunciante') erro.value = MENSAGENS['nao-anunciante']!

async function falhou(msg: string) {
  erro.value = msg
  await nextTick()
  blocoErro.value?.focus()
}

onMounted(async () => {
  // Sempre: é o `init` que registra o ouvinte de sessão, mesmo quando o estado já veio preenchido.
  await init()
  if (user.value && !erro.value) await navigateTo(voltaSegura(route.query.volta))
})

async function entrar() {
  carregando.value = true
  erro.value = ''
  try {
    await signIn(email.value.trim(), senha.value)
  } catch {
    await falhou('E-mail ou senha incorretos. Confira e tente de novo.')
    carregando.value = false
    return
  }
  try {
    conta.value = await anuncianteFetch<ContaAnunciante>('/api/classificados/conta')
  } catch (e) {
    if ((e as { statusCode?: number })?.statusCode === 403) {
      await signOut().catch(() => {})
      await falhou(MENSAGENS['nao-anunciante']!)
    } else {
      await falhou('Não foi possível entrar agora. Tente de novo em instantes.')
    }
    carregando.value = false
    return
  }
  carregando.value = false
  await navigateTo(voltaSegura(route.query.volta))
}
</script>

<template>
  <ClassificadosAnuncianteMoldura titulo="Entrar" subtitulo="Para ver e gerenciar os seus anúncios.">
    <form class="an-card" novalidate :aria-describedby="erro ? 'entrar-msg' : undefined" @submit.prevent="entrar">
      <div v-if="erro" id="entrar-msg" ref="blocoErro" class="an-caixa an-caixa-erro" role="alert" tabindex="-1">
        <p>{{ erro }}</p>
      </div>
      <div v-else-if="aviso" id="entrar-msg" class="an-caixa an-caixa-aviso" role="status">
        <p>{{ aviso }}</p>
      </div>

      <label class="an-lbl" for="email" style="margin-top: 0">E-mail</label>
      <input id="email" v-model="email" class="an-inp" type="email" inputmode="email" autocomplete="username" required>

      <label class="an-lbl" for="senha">Senha</label>
      <input id="senha" v-model="senha" class="an-inp" type="password" autocomplete="current-password" required>

      <div class="an-acoes">
        <button class="an-btn an-btn-ipe" type="submit" :disabled="carregando || !email || !senha">
          {{ carregando ? 'Entrando…' : 'Entrar' }}
        </button>
        <NuxtLink to="/anunciar/recuperar-senha" class="an-btn an-btn-contorno">Esqueci a senha</NuxtLink>
      </div>
    </form>
    <p class="an-sub" style="margin-top: 16px">
      Ainda não anuncia? <NuxtLink to="/anunciar/cadastro" class="an-link">Cadastre-se grátis</NuxtLink>
    </p>
  </ClassificadosAnuncianteMoldura>
</template>
