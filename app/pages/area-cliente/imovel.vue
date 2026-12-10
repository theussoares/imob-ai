<script setup lang="ts">
import { enderecoAbaixoDoTitulo, SELO_CONTRATO } from '~~/shared/utils/portal-visao'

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

/** Só repete o endereço quando ele diz algo além do título (ver `enderecoAbaixoDoTitulo`). */
const endereco = computed(() => (detalhe.value ? enderecoAbaixoDoTitulo(detalhe.value.imovel) : null))
const selo = computed(() => SELO_CONTRATO[detalhe.value?.encerrada ? 'encerrado' : 'ativo'])
</script>

<template>
  <PortalPagina titulo="Meu imóvel">
    <div v-if="detalhe" class="im">
      <section class="im-imovel" aria-labelledby="im-imovel">
        <img v-if="detalhe.imovel.foto" :src="detalhe.imovel.foto" :alt="`Foto do imóvel ${detalhe.imovel.titulo}`" class="im-foto" />
        <div v-else class="im-semfoto" role="img" aria-label="Imóvel sem foto">
          <AppIcon name="home" />
          <strong v-if="detalhe.imovel.tipo" aria-hidden="true">{{ detalhe.imovel.tipo }}</strong>
          <span aria-hidden="true">Imóvel sem foto</span>
        </div>
        <h2 id="im-imovel" class="im-titulo">{{ detalhe.imovel.titulo }}</h2>
        <p v-if="endereco" class="im-end">{{ endereco }}</p>
        <dl v-if="linhas.length" class="im-dados">
          <div v-for="l in linhas" :key="l.rotulo">
            <dt>{{ l.rotulo }}</dt>
            <dd>{{ l.valor }}</dd>
          </div>
        </dl>
      </section>

      <section class="im-bloco" aria-labelledby="im-contrato">
        <div class="im-cab">
          <h2 id="im-contrato">Contrato de locação</h2>
          <span v-if="detalhe.contrato" class="im-selo">
            <span aria-hidden="true">{{ selo.simbolo }}</span> {{ selo.texto }}
          </span>
        </div>
        <p v-if="!detalhe.contrato" class="im-end">Os dados do contrato ainda não foram cadastrados pela imobiliária.</p>
        <dl v-else class="im-dados">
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
  grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr));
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
  border-radius: 14px;
  object-fit: cover;
}
/* Altura mínima, não proporção: sem foto o bloco não pode esticar a página só para parecer uma foto. */
.im-semfoto {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 120px;
  margin-bottom: 14px;
  padding: 16px;
  border: 1px solid var(--line-2);
  border-radius: 14px;
  background: var(--surface);
  color: var(--ink-soft);
  text-align: center;
}
.im-semfoto span {
  font-size: var(--fs-ui);
}
.im-semfoto strong {
  color: var(--ink);
}
.im-titulo {
  margin: 0;
  font-size: var(--fs-title);
  font-weight: 800;
  overflow-wrap: anywhere;
}
.im-bloco h2 {
  margin: 0;
  font-size: var(--fs-body);
  font-weight: 800;
}
/* Quebra a linha: a 188 px (fonte a 200%) título e selo não cabem lado a lado. */
.im-cab {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
}
/* Contorno neutro nos dois estados, como `.sit-aberta` da cobrança: `--ok` não tem valor para o tema escuro e
   dava 3,44:1 no texto de 12 px, abaixo dos 4,5:1. A situação vai no símbolo e no texto, não na cor. */
.im-selo {
  padding: 3px 10px;
  border: 1px solid var(--line-2);
  border-radius: 999px;
  background: var(--surface);
  color: var(--ink);
  font-size: var(--fs-caption);
  font-weight: 700;
}
.im-end {
  margin: 4px 0 0;
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
.im-dados {
  display: grid;
  gap: 12px 20px;
  grid-template-columns: repeat(auto-fit, minmax(min(130px, 100%), 1fr));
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
