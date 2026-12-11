<script setup lang="ts">
import { PREMIUM_SECTION_LABELS, PREMIUM_SECTIONS, type PremiumSite } from "~~/shared/models/premium-site";
import { REVIEW_STATUS_LABELS, REVIEW_STATUSES, type Review, type ReviewInput } from "~~/shared/models/review";
import { MCMV_FONTE_OFICIAL, MCMV_PATH, mcmvPublicavel, NENHUMA_SECAO, sanitizePremiumSite, type SecoesAtivas } from "~~/shared/utils/premium-site";
import { nomeAbreviado } from "~~/shared/utils/review";

definePageMeta({ layout: "admin", middleware: ["admin", "site-premium"] });
useHead({ title: "Site premium · Painel" });

/**
 * Tela própria do pacote premium. Lê a configuração CRUA (`/api/admin/premium-site`),
 * e não a do tenant em memória: aquela é a efetiva, que vem zerada quando
 * nenhuma seção está ligada — editar a partir dela apagaria o texto já escrito.
 */
const tenant = useTenant();
const toast = useToast();

const { data: inicial, pending, error: loadError, refresh } = await useAsyncData(
  "admin:premium-site",
  () => adminFetch<{ config: PremiumSite; ativas: SecoesAtivas }>("/api/admin/premium-site"),
  { server: false },
);

const form = reactive<PremiumSite>(sanitizePremiumSite({}));
watch(
  inicial,
  (v) => {
    if (v) Object.assign(form, structuredClone(toRaw(v.config)));
  },
  { immediate: true },
);

// Cada seção é um recurso avulso: a tela só oferece o que a imobiliária tem.
// A seção sem recurso some daqui, mas o que estava escrito nela fica guardado.
const ativas = computed<SecoesAtivas>(() => inicial.value?.ativas ?? NENHUMA_SECAO);
const secoesOferecidas = computed(() => PREMIUM_SECTIONS.filter((s) => ativas.value[s]));

const saving = ref(false);
const erro = ref("");

const avisoMcmv = computed(() => {
  if (!form.sections.mcmv) return "";
  if (!form.mcmv.faixas.some((f) => f.name.trim() && f.income.trim())) return "Cadastre ao menos uma faixa com nome e renda.";
  if (!form.mcmv.checkedOn) return "Informe a data em que você conferiu as faixas. Sem ela a página não vai ao ar.";
  return "";
});

async function salvar() {
  saving.value = true;
  erro.value = "";
  try {
    const salvo = await adminFetch<{ premiumSite: PremiumSite }>("/api/admin/tenant", {
      method: "PUT",
      body: { premiumSite: form },
    });
    Object.assign(form, structuredClone(salvo.premiumSite));
    if (tenant.value) tenant.value = { ...tenant.value, premiumSite: salvo.premiumSite };
    toast.success("Site premium salvo.");
  } catch (e: unknown) {
    erro.value = (e as { statusMessage?: string })?.statusMessage || "Não deu para salvar. Tente de novo.";
  } finally {
    saving.value = false;
  }
}

const novaFaixa = () => form.mcmv.faixas.push({ name: "", income: "", conditions: "" });
const novaPergunta = () => form.mcmv.faq.push({ question: "", answer: "" });

// ---- Avaliações ----
// Sem o recurso de avaliações a rota responde 404; aí a lista fica vazia e a seção escondida.
const { data: avaliacoes, refresh: recarregarAvaliacoes } = await useAsyncData(
  "admin:reviews",
  () => adminFetch<Review[]>("/api/admin/reviews").catch(() => [] as Review[]),
  { server: false, default: () => [] as Review[] },
);

const hoje = new Date().toISOString().slice(0, 10);
const vazia = (): ReviewInput => ({ authorName: "", rating: 5, body: "", reviewedOn: hoje, source: "google", status: "approved" });
const nova = reactive<ReviewInput>(vazia());
const salvandoAval = ref(false);

async function adicionarAvaliacao() {
  salvandoAval.value = true;
  try {
    await adminFetch<Review>("/api/admin/reviews", { method: "POST", body: nova });
    Object.assign(nova, vazia());
    await recarregarAvaliacoes();
    toast.success("Avaliação cadastrada.");
  } catch (e: unknown) {
    toast.error((e as { statusMessage?: string })?.statusMessage || "Não deu para cadastrar a avaliação.");
  } finally {
    salvandoAval.value = false;
  }
}

async function mudarSituacao(r: Review, status: Review["status"]) {
  try {
    await adminFetch<Review>(`/api/admin/reviews/${r.id}`, { method: "PUT", body: { ...r, status } });
    await recarregarAvaliacoes();
  } catch (e: unknown) {
    toast.error((e as { statusMessage?: string })?.statusMessage || "Não deu para mudar a situação.");
  }
}

async function apagar(r: Review) {
  try {
    await adminFetch(`/api/admin/reviews/${r.id}`, { method: "DELETE" });
    await recarregarAvaliacoes();
    toast.success("Avaliação apagada.");
  } catch {
    toast.error("Não deu para apagar a avaliação.");
  }
}
</script>

<template>
  <div>
    <div class="page-head">
      <div>
        <h1>Site premium</h1>
        <p class="sub">
          Páginas e seções extras do site contratadas pela imobiliária. Cada uma tem interruptor próprio: desligar
          esconde do site e guarda o que você escreveu.
        </p>
      </div>
    </div>

    <p v-if="pending" class="admin-card muted-block">Carregando...</p>
    <AdminLoadError v-else-if="loadError" what="o site premium" @retry="refresh()" />
    <form v-else class="sp" @submit.prevent="salvar">
      <fieldset class="admin-card">
        <legend class="section-t">O que aparece no site</legend>
        <label v-for="s in secoesOferecidas" :key="s" class="sp-check">
          <input v-model="form.sections[s]" type="checkbox" /> {{ PREMIUM_SECTION_LABELS[s] }}
        </label>
      </fieldset>

      <fieldset v-if="ativas.mcmv" class="admin-card">
        <legend class="section-t">Página Minha Casa Minha Vida</legend>
        <p class="hint-text">
          Fica em <code>{{ MCMV_PATH }}</code>. As regras do programa mudam por portaria: confira na
          <a :href="MCMV_FONTE_OFICIAL" target="_blank" rel="noopener">página oficial</a> e atualize a data sempre
          que mexer nas faixas. Os imóveis listados são os marcados como “Aceita Minha Casa Minha Vida” no cadastro.
        </p>
        <p v-if="avisoMcmv" class="sp-aviso" role="note">{{ avisoMcmv }}</p>
        <p v-else-if="mcmvPublicavel(form)" class="hint-text">
          <NuxtLink :to="MCMV_PATH" target="_blank">Ver a página no site</NuxtLink> (depois de salvar).
        </p>

        <label class="admin-label" for="sp-intro">Texto de abertura</label>
        <textarea
          id="sp-intro"
          v-model="form.mcmv.intro"
          class="admin-input"
          rows="5"
          placeholder="Como vocês ajudam quem quer comprar pelo programa na cidade. Parágrafos separados por linha em branco."
        />

        <label class="admin-label" for="sp-data">Faixas conferidas em</label>
        <input id="sp-data" v-model="form.mcmv.checkedOn" class="admin-input sp-data" type="date" :max="hoje" />

        <div v-for="(f, i) in form.mcmv.faixas" :key="`f${i}`" class="sp-item">
          <div class="sp-row">
            <div>
              <label class="admin-label" :for="`sp-fn${i}`">Faixa</label>
              <input :id="`sp-fn${i}`" v-model="f.name" class="admin-input" placeholder="Faixa 1" />
            </div>
            <div>
              <label class="admin-label" :for="`sp-fr${i}`">Renda familiar</label>
              <input :id="`sp-fr${i}`" v-model="f.income" class="admin-input" placeholder="Até R$ ..." />
            </div>
          </div>
          <label class="admin-label" :for="`sp-fc${i}`">Condições (subsídio, juros, teto do imóvel)</label>
          <textarea :id="`sp-fc${i}`" v-model="f.conditions" class="admin-input" rows="2" />
          <button type="button" class="admin-btn ghost sm" @click="form.mcmv.faixas.splice(i, 1)">Remover faixa</button>
        </div>
        <button type="button" class="admin-btn ghost sm" :disabled="form.mcmv.faixas.length >= 8" @click="novaFaixa">
          + Adicionar faixa
        </button>

        <h3 class="sp-h3">Perguntas frequentes</h3>
        <div v-for="(q, i) in form.mcmv.faq" :key="`q${i}`" class="sp-item">
          <label class="admin-label" :for="`sp-q${i}`">Pergunta</label>
          <input :id="`sp-q${i}`" v-model="q.question" class="admin-input" />
          <label class="admin-label" :for="`sp-a${i}`">Resposta</label>
          <textarea :id="`sp-a${i}`" v-model="q.answer" class="admin-input" rows="3" />
          <button type="button" class="admin-btn ghost sm" @click="form.mcmv.faq.splice(i, 1)">Remover pergunta</button>
        </div>
        <button type="button" class="admin-btn ghost sm" :disabled="form.mcmv.faq.length >= 12" @click="novaPergunta">
          + Adicionar pergunta
        </button>
      </fieldset>

      <fieldset v-if="ativas.aboutTeaser" class="admin-card">
        <legend class="section-t">Chamada do corretor na home</legend>
        <p class="hint-text">Aparece com nome e texto preenchidos. O botão leva ao Quem somos, quando ele está no ar.</p>
        <div class="sp-row">
          <div>
            <label class="admin-label" for="sp-tn">Nome</label>
            <input id="sp-tn" v-model="form.aboutTeaser.name" class="admin-input" />
          </div>
          <div>
            <label class="admin-label" for="sp-tr">Função</label>
            <input id="sp-tr" v-model="form.aboutTeaser.role" class="admin-input" placeholder="Corretor responsável" />
          </div>
        </div>
        <div class="sp-row">
          <div>
            <label class="admin-label" for="sp-tc">CRECI da pessoa (vazio usa o da imobiliária)</label>
            <input id="sp-tc" v-model="form.aboutTeaser.creci" class="admin-input" />
          </div>
          <div>
            <label class="admin-label" for="sp-tf">Link da foto (https)</label>
            <input id="sp-tf" v-model="form.aboutTeaser.photoUrl" class="admin-input" type="url" placeholder="https://..." />
          </div>
        </div>
        <label class="admin-label" for="sp-tt">Texto</label>
        <textarea id="sp-tt" v-model="form.aboutTeaser.text" class="admin-input" rows="4" maxlength="600" />
      </fieldset>

      <fieldset v-if="ativas.reviews" class="admin-card">
        <legend class="section-t">Link para avaliar no Google</legend>
        <p class="hint-text">
          No Perfil da Empresa no Google, “Pedir avaliações” gera este link. Ele vira o botão “Avaliar no Google” ao
          lado das avaliações.
        </p>
        <input v-model="form.googleReviewUrl" class="admin-input" type="url" placeholder="https://g.page/r/.../review" />
      </fieldset>

      <p v-if="erro" class="err" role="alert">{{ erro }}</p>
      <button class="admin-btn" :disabled="saving">{{ saving ? "Salvando..." : "Salvar" }}</button>
    </form>

    <section v-if="ativas.reviews" class="admin-card sp-aval" aria-labelledby="sp-aval-t">
      <h2 id="sp-aval-t" class="section-t">Avaliações</h2>
      <p class="hint-text">
        Só entram avaliações reais, com a data em que foram feitas. No site aparecem o primeiro nome e a inicial do
        sobrenome. Publicadas aparecem na home e no Quem somos; pendentes e ocultas, não.
      </p>

      <form class="sp-item" @submit.prevent="adicionarAvaliacao">
        <div class="sp-row">
          <div>
            <label class="admin-label" for="sp-an">Nome de quem avaliou</label>
            <input id="sp-an" v-model="nova.authorName" class="admin-input" maxlength="80" required />
          </div>
          <div>
            <label class="admin-label" for="sp-ad">Data da avaliação</label>
            <input id="sp-ad" v-model="nova.reviewedOn" class="admin-input" type="date" :max="hoje" required />
          </div>
        </div>
        <div class="sp-row">
          <div>
            <label class="admin-label" for="sp-ar">Nota</label>
            <select id="sp-ar" v-model.number="nova.rating" class="admin-input">
              <option v-for="n in [5, 4, 3, 2, 1]" :key="n" :value="n">{{ n }} de 5</option>
            </select>
          </div>
          <div>
            <label class="admin-label" for="sp-as">Onde foi feita</label>
            <select id="sp-as" v-model="nova.source" class="admin-input">
              <option value="google">No Google</option>
              <option value="manual">Direto com a imobiliária</option>
            </select>
          </div>
        </div>
        <label class="admin-label" for="sp-ab">Texto</label>
        <textarea id="sp-ab" v-model="nova.body" class="admin-input" rows="3" maxlength="2000" required />
        <label class="admin-label" for="sp-ast">Situação</label>
        <select id="sp-ast" v-model="nova.status" class="admin-input sp-data">
          <option v-for="s in REVIEW_STATUSES" :key="s" :value="s">{{ REVIEW_STATUS_LABELS[s] }}</option>
        </select>
        <button class="admin-btn" :disabled="salvandoAval">{{ salvandoAval ? "Salvando..." : "Cadastrar avaliação" }}</button>
      </form>

      <ul v-if="avaliacoes.length" class="sp-lista">
        <li v-for="r in avaliacoes" :key="r.id" class="sp-aval-item">
          <div>
            <b>{{ r.authorName }}</b>
            <span class="hint-text">
              (no site: {{ nomeAbreviado(r.authorName) }}) · {{ r.rating }}/5 · {{ r.reviewedOn.split("-").reverse().join("/") }}
              · {{ r.source === "google" ? "Google" : "direto" }}
            </span>
            <p>{{ r.body }}</p>
          </div>
          <div class="sp-aval-acoes">
            <label class="admin-label" :for="`sp-st${r.id}`">Situação</label>
            <select
              :id="`sp-st${r.id}`"
              class="admin-input"
              :value="r.status"
              @change="mudarSituacao(r, ($event.target as HTMLSelectElement).value as Review['status'])"
            >
              <option v-for="s in REVIEW_STATUSES" :key="s" :value="s">{{ REVIEW_STATUS_LABELS[s] }}</option>
            </select>
            <button type="button" class="admin-btn ghost sm" @click="apagar(r)">Apagar</button>
          </div>
        </li>
      </ul>
      <p v-else class="hint-text">Nenhuma avaliação cadastrada.</p>
    </section>
  </div>
</template>

<style scoped>
.sp {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-bottom: 16px;
}
fieldset.admin-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border: 0;
}
.sp-check {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  font-weight: 600;
}
.sp-check input {
  width: 20px;
  height: 20px;
}
.sp-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
}
.sp-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: 10px;
  align-items: stretch;
}
.sp-item > .admin-btn {
  align-self: flex-start;
}
.sp-data {
  max-width: 220px;
}
.sp-h3 {
  margin: 14px 0 4px;
  font-size: 15px;
}
.sp-aviso {
  margin: 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: #fff7e6;
  color: #7a4b00;
}
.sp-aval {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sp-lista {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.sp-aval-item {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 0;
  border-top: 1px solid var(--line);
}
.sp-aval-item p {
  margin: 6px 0 0;
  white-space: pre-line;
}
.sp-aval-acoes {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 160px;
}
</style>
