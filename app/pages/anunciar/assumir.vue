<script setup lang="ts">
import { credencialDaUrl, linkRecusadoNaUrl, MINIMO_DA_SENHA, validarNovaSenha, type TipoDeLink } from '~~/shared/utils/auth-credencial'

/**
 * Destino do convite de quem teve a conta criada pela equipe (cadastro em nome do proprietário). Segue
 * `area-cliente/definir-senha.vue`: `verifyOtp` só no clique em "Continuar", para a prévia do WhatsApp não gastar o
 * convite. Depois pede a senha nova E o aceite dos termos, que a equipe não pode dar por ele, e grava com
 * `POST /api/classificados/conta/assumir`.
 *
 * Duas escritas, e a segunda pode falhar com a primeira já feita. `senhaDefinida` evita repetir `updateUser` na nova
 * tentativa: o Supabase recusa senha igual à atual e a pessoa ficaria presa num erro que não é dela.
 */
const conta = useAnuncianteConta()

const estado = ref<'verificando' | 'confirmar' | 'confirmando' | 'pronto' | 'salvando' | 'invalido'>('verificando')
const pendente = ref<{ tokenHash: string; otp: TipoDeLink } | null>(null)
const senha = ref('')
const confirma = ref('')
const aceite = ref(false)
const erro = ref('')
const erroCampo = ref<{ campo: 'senha' | 'confirma' | 'aceite'; texto: string } | null>(null)
let senhaDefinida = false

const tela = computed(() => {
  if (estado.value === 'confirmar' || estado.value === 'confirmando') return 'confirmar'
  if (estado.value === 'pronto' || estado.value === 'salvando') return 'pronto'
  return estado.value
})
watch(tela, async (nova) => {
  if (nova === 'verificando') return
  await nextTick()
  document.getElementById('titulo-pagina')?.focus()
})
watch([senha, confirma, aceite], () => {
  erroCampo.value = null
})

async function continuar() {
  if (!pendente.value) return
  estado.value = 'confirmando'
  try {
    const sb = await getAnuncianteSupabase()
    const { error } = await sb.auth.verifyOtp({ token_hash: pendente.value.tokenHash, type: pendente.value.otp })
    if (error) throw error
    history.replaceState(null, '', window.location.pathname)
    estado.value = 'pronto'
  } catch {
    estado.value = 'invalido'
  }
}

onMounted(async () => {
  const href = window.location.href
  const credencial = credencialDaUrl(href)
  if (!credencial && linkRecusadoNaUrl(href)) {
    estado.value = 'invalido'
    return
  }
  if (credencial?.tipo === 'token_hash') {
    pendente.value = { tokenHash: credencial.tokenHash, otp: credencial.otp }
    estado.value = 'confirmar'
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
      const { data } = await sb.auth.getSession()
      if (!data.session) {
        estado.value = 'invalido'
        return
      }
    }
    history.replaceState(null, '', window.location.pathname)
    estado.value = 'pronto'
  } catch {
    estado.value = 'invalido'
  }
})

async function salvar() {
  const problema = validarNovaSenha(senha.value, confirma.value)
  if (problema) {
    const campo = senha.value.length < MINIMO_DA_SENHA ? 'senha' : 'confirma'
    erroCampo.value = { campo, texto: problema }
    erro.value = ''
    await nextTick()
    document.getElementById(campo)?.focus()
    return
  }
  if (!aceite.value) {
    erroCampo.value = { campo: 'aceite', texto: 'Para ativar a conta, aceite os termos.' }
    await nextTick()
    document.getElementById('aceite')?.focus()
    return
  }
  estado.value = 'salvando'
  erro.value = ''
  try {
    if (!senhaDefinida) {
      const sb = await getAnuncianteSupabase()
      const { error } = await sb.auth.updateUser({ password: senha.value })
      if (error) throw error
      senhaDefinida = true
    }
    await anuncianteFetch('/api/classificados/conta/assumir', { method: 'POST', body: { aceiteTermos: true } })
    conta.value = null
    await useAnuncianteAuth().init()
    await navigateTo({ path: '/anunciar', query: { bemvindo: '1' } })
  } catch (e) {
    erro.value = senhaDefinida
      ? mensagemDoErro(e, 'Sua senha foi salva, mas não conseguimos registrar o aceite. Tente de novo.')
      : friendlyErrorMessage(e, 'Não foi possível definir a senha.')
    estado.value = 'pronto'
  }
}

const titulo = computed(() => (tela.value === 'invalido' ? 'Este link não vale mais' : tela.value === 'pronto' ? 'Crie sua senha' : 'Seu acesso para anunciar'))
</script>

<template>
  <ClassificadosAnuncianteMoldura :titulo="titulo">
    <div v-if="tela === 'verificando' || tela === 'confirmar'" class="an-card">
      <p v-if="tela === 'verificando'" class="an-sub" role="status">Verificando o convite…</p>
      <template v-else>
        <p class="an-sub">A equipe criou o seu acesso para você acompanhar e gerenciar o anúncio do seu imóvel. Em seguida você escolhe a sua senha.</p>
        <div class="an-acoes">
          <button class="an-btn an-btn-ipe" type="button" :disabled="estado === 'confirmando'" @click="continuar">
            {{ estado === 'confirmando' ? 'Conferindo o link…' : 'Continuar' }}
          </button>
        </div>
      </template>
    </div>

    <form v-else-if="tela === 'pronto'" class="an-card" novalidate @submit.prevent="salvar">
      <div v-if="erro" class="an-caixa an-caixa-erro" role="alert"><p>{{ erro }}</p></div>

      <label class="an-lbl" for="senha" style="margin-top: 0">Nova senha</label>
      <input id="senha" v-model="senha" class="an-inp" type="password" autocomplete="new-password" maxlength="72" :aria-invalid="erroCampo?.campo === 'senha' ? 'true' : undefined" :aria-describedby="erroCampo?.campo === 'senha' ? 'regra-senha erro-senha' : 'regra-senha'">
      <p id="regra-senha" class="an-dica">Pelo menos {{ MINIMO_DA_SENHA }} caracteres.</p>
      <p v-if="erroCampo?.campo === 'senha'" id="erro-senha" class="an-erro-campo">{{ erroCampo.texto }}</p>

      <label class="an-lbl" for="confirma">Repita a senha</label>
      <input id="confirma" v-model="confirma" class="an-inp" type="password" autocomplete="new-password" maxlength="72" :aria-invalid="erroCampo?.campo === 'confirma' ? 'true' : undefined" :aria-describedby="erroCampo?.campo === 'confirma' ? 'erro-confirma' : undefined">
      <p v-if="erroCampo?.campo === 'confirma'" id="erro-confirma" class="an-erro-campo">{{ erroCampo.texto }}</p>

      <label class="an-check" for="aceite">
        <input id="aceite" v-model="aceite" type="checkbox" :aria-invalid="erroCampo?.campo === 'aceite' ? 'true' : undefined" :aria-describedby="erroCampo?.campo === 'aceite' ? 'erro-aceite' : undefined">
        <span>Li e aceito a <NuxtLink to="/privacidade" target="_blank" class="an-link">política de privacidade</NuxtLink> e os <NuxtLink to="/termos" target="_blank" class="an-link">termos de uso</NuxtLink> e confirmo que sou o proprietário do imóvel anunciado.</span>
      </label>
      <p v-if="erroCampo?.campo === 'aceite'" id="erro-aceite" class="an-erro-campo">{{ erroCampo.texto }}</p>

      <div class="an-acoes">
        <button class="an-btn an-btn-ipe" type="submit" :disabled="estado === 'salvando'">{{ estado === 'salvando' ? 'Salvando…' : 'Ativar minha conta' }}</button>
      </div>
    </form>

    <div v-else class="an-card">
      <p class="an-sub">Este link já foi usado ou passou do prazo. Se você já definiu a senha (por exemplo, antes de recarregar a página), <NuxtLink to="/anunciar/entrar" class="an-link">entre por aqui</NuxtLink>. Se não, peça um link novo para quem criou o seu acesso.</p>
      <div class="an-acoes">
        <NuxtLink to="/anunciar/entrar" class="an-btn">Entrar</NuxtLink>
        <NuxtLink to="/anunciar/recuperar-senha" class="an-btn an-btn-contorno">Esqueci a senha</NuxtLink>
      </div>
    </div>
  </ClassificadosAnuncianteMoldura>
</template>
