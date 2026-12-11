<script setup lang="ts">
import { PROPERTY_TYPES, PROPERTY_TYPE_LABELS, type PropertyType } from '~~/shared/models/property'
import {
  INTENCAO_LABELS,
  INTENCAO_LEAD_TYPE,
  INTENCOES_ATENDIMENTO,
  mensagemDeAtendimento,
  type IntencaoAtendimento,
} from '~~/shared/utils/atendimento'
import { formatTenantAddress, hasStructuredAddress } from '~~/shared/utils/address'
import { horariosLegiveis } from '~~/shared/utils/opening-hours'
import { ANCORA_ATENDIMENTO } from '~~/shared/utils/header-menu'

/**
 * Formulário de atendimento (seção `contactForm`).
 *
 * Grava o lead no funil com a pretensão como `lead_type` e, enviado, oferece
 * continuar no WhatsApp com a MESMA mensagem. Só o botão, sem abrir o WhatsApp
 * sozinho: `window.open` depois de um `await` é bloqueado como pop-up, e a
 * pessoa ficaria sem saber se a mensagem saiu.
 *
 * Coleta o que os outros formulários já coletam (nome, telefone, mensagem): a
 * pretensão, o tipo e a região entram no texto da mensagem e no `lead_type`, sem
 * coluna nova sobre o visitante — a política de privacidade continua valendo.
 */
const props = defineProps<{ bairros: string[] }>()

const tenant = useTenant()
const { whatsappLink, whatsappLinkComMensagem } = useContact()

const intencao = ref<IntencaoAtendimento>('comprar')
const tipo = ref<PropertyType | ''>('')
const regiao = ref('')
const mensagemEnviada = ref('')

const montar = (nota: string) => mensagemDeAtendimento({ intencao: intencao.value, tipo: tipo.value, regiao: regiao.value }, nota)

const endereco = computed(() => (tenant.value && hasStructuredAddress(tenant.value) ? formatTenantAddress(tenant.value) : ''))
const horarios = computed(() => horariosLegiveis(tenant.value?.openingHours ?? []))
const listaBairros = useId()
</script>

<template>
  <section :id="ANCORA_ATENDIMENTO" class="atd" aria-labelledby="atd-titulo">
    <div class="atd-form">
      <LeadForm
        source="atendimento"
        :lead-type="INTENCAO_LEAD_TYPE[intencao]"
        title="Atendimento personalizado"
        :heading-level="2"
        intro="Conte o que você procura ou quer anunciar. A gente responde pelo WhatsApp."
        note-placeholder="Algo mais? (opcional)"
        submit-label="Enviar"
        ok-message="Recebemos! Já já a gente te chama. ✅"
        :build-message="montar"
        @enviado="mensagemEnviada = $event"
      >
        <template #campos>
          <fieldset class="atd-intencao">
            <legend id="atd-titulo">O que você quer?</legend>
            <label v-for="i in INTENCOES_ATENDIMENTO" :key="i" :class="{ on: intencao === i }">
              <input v-model="intencao" type="radio" name="atd-intencao" :value="i" />
              {{ INTENCAO_LABELS[i] }}
            </label>
          </fieldset>
          <div class="atd-dupla">
            <div class="lead-field">
              <label for="atd-tipo">Tipo de imóvel</label>
              <select id="atd-tipo" v-model="tipo" class="admin-input">
                <option value="">Qualquer</option>
                <option v-for="t in PROPERTY_TYPES" :key="t" :value="t">{{ PROPERTY_TYPE_LABELS[t] }}</option>
              </select>
            </div>
            <div class="lead-field">
              <label for="atd-regiao">Bairro ou região</label>
              <input id="atd-regiao" v-model="regiao" class="admin-input" maxlength="80" :list="listaBairros" autocomplete="off" />
              <datalist :id="listaBairros">
                <option v-for="b in props.bairros" :key="b" :value="b" />
              </datalist>
            </div>
          </div>
        </template>
      </LeadForm>
      <a
        v-if="mensagemEnviada && tenant?.whatsapp"
        class="atd-wa-depois"
        :href="whatsappLinkComMensagem(mensagemEnviada)"
        target="_blank"
        rel="noopener"
      >
        <AppIcon name="wa" /> Continuar no WhatsApp
      </a>
    </div>

    <aside class="atd-painel" aria-label="Outros canais">
      <a v-if="tenant?.whatsapp" class="atd-wa" :href="whatsappLink()" target="_blank" rel="noopener">
        <AppIcon name="wa" /> Falar agora no WhatsApp
      </a>
      <p v-if="endereco" class="atd-linha"><AppIcon name="pin" /> {{ endereco }}</p>
      <div v-if="horarios.length" class="atd-linha">
        <AppIcon name="clock" />
        <span>
          <span v-for="h in horarios" :key="h" class="atd-hora">{{ h }}</span>
        </span>
      </div>
      <a v-if="tenant?.instagram" class="atd-linha" :href="tenant.instagram" target="_blank" rel="noopener">
        <AppIcon name="instagram" /> Instagram
      </a>
      <p v-if="tenant?.creci" class="atd-creci">CRECI {{ tenant.creci }}</p>
    </aside>
  </section>
</template>

<style scoped>
.atd {
  display: grid;
  gap: 18px;
  margin-top: 40px;
  scroll-margin-top: 96px;
}
@media (min-width: 860px) {
  .atd {
    grid-template-columns: 1.5fr 1fr;
    align-items: start;
  }
}
.atd-intencao {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0 0 12px;
  padding: 0;
  border: 0;
}
.atd-intencao legend {
  margin-bottom: 6px;
  font-size: var(--fs-caption);
  font-weight: 700;
}
.atd-intencao label {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 14px;
  border: 1.5px solid var(--line-2);
  border-radius: var(--r-pill);
  cursor: pointer;
  font-weight: 600;
}
.atd-intencao label.on {
  border-color: var(--brand);
  background: var(--brand-ghost);
  color: var(--brand);
}
/* O rádio continua no DOM e focável (teclado e leitor de tela); só o círculo some. */
.atd-intencao input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
}
.atd-intencao label:has(input:focus-visible) {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.atd-dupla {
  display: grid;
  gap: 0 12px;
}
@media (min-width: 560px) {
  .atd-dupla {
    grid-template-columns: 1fr 1fr;
  }
}
.atd-wa-depois,
.atd-wa {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 48px;
  padding: 0 18px;
  border-radius: var(--r-btn);
  background: var(--wa);
  color: #fff;
  font-weight: 700;
  text-decoration: none;
}
.atd-wa-depois {
  margin-top: 12px;
}
.atd-painel {
  display: grid;
  gap: 12px;
  padding: 20px;
  border: 1px solid var(--line);
  border-radius: var(--r-lg);
  background: var(--paper);
}
.atd-linha {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  margin: 0;
  color: var(--ink);
  text-decoration: none;
}
.atd-hora {
  display: block;
}
.atd-creci {
  margin: 0;
  color: var(--ink-soft);
  font-size: var(--fs-caption);
}
</style>
