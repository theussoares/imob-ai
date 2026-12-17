<script setup lang="ts">
import { confirmacaoDaUrl } from '~~/shared/utils/classificados-painel'
import { credencialDaUrl, linkRecusadoNaUrl } from '~~/shared/utils/auth-credencial'

/**
 * Destino do link de confirmação de e-mail do cadastro. Sem o middleware `anunciante`: quem chega ainda não tem
 * sessão, é o token da URL que a cria.
 *
 * Segue `area-cliente/definir-senha.vue`: o `token_hash` NÃO é verificado ao abrir. A prévia do WhatsApp e o
 * antivírus do e-mail também "abrem" o link e gastariam o token (BUG-FUN-03); só o clique em "Continuar" chama
 * `verifyOtp`. Links antigos (`code` e tokens no fragmento) já chegam prontos e são consumidos ao abrir, como na
 * Área do Cliente: o Supabase os gerou assim e não há como adiar.
 */
const rastreio = useClassificadosRastreio()
const conta = useAnuncianteConta()

const estado = ref<'verificando' | 'confirmar' | 'confirmando' | 'pronto' | 'invalido'>('verificando')
const pendente = ref<{ tokenHash: string; otp: 'signup' | 'email' } | null>(null)

watch(estado, async (novo) => {
  if (novo === 'verificando') return
  await nextTick()
  document.getElementById('titulo-pagina')?.focus()
})

async function concluir() {
  history.replaceState(null, '', window.location.pathname)
  // O e-mail agora está confirmado: a conta guardada na navegação (se houver) está velha.
  conta.value = null
  await useAnuncianteAuth().init()
  rastreio.cadastro('inicio')
  estado.value = 'pronto'
}

async function continuar() {
  if (!pendente.value) return
  estado.value = 'confirmando'
  try {
    const sb = await getAnuncianteSupabase()
    const { error } = await sb.auth.verifyOtp({ token_hash: pendente.value.tokenHash, type: pendente.value.otp })
    if (error) throw error
    await concluir()
  } catch {
    estado.value = 'invalido'
  }
}

onMounted(async () => {
  const href = window.location.href
  if (linkRecusadoNaUrl(href)) {
    estado.value = 'invalido'
    return
  }
  const confirmacao = confirmacaoDaUrl(href)
  if (confirmacao) {
    pendente.value = confirmacao
    estado.value = 'confirmar'
    return
  }
  try {
    const sb = await getAnuncianteSupabase()
    const credencial = credencialDaUrl(href)
    if (credencial?.tipo === 'code') {
      const { error } = await sb.auth.exchangeCodeForSession(credencial.code)
      if (error) throw error
    } else if (credencial?.tipo === 'tokens') {
      const { error } = await sb.auth.setSession({ access_token: credencial.accessToken, refresh_token: credencial.refreshToken })
      if (error) throw error
    } else {
      // Sem credencial: quem já confirmou e abriu o endereço direto segue com a sessão que tem.
      const { data } = await sb.auth.getSession()
      if (!data.session) {
        estado.value = 'invalido'
        return
      }
    }
    await concluir()
  } catch {
    estado.value = 'invalido'
  }
})

const titulo = computed(() => ({
  verificando: 'Confirmar e-mail',
  confirmar: 'Confirme o seu e-mail',
  confirmando: 'Confirme o seu e-mail',
  pronto: 'E-mail confirmado',
  invalido: 'Este link não vale mais',
})[estado.value])
</script>

<template>
  <ClassificadosAnuncianteMoldura :titulo="titulo">
    <div class="an-card">
      <p v-if="estado === 'verificando'" class="an-sub" role="status">Verificando o link…</p>

      <template v-else-if="estado === 'confirmar' || estado === 'confirmando'">
        <p class="an-sub">Falta um clique para ativar a sua conta de anunciante.</p>
        <div class="an-acoes">
          <button class="an-btn an-btn-ipe" type="button" :disabled="estado === 'confirmando'" @click="continuar">
            {{ estado === 'confirmando' ? 'Conferindo o link…' : 'Continuar' }}
          </button>
        </div>
      </template>

      <template v-else-if="estado === 'pronto'">
        <p class="an-sub" role="status">Tudo certo. Agora você já pode anunciar o seu imóvel, de graça.</p>
        <div class="an-acoes">
          <NuxtLink to="/anunciar/novo" class="an-btn an-btn-ipe">Anunciar meu imóvel</NuxtLink>
          <NuxtLink to="/anunciar" class="an-btn an-btn-contorno">Ir para meus anúncios</NuxtLink>
        </div>
      </template>

      <template v-else>
        <p class="an-sub">
          Este link já foi usado ou passou do prazo. Por segurança, cada link vale uma vez só. Se você já confirmou, é só entrar.
        </p>
        <div class="an-acoes">
          <NuxtLink to="/anunciar/entrar" class="an-btn">Entrar</NuxtLink>
          <NuxtLink to="/anunciar/cadastro" class="an-btn an-btn-contorno">Fazer o cadastro de novo</NuxtLink>
        </div>
      </template>
    </div>
  </ClassificadosAnuncianteMoldura>
</template>
