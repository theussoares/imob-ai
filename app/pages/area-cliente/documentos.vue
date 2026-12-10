<script setup lang="ts">
import { falhaDoDocumento } from '~~/shared/utils/portal-falha'
import { documentosDoPortal, linhaDoArquivo, nomeSemExtensao, tipoDoArquivo } from '~~/shared/utils/portal-visao'

definePageMeta({ layout: 'portal', middleware: 'portal' })
useHead({ title: 'Documentos · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

/**
 * Os documentos que a imobiliária liberou para esta locação, por categoria. Boleto e comprovante não estão
 * aqui (ver `documentosDoPortal`): ficam no Financeiro, junto da cobrança a que pertencem.
 *
 * O download leva `?papel=`: a mesma pessoa pode ser inquilina e fiadora da mesma locação, e o servidor só
 * entrega o documento pelo vínculo que o banco confirma para aquele papel.
 */
const { selecionada, detalhe, recarregar } = usePortalLocacao()

const grupos = computed(() => documentosDoPortal(detalhe.value?.documentos ?? []))

/**
 * Sem rede ou com a sessão expirada o «Baixar» fica `aria-disabled` (não `disabled`: o botão segue no foco e o
 * motivo é lido) e `baixar` confere o bloqueio, porque o navegador ainda entrega o clique e o Enter.
 */
const bloqueio = usePortalBloqueio('documento')

/** «Atualizar a lista» recarrega a locação no servidor: bloqueio de `atualizar`, com o motivo ao lado do botão. */
const bloqueioAtualizar = usePortalBloqueio('atualizar')
const attrsAtualizar = computed(() =>
  bloqueioAtualizar.value ? { 'aria-disabled': 'true' as const, 'aria-describedby': 'doc-atualizar-motivo' } : {},
)

const baixando = ref<string | null>(null)
const erro = ref<{ id: string; mensagem: string; atualizar: boolean } | null>(null)

/**
 * Atributos do «Baixar» de uma linha. O `aria-describedby` junta o que já existia (o erro desta linha, o aviso de
 * que outro arquivo está abrindo) com o motivo do bloqueio: um `v-bind` com o motivo sozinho apagaria os dois.
 */
function attrsBaixar(docId: string) {
  const ocupado = baixando.value !== null && baixando.value !== docId
  const ids = [erro.value?.id === docId ? `doc-erro-${docId}` : '', ocupado ? 'doc-motivo' : '', bloqueio.value ? 'doc-bloqueio' : ''].filter(Boolean).join(' ')
  return {
    'aria-disabled': ocupado || bloqueio.value ? ('true' as const) : undefined,
    'aria-describedby': ids || undefined,
  }
}

// Só o nome do arquivo que abre, para o leitor de tela: o botão mantém o próprio rótulo («Baixar {nome}»).
const abrindoNome = computed(() => {
  if (!baixando.value) return ''
  for (const g of grupos.value) {
    const d = g.documentos.find((x) => x.id === baixando.value)
    if (d) return nomeSemExtensao(d.nome)
  }
  return ''
})

// `location.assign` e não janela nova: o iOS bloqueia a janela aberta depois do `await` (ver `portal-mobile.test.ts`).
async function baixar(docId: string) {
  if (bloqueio.value) return
  const sel = selecionada.value
  if (!sel || baixando.value) return
  erro.value = null
  baixando.value = docId
  try {
    const { url } = await portalFetch<{ url: string }>(
      `/api/portal/locacoes/${encodeURIComponent(sel.id)}/documentos/${encodeURIComponent(docId)}`,
      { method: 'POST', query: { papel: sel.papel } },
    )
    window.location.assign(url)
  } catch (e) {
    erro.value = { id: docId, ...falhaDoDocumento(e) }
  } finally {
    baixando.value = null
  }
}

// O foco vai para o título e não para a linha: depois de recarregar, o documento que deu 404 pode ter sumido,
// e o foco ficaria num botão que já não existe.
async function atualizarLista() {
  if (bloqueioAtualizar.value) return
  erro.value = null
  await recarregar()
  await nextTick()
  document.getElementById('portal-titulo')?.focus()
}
</script>

<template>
  <PortalPagina titulo="Documentos" subtitulo="Contrato, vistoria e outros arquivos da sua locação.">
    <template v-if="detalhe">
      <PortalVazio
        v-if="!grupos.length"
        titulo="Nenhum documento disponível"
        texto="Quando a imobiliária liberar um documento desta locação para você, ele aparece aqui. Boletos e comprovantes ficam no Financeiro."
      />
      <div v-else class="doc-aviso">
        <AppIcon name="external" class="doc-aviso-ic" />
        <span class="doc-aviso-pilha">
          <span :class="{ 'doc-oculto': baixando }">O arquivo baixa para o aparelho e abre fora do app. Cada link vale 1 minuto.</span>
          <span id="doc-motivo" :class="{ 'doc-oculto': !baixando }">Espere o outro arquivo terminar de abrir.</span>
        </span>
      </div>
      <p v-if="bloqueio && grupos.length" id="doc-bloqueio" class="doc-bloqueio">{{ bloqueio }}</p>
      <p class="sr" role="status">{{ baixando ? `Abrindo ${abrindoNome}…` : '' }}</p>
      <section v-for="g in grupos" :key="g.categoria" class="doc-grupo" :aria-labelledby="`doc-${g.categoria}`">
        <h2 :id="`doc-${g.categoria}`">{{ g.rotulo }}</h2>
        <ul class="doc-lista">
          <li v-for="d in g.documentos" :key="d.id" class="doc-linha">
            <div class="doc-item">
              <div class="doc-id">
                <span class="doc-ic" aria-hidden="true">
                  <AppIcon v-if="tipoDoArquivo(d.nome) === 'ARQUIVO'" name="notes" />
                  <template v-else>{{ tipoDoArquivo(d.nome) }}</template>
                </span>
                <span class="doc-nome">
                  <b>{{ nomeSemExtensao(d.nome) }}</b>
                  <small>{{ linhaDoArquivo(d) }}</small>
                </span>
              </div>
              <button
                type="button"
                class="doc-btn"
                :aria-label="`Baixar ${d.nome}`"
                :aria-busy="baixando === d.id ? 'true' : undefined"
                v-bind="attrsBaixar(d.id)"
                @click="baixar(d.id)"
              >
                <template v-if="baixando === d.id"><AppIcon name="refresh" class="doc-gira" /> Abrindo…</template>
                <template v-else><AppIcon name="download" /> Baixar</template>
              </button>
            </div>
            <div v-if="erro?.id === d.id" class="doc-erro">
              <span class="doc-erro-ic" aria-hidden="true">!</span>
              <span :id="`doc-erro-${d.id}`" class="doc-erro-txt" role="alert">{{ erro.mensagem }}</span>
              <template v-if="erro.atualizar">
                <button type="button" class="doc-btn" v-bind="attrsAtualizar" @click="atualizarLista">Atualizar a lista</button>
                <span v-if="bloqueioAtualizar" id="doc-atualizar-motivo" class="doc-atualizar-motivo">{{ bloqueioAtualizar }}</span>
              </template>
            </div>
          </li>
        </ul>
      </section>
    </template>
  </PortalPagina>
</template>

<style scoped>
.doc-aviso {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0;
  padding: 10px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
/* Sem `flex: none` o flex espremia o ícone a 8 x 13 px; a margem alinha o ícone à primeira linha do texto. */
.doc-aviso-ic {
  flex: none;
  margin-top: 2px;
}
/* Aviso e motivo empilhados na MESMA célula do grid: a altura é a do texto maior e só um aparece por vez. A
   alternativa descartada, uma linha reservada para o motivo fora do cartão, deixava um vazio de até ~100 px a
   188 px (a frase quebra em duas linhas) e ~60 px a 360 px; `v-if` fazia a lista pular uns 40 px a cada
   download. `visibility` mantém o motivo no DOM para o `aria-describedby` dos outros botões. */
.doc-aviso-pilha {
  display: grid;
  min-width: 0;
}
.doc-aviso-pilha > span {
  grid-area: 1 / 1;
}
.doc-oculto {
  visibility: hidden;
}
.doc-atualizar-motivo {
  flex-basis: 100%;
  color: var(--ink-soft);
  font-weight: 400;
}
.doc-bloqueio {
  margin: 0;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
/* Fora da tela mas lido pelo leitor de tela. O `nowrap` evita que o quadro de 1px quebre a frase em pedaços
   que alguns leitores leem emendados; a caixa é absoluta e recortada, então não alarga a página. */
.sr {
  white-space: nowrap;
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  border: 0;
}
.doc-grupo h2 {
  margin: 0 0 8px;
  font-size: var(--fs-body);
  font-weight: 800;
}
.doc-lista {
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
  overflow: hidden;
}
.doc-linha {
  border-top: 1px solid var(--line);
}
.doc-linha:first-child {
  border-top: 0;
}
.doc-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 12px;
  min-height: 56px;
  padding: 10px 14px;
}
/* Quadro do tipo e nome andam juntos e a quebra da linha só acontece entre este grupo e o «Baixar». Com a base
   de 160 px no nome, o botão descia para baixo dele a 360 e 375 px (a linha pedia 336 px de 298 a 313). Com 140
   a linha pede 140 + 12 + 112 = 264 px e cabe nos dois; a 188 px (fonte a 200%) o botão desce e o quadro
   continua colado ao nome. */
.doc-id {
  display: flex;
  flex: 1 1 140px;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.doc-ic {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  font-size: var(--fs-caption);
  font-weight: 800;
}
.doc-nome {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-width: 0;
}
.doc-nome b {
  font-size: var(--fs-ui);
  overflow-wrap: anywhere;
}
.doc-nome small {
  font-size: var(--fs-caption);
  color: var(--ink-soft);
}
.doc-erro {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  padding: 10px 14px 12px;
  color: var(--danger);
  font-size: var(--fs-label);
  font-weight: 700;
}
.doc-erro-ic {
  display: grid;
  place-items: center;
  flex: none;
  width: 20px;
  height: 20px;
  border: 2px solid currentColor;
  border-radius: 50%;
  font-size: var(--fs-caption);
  font-weight: 800;
}
.doc-erro-txt {
  flex: 1 1 160px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.doc-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  min-width: 112px;
  padding: 0 14px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: var(--fs-ui);
  font-weight: 700;
  cursor: pointer;
}
.doc-btn:not([aria-disabled='true']):hover {
  background: var(--surface);
}
.doc-btn[aria-busy='true'] {
  cursor: wait;
}
.doc-btn[aria-disabled='true'] {
  cursor: not-allowed;
  opacity: 0.6;
}
.doc-btn:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.doc-gira {
  animation: doc-gira 0.9s linear infinite;
}
@keyframes doc-gira {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .doc-gira {
    animation: none;
  }
}
</style>
