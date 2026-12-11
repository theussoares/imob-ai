<script setup lang="ts">
import { rotuloQuando } from '~~/layers/gestao/domain/fuso'
import type { EstadoVistoria, TipoVistoria } from '~~/layers/gestao/domain/types'
import type { LaudoVigente } from '~~/layers/gestao/domain/vistoria-laudo'
import { colunasDoItem, fotosPorAmbiente, numeracao, type LinhasDeAdendo } from '~~/layers/gestao/domain/vistoria-modelo'
import { ROTULO_ESTADO_VISTORIA } from '~~/layers/gestao/domain/vistoria-respostas'

/**
 * Laudo de vistoria em página de impressão: o «Salvar como PDF» do navegador gera o documento que vai para a
 * pasta do contrato. Gerar PDF no servidor foi descartado nesta fase: exigiria um Chromium na função da
 * Vercel (limite de tamanho e de tempo) para um documento que o navegador já imprime igual.
 *
 * Fica em `app/components` porque a Área do Cliente (Fase 4) mostra o mesmo laudo ao inquilino: as props
 * são uma forma neutra, sem a resposta do gestão, e o componente não busca nada.
 *
 * Formato: uma tabela por ambiente (Item | Estado | Descrição) com as fotos daquele ambiente logo abaixo, no
 * modelo dos relatórios dos apps de vistoria de campo. Substituiu a linha corrida por item com todas as fotos num
 * anexo no fim: o estado ficava perdido no meio da frase, e a foto da porta da sala aparecia páginas depois da
 * sala. A linha corrida (`linhaDoItem`) continua na comparação e no laudo travado da tela, onde cabe melhor.
 *
 * Cores fixas em preto e cinza, fora dos tokens de tema: o papel é branco no tema escuro também, e o tema
 * da imobiliária não deve mudar a cara de um documento que pode ir parar num processo.
 */
export interface FotoDoLaudo {
  id: string
  alvoId: string
  tipo: 'foto' | 'video'
  /** URL assinada de leitura; nula quando não há arquivo para mostrar (demo, ou objeto não encontrado). */
  url: string | null
  capturadaEm: string | null
  sha256: string | null
}

const props = defineProps<{
  imobiliaria: string
  tipo: TipoVistoria
  endereco: string
  locacaoId: string
  laudo: LaudoVigente
  fotos: FotoDoLaudo[]
  estado: EstadoVistoria
  publicadaEm: string | null
  /** Aceite expresso do inquilino ou decurso do prazo, com a data em que aconteceu. */
  desfecho: { tipo: 'aceite' | 'decurso'; em: string } | null
  /**
   * O que cada adendo mudou e por quê. A marca «(adendo N)» nos itens diz ONDE mudou; sem esta seção o papel não
   * diria o motivo, e é o motivo que separa a correção legítima da troca silenciosa do laudo.
   */
  adendos?: LinhasDeAdendo[]
  /**
   * SHA-256 do laudo e dos adendos que o banco gravou na publicação (0069). No papel, quem desconfiar de troca
   * compara com o histórico do sistema, ou recalcula do laudo exportado: sem ele, o PDF só provaria a si mesmo.
   */
  integridade?: { laudoSha256: string; adendosSha256: string | null } | null
}>()

const numeros = computed(() => numeracao(props.laudo))
const colunas = computed(() => new Map(props.laudo.ambientes.flatMap((a) => a.itens.map((i) => [i.id, colunasDoItem(i)] as const))))
const grupos = computed(() => fotosPorAmbiente(props.laudo, props.fotos))
/** Legenda de cada foto, para a lista de hashes do rodapé dizer de qual foto é cada impressão. */
const legenda = computed(() => new Map([...grupos.value.porAmbiente.values()].flat().map((x) => [x.foto.id, x.legenda])))
const comHash = computed(() => [...[...grupos.value.porAmbiente.values()].flat().map((x) => x.foto), ...grupos.value.outras].filter((f) => f.sha256))

const temAdendo = computed(() => props.laudo.ambientes.some((a) => a.itens.some((i) => Object.keys(i.origem).length)))
</script>

<template>
  <article class="laudo mx-auto max-w-[800px] bg-white p-8 text-[15px] leading-relaxed text-black print:max-w-none print:p-0" data-testid="laudo-impressao">
    <header class="border-b-2 border-black pb-3">
      <p class="m-0 text-[13px] tracking-wide text-neutral-700 uppercase">{{ imobiliaria }}</p>
      <h1 class="m-0 text-[22px] font-bold">Laudo de vistoria de {{ tipo === 'entrada' ? 'entrada' : 'saída' }}</h1>
      <p class="m-0">{{ endereco }} · Locação {{ locacaoId }}</p>
    </header>

    <section v-for="a in laudo.ambientes" :key="a.id" class="mt-6" data-testid="laudo-impressao-ambiente">
      <h2 class="m-0 border-b-2 border-black text-[16px] font-bold uppercase break-after-avoid">{{ numeros.get(a.id) }} - {{ a.nome }}</h2>
      <p v-if="!a.itens.length" class="m-0 mt-1 text-neutral-700">Nenhum item registrado.</p>
      <table v-else class="laudo-tabela mt-2 w-full border-collapse text-[13px] leading-snug" data-testid="laudo-impressao-tabela">
        <thead>
          <tr>
            <th class="w-[32%]">Item</th>
            <th class="w-[20%]">Estado</th>
            <th>Descrição</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="i in a.itens" :key="i.id" class="break-inside-avoid" data-testid="laudo-impressao-item">
            <td><span class="font-bold">{{ numeros.get(i.id) }}</span> {{ i.nome }}</td>
            <td v-if="!colunas.get(i.id)!.vistoriado" colspan="2" class="italic">não vistoriado</td>
            <template v-else>
              <td v-if="colunas.get(i.id)!.estado !== null" :class="{ italic: colunas.get(i.id)!.estado === 'não avaliado' }">{{ colunas.get(i.id)!.estado }}</td>
              <td :colspan="colunas.get(i.id)!.estado === null ? 2 : undefined">
                <!-- «—» só aqui, ao lado de um estado: diz «nada além do estado», e a célula não fica em branco para a caneta. -->
                {{ colunas.get(i.id)!.descricao || (colunas.get(i.id)!.observacao ? '' : '—') }}
                <span v-if="colunas.get(i.id)!.observacao" class="block" :class="{ 'mt-0.5': colunas.get(i.id)!.descricao }">
                  <strong>Obs.:</strong> {{ colunas.get(i.id)!.observacao }}
                </span>
              </td>
            </template>
          </tr>
        </tbody>
      </table>

      <!-- `[display:grid]` e não `grid`: o `.grid` da listagem de imóveis em main.css é global e fora de camada, vence
           as utilidades e impunha 1, 2 ou 3 colunas pela largura da janela, ignorando as daqui. -->
      <div v-if="grupos.porAmbiente.get(a.id)" class="mt-3 [display:grid] grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-3" data-testid="laudo-impressao-fotos">
        <figure v-for="x in grupos.porAmbiente.get(a.id)" :key="x.foto.id" class="m-0 break-inside-avoid">
          <img v-if="x.foto.url && x.foto.tipo === 'foto'" :src="x.foto.url" :alt="x.legenda" class="aspect-[4/3] w-full border border-neutral-400 object-cover" loading="eager" />
          <div v-else class="flex aspect-[4/3] w-full items-center justify-center border border-dashed border-neutral-400 p-2 text-center text-[12px] text-neutral-600">
            {{ x.foto.tipo === 'video' ? 'Vídeo: assista pelo sistema' : 'Imagem indisponível nesta cópia' }}
          </div>
          <figcaption class="mt-1 text-[12px] leading-tight">
            <strong>{{ x.legenda }}</strong><br />
            {{ x.foto.capturadaEm ? rotuloQuando(x.foto.capturadaEm) : 'sem hora do aparelho' }}
          </figcaption>
        </figure>
      </div>
    </section>

    <p v-if="temAdendo" class="mt-4 text-[13px] text-neutral-700">
      «(adendo N)» marca o campo corrigido depois da publicação; o adendo traz a justificativa e a data.
    </p>

    <section v-if="adendos?.length" class="mt-5 break-inside-avoid-page" aria-labelledby="laudo-adendos" data-testid="laudo-impressao-adendos">
      <h2 id="laudo-adendos" class="m-0 border-b border-neutral-400 text-[16px] font-bold uppercase">Adendos</h2>
      <div v-for="ad in adendos" :key="ad.numero" class="mt-2 break-inside-avoid">
        <p class="m-0 font-bold">Adendo {{ ad.numero }}, publicado em {{ rotuloQuando(ad.publicadoEm) }}</p>
        <ul class="m-0 list-none p-0">
          <li v-for="(i, n) in ad.itens" :key="n" class="py-0.5">
            <span class="font-bold">{{ i.item }}:</span> passou a {{ i.mudancas }}. Justificativa: {{ i.justificativa }}
          </li>
        </ul>
      </div>
    </section>

    <section v-if="grupos.outras.length" class="mt-6" aria-labelledby="laudo-outros">
      <h2 id="laudo-outros" class="m-0 border-b-2 border-black text-[16px] font-bold uppercase break-after-avoid">Outros registros</h2>
      <div class="mt-3 [display:grid] grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-3" data-testid="laudo-impressao-outros">
        <figure v-for="f in grupos.outras" :key="f.id" class="m-0 break-inside-avoid">
          <img v-if="f.url && f.tipo === 'foto'" :src="f.url" alt="Outro registro" class="aspect-[4/3] w-full border border-neutral-400 object-cover" loading="eager" />
          <div v-else class="flex aspect-[4/3] w-full items-center justify-center border border-dashed border-neutral-400 p-2 text-center text-[12px] text-neutral-600">
            {{ f.tipo === 'video' ? 'Vídeo: assista pelo sistema' : 'Imagem indisponível nesta cópia' }}
          </div>
          <figcaption class="mt-1 text-[12px] leading-tight">{{ f.capturadaEm ? rotuloQuando(f.capturadaEm) : 'sem hora do aparelho' }}</figcaption>
        </figure>
      </div>
    </section>

    <footer class="mt-8 border-t-2 border-black pt-3 text-[13px] break-inside-avoid" data-testid="laudo-impressao-rodape">
      <p class="m-0"><strong>Situação:</strong> {{ ROTULO_ESTADO_VISTORIA[estado] }}</p>
      <p class="m-0"><strong>Publicado ao inquilino em:</strong> {{ publicadaEm ? rotuloQuando(publicadaEm) : 'ainda não publicado' }}</p>
      <p v-if="desfecho" class="m-0">
        <strong>{{ desfecho.tipo === 'aceite' ? 'Aceite do inquilino em:' : 'Aprovado por decurso do prazo em:' }}</strong> {{ rotuloQuando(desfecho.em) }}
      </p>
      <template v-if="integridade">
        <p class="m-0 mt-3 font-bold">Integridade do laudo (SHA-256)</p>
        <p class="m-0 text-neutral-700">Calculado pelo sistema no momento da publicação; o laudo alterado depois teria outro.</p>
        <ul class="m-0 mt-1 list-none p-0 font-mono text-[10px] break-all" data-testid="laudo-impressao-integridade">
          <li>Laudo publicado · {{ integridade.laudoSha256 }}</li>
          <li v-if="integridade.adendosSha256">Adendos · {{ integridade.adendosSha256 }}</li>
        </ul>
      </template>
      <template v-if="comHash.length">
        <p class="m-0 mt-3 font-bold">Integridade dos arquivos (SHA-256)</p>
        <p class="m-0 text-neutral-700">Cada arquivo guardado tem a impressão abaixo; um arquivo alterado depois teria outra.</p>
        <ul class="m-0 mt-1 list-none p-0 font-mono text-[10px] break-all" data-testid="laudo-impressao-hashes">
          <li v-for="f in comHash" :key="f.id">{{ legenda.get(f.id) ?? 'Outro registro' }} · {{ f.tipo }} · {{ f.sha256 }}</li>
        </ul>
      </template>
    </footer>
  </article>
</template>

<style scoped>
/* Bordas finas e cabeçalho cinza, como nos laudos em papel. O `thead` se repete a cada página na impressão, então
   a tabela de um ambiente longo continua legível na página seguinte. */
.laudo-tabela th,
.laudo-tabela td {
  border: 1px solid #737373;
  padding: 4px 6px;
  text-align: left;
  vertical-align: top;
}
.laudo-tabela th {
  background: #f0f0f0;
  font-weight: 700;
}
.laudo-tabela thead {
  display: table-header-group;
}
@media print {
  .laudo-tabela th {
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
}
/* Na tela estreita (abaixo de 300 px, em `em` para valer também com a letra aumentada no Android) a tabela não encolhe abaixo da palavra mais
   longa de cada coluna e empurrava a página para o lado. Deixar a célula quebrar a palavra resolve só na tela:
   no papel A4 a tabela sempre cabe, e a impressão fica como estava. */
@media screen and (max-width: 18.6875em) {
  .laudo-tabela th,
  .laudo-tabela td {
    overflow-wrap: anywhere;
    hyphens: auto;
  }
}
</style>
