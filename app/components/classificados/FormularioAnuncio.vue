<script setup lang="ts">
import { normalizarWhatsapp, type CamposAnuncio, type SituacaoAnuncio } from '~~/shared/models/classificados'
import { PROPERTY_TYPES, PROPERTY_TYPE_LABELS, temQuartos } from '~~/shared/models/property-type'
import type { PropertyPurpose } from '~~/shared/models/property'
import { areaRangeError, priceRangeError, roomsRangeError } from '~~/shared/utils/property-limits'
import { CAMPOS_COM_MODERACAO_NOTA } from '~~/shared/utils/classificados-painel'
import type { FotoItem } from '~/utils/foto-anuncio'

/**
 * Formulário do anúncio, o mesmo para criar e editar. Valida o que dá para validar antes do envio (obrigatório e
 * limites), com as MESMAS réguas do servidor (`shared/utils/property-limits`), mas o servidor segue sendo a
 * autoridade: esta tela só poupa a ida e volta e põe a mensagem junto do campo.
 *
 * O WhatsApp aparece aqui, no formulário do próprio dono, e em nenhum outro lugar do painel: quem lê a lista ou a
 * ficha não precisa dele, e a tela é a única que o mostra de volta a quem o digitou.
 */
const props = withDefaults(defineProps<{
  inicial?: CamposAnuncio | null
  fotos: FotoItem[]
  situacao?: SituacaoAnuncio | null
  enviando?: boolean
  erro?: string
  rotuloEnviar: string
  /** Motivo que impede o envio (e-mail por confirmar, limite de anúncios): vira aviso e desabilita o botão. */
  bloqueio?: string
}>(), { inicial: null, situacao: null, enviando: false, erro: '', bloqueio: '' })

const emit = defineEmits<{
  enviar: [CamposAnuncio]
  'update:fotos': [FotoItem[]]
  'fotos-adicionadas': [number]
}>()

const finalidade = ref<PropertyPurpose>(props.inicial?.purpose ?? 'venda')
const tipo = ref(props.inicial?.type ?? PROPERTY_TYPES[0]!)
const preco = ref(props.inicial?.price ?? 0)
const bairro = ref(props.inicial?.neighborhood ?? '')
const quartos = ref(String(props.inicial?.bedrooms ?? ''))
const banheiros = ref(String(props.inicial?.bathrooms ?? ''))
const vagas = ref(String(props.inicial?.parking ?? ''))
const area = ref(props.inicial ? String(props.inicial.area) : '')
const descricao = ref(props.inicial?.description ?? '')
const whatsapp = ref(props.inicial?.whatsapp ?? '')

const { display: precoVisivel, onInput: aoDigitarPreco } = useMoneyInput(preco)
const { display: whatsappVisivel, onInput: aoDigitarWhatsapp } = usePhoneInput(whatsapp, 'whatsapp')

const DESCRICAO_MAX = 4000
const erros = reactive<Record<string, string>>({})
const mostraQuartos = computed(() => temQuartos(tipo.value))
const noAr = computed(() => props.situacao === 'no_ar' || props.situacao === 'fora_do_ar')

function inteiro(v: string): number | null {
  if (v.trim() === '') return 0
  const n = Number(v)
  return Number.isInteger(n) && n >= 0 ? n : null
}

function validar(): CamposAnuncio | null {
  for (const k of Object.keys(erros)) delete erros[k]
  const saida: Partial<CamposAnuncio> = { purpose: finalidade.value, type: tipo.value }

  if (!preco.value || preco.value < 1) erros.preco = 'Informe o preço.'
  else {
    const e = priceRangeError(preco.value, finalidade.value)
    if (e) erros.preco = e
  }
  saida.price = preco.value

  if (!bairro.value.trim()) erros.bairro = 'Informe o bairro.'
  saida.neighborhood = bairro.value.trim()

  for (const [chave, valor, rotulo] of [['bedrooms', quartos, 'Quartos'], ['bathrooms', banheiros, 'Banheiros'], ['parking', vagas, 'Vagas']] as const) {
    const n = chave === 'bedrooms' && !mostraQuartos.value ? 0 : inteiro(valor.value)
    if (n === null) erros[chave] = `${rotulo}: use um número inteiro.`
    else {
      const e = roomsRangeError(n, rotulo)
      if (e) erros[chave] = e
    }
    saida[chave] = n ?? 0
  }

  const a = Number(area.value.replace(',', '.'))
  if (!area.value.trim() || !Number.isFinite(a) || a <= 0) erros.area = 'Informe a área em m².'
  else {
    const e = areaRangeError(a)
    if (e) erros.area = e
  }
  saida.area = a

  const d = descricao.value.trim()
  if (!d) erros.descricao = 'Descreva o imóvel.'
  else if (d.length > DESCRICAO_MAX) erros.descricao = `A descrição passa de ${DESCRICAO_MAX} caracteres.`
  saida.description = d

  const w = normalizarWhatsapp(whatsapp.value)
  if (!w) erros.whatsapp = 'Informe o WhatsApp com DDD, por exemplo (67) 99999-9999.'
  saida.whatsapp = w ?? ''

  return Object.keys(erros).length ? null : (saida as CamposAnuncio)
}

async function enviar() {
  if (props.bloqueio) return
  const campos = validar()
  if (!campos) {
    await nextTick()
    const ordem = ['preco', 'bairro', 'quartos', 'banheiros', 'vagas', 'area', 'descricao', 'whatsapp']
    const mapa: Record<string, string> = { bedrooms: 'quartos', bathrooms: 'banheiros', parking: 'vagas' }
    const chaves = Object.keys(erros).map((k) => mapa[k] ?? k)
    const primeiro = ordem.find((k) => chaves.includes(k))
    if (primeiro) document.getElementById(primeiro)?.focus()
    return
  }
  emit('enviar', campos)
}

const erroDe = (campo: string, alias?: string) => erros[campo] || (alias ? erros[alias] : '') || ''
</script>

<template>
  <form class="an-form" novalidate @submit.prevent="enviar">
    <div v-if="bloqueio" class="an-caixa an-caixa-aviso" role="status"><p>{{ bloqueio }}</p></div>
    <div v-if="erro" class="an-caixa an-caixa-erro" role="alert"><p>{{ erro }}</p></div>
    <p v-if="noAr" class="an-dica an-nota-moderacao">{{ CAMPOS_COM_MODERACAO_NOTA }}</p>

    <fieldset class="an-card an-bloco">
      <legend class="an-h2">O imóvel</legend>

      <fieldset class="an-radios">
        <legend class="an-lbl">Quero</legend>
        <label class="an-radio"><input v-model="finalidade" type="radio" name="finalidade" value="venda"> Vender</label>
        <label class="an-radio"><input v-model="finalidade" type="radio" name="finalidade" value="aluguel"> Alugar</label>
      </fieldset>

      <label class="an-lbl" for="tipo">Tipo de imóvel</label>
      <select id="tipo" v-model="tipo" class="an-inp">
        <option v-for="t in PROPERTY_TYPES" :key="t" :value="t">{{ PROPERTY_TYPE_LABELS[t] }}</option>
      </select>

      <label class="an-lbl" for="preco">{{ finalidade === 'aluguel' ? 'Valor do aluguel (por mês)' : 'Preço de venda' }}</label>
      <input id="preco" class="an-inp" type="text" inputmode="numeric" autocomplete="off" :value="precoVisivel" :aria-invalid="erros.preco ? 'true' : undefined" :aria-describedby="erros.preco ? 'erro-preco' : undefined" @input="aoDigitarPreco">
      <p v-if="erros.preco" id="erro-preco" class="an-erro-campo">{{ erros.preco }}</p>

      <label class="an-lbl" for="bairro">Bairro</label>
      <input id="bairro" v-model="bairro" class="an-inp" type="text" maxlength="120" autocomplete="off" :aria-invalid="erros.bairro ? 'true' : undefined" :aria-describedby="erros.bairro ? 'erro-bairro' : undefined">
      <p v-if="erros.bairro" id="erro-bairro" class="an-erro-campo">{{ erros.bairro }}</p>

      <div class="an-grade">
        <div v-if="mostraQuartos">
          <label class="an-lbl" for="quartos">Quartos</label>
          <input id="quartos" v-model="quartos" class="an-inp" type="text" inputmode="numeric" maxlength="3" :aria-invalid="erroDe('bedrooms') ? 'true' : undefined" :aria-describedby="erroDe('bedrooms') ? 'erro-quartos' : undefined">
          <p v-if="erroDe('bedrooms')" id="erro-quartos" class="an-erro-campo">{{ erros.bedrooms }}</p>
        </div>
        <div>
          <label class="an-lbl" for="banheiros">Banheiros</label>
          <input id="banheiros" v-model="banheiros" class="an-inp" type="text" inputmode="numeric" maxlength="3" :aria-invalid="erroDe('bathrooms') ? 'true' : undefined" :aria-describedby="erroDe('bathrooms') ? 'erro-banheiros' : undefined">
          <p v-if="erroDe('bathrooms')" id="erro-banheiros" class="an-erro-campo">{{ erros.bathrooms }}</p>
        </div>
        <div>
          <label class="an-lbl" for="vagas">Vagas</label>
          <input id="vagas" v-model="vagas" class="an-inp" type="text" inputmode="numeric" maxlength="3" :aria-invalid="erroDe('parking') ? 'true' : undefined" :aria-describedby="erroDe('parking') ? 'erro-vagas' : undefined">
          <p v-if="erroDe('parking')" id="erro-vagas" class="an-erro-campo">{{ erros.parking }}</p>
        </div>
        <div>
          <label class="an-lbl" for="area">Área (m²)</label>
          <input id="area" v-model="area" class="an-inp" type="text" inputmode="decimal" maxlength="10" :aria-invalid="erros.area ? 'true' : undefined" :aria-describedby="erros.area ? 'erro-area' : undefined">
          <p v-if="erros.area" id="erro-area" class="an-erro-campo">{{ erros.area }}</p>
        </div>
      </div>

      <label class="an-lbl" for="descricao">Descrição</label>
      <textarea id="descricao" v-model="descricao" class="an-inp" maxlength="4000" :aria-invalid="erros.descricao ? 'true' : undefined" :aria-describedby="erros.descricao ? 'erro-descricao conta-descricao' : 'conta-descricao'" />
      <p id="conta-descricao" class="an-dica">{{ descricao.length }} de {{ DESCRICAO_MAX }} caracteres</p>
      <p v-if="erros.descricao" id="erro-descricao" class="an-erro-campo">{{ erros.descricao }}</p>
    </fieldset>

    <section class="an-card an-bloco" aria-labelledby="titulo-fotos">
      <h2 id="titulo-fotos" class="an-h2">Fotos</h2>
      <ClassificadosFotosAnuncio :model-value="fotos" :desabilitado="enviando" @update:model-value="emit('update:fotos', $event)" @adicionadas="emit('fotos-adicionadas', $event)" />
    </section>

    <fieldset class="an-card an-bloco">
      <legend class="an-h2">Contato</legend>
      <label class="an-lbl" for="whatsapp" style="margin-top: 0">Seu WhatsApp</label>
      <input id="whatsapp" class="an-inp" type="tel" inputmode="tel" autocomplete="tel-national" :value="whatsappVisivel" :aria-invalid="erros.whatsapp ? 'true' : undefined" :aria-describedby="erros.whatsapp ? 'erro-whatsapp dica-whatsapp' : 'dica-whatsapp'" @input="aoDigitarWhatsapp">
      <p id="dica-whatsapp" class="an-dica">Quem se interessar fala com você por aqui. O número não aparece escrito no anúncio.</p>
      <p v-if="erros.whatsapp" id="erro-whatsapp" class="an-erro-campo">{{ erros.whatsapp }}</p>
    </fieldset>

    <div class="an-acoes">
      <button class="an-btn an-btn-ipe" type="submit" :disabled="enviando || !!bloqueio">{{ enviando ? 'Enviando…' : rotuloEnviar }}</button>
    </div>
  </form>
</template>

<style>
.an-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.an-bloco {
  margin: 0;
  min-width: 0;
}
.an-bloco > legend {
  padding: 0;
  float: left;
  width: 100%;
}
.an-bloco > legend + * {
  clear: both;
}
.an-radios {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
}
.an-radios legend {
  padding: 0;
  width: 100%;
}
.an-radio {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  font-size: 15px;
}
.an-radio input {
  width: 20px;
  height: 20px;
  accent-color: var(--an-primary);
}
.an-nota-moderacao {
  margin: 0;
}
</style>
