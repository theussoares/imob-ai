<script setup lang="ts">
import { rotuloQuando } from '~~/layers/gestao/domain/fuso'
import type { EstadoVistoria, TipoVistoria } from '~~/layers/gestao/domain/types'
import type { LaudoVigente } from '~~/layers/gestao/domain/vistoria-laudo'
import { linhaDoItem, numeracao, type LinhasDeAdendo } from '~~/layers/gestao/domain/vistoria-modelo'
import { ROTULO_ESTADO_VISTORIA } from '~~/layers/gestao/domain/vistoria-respostas'

/**
 * Laudo de vistoria em página de impressão: o «Salvar como PDF» do navegador gera o documento que vai para a
 * pasta do contrato. Gerar PDF no servidor foi descartado nesta fase: exigiria um Chromium na função da
 * Vercel (limite de tamanho e de tempo) para um documento que o navegador já imprime igual.
 *
 * Fica em `app/components` porque a Área do Cliente (Fase 4) mostra o mesmo laudo ao inquilino: as props
 * são uma forma neutra, sem a resposta do gestão, e o componente não busca nada.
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
}>()

const numeros = computed(() => numeracao(props.laudo))

/** Rótulo da foto como no laudo em papel: «1.1 - PORTA». Foto de alvo que não é item do laudo (adendo, contestação) leva o nome do alvo. */
const rotuloFoto = computed(() => {
  const m = new Map<string, string>()
  for (const a of props.laudo.ambientes) for (const i of a.itens) m.set(i.id, `${numeros.value.get(i.id)} - ${i.nome.toUpperCase()}`)
  return m
})
// Ordem do laudo, não a de envio: o leitor procura a foto da porta da sala logo depois da sala.
const fotosOrdenadas = computed(() => {
  const ordem = new Map<string, number>()
  let n = 0
  for (const a of props.laudo.ambientes) for (const i of a.itens) ordem.set(i.id, n++)
  return [...props.fotos].sort((x, y) => (ordem.get(x.alvoId) ?? n) - (ordem.get(y.alvoId) ?? n))
})
const comHash = computed(() => fotosOrdenadas.value.filter((f) => f.sha256))

const temAdendo = computed(() => props.laudo.ambientes.some((a) => a.itens.some((i) => Object.keys(i.origem).length)))
</script>

<template>
  <article class="laudo mx-auto max-w-[800px] bg-white p-8 text-[15px] leading-relaxed text-black print:max-w-none print:p-0" data-testid="laudo-impressao">
    <header class="border-b-2 border-black pb-3">
      <p class="m-0 text-[13px] tracking-wide text-neutral-700 uppercase">{{ imobiliaria }}</p>
      <h1 class="m-0 text-[22px] font-bold">Laudo de vistoria de {{ tipo === 'entrada' ? 'entrada' : 'saída' }}</h1>
      <p class="m-0">{{ endereco }} · Locação {{ locacaoId }}</p>
    </header>

    <section v-for="a in laudo.ambientes" :key="a.id" class="mt-5 break-inside-avoid-page" data-testid="laudo-impressao-ambiente">
      <h2 class="m-0 border-b border-neutral-400 text-[16px] font-bold uppercase">{{ numeros.get(a.id) }} - {{ a.nome }}</h2>
      <p v-if="!a.itens.length" class="m-0 mt-1 text-neutral-700">Nenhum item registrado.</p>
      <ol class="m-0 mt-1 list-none p-0">
        <li v-for="i in a.itens" :key="i.id" class="break-inside-avoid py-0.5" data-testid="laudo-impressao-item">
          <span class="font-bold">{{ numeros.get(i.id) }}</span> {{ linhaDoItem(i) }}
        </li>
      </ol>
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

    <section v-if="fotosOrdenadas.length" class="mt-6 break-before-page" aria-labelledby="laudo-fotos">
      <h2 id="laudo-fotos" class="m-0 border-b border-neutral-400 text-[16px] font-bold uppercase">Registro fotográfico</h2>
      <div class="mt-3 grid grid-cols-2 gap-4 print:grid-cols-3" data-testid="laudo-impressao-fotos">
        <figure v-for="f in fotosOrdenadas" :key="f.id" class="m-0 break-inside-avoid">
          <img v-if="f.url && f.tipo === 'foto'" :src="f.url" :alt="rotuloFoto.get(f.alvoId) ?? 'Foto'" class="aspect-[4/3] w-full border border-neutral-400 object-cover" loading="eager" />
          <div v-else class="flex aspect-[4/3] w-full items-center justify-center border border-dashed border-neutral-400 p-2 text-center text-[12px] text-neutral-600">
            {{ f.tipo === 'video' ? 'Vídeo: assista pelo sistema' : 'Imagem indisponível nesta cópia' }}
          </div>
          <figcaption class="mt-1 text-[12px] leading-tight">
            <strong>{{ rotuloFoto.get(f.alvoId) ?? 'OUTRO REGISTRO' }}</strong><br />
            {{ f.capturadaEm ? rotuloQuando(f.capturadaEm) : 'sem hora do aparelho' }}
          </figcaption>
        </figure>
      </div>
    </section>

    <footer class="mt-8 border-t-2 border-black pt-3 text-[13px] break-inside-avoid" data-testid="laudo-impressao-rodape">
      <p class="m-0"><strong>Situação:</strong> {{ ROTULO_ESTADO_VISTORIA[estado] }}</p>
      <p class="m-0"><strong>Publicado ao inquilino em:</strong> {{ publicadaEm ? rotuloQuando(publicadaEm) : 'ainda não publicado' }}</p>
      <p v-if="desfecho" class="m-0">
        <strong>{{ desfecho.tipo === 'aceite' ? 'Aceite do inquilino em:' : 'Aprovado por decurso do prazo em:' }}</strong> {{ rotuloQuando(desfecho.em) }}
      </p>
      <template v-if="comHash.length">
        <p class="m-0 mt-3 font-bold">Integridade dos arquivos (SHA-256)</p>
        <p class="m-0 text-neutral-700">Cada arquivo guardado tem a impressão abaixo; um arquivo alterado depois teria outra.</p>
        <ul class="m-0 mt-1 list-none p-0 font-mono text-[10px] break-all" data-testid="laudo-impressao-hashes">
          <li v-for="f in comHash" :key="f.id">{{ rotuloFoto.get(f.alvoId) ?? 'OUTRO REGISTRO' }} · {{ f.tipo }} · {{ f.sha256 }}</li>
        </ul>
      </template>
    </footer>
  </article>
</template>
