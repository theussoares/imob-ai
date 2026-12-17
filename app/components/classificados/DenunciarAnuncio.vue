<script setup lang="ts">
import { MOTIVOS_DENUNCIA, MOTIVO_DENUNCIA_LABELS, type MotivoDenuncia } from '~~/shared/models/classificados'

/**
 * Denúncia do anúncio, no fim da ficha. Recebe só o código público.
 *
 * Sem login, sem e-mail e sem nome: o servidor não guarda quem denunciou, e o
 * formulário não pergunta. O texto é livre e vai para a moderação, então o aviso
 * pede para não colocar dado pessoal. Falha mostra mensagem e deixa tentar de
 * novo; o 202 é igual para código válido ou não, então não há o que revelar aqui.
 */
const props = defineProps<{ code: string }>()

const TEXTO_MAX = 500
const aberto = ref(false)
const motivo = ref<MotivoDenuncia | ''>('')
const texto = ref('')
const estado = ref<'livre' | 'enviando' | 'enviada' | 'erro'>('livre')
const erro = ref('')

async function enviar() {
  if (!motivo.value || estado.value === 'enviando') return
  estado.value = 'enviando'
  try {
    await $fetch('/api/classificados/denuncias', {
      method: 'POST',
      body: { codigo: props.code, motivo: motivo.value, texto: texto.value.trim() || undefined },
    })
    estado.value = 'enviada'
  } catch (e) {
    const status = (e as { statusCode?: number; status?: number }).statusCode ?? (e as { status?: number }).status
    erro.value = status === 429
      ? 'Você enviou várias denúncias em pouco tempo. Tente de novo em alguns minutos.'
      : 'Não foi possível enviar agora. Tente de novo.'
    estado.value = 'erro'
  }
}
</script>

<template>
  <section class="denuncia" aria-labelledby="denuncia-t">
    <p v-if="estado === 'enviada'" class="denuncia-ok" role="status">
      Recebemos sua denúncia. A equipe vai analisar o anúncio. Obrigado por avisar.
    </p>
    <template v-else>
      <button
        v-if="!aberto"
        id="denuncia-t"
        type="button"
        class="denuncia-abrir"
        aria-expanded="false"
        @click="aberto = true"
      >
        Denunciar este anúncio
      </button>
      <form v-else class="denuncia-form" @submit.prevent="enviar">
        <h2 id="denuncia-t">Denunciar este anúncio</h2>
        <label for="denuncia-motivo">Motivo</label>
        <select id="denuncia-motivo" v-model="motivo" required>
          <option value="" disabled>Escolha um motivo</option>
          <option v-for="m in MOTIVOS_DENUNCIA" :key="m" :value="m">{{ MOTIVO_DENUNCIA_LABELS[m] }}</option>
        </select>
        <label for="denuncia-texto">Detalhes (opcional)</label>
        <textarea id="denuncia-texto" v-model="texto" rows="3" :maxlength="TEXTO_MAX" />
        <p class="denuncia-aviso">
          Não escreva seu nome, telefone nem e-mail. A denúncia é anônima e não guardamos quem enviou.
        </p>
        <p v-if="estado === 'erro'" class="denuncia-erro" role="alert">{{ erro }}</p>
        <div class="denuncia-acoes">
          <button type="submit" class="denuncia-enviar" :disabled="!motivo || estado === 'enviando'">
            {{ estado === 'enviando' ? 'Enviando…' : 'Enviar denúncia' }}
          </button>
          <button type="button" class="denuncia-cancelar" @click="aberto = false">Cancelar</button>
        </div>
      </form>
    </template>
  </section>
</template>

<style scoped>
.denuncia {
  margin-top: 8px;
  padding-top: 16px;
  border-top: 1px solid var(--pl-line);
  font-size: 14px;
  color: var(--pl-ink2);
}
.denuncia-abrir,
.denuncia-cancelar {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: var(--pl-ink3);
  text-decoration: underline;
  cursor: pointer;
}
.denuncia-form {
  display: grid;
  gap: 8px;
  max-width: 480px;
}
.denuncia-form h2 {
  margin: 0;
  font-size: 16px;
  color: var(--pl-ink);
}
.denuncia-form label {
  font-weight: 600;
  color: var(--pl-ink);
}
.denuncia-form select,
.denuncia-form textarea {
  font: inherit;
  padding: 8px 10px;
  border: 1px solid var(--pl-line2);
  border-radius: var(--pl-r);
  background: var(--pl-sf);
  color: var(--pl-ink);
}
.denuncia-aviso {
  margin: 0;
  color: var(--pl-ink3);
}
.denuncia-erro {
  margin: 0;
  color: var(--mi-erro, #b3261e);
}
.denuncia-ok {
  margin: 0;
  color: var(--mi-ok, #2e7d4f);
  font-weight: 600;
}
.denuncia-acoes {
  display: flex;
  align-items: center;
  gap: 16px;
}
.denuncia-enviar {
  height: 40px;
  padding: 0 16px;
  border: 0;
  border-radius: var(--pl-r);
  background: var(--pl-primary);
  color: #fff;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
.denuncia-enviar:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>
