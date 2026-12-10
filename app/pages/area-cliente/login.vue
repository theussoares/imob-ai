<script setup lang="ts">
import { destinoDepoisDoLogin } from '~~/shared/utils/portal-vistoria'
import { rotuloDaVolta } from '~~/shared/utils/portal-entrada'
/**
 * Porta de entrada do cliente.
 *
 * Sem o middleware `portal`: quem chega aqui normalmente NÃO tem sessão, e
 * proteger a própria tela de login criaria um laço de redirect.
 */
// Sem layout: a moldura é o `PortalAuthShell`, a tela dividida que login,
// recuperar e definir senha compartilham. O topo do layout `portal` (logo e
// "Sair") não tem o que fazer antes de existir sessão.
definePageMeta({ layout: false })

const { user, init, signIn, signOut } = usePortalAuth()
const tenant = useTenant()
const route = useRoute()

const email = ref('')
const password = ref('')
const loading = ref(false)

/**
 * As mensagens dizem o que FAZER, não o que falhou.
 *
 * "Erro ao autenticar" depois de uma senha que estava certa é o que faz o
 * inquilino ligar para a imobiliária — e a imobiliária ligar para nós. Os dois
 * casos abaixo vêm do middleware, que já sabe qual é qual.
 */
type MotivoLogin = 'nao-e-cliente' | 'desativado' | 'sessao'

const MENSAGENS: Record<MotivoLogin, string> = {
  'nao-e-cliente':
    'Esta conta não tem área do cliente nesta imobiliária. Se você é da equipe, entre pelo painel administrativo.',
  desativado:
    'Seu acesso está desativado. Fale com a imobiliária para reativar.',
  sessao:
    'Sua sessão expirou. Entre novamente para continuar.',
}
const motivoInicial = String(route.query.erro || '') as MotivoLogin
// Sessão expirada não é falha de quem digita: vira aviso neutro (`role="status"`),
// sem o vermelho e sem tirar o foco do campo. Só nao-e-cliente e desativado são erro.
const aviso = computed(() => (route.query.erro === 'sessao' ? MENSAGENS.sessao : ''))
const error = ref(motivoInicial !== 'sessao' ? MENSAGENS[motivoInicial] || '' : '')
const desativado = ref(motivoInicial === 'desativado')
const rotuloVolta = computed(() => rotuloDaVolta(route.query.volta))
const blocoErro = ref<HTMLElement | null>(null)

/** O foco vai ao erro: sem isso um leitor de tela e quem usa só o teclado não sabem que falhou. */
async function falhou(msg: string, contaDesativada = false) {
  error.value = msg
  desativado.value = contaDesativada
  await nextTick()
  blocoErro.value?.focus()
}

/** Só em `pnpm dev:gestao` (ver `portalEmDemo`): entra sem senha, com o seed do /gestao. */
const emDemo = portalEmDemo()
async function entrarNaDemo() {
  await signIn('', '')
  await navigateTo(destinoDepoisDoLogin(route.query.volta))
}

onMounted(async () => {
  if (user.value === null) await init()
  if (user.value) navigateTo(destinoDepoisDoLogin(route.query.volta))
})

async function entrar() {
  loading.value = true
  error.value = ''
  desativado.value = false
  try {
    await signIn(email.value.trim(), password.value)

    // Entrar no Auth não é entrar no portal: a conta pode ser de um membro do
    // painel, de outra imobiliária, ou estar desativada. Conferir AQUI é o que
    // permite dizer o motivo — se deixássemos para o middleware, a pessoa veria
    // a tela piscar e voltar sem explicação.
    const negado = tenant.value ? await portalAccessDenial(tenant.value.id) : null
    if (negado) {
      await signOut()
      await falhou(MENSAGENS[negado], negado === 'desativado')
      return
    }

    await navigateTo(destinoDepoisDoLogin(route.query.volta))
  } catch {
    await falhou('E-mail ou senha incorretos. Confira e tente de novo.')
  } finally {
    loading.value = false
  }
}

useHead({
  // Sem o nome da imobiliária aqui: o `titleTemplate` do `app.vue` já o
  // acrescenta a TODO título, e somar os dois rendia "Entrar · Área do Cliente
  // · Aurora Imóveis · Aurora Imóveis" — na aba que o cliente vê ao chegar pelo
  // link do convite, que é o primeiro contato dele com a imobiliária online.
  title: 'Entrar · Área do Cliente',
  // A área do cliente não é conteúdo de catálogo e não deve ser indexada.
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
})
</script>

<template>
  <PortalAuthShell>
    <form :aria-describedby="error ? 'login-msg' : undefined" @submit.prevent="entrar">
      <h1>Entrar</h1>
      <p class="pa-sub">Para ver seus contratos, boletos e documentos.</p>

      <div v-if="error" id="login-msg" ref="blocoErro" class="pa-erro pa-erro-bloco" role="alert" tabindex="-1">
        <span class="pa-simbolo" aria-hidden="true">!</span>
        <div>
          <p>{{ error }}</p>
          <PortalContato v-if="desativado" />
        </div>
      </div>
      <div v-else-if="aviso" id="login-msg" class="pa-caixa pa-aviso" role="status">
        <span class="pa-simbolo" aria-hidden="true">i</span>
        <div>
          <p>{{ aviso }}</p>
          <p v-if="rotuloVolta"><b>Depois de entrar, você volta para {{ rotuloVolta }}.</b></p>
        </div>
      </div>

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
          required
        >
      </div>

      <label class="pa-lbl" for="senha">Senha</label>
      <AuthPasswordField id="senha" v-model="password" textual autocomplete="current-password" placeholder="Digite sua senha" />

      <div class="pa-linha-esquerda">
        <NuxtLink to="/area-cliente/recuperar-senha" class="pa-link">Esqueci minha senha</NuxtLink>
      </div>

      <!-- Não existe "criar conta": o acesso nasce do convite que a imobiliária
           manda ao cadastrar o contrato. O caminho de quem perdeu o convite é o
           mesmo link de recuperação — o endpoint aceita qualquer cliente ativo
           da imobiliária, com ou sem senha definida. -->
      <section class="pa-caixa pa-primeiro-acesso" aria-labelledby="primeiro-acesso">
        <h2 id="primeiro-acesso">Primeiro acesso?</h2>
        <p>
          O acesso é criado pela {{ tenant?.name || 'imobiliária' }}: abra o link do
          convite que chegou no seu e-mail para definir sua senha.
        </p>
        <NuxtLink to="/area-cliente/recuperar-senha" class="pa-link">Não recebeu ou o link venceu? Peça outro</NuxtLink>
      </section>

      <div v-if="emDemo" class="pa-caixa">
        <p>Modo demonstração: as telas usam os contratos de exemplo do /gestao, sem banco e sem senha.</p>
        <button class="pa-btn" type="button" @click="entrarNaDemo">Entrar na demonstração</button>
      </div>

      <PortalAuthBarra rotulo="Entrar">
        <button class="pa-btn" type="submit" :disabled="loading">
          {{ loading ? 'Entrando…' : 'Entrar' }}
        </button>
      </PortalAuthBarra>
    </form>
  </PortalAuthShell>
</template>

<style>
.pa-linha-esquerda {
  display: flex;
  margin: -4px 0 20px;
}
.pa-linha-esquerda .pa-link {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
}
.pa-erro-bloco,
.pa-aviso {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  text-align: left;
  margin: 0 0 16px;
}
.pa-erro-bloco p,
.pa-aviso p {
  margin: 0;
}
.pa-erro-bloco p + p,
.pa-aviso p + p {
  margin-top: 6px;
}
.pa-erro-bloco:focus {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
.pa-simbolo {
  flex: none;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid currentColor;
  font-size: 12px;
  font-weight: 800;
  line-height: 1;
}
.pa-primeiro-acesso {
  margin-bottom: 16px;
  text-align: left;
}
.pa-primeiro-acesso h2 {
  margin: 0 0 6px;
  font-size: 16px;
}
.pa-primeiro-acesso .pa-link {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
}
</style>
