<script setup lang="ts">
import { textoAviso, type RecursoLimitado, type UsoRecurso } from '~~/shared/models/planos'

/**
 * Aviso de que o plano está perto do limite (a partir de 80%), para a recusa do servidor não ser a
 * primeira notícia. No mock não há plano, e falha de leitura não aparece: a tela funciona sem o aviso.
 */
const props = defineProps<{ recurso: RecursoLimitado }>()

const http = useGestaoHttp()
const api = useGestaoApi()
const texto = ref<string | null>(null)

async function atualizar() {
  if (!http) return
  try {
    const { uso } = await api.get<{ uso: UsoRecurso[] }>('/api/gestao/plano')
    const u = uso.find((x) => x.recurso === props.recurso)
    texto.value = u ? textoAviso(u) : null
  } catch {
    texto.value = null
  }
}
onMounted(atualizar)
defineExpose({ atualizar })
</script>

<template>
  <p v-if="texto" role="status" class="m-0 rounded-xl border border-[var(--line-2)] bg-[var(--paper)] p-3 text-[var(--ink)]" data-testid="aviso-plano">
    {{ texto }}
  </p>
</template>
