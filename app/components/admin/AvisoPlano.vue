<script setup lang="ts">
import { textoAviso, type RecursoLimitado, type UsoRecurso } from "~~/shared/models/planos";

/**
 * Aviso de que o plano está perto do limite (a partir de 80%). Existe para a
 * recusa do servidor não ser a primeira notícia: a pessoa descobriria o limite
 * depois de cadastrar o imóvel inteiro.
 *
 * Falha de leitura não aparece: é um aviso, e a tela funciona sem ele.
 */
const props = defineProps<{ recurso: RecursoLimitado }>();

const { data } = useLazyAsyncData(
  "admin:plano",
  () => adminFetch<{ uso: UsoRecurso[] }>("/api/admin/plano"),
  { server: false },
);
const texto = computed(() => {
  const u = data.value?.uso.find((x) => x.recurso === props.recurso);
  return u ? textoAviso(u) : null;
});
</script>

<template>
  <p v-if="texto" class="admin-card aviso-plano" role="status">{{ texto }}</p>
</template>

<style scoped>
.aviso-plano {
  margin: 0 0 16px;
  color: var(--ink);
}
</style>
