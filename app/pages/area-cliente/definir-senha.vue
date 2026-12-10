<script setup lang="ts">
import { credencialDaUrl, linkRecusadoNaUrl, MINIMO_DA_SENHA, senhaTemOTamanho, validarNovaSenha, type TipoDeLink } from '~~/shared/utils/auth-credencial'
import { RECURSOS_DO_PORTAL } from '~~/shared/utils/portal-entrada'

/**
 * Destino do link de convite do cliente.
 *
 * Sem o middleware `portal` de propósito: quem chega ainda não tem sessão — é o
 * token da URL que vai criá-la.
 *
 * A leitura da credencial mora em `shared/utils/auth-credencial.ts`, junto com
 * a do painel: era o mesmo bloco copiado nos dois arquivos, e o que difere de
 * verdade é só o client do Supabase e o destino depois de salvar.
 */
// Mesma moldura do login (`PortalAuthShell`): o convite cai aqui, e é a
// primeira tela do portal que o cliente vê.
definePageMeta({ layout: false })

const tenant = useTenant()

const password = ref('')
const confirmPassword = ref('')
const state = ref<'verificando' | 'confirmar' | 'confirmando' | 'pronto' | 'salvando' | 'invalido'>('verificando')
const error = ref('')

const pendente = ref<{ tokenHash: string; otp: TipoDeLink } | null>(null)

const titulo = ref<HTMLElement | null>(null)
const emailDaConta = ref('')
// Problema de validação e o campo que o causou; o erro do servidor fica em
// `error`, num bloco à parte, porque não pertence a campo nenhum.
const erroDeCampo = ref<{ campo: 'senha' | 'confirma'; texto: string } | null>(null)

/**
 * A tela, e não o `state`: `confirmar`/`confirmando` e `pronto`/`salvando` trocam
 * só o botão, e a volta de `salvando` para `pronto` após um erro do servidor não
 * pode roubar o foco de quem está lendo a mensagem.
 */
const tela = computed(() => {
  if (state.value === 'confirmar' || state.value === 'confirmando') return 'confirmar'
  if (state.value === 'pronto' || state.value === 'salvando') return 'pronto'
  return state.value
})

// Cada troca de tela leva o foco ao h1 dela: sem isto o foco ficava no botão que
// acabou de sumir e o leitor de tela não anunciava que a tela mudou. A primeira
// (`verificando`) fica de fora para não puxar o foco ao abrir a página.
watch(tela, async (nova) => {
  if (nova === 'pronto') void lerEmailDaConta()
  if (nova === 'verificando') return
  await nextTick()
  titulo.value?.focus()
})

watch([password, confirmPassword], () => {
  erroDeCampo.value = null
})

/**
 * O e-mail aparece só para o gerenciador de senhas associar a senha nova à conta
 * certa (`autocomplete="username"`) e para a pessoa conferir em qual conta está.
 * Vem da sessão que o token acabou de criar, não da URL nem de um parâmetro.
 * Se a leitura falhar, o campo some: um e-mail vazio e somente leitura seria pior
 * do que nenhum.
 */
async function lerEmailDaConta() {
  try {
    const client = await getPortalSupabase()
    const { data } = await client.auth.getUser()
    emailDaConta.value = data.user?.email ?? ''
  } catch {
    emailDaConta.value = ''
  }
}

async function continuar() {
  if (!pendente.value) return
  state.value = 'confirmando'
  try {
    const client = await getPortalSupabase()
    const { error: e } = await client.auth.verifyOtp({
      token_hash: pendente.value.tokenHash,
      type: pendente.value.otp,
    })
    if (e) throw e
    history.replaceState(null, '', window.location.pathname)
    state.value = 'pronto'
  } catch {
    state.value = 'invalido'
  }
}

onMounted(async () => {
  const client = await getPortalSupabase()
  const credencial = credencialDaUrl(window.location.href)

  // Link antigo (`action_link`) que o Supabase já recusou: o motivo vem no
  // fragmento, e a sessão que houver no navegador é de outra pessoa ou velha.
  if (!credencial && linkRecusadoNaUrl(window.location.href)) {
    state.value = 'invalido'
    return
  }

  // O link novo NÃO é verificado ao abrir: a prévia do WhatsApp e o antivírus
  // do e-mail também "abrem" — e gastariam o convite (BUG-FUN-03). Só o clique
  // em "Continuar" gasta o token.
  if (credencial?.tipo === 'token_hash') {
    pendente.value = { tokenHash: credencial.tokenHash, otp: credencial.otp }
    state.value = 'confirmar'
    return
  }

  try {
    if (credencial?.tipo === 'code') {
      const { error: e } = await client.auth.exchangeCodeForSession(credencial.code)
      if (e) throw e
    } else if (credencial?.tipo === 'tokens') {
      const { error: e } = await client.auth.setSession({
        access_token: credencial.accessToken,
        refresh_token: credencial.refreshToken,
      })
      if (e) throw e
    } else {
      // Sem credencial na URL não quer dizer link inválido: também é o caso de
      // quem já estava logado e abriu o endereço direto.
      const { data } = await client.auth.getSession()
      if (!data.session) {
        state.value = 'invalido'
        return
      }
    }
    // Tira a credencial da barra de endereço: sem isto ela fica no histórico e
    // em qualquer print que a pessoa mandar pedindo ajuda.
    history.replaceState(null, '', window.location.pathname)
    state.value = 'pronto'
  } catch {
    state.value = 'invalido'
  }
})

async function salvar() {
  const problema = validarNovaSenha(password.value, confirmPassword.value)
  if (problema) {
    // O problema vai para baixo do campo que o tem, e o foco para lá: no celular
    // a mensagem no topo ficava fora da tela, atrás do teclado.
    const campo = senhaTemOTamanho(password.value) ? 'confirma' : 'senha'
    erroDeCampo.value = { campo, texto: problema }
    error.value = ''
    await nextTick()
    document.getElementById(campo)?.focus()
    return
  }
  state.value = 'salvando'
  error.value = ''
  erroDeCampo.value = null
  try {
    const client = await getPortalSupabase()
    const { error: e } = await client.auth.updateUser({ password: password.value })
    if (e) throw e
    await navigateTo({ path: '/area-cliente', query: { bemvindo: '1' } })
  } catch (e: unknown) {
    // Antes isto mostrava `err.message` cru, que vem do Supabase em INGLÊS.
    // `friendly-error.ts` existe exatamente para isso ("nunca a frase crua do
    // banco") e o painel já usava; a cópia daqui tinha derivado. O lado pior
    // para derivar: quem lê esta tela é o cliente final, que não tem a quem
    // recorrer além do WhatsApp da imobiliária.
    error.value = friendlyErrorMessage(e, 'Não foi possível definir a senha.')
    state.value = 'pronto'
  }
}

useHead({
  title: 'Definir senha da Área do Cliente',
  meta: [
    { name: 'robots', content: 'noindex, nofollow' },
    // O token do convite fica na URL (`?token_hash=`) até o clique em
    // "Continuar", e esta tela tem link externo (crédito no rodapé). O
    // Referrer-Policy global já manda só a origem para fora; isto zera o
    // Referer inteiro aqui, como o OWASP recomenda para telas de redefinição —
    // defesa que não depende de alguém lembrar do cabeçalho em nuxt.config.
    { name: 'referrer', content: 'no-referrer' },
  ],
})
</script>

<template>
  <PortalAuthShell>
    <div>
      <!--
        O título nomeia o destino, e não por preciosismo: esta tela é gêmea de
        `/admin/definir-senha`, e um convite que caísse na errada era
        indistinguível do certo — foi assim que um bug de redirecionamento
        passou despercebido, com a pessoa preenchendo a senha inteira antes de
        descobrir que estava no lugar errado.

        O `PortalAuthShell` já põe logo e nome da imobiliária no topo; o que
        faltava era dizer QUAL acesso está sendo criado.
      -->
      <div v-if="tela === 'verificando' || tela === 'confirmar'">
        <h1 ref="titulo" tabindex="-1">Seu acesso à Área do Cliente</h1>

        <p v-if="tela === 'verificando'" class="pa-sub">Verificando o convite…</p>

        <template v-else>
          <p class="pa-sub">
            A <b>{{ tenant?.name || 'imobiliária' }}</b> criou seu acesso. Contratos,
            boletos, vistorias e extratos num lugar só, no celular ou no computador,
            a qualquer hora.
          </p>
          <!-- Em qualquer largura: no desktop repete o painel escuro do lado, e
               esse custo é pequeno perto de manter dois caminhos de texto. -->
          <ul class="ds-recursos">
            <li v-for="r in RECURSOS_DO_PORTAL" :key="r.t">
              <b>{{ r.t }}</b>
              <span>{{ r.d }}</span>
            </li>
          </ul>
          <p class="pa-proximo">Em seguida você escolhe a sua senha.</p>

          <PortalAuthBarra rotulo="Confirmar o convite">
            <button class="pa-btn" type="button" :disabled="state === 'confirmando'" @click="continuar">
              {{ state === 'confirmando' ? 'Conferindo o link…' : 'Continuar' }}
            </button>
          </PortalAuthBarra>
        </template>
      </div>

      <form v-else-if="tela === 'pronto'" @submit.prevent="salvar">
        <h1 ref="titulo" tabindex="-1">Crie sua senha da Área do Cliente</h1>
        <p class="pa-sub">
          Escolha uma senha para acessar seus contratos e documentos<template v-if="tenant?.name"> na {{ tenant.name }}</template>.
        </p>

        <p v-if="error" class="pa-erro" role="alert">{{ error }}</p>

        <!-- Somente leitura e preenchido pela sessão: é o par que o gerenciador
             de senhas procura ao lado de `new-password` para salvar a credencial
             na conta certa. Sem e-mail, o campo não aparece. -->
        <template v-if="emailDaConta">
          <label class="pa-lbl" for="email-da-conta">E-mail da conta</label>
          <div class="pa-campo">
            <AppIcon name="mail" class="pa-campo-ic" />
            <input
              id="email-da-conta"
              class="pa-inp"
              type="email"
              :value="emailDaConta"
              readonly
              autocomplete="username"
            >
          </div>
        </template>

        <label class="pa-lbl" for="senha">Nova senha</label>
        <AuthPasswordField
          id="senha"
          v-model="password"
          textual
          autocomplete="new-password"
          :aria-invalid="erroDeCampo?.campo === 'senha' ? 'true' : undefined"
          :aria-describedby="erroDeCampo?.campo === 'senha' ? 'regra-senha erro-senha' : 'regra-senha'"
        />
        <p id="regra-senha" class="pa-regra" :class="{ 'pa-regra-ok': senhaTemOTamanho(password) }">
          <span v-if="senhaTemOTamanho(password)" aria-hidden="true">✓ </span>Pelo menos {{ MINIMO_DA_SENHA }} caracteres
        </p>
        <p v-if="erroDeCampo?.campo === 'senha'" id="erro-senha" class="pa-erro pa-erro-campo">
          <span class="pa-simbolo" aria-hidden="true">!</span>
          <span>{{ erroDeCampo.texto }}</span>
        </p>

        <label class="pa-lbl" for="confirma">Repita a senha</label>
        <AuthPasswordField
          id="confirma"
          v-model="confirmPassword"
          textual
          autocomplete="new-password"
          :aria-invalid="erroDeCampo?.campo === 'confirma' ? 'true' : undefined"
          :aria-describedby="erroDeCampo?.campo === 'confirma' ? 'erro-confirma' : undefined"
        />
        <p v-if="erroDeCampo?.campo === 'confirma'" id="erro-confirma" class="pa-erro pa-erro-campo">
          <span class="pa-simbolo" aria-hidden="true">!</span>
          <span>{{ erroDeCampo.texto }}</span>
        </p>

        <!-- O rótulo diz para onde leva: é a última chance de perceber que se
             está na tela errada antes de entregar a senha. Último filho do
             form, para o `AuthPasswordField` esconder a senha no envio. -->
        <PortalAuthBarra rotulo="Criar senha">
          <button class="pa-btn" type="submit" :disabled="state === 'salvando'">
            {{ state === 'salvando' ? 'Salvando…' : 'Criar senha e entrar na Área do Cliente' }}
          </button>
        </PortalAuthBarra>
      </form>

      <!-- MELHORIA 04: o porquê e o próximo passo, em vez de só "não é válido".
           O Supabase não distingue "já usado" de "vencido"; a frase cobre os
           dois sem chutar. Sem `<form>`: a barra funciona do mesmo jeito fora dele. -->
      <div v-else>
        <svg
          class="pa-quebrado"
          viewBox="0 0 24 24"
          width="40"
          height="40"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M9 15l3 -3m2 -2l1 -1" />
          <path d="M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464" />
          <path d="M3 3l18 18" />
          <path d="M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463" />
        </svg>
        <h1 ref="titulo" tabindex="-1">Este link não vale mais</h1>
        <p class="pa-sub">
          Este link já foi usado ou passou do prazo. Por segurança, cada link
          vale uma vez só e por pouco tempo.
        </p>
        <p class="pa-sub">
          Se você já criou sua senha, é só entrar. Se não lembra ou ainda não criou, peça um link novo: ele chega no seu e-mail em instantes.
        </p>

        <PortalAuthBarra rotulo="Link usado ou vencido">
          <NuxtLink to="/area-cliente/recuperar-senha" class="pa-btn">Pedir um link novo</NuxtLink>
          <NuxtLink to="/area-cliente/login" class="pa-btn-contorno">Entrar</NuxtLink>
        </PortalAuthBarra>
      </div>
    </div>
  </PortalAuthShell>
</template>

<style scoped>
.pa-sub {
  margin: 8px 0 16px;
}
.ds-recursos {
  display: grid;
  gap: 10px;
  margin: 0 0 16px;
  padding: 0;
  list-style: none;
  font-size: 14px;
  line-height: 1.4;
}
.ds-recursos b,
.ds-recursos span {
  display: block;
}
.ds-recursos span {
  color: var(--muted);
}
.pa-proximo {
  margin: 0;
  font-size: 14px;
  color: var(--ink-2);
}
.pa-quebrado {
  display: block;
  margin-bottom: 12px;
  color: var(--muted);
}
.pa-regra {
  margin: -8px 0 16px;
  font-size: 13px;
  color: var(--muted);
}
.pa-regra-ok {
  color: var(--ink);
}
.pa-erro-campo {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  margin: -8px 0 16px;
}
.pa-erro-campo .pa-simbolo {
  flex: none;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border: 2px solid currentColor;
  border-radius: 50%;
  font-size: 11px;
  font-weight: 800;
  line-height: 1;
}
</style>
