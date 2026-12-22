<script setup lang="ts">
import type { PropertyCard, PropertyType } from '~~/shared/models/property'
import { PROPERTY_TYPES, PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import {
  formatTenantAddress,
  googleMapsLink,
  hasStructuredAddress,
} from '~~/shared/utils/address'
import {
  INTENCOES,
  bairrosDaBusca,
  horariosEmTexto,
  leadDaIntencao,
  mensagemDoAtendimento,
  type IntencaoEditorial,
} from '~~/shared/utils/editorial-vitrine'

/**
 * Atendimento estruturado: a pessoa diz o que quer (comprar, alugar, vender,
 * colocar para alugar), o tipo e o bairro, e deixa o contato.
 *
 * Não tem formulário próprio: é o `LeadForm` da casa, o mesmo da ficha e do
 * `/quero-vender`, com o contexto que o corretor lê no card do funil montado
 * por `mensagemDoAtendimento`. Um segundo formulário duplicaria validação de
 * telefone, mensagem de erro, aviso da LGPD e o POST em `/api/leads` — e a
 * política de privacidade descreve este formulário, não um paralelo.
 *
 * A intenção é `v-model` para o pai poder pré-selecioná-la. É o único
 * pedido de "vender ou alugar" da home: a seção escura que o repetia logo acima
 * foi cortada, e quem quer anunciar escolhe "Vender" aqui.
 *
 * O CRECI não repete aqui: está no rodapé de toda página.
 */
const props = defineProps<{ itens: PropertyCard[] }>()
const intencao = defineModel<IntencaoEditorial>({ default: 'comprar' })

const tenant = useTenant()
const { whatsappLink } = useContact()
const uid = useId()

const tipo = ref<'' | PropertyType>('')
const bairro = ref('')
const bairros = computed(() => bairrosDaBusca(props.itens))

const lead = computed(() => leadDaIntencao(intencao.value))
const titulo = computed(() =>
  lead.value.oferece ? 'Conte sobre o seu imóvel' : 'Conte o que você procura',
)
const intro = computed(() =>
  lead.value.oferece
    ? 'A equipe responde pelo WhatsApp e combina a avaliação com você.'
    : 'A gente responde pelo WhatsApp com opções que combinam com o seu pedido.',
)
const notaPlaceholder = computed(() =>
  lead.value.oferece ? 'Algo que ajude na avaliação? (opcional)' : 'Mais algum detalhe? (opcional)',
)

const compor = (nota: string) =>
  mensagemDoAtendimento(
    intencao.value,
    { tipo: tipo.value ? PROPERTY_TYPE_LABELS[tipo.value] : '', bairro: bairro.value },
    nota,
  )

const endereco = computed(() =>
  tenant.value && hasStructuredAddress(tenant.value) ? formatTenantAddress(tenant.value) : '',
)
const mapa = computed(() => (tenant.value ? googleMapsLink(tenant.value) : null))
const horarios = computed(() => horariosEmTexto(tenant.value?.openingHours ?? []))
</script>

<template>
  <section id="atendimento" class="ed-sec ed-at" aria-labelledby="ed-at-t">
    <div class="ed-wrap">
      <h2 id="ed-at-t" class="ed-d">Atendimento personalizado</h2>
      <p class="ed-lead">Conte o que você procura ou quer anunciar. A gente responde pelo WhatsApp.</p>

      <div class="ed-at-grade">
        <div>
          <fieldset class="ed-at-intencao">
            <legend>O que você quer?</legend>
            <div class="ed-at-opcoes">
              <label v-for="i in INTENCOES" :key="i.chave">
                <input v-model="intencao" type="radio" :name="`ed-int-${uid}`" :value="i.chave" />
                <span>{{ i.rotulo }}</span>
              </label>
            </div>
          </fieldset>

          <div class="ed-at-campos">
            <div class="ed-at-campo">
              <label :for="`ed-tipo-${uid}`">Tipo de imóvel</label>
              <select :id="`ed-tipo-${uid}`" v-model="tipo">
                <option value="">Qualquer</option>
                <option v-for="t in PROPERTY_TYPES" :key="t" :value="t">{{ PROPERTY_TYPE_LABELS[t] }}</option>
              </select>
            </div>
            <div class="ed-at-campo">
              <label :for="`ed-bairro-${uid}`">Bairro ou região</label>
              <input
                :id="`ed-bairro-${uid}`"
                v-model="bairro"
                :list="`ed-bairros-${uid}`"
                maxlength="80"
                autocomplete="off"
              />
              <datalist :id="`ed-bairros-${uid}`">
                <option v-for="b in bairros" :key="b.slug" :value="b.label" />
              </datalist>
            </div>
          </div>

          <LeadForm
            :source="lead.source"
            :lead-type="lead.leadType"
            :title="titulo"
            :intro="intro"
            :note-placeholder="notaPlaceholder"
            submit-label="Enviar"
            ok-message="Recebemos seu contato! Retornaremos em breve."
            :build-message="compor"
            :heading-level="3"
          />
        </div>

        <!-- `data-nosnippet`: mesmo motivo do rodapé (o Google já usou o e-mail
             de um rodapé como descrição do resultado da marca). -->
        <aside class="ed-at-painel ed-escuro" aria-label="Contato direto" data-nosnippet>
          <h3 class="ed-d">Fale com a gente</h3>
          <dl>
            <div v-if="tenant?.whatsapp">
              <dt>WhatsApp</dt>
              <dd>
                <a :href="whatsappLink()" target="_blank" rel="noopener">{{ tenant.whatsapp }}</a>
              </dd>
            </div>
            <div v-if="tenant?.phone">
              <dt>Telefone</dt>
              <dd>
                <a :href="`tel:${tenant.phone}`">{{ tenant.phone }}</a>
              </dd>
            </div>
            <div v-if="tenant?.email">
              <dt>E-mail</dt>
              <dd>
                <a :href="`mailto:${tenant.email}`">{{ tenant.email }}</a>
              </dd>
            </div>
            <div v-if="endereco">
              <dt>Endereço</dt>
              <dd>
                {{ endereco }}
                <template v-if="mapa">
                  <br /><a :href="mapa" target="_blank" rel="noopener">Abrir no Google Maps ↗</a>
                </template>
              </dd>
            </div>
            <div v-if="horarios.length">
              <dt>Horário</dt>
              <dd>
                <template v-for="(h, i) in horarios" :key="h"
                  ><br v-if="i" />{{ h }}</template
                >
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  </section>
</template>

<style scoped>
.ed-at-grade {
  display: grid;
  gap: 44px;
  margin-top: 40px;
}
@media (min-width: 960px) {
  .ed-at-grade {
    grid-template-columns: 7fr 5fr;
    gap: 64px;
    align-items: start;
  }
}
/* Item de grade e `<fieldset>` não encolhem abaixo do conteúdo por padrão: a 320px
   a coluna passava da tela e a home inteira rolava de lado. */
.ed-at-grade > *,
.ed-at-intencao {
  min-width: 0;
}
.ed-at-intencao {
  border: 0;
  margin: 0 0 18px;
  padding: 0;
}
.ed-at-intencao legend {
  padding: 0;
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 700;
}
.ed-at-opcoes {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.ed-at-opcoes label {
  position: relative;
  flex: 1 1 150px;
}
.ed-at-opcoes input {
  position: absolute;
  opacity: 0;
}
.ed-at-opcoes span {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 48px;
  padding: 0 16px;
  border: 1px solid var(--ed-field);
  background: #fff;
  font-weight: 600;
  cursor: pointer;
  text-align: center;
  transition:
    background-color 0.2s,
    border-color 0.2s,
    color 0.2s;
}
@media (hover: hover) {
  .ed-at-opcoes label:hover span {
    border-color: var(--ed-ink);
  }
}
.ed-at-opcoes input:checked + span {
  border-color: var(--brand);
  background: var(--brand);
  color: #fff;
}
.ed-at-opcoes input:focus-visible + span {
  outline: 3px solid var(--brand);
  outline-offset: 2px;
}
.ed-at-campos {
  display: grid;
  gap: 18px;
  margin-bottom: 18px;
}
@media (min-width: 560px) {
  .ed-at-campos {
    grid-template-columns: 1fr 1fr;
  }
}
.ed-at-campo {
  display: grid;
  gap: 6px;
}
.ed-at-campo label {
  font-size: 13px;
  font-weight: 700;
}
.ed-at-campo :is(select, input) {
  min-height: 48px;
  width: 100%;
  padding: 0 12px;
  border: 1px solid var(--ed-field);
  border-radius: 0;
  background-color: #fff;
  font: inherit;
}
.ed-at-painel {
  background: var(--brand);
  color: #fff;
  padding: 32px;
}
.ed-at-painel h3 {
  margin: 0 0 18px;
  font-size: 34px;
  line-height: 1.1;
}
.ed-at-painel dl {
  margin: 0;
  display: grid;
  gap: 18px;
}
.ed-at-painel dt {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  opacity: 0.85;
}
.ed-at-painel dd {
  margin: 2px 0 0;
}
.ed-at-painel a {
  color: #fff;
}
</style>
