<script setup lang="ts">
import { LIMITE_ANUNCIOS, contaParaLimite, tituloDoAnuncio, type AnuncioDoAnunciante } from '~~/shared/models/classificados'
import { ROTULO_SITUACAO_ANUNCIO, diasAte, temAlteracaoEmAnalise } from '~~/shared/utils/classificados-painel'

/** Meus anúncios. `middleware: anunciante` decide no navegador: no SSR a página só mostra "carregando". */
definePageMeta({ middleware: 'anunciante' })

const route = useRoute()
const conta = useAnuncianteConta()
const { signOut } = useAnuncianteAuth()

const anuncios = ref<AnuncioDoAnunciante[] | null>(null)
const carregando = ref(true)
const erro = ref('')

async function carregar() {
  carregando.value = true
  erro.value = ''
  try {
    anuncios.value = await anuncianteFetch<AnuncioDoAnunciante[]>('/api/classificados/anuncios')
    // O e-mail pode ter sido confirmado em outra aba depois de a conta ser lida.
    if (conta.value && !conta.value.emailConfirmado) {
      conta.value = await anuncianteFetch<ContaAnunciante>('/api/classificados/conta').catch(() => conta.value)
    }
  } catch (e) {
    erro.value = mensagemDoErro(e, 'Não foi possível carregar os seus anúncios agora.')
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)

const usados = computed(() => (anuncios.value ?? []).filter((a) => contaParaLimite(a.situacao)).length)
const noLimite = computed(() => usados.value >= LIMITE_ANUNCIOS)
const emailPendente = computed(() => !!conta.value && !conta.value.emailConfirmado && !conta.value.anunciante.criadoPor)
const bemVindo = computed(() => route.query.bemvindo === '1')
const cancelado = computed(() => route.query.cancelado === '1')

function miniatura(a: AnuncioDoAnunciante): string | null {
  return a.fotos[0]?.urlSm || a.fotos[0]?.url || a.fotosPendentes[0]?.urlSm || null
}
const classeSelo = (s: AnuncioDoAnunciante['situacao']) =>
  s === 'no_ar' ? 'an-selo-ok' : s === 'recusado' ? 'an-selo-erro' : s === 'em_analise' ? 'an-selo-aviso' : ''
function prazo(a: AnuncioDoAnunciante): string {
  if (a.situacao !== 'no_ar' || !a.expiraEm) return ''
  const d = diasAte(a.expiraEm)
  return d <= 0 ? 'Sai do ar hoje' : `Sai do ar em ${d} ${d === 1 ? 'dia' : 'dias'}`
}

const confirmaExcluir = ref(false)
const excluindo = ref(false)
const erroExcluir = ref('')
async function excluirConta() {
  excluindo.value = true
  erroExcluir.value = ''
  try {
    await anuncianteFetch('/api/classificados/conta', { method: 'DELETE' })
    await signOut().catch(() => {})
    await navigateTo('/')
  } catch (e) {
    erroExcluir.value = mensagemDoErro(e, 'Não foi possível excluir a conta agora. Tente de novo.')
    excluindo.value = false
  }
}
</script>

<template>
  <ClassificadosAnuncianteMoldura titulo="Meus anúncios" largura="larga" painel>
    <div v-if="bemVindo" class="an-caixa an-caixa-ok" role="status"><p>Conta ativada. Agora é só acompanhar o seu anúncio por aqui.</p></div>
    <div v-if="cancelado" class="an-caixa an-caixa-ok" role="status"><p>Envio cancelado. O anúncio e as fotos foram apagados.</p></div>
    <div v-if="emailPendente" class="an-caixa an-caixa-aviso" role="status">
      <p>Confirme o seu e-mail para enviar anúncios: procure o link na sua caixa de entrada (e no spam).</p>
    </div>

    <p v-if="anuncios" class="an-sub" role="status">
      Você tem {{ usados }} de {{ LIMITE_ANUNCIOS }} anúncios no ar ou em análise.
      <template v-if="noLimite">Para criar outro, tire um do ar ou marque-o como alugado ou vendido.</template>
    </p>

    <p v-if="carregando" class="an-sub" role="status">Carregando os seus anúncios…</p>

    <div v-else-if="erro" class="an-caixa an-caixa-erro" role="alert">
      <p>{{ erro }}</p>
      <button type="button" class="an-btn an-btn-contorno" style="margin-top: 10px" @click="carregar">Tentar de novo</button>
    </div>

    <div v-else-if="anuncios && !anuncios.length" class="an-card an-vazio">
      <h2 class="an-h2">Você ainda não tem anúncios</h2>
      <p>Anunciar é grátis e leva uns minutos.</p>
      <div class="an-acoes" style="justify-content: center"><NuxtLink to="/anunciar/novo" class="an-btn an-btn-ipe">Anunciar meu primeiro imóvel</NuxtLink></div>
    </div>

    <template v-else-if="anuncios">
      <ul class="an-lista">
        <li v-for="a in anuncios" :key="a.propertyId" class="an-card an-item">
          <img v-if="miniatura(a)" :src="miniatura(a)!" alt="" class="an-item-foto" width="120" height="90" loading="lazy">
          <div v-else class="an-item-foto an-item-sem" aria-hidden="true" />
          <div class="an-item-corpo">
            <h2 class="an-item-tit">
              <NuxtLink :to="`/anunciar/${a.propertyId}`" class="an-item-link">{{ tituloDoAnuncio(a.campos) }}</NuxtLink>
            </h2>
            <p class="an-item-sub">Código {{ a.code }} · {{ formatBRL(a.campos.price) }}{{ a.campos.purpose === 'aluguel' ? '/mês' : '' }}</p>
            <p class="an-item-selos">
              <span class="an-selo" :class="classeSelo(a.situacao)">{{ ROTULO_SITUACAO_ANUNCIO[a.situacao] }}</span>
              <span v-if="temAlteracaoEmAnalise(a)" class="an-selo an-selo-aviso">{{ a.situacao === 'fora_do_ar' ? 'Alteração aguarda renovação' : 'Alteração em análise' }}</span>
              <span v-if="prazo(a)" class="an-item-prazo">{{ prazo(a) }}</span>
            </p>
          </div>
        </li>
      </ul>
      <div class="an-acoes">
        <NuxtLink v-if="!noLimite" to="/anunciar/novo" class="an-btn an-btn-ipe">Novo anúncio</NuxtLink>
        <button v-else type="button" class="an-btn" aria-disabled="true" disabled>Limite de {{ LIMITE_ANUNCIOS }} anúncios atingido</button>
      </div>
    </template>

    <section class="an-conta" aria-labelledby="titulo-conta">
      <h2 id="titulo-conta" class="an-h2">Sua conta</h2>
      <details>
        <summary>Excluir minha conta</summary>
        <p class="an-dica">Apaga o seu cadastro e todos os seus anúncios, com as fotos. Não dá para desfazer.</p>
        <div v-if="erroExcluir" class="an-caixa an-caixa-erro" role="alert"><p>{{ erroExcluir }}</p></div>
        <label class="an-check" for="confirma-excluir">
          <input id="confirma-excluir" v-model="confirmaExcluir" type="checkbox">
          <span>Entendo que isto apaga a conta e os anúncios para sempre.</span>
        </label>
        <div class="an-acoes">
          <button type="button" class="an-btn an-btn-perigo" :disabled="!confirmaExcluir || excluindo" @click="excluirConta">{{ excluindo ? 'Excluindo…' : 'Excluir minha conta' }}</button>
        </div>
      </details>
    </section>
  </ClassificadosAnuncianteMoldura>
</template>

<style>
.an-lista {
  list-style: none;
  margin: 0 0 16px;
  padding: 0;
  display: grid;
  gap: 10px;
}
.an-item {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}
.an-item-foto {
  flex: none;
  width: 96px;
  height: 72px;
  object-fit: cover;
  border-radius: 8px;
  background: var(--an-line);
}
.an-item-corpo {
  min-width: 0;
}
.an-item-tit {
  margin: 0;
  font-size: 16px;
  line-height: 1.3;
}
.an-item-link {
  color: var(--an-ink);
  text-decoration: none;
}
.an-item-link:hover {
  text-decoration: underline;
}
.an-item-sub {
  margin: 2px 0 6px;
  font-size: 14px;
  color: var(--an-ink2);
}
.an-item-selos {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.an-item-prazo {
  font-size: 13px;
  color: var(--an-ink2);
}
.an-conta {
  margin-top: 36px;
  padding-top: 16px;
  border-top: 1px solid var(--an-line);
}
.an-conta summary {
  min-height: 44px;
  display: flex;
  align-items: center;
  cursor: pointer;
  font-size: 14px;
  font-weight: 600;
  color: var(--an-ink2);
}
</style>
