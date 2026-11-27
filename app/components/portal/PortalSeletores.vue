<script setup lang="ts">
import { ROTULO_PAPEL, type PapelPortal } from '~~/shared/models/portal-gestao'

/**
 * «Visualizando como» (papel) e «Imóvel» (locação).
 *
 * Cada um só aparece quando há o que escolher: papel com mais de um papel nos vínculos do cliente (a mesma
 * pessoa pode ser inquilina de um imóvel e proprietária de outro), imóvel com mais de uma locação NAQUELE
 * papel. O proprietário de vários imóveis é o caso que o mockup não cobre.
 *
 * `<select>` nativo de propósito: no celular, onde o portal é mais usado, abre o seletor do próprio
 * sistema, com área de toque e leitor de tela de graça. O dropdown desenhado do mockup custaria teclado,
 * foco e fechamento por clique fora para ficar pior que o nativo.
 *
 * Ao trocar de papel, fica na mesma locação se ela existir naquele papel; senão vai para a primeira
 * não encerrada. O recorte de cada papel é do servidor: a tela só escolhe QUAL pedir.
 */
const { lista, selecionada, trocar } = usePortalLocacao()

const papeis = computed(() => [...new Set(lista.value.map((l) => l.papel))])
const doPapel = computed(() => lista.value.filter((l) => l.papel === selecionada.value?.papel))
const mostrar = computed(() => papeis.value.length > 1 || doPapel.value.length > 1)

function aoTrocarPapel(e: Event) {
  const papel = (e.target as HTMLSelectElement).value as PapelPortal
  const alvo =
    lista.value.find((l) => l.papel === papel && l.id === selecionada.value?.id) ??
    lista.value.find((l) => l.papel === papel && !l.encerrada) ??
    lista.value.find((l) => l.papel === papel)
  if (alvo) void trocar(alvo.id, alvo.papel)
}

function aoTrocarImovel(e: Event) {
  const id = (e.target as HTMLSelectElement).value
  if (selecionada.value) void trocar(id, selecionada.value.papel)
}
</script>

<template>
  <div v-if="mostrar && selecionada" class="sel">
    <label v-if="papeis.length > 1" class="sel-campo">
      <span class="sel-rotulo">Visualizando como</span>
      <select class="sel-input" :value="selecionada.papel" data-testid="seletor-papel" @change="aoTrocarPapel">
        <option v-for="p in papeis" :key="p" :value="p">{{ ROTULO_PAPEL[p] }}</option>
      </select>
    </label>
    <label v-if="doPapel.length > 1" class="sel-campo">
      <span class="sel-rotulo">Imóvel</span>
      <select class="sel-input" :value="selecionada.id" data-testid="seletor-imovel" @change="aoTrocarImovel">
        <option v-for="l in doPapel" :key="l.id" :value="l.id">{{ l.imovel }}{{ l.encerrada ? ' (encerrada)' : '' }}</option>
      </select>
    </label>
  </div>
</template>

<style scoped>
.sel {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 12px 16px;
  margin-bottom: 16px;
}
.sel-campo {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.sel-rotulo {
  font-size: var(--fs-caption);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ink-soft);
}
.sel-input {
  min-height: 44px;
  max-width: 100%;
  padding: 0 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background-color: var(--paper);
  color: var(--ink);
  /* 16px: abaixo disso o iOS dá zoom ao abrir o seletor. */
  font-size: var(--fs-body);
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
}
.sel-input:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
@media (max-width: 639px) {
  .sel {
    justify-content: stretch;
  }
  .sel-campo {
    flex: 1 1 100%;
  }
}
</style>
