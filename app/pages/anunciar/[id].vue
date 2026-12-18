<script setup lang="ts">
import { tituloDoAnuncio, type AnuncioDoAnunciante, type CamposAnuncio } from '~~/shared/models/classificados'
import {
  ROTULO_SITUACAO_ANUNCIO,
  acaoDoEmail,
  camposAlterados,
  diasAte,
  explicacaoDaSituacao,
  temAlteracaoEmAnalise,
} from '~~/shared/utils/classificados-painel'
import { assinaturaDasFotos, enviarFotosLocais, fotosIniciais, planoDeFotos, type FotoItem } from '~/utils/foto-anuncio'

/**
 * Um anúncio: situação, edição, ações e desempenho.
 *
 * `?acao=renovar|encerrar` vem dos e-mails do ciclo diário ("Ainda está disponível" / "Já aluguei ou vendi"). A
 * ação NUNCA roda ao abrir: um link de e-mail aberto pela prévia do WhatsApp ou por um antivírus renovaria ou
 * encerraria o anúncio sem ninguém ter decidido, e encerrar não volta. A tela só abre o painel de confirmação já
 * no ponto certo, e quem decide é o clique. Se a ação não vale mais para a situação atual (já renovado em outra
 * aba, por exemplo), diz isso em vez de oferecer um botão que o servidor recusaria.
 */
definePageMeta({ middleware: 'anunciante' })

type Acao = 'tirar_do_ar' | 'renovar' | 'alugado' | 'vendido'

const route = useRoute()
const router = useRouter()
const conta = useAnuncianteConta()
const id = String(route.params.id)

const anuncio = ref<AnuncioDoAnunciante | null>(null)
const carregando = ref(true)
const erroCarga = ref('')
const naoEncontrado = ref(false)

const fotos = ref<FotoItem[]>([])
const assinaturaInicial = ref('')
const versao = ref(0)
const salvando = ref(false)
const erroSalvar = ref('')
const avisoSalvo = ref('')

const confirmando = ref<Acao | null>(null)
const peloSite = ref<'sim' | 'nao' | 'nd'>('nd')
const agindo = ref(false)
const erroAcao = ref('')
const avisoAcao = ref('')
const acaoDoLink = ref<'renovar' | 'encerrar' | null>(acaoDoEmail(route.query.acao))
const acaoIndisponivel = ref(false)
const painelAcao = ref<HTMLElement | null>(null)

function aplicar(a: AnuncioDoAnunciante, opcoes: { manterForm?: boolean } = {}) {
  anuncio.value = a
  // Renovar não pode apagar o que a pessoa digitou e ainda não salvou: o formulário continua com o estado dele.
  if (opcoes.manterForm) return
  fotos.value = fotosIniciais(a)
  assinaturaInicial.value = assinaturaDasFotos(fotos.value)
  versao.value++
}

async function carregar() {
  carregando.value = true
  erroCarga.value = ''
  naoEncontrado.value = false
  try {
    aplicar(await anuncianteFetch<AnuncioDoAnunciante>(`/api/classificados/anuncios/${id}`))
    prepararAcaoDoLink()
  } catch (e) {
    if ((e as { statusCode?: number })?.statusCode === 404) naoEncontrado.value = true
    else erroCarga.value = mensagemDoErro(e, 'Não foi possível carregar o anúncio agora.')
  } finally {
    carregando.value = false
  }
}
onMounted(carregar)

// Espelha a regra do servidor (`agirNoAnuncio`): só volta ao ar sem moderação a versão aprovada por último.
const podeRenovar = computed(() => {
  const a = anuncio.value
  if (!a) return false
  if (a.situacao === 'no_ar') return true
  return a.situacao === 'fora_do_ar' && !!a.publicadoEm && !a.removidoPorAbusoEm && a.numeroConferido === a.campos.whatsapp
})
const podeEncerrar = computed(() => anuncio.value?.situacao === 'no_ar' || anuncio.value?.situacao === 'fora_do_ar')
// Em análise e nunca aprovado, "tirar do ar" é cancelar o envio: o servidor apaga o anúncio. O que voltou à análise
// depois de derrubado por denúncia (já tem `publicadoEm`) espera a moderação, e o botão não aparece.
const cancelaEnvio = computed(() => anuncio.value?.situacao === 'em_analise' && !anuncio.value.publicadoEm)
const podeTirarDoAr = computed(() => anuncio.value?.situacao === 'no_ar' || cancelaEnvio.value)
const encerramentoDoImovel = computed<Acao>(() => (anuncio.value?.campos.purpose === 'aluguel' ? 'alugado' : 'vendido'))

/** Só abre o painel de confirmação; não executa nada. */
async function prepararAcaoDoLink() {
  if (!acaoDoLink.value) return
  const aplicavel = acaoDoLink.value === 'renovar' ? podeRenovar.value : podeEncerrar.value
  if (!aplicavel) {
    acaoIndisponivel.value = true
    return
  }
  await abrirConfirmacao(acaoDoLink.value === 'renovar' ? 'renovar' : encerramentoDoImovel.value)
}

async function abrirConfirmacao(a: Acao) {
  confirmando.value = a
  erroAcao.value = ''
  peloSite.value = 'nd'
  await nextTick()
  painelAcao.value?.focus()
}

function limparLink() {
  acaoDoLink.value = null
  acaoIndisponivel.value = false
  if (route.query.acao) router.replace({ query: { ...route.query, acao: undefined } })
}

const TEXTO_CONFIRMACAO = computed<Record<Acao, { titulo: string; texto: string; botao: string; perigo?: boolean }>>(() => ({
  renovar: { titulo: 'Renovar o anúncio?', texto: 'O anúncio volta ao ar, ou continua nele, por mais 30 dias.', botao: 'Sim, renovar' },
  tirar_do_ar: cancelaEnvio.value
    ? { titulo: 'Cancelar o envio?', texto: 'O anúncio sai da fila de análise e é apagado, com as fotos enviadas. Para anunciar este imóvel depois, é preciso criar um anúncio novo.', botao: 'Sim, cancelar e apagar', perigo: true }
    : { titulo: 'Tirar o anúncio do ar?', texto: 'Ele deixa de aparecer no site, e o que você alterou e ainda não salvou no formulário abaixo, ou que espera análise, é descartado. Depois você pode renová-lo, enquanto ele não for apagado (30 dias depois de sair do ar).', botao: 'Sim, tirar do ar', perigo: true },
  alugado: { titulo: 'Marcar como alugado?', texto: 'O anúncio é encerrado e não volta ao ar. Para anunciar de novo, é preciso criar um anúncio novo.', botao: 'Sim, já aluguei', perigo: true },
  vendido: { titulo: 'Marcar como vendido?', texto: 'O anúncio é encerrado e não volta ao ar. Para anunciar de novo, é preciso criar um anúncio novo.', botao: 'Sim, já vendi', perigo: true },
}))

async function executar() {
  const acao = confirmando.value
  if (!acao || agindo.value) return
  agindo.value = true
  erroAcao.value = ''
  try {
    const corpo: Record<string, unknown> = { acao }
    if (acao === 'alugado' || acao === 'vendido') corpo.peloSite = peloSite.value === 'nd' ? undefined : peloSite.value === 'sim'
    // Só tirar do ar refaz o formulário: o servidor descarta a edição pendente e as fotos dela, e um formulário
    // mantido citaria arquivos que já não existem. Por isso o texto de confirmação avisa antes.
    const r = await anuncianteFetch<AnuncioDoAnunciante | { apagado: true }>(`/api/classificados/anuncios/${id}/acao`, { method: 'POST', body: corpo })
    if ('apagado' in r) {
      // Envio cancelado: o anúncio não existe mais, e ficar nesta tela mostraria "não encontrado".
      await router.replace({ path: '/anunciar', query: { cancelado: '1' } })
      return
    }
    aplicar(r, { manterForm: acao !== 'tirar_do_ar' })
    avisoAcao.value = { renovar: 'Anúncio renovado.', tirar_do_ar: 'Anúncio fora do ar.', alugado: 'Anúncio encerrado como alugado.', vendido: 'Anúncio encerrado como vendido.' }[acao]
    confirmando.value = null
    limparLink()
    await nextTick()
    document.getElementById('titulo-pagina')?.focus()
  } catch (e) {
    erroAcao.value = mensagemDoErro(e, 'Não foi possível concluir agora. Tente de novo em instantes.')
  } finally {
    agindo.value = false
  }
}

function cancelarConfirmacao() {
  confirmando.value = null
  limparLink()
}

// Edição ----------------------------------------------------------------------------------------------------------

/** O que o dono vê no formulário: o aprovado com a edição que ele mesmo enviou por cima. */
const camposEfetivos = computed<CamposAnuncio | null>(() => {
  const a = anuncio.value
  return a ? ({ ...a.campos, ...a.pendencia?.campos } as CamposAnuncio) : null
})
const editavel = computed(() => !!anuncio.value && anuncio.value.situacao !== 'encerrado')
const noArOuFora = computed(() => anuncio.value?.situacao === 'no_ar' || anuncio.value?.situacao === 'fora_do_ar')
const rotuloEnviar = computed(() =>
  anuncio.value?.situacao === 'recusado' ? 'Corrigir e reenviar para análise' : noArOuFora.value ? 'Enviar alterações' : 'Salvar alterações',
)
const emailPendente = computed(() => !!conta.value && !conta.value.emailConfirmado && !conta.value.anunciante.criadoPor)

async function salvar(novos: CamposAnuncio) {
  const a = anuncio.value
  const atuais = camposEfetivos.value
  if (!a || !atuais) return
  salvando.value = true
  erroSalvar.value = ''
  avisoSalvo.value = ''
  try {
    const mudouFotos = assinaturaDasFotos(fotos.value) !== assinaturaInicial.value
    // Em análise ou recusado tudo vai direto ao imóvel e "reenviar sem mudar nada" é legítimo (corrigir e reenviar
    // depois de o moderador pedir algo fora do formulário). No ar, só o que mudou: mandar campo igual criaria uma
    // pendência vazia.
    const diff = noArOuFora.value ? camposAlterados(atuais, novos) : novos
    if (noArOuFora.value && !Object.keys(diff).length && !mudouFotos) {
      avisoSalvo.value = 'Nada foi alterado.'
      return
    }
    const corpo: Record<string, unknown> = {}
    if (Object.keys(diff).length) corpo.campos = diff
    if (mudouFotos || fotos.value.some((f) => f.estado === 'local')) {
      fotos.value = await enviarFotosLocais(id, fotos.value, undefined, (parcial) => { fotos.value = parcial })
      corpo.fotos = planoDeFotos(fotos.value)
    }
    aplicar(await anuncianteFetch<AnuncioDoAnunciante>(`/api/classificados/anuncios/${id}`, { method: 'PUT', body: corpo }))
    const soPreco = noArOuFora.value && Object.keys(diff).length === 1 && 'price' in diff && !corpo.fotos
    const noArAgora = anuncio.value?.situacao === 'no_ar'
    avisoSalvo.value = !noArOuFora.value
      ? 'Alterações salvas.'
      : soPreco
        ? noArAgora ? 'Preço atualizado. Já aparece no site.' : 'Preço atualizado. Aparece no site quando o anúncio voltar ao ar.'
        : 'price' in diff
          ? 'Preço atualizado no site. As demais alterações ficam em análise e entram no ar quando forem aprovadas.'
          : 'Alterações enviadas. Ficam em análise e entram no ar quando forem aprovadas.'
    await nextTick()
    document.getElementById('aviso-salvo')?.focus()
  } catch (e) {
    erroSalvar.value = mensagemDoErro(e, 'Não foi possível salvar agora. Tente de novo em instantes.')
  } finally {
    salvando.value = false
  }
}

const titulo = computed(() => (anuncio.value ? tituloDoAnuncio(anuncio.value.campos) : naoEncontrado.value ? 'Anúncio não encontrado' : 'Anúncio'))
const prazoNoAr = computed(() => {
  const a = anuncio.value
  if (!a || a.situacao !== 'no_ar' || !a.expiraEm) return ''
  const d = diasAte(a.expiraEm)
  return d <= 0 ? 'Sai do ar hoje. Renove para continuar.' : `Sai do ar em ${d} ${d === 1 ? 'dia' : 'dias'}. Dá para renovar antes.`
})
const prazoApagar = computed(() => {
  const a = anuncio.value
  if (!a || a.situacao !== 'fora_do_ar' || !a.saiuDoArEm) return ''
  const d = diasAte(new Date(Date.parse(a.saiuDoArEm) + 30 * 86_400_000).toISOString())
  return d <= 0 ? 'Será apagado em breve, com as fotos.' : `Será apagado, com as fotos, em ${d} ${d === 1 ? 'dia' : 'dias'}, se não for renovado.`
})
const classeSelo = computed(() => ({ no_ar: 'an-selo-ok', recusado: 'an-selo-erro', em_analise: 'an-selo-aviso' } as Record<string, string>)[anuncio.value?.situacao ?? ''] ?? '')
</script>

<template>
  <ClassificadosAnuncianteMoldura :titulo="titulo" largura="larga" painel>
    <p v-if="carregando" class="an-sub" role="status">Carregando o anúncio…</p>

    <div v-else-if="naoEncontrado" class="an-card an-vazio">
      <p>Este anúncio não existe ou não é seu.</p>
      <div class="an-acoes" style="justify-content: center"><NuxtLink to="/anunciar" class="an-btn">Voltar para meus anúncios</NuxtLink></div>
    </div>

    <div v-else-if="erroCarga" class="an-caixa an-caixa-erro" role="alert">
      <p>{{ erroCarga }}</p>
      <button type="button" class="an-btn an-btn-contorno" style="margin-top: 10px" @click="carregar">Tentar de novo</button>
    </div>

    <template v-else-if="anuncio">
      <div v-if="route.query.enviado === '1'" class="an-caixa an-caixa-ok" role="status"><p>Anúncio enviado para análise. Você recebe um e-mail quando ele for ao ar.</p></div>
      <div v-if="avisoAcao" class="an-caixa an-caixa-ok" role="status"><p>{{ avisoAcao }}</p></div>

      <div class="an-card an-situacao">
        <p class="an-item-sub">Código {{ anuncio.code }}</p>
        <p class="an-item-selos">
          <span class="an-selo" :class="classeSelo">{{ ROTULO_SITUACAO_ANUNCIO[anuncio.situacao] }}</span>
          <span v-if="temAlteracaoEmAnalise(anuncio)" class="an-selo an-selo-aviso">{{ anuncio.situacao === 'fora_do_ar' ? 'Alteração aguarda renovação' : 'Alteração em análise' }}</span>
        </p>
        <p class="an-sub" style="margin: 8px 0 0">{{ explicacaoDaSituacao(anuncio) }}</p>
        <p v-if="prazoNoAr || prazoApagar" class="an-dica">{{ prazoNoAr || prazoApagar }}</p>
        <div v-if="anuncio.situacao === 'recusado' && anuncio.motivoRecusa" class="an-caixa an-caixa-erro" style="margin: 12px 0 0">
          <p><b>Motivo:</b> {{ anuncio.motivoRecusa }}</p>
        </div>
        <div v-if="temAlteracaoEmAnalise(anuncio)" class="an-caixa an-caixa-aviso" style="margin: 12px 0 0">
          <p v-if="anuncio.situacao === 'fora_do_ar'">Você enviou alterações. Elas entram na análise quando você renovar o anúncio; até lá, vale a versão aprovada. O formulário abaixo já mostra o que você enviou.</p>
          <p v-else>Você enviou alterações que estão em análise. Enquanto isso, o site mostra a versão aprovada. O formulário abaixo já mostra o que você enviou.</p>
        </div>
      </div>

      <!-- Ação pedida pelo link do e-mail: só confirmação, nunca execução ao abrir. -->
      <div v-if="acaoIndisponivel" class="an-caixa an-caixa-aviso" role="status">
        <p>A ação do e-mail não está mais disponível para este anúncio. Veja a situação acima.</p>
      </div>

      <section v-if="confirmando" ref="painelAcao" class="an-card an-confirma" tabindex="-1" aria-labelledby="titulo-confirma" role="region">
        <h2 id="titulo-confirma" class="an-h2">{{ TEXTO_CONFIRMACAO[confirmando].titulo }}</h2>
        <p class="an-sub">{{ TEXTO_CONFIRMACAO[confirmando].texto }}</p>
        <fieldset v-if="confirmando === 'alugado' || confirmando === 'vendido'" class="an-radios">
          <legend class="an-lbl">{{ confirmando === 'alugado' ? 'Você alugou por aqui?' : 'Você vendeu por aqui?' }}</legend>
          <label class="an-radio"><input v-model="peloSite" type="radio" name="pelo-site" value="sim"> Sim, pelo site</label>
          <label class="an-radio"><input v-model="peloSite" type="radio" name="pelo-site" value="nao"> Não</label>
          <label class="an-radio"><input v-model="peloSite" type="radio" name="pelo-site" value="nd"> Prefiro não dizer</label>
        </fieldset>
        <div v-if="erroAcao" class="an-caixa an-caixa-erro" role="alert"><p>{{ erroAcao }}</p></div>
        <div class="an-acoes">
          <button type="button" class="an-btn" :class="{ 'an-btn-perigo': TEXTO_CONFIRMACAO[confirmando].perigo }" :disabled="agindo" @click="executar">
            {{ agindo ? 'Aguarde…' : TEXTO_CONFIRMACAO[confirmando].botao }}
          </button>
          <button type="button" class="an-btn an-btn-contorno" :disabled="agindo" @click="cancelarConfirmacao">Cancelar</button>
        </div>
      </section>

      <div v-else-if="podeRenovar || podeEncerrar || podeTirarDoAr" class="an-acoes an-acoes-anuncio" role="group" aria-label="Ações do anúncio">
        <button v-if="podeRenovar" type="button" class="an-btn" @click="abrirConfirmacao('renovar')">Renovar por 30 dias</button>
        <button v-if="podeEncerrar" type="button" class="an-btn an-btn-contorno" @click="abrirConfirmacao(encerramentoDoImovel)">
          {{ encerramentoDoImovel === 'alugado' ? 'Já aluguei' : 'Já vendi' }}
        </button>
        <button v-if="podeTirarDoAr" type="button" class="an-btn an-btn-contorno" @click="abrirConfirmacao('tirar_do_ar')">{{ cancelaEnvio ? 'Cancelar envio' : 'Tirar do ar' }}</button>
      </div>

      <div v-if="avisoSalvo" id="aviso-salvo" class="an-caixa an-caixa-ok" style="margin-top: 16px" role="status" tabindex="-1"><p>{{ avisoSalvo }}</p></div>

      <h2 v-if="editavel" class="an-h2" style="margin-top: 24px">Editar anúncio</h2>
      <ClassificadosFormularioAnuncio
        v-if="editavel && camposEfetivos"
        :key="versao"
        v-model:fotos="fotos"
        :inicial="camposEfetivos"
        :situacao="anuncio.situacao"
        :enviando="salvando"
        :erro="erroSalvar"
        :rotulo-enviar="rotuloEnviar"
        :bloqueio="emailPendente ? 'Confirme o seu e-mail para enviar alterações: procure o link na sua caixa de entrada (e no spam).' : ''"
        @enviar="salvar"
      />

      <ClassificadosDesempenhoAnuncio v-if="anuncio.publicadoEm" :property-id="anuncio.propertyId" style="margin-top: 24px" />
    </template>
  </ClassificadosAnuncianteMoldura>
</template>

<style>
.an-acoes-anuncio {
  margin: 14px 0 0;
}
.an-confirma {
  margin-top: 14px;
}
.an-confirma:focus {
  outline: none;
}
@media (min-width: 720px) {
  .an-acoes-anuncio .an-btn {
    width: auto;
  }
}
</style>
