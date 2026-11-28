<script setup lang="ts">
definePageMeta({ layout: 'portal', middleware: 'portal' })
useHead({ title: 'Meu imóvel · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

/**
 * O imóvel e os termos do contrato, iguais para os três papéis, mais a taxa de administração só para o
 * proprietário: é o único que paga a taxa, e ela só existe no tipo `LocacaoProprietario`.
 */
const { detalhe } = usePortalLocacao()

const linhas = computed(() => {
  const i = detalhe.value?.imovel
  if (!i) return []
  return [
    { rotulo: 'Tipo', valor: i.tipo },
    { rotulo: 'Bairro', valor: i.bairro },
    { rotulo: 'Cidade', valor: i.cidade },
  ].filter((l): l is { rotulo: string; valor: string } => !!l.valor)
})
</script>

<template>
  <PortalPagina titulo="Meu imóvel" subtitulo="O imóvel e os termos do seu contrato.">
    <div v-if="detalhe" class="im">
      <section class="im-bloco" aria-labelledby="im-imovel">
        <img v-if="detalhe.imovel.foto" :src="detalhe.imovel.foto" :alt="`Foto do imóvel ${detalhe.imovel.titulo}`" class="im-foto" />
        <h2 id="im-imovel">{{ detalhe.imovel.titulo }}</h2>
        <p class="im-end">{{ detalhe.imovel.endereco }}</p>
        <dl v-if="linhas.length" class="im-dados">
          <div v-for="l in linhas" :key="l.rotulo">
            <dt>{{ l.rotulo }}</dt>
            <dd>{{ l.valor }}</dd>
          </div>
        </dl>
      </section>

      <section class="im-bloco" aria-labelledby="im-contrato">
        <h2 id="im-contrato">Contrato de locação</h2>
        <p v-if="!detalhe.contrato" class="im-end">Os dados do contrato ainda não foram cadastrados pela imobiliária.</p>
        <dl v-else class="im-dados">
          <div>
            <dt>Situação</dt>
            <dd>{{ detalhe.encerrada ? 'Encerrado' : 'Ativo' }}</dd>
          </div>
          <div>
            <dt>Início</dt>
            <dd>{{ dataBR(detalhe.contrato.inicio) }}</dd>
          </div>
          <div>
            <dt>Fim</dt>
            <dd>{{ dataBR(detalhe.contrato.fim) }}</dd>
          </div>
          <div>
            <dt>Aluguel</dt>
            <dd>{{ dinheiroBR(detalhe.contrato.valor) }}</dd>
          </div>
          <div>
            <dt>Vencimento</dt>
            <dd>Todo dia {{ detalhe.contrato.diaVencimento }}</dd>
          </div>
          <div v-if="detalhe.papel === 'proprietario'">
            <dt>Taxa de administração</dt>
            <dd>{{ detalhe.taxaPct.toLocaleString('pt-BR') }}%</dd>
          </div>
        </dl>
      </section>
    </div>
  </PortalPagina>
</template>

<style scoped>
.im {
  display: grid;
  gap: 20px;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  align-items: start;
}
.im-bloco {
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
}
.im-foto {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 10;
  margin-bottom: 14px;
  border-radius: 10px;
  object-fit: cover;
}
.im-bloco h2 {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 800;
}
.im-end {
  margin: 4px 0 0;
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
.im-dados {
  display: grid;
  gap: 12px 20px;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  margin: 16px 0 0;
}
.im-dados div {
  display: flex;
  flex-direction: column;
}
.im-dados dt {
  font-size: var(--fs-caption);
  color: var(--ink-soft);
}
.im-dados dd {
  margin: 2px 0 0;
  font-weight: 700;
}
</style>
