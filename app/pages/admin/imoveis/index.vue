<script setup lang="ts">
import type { Property } from "~~/shared/models/property";
import {
  PROPERTY_TYPES,
  PROPERTY_STATUSES,
  PROPERTY_TYPE_LABELS,
  PROPERTY_STATUS_LABELS,
} from "~~/shared/models/property";
import type { Broker } from "~~/shared/models/broker";

definePageMeta({ layout: "admin", middleware: "admin" });

const toast = useToast();
const { askConfirm } = useConfirm();

// useLazyAsyncData (não `await`): não suspende a navegação — a tela abre na hora
// e mostra o skeleton enquanto `pending`. Com `await`, o painel só trocava de
// tela depois que a requisição terminava.
const {
  data: properties,
  refresh,
  pending,
  error: loadError,
} = useLazyAsyncData(
  "admin:properties:list",
  () => adminFetch<Property[]>("/api/admin/properties"),
  { server: false, default: () => [] as Property[] },
);

const { data: brokers } = useLazyAsyncData(
  "admin:brokers:list",
  () => adminFetch<Broker[]>("/api/admin/brokers"),
  { server: false, default: () => [] as Broker[] },
);

const FEATURED_LIMIT = 6;

const filters = reactive({
  q: "",
  type: "",
  purpose: "",
  status: "",
  brokerId: "",
  featured: "",
});

// Na URL: voltar da edição devolve a lista filtrada como estava. Ver
// shared/utils/list-query.ts.
useListQuery(filters, ["q", "type", "purpose", "status", "brokerId", "featured"] as const, {
  type: PROPERTY_TYPES,
  purpose: ["venda", "aluguel"],
  status: PROPERTY_STATUSES,
  featured: ["true"],
});

function resetFilters() {
  filters.q = "";
  filters.type = "";
  filters.purpose = "";
  filters.status = "";
  filters.brokerId = "";
  filters.featured = "";
}

// Chegou filtrado (link, voltar da edição): o painel abre mostrando QUAIS
// filtros estão valendo, senão a lista curta pareceria catálogo incompleto.
const filtersOpen = ref(Object.values(filters).some(Boolean));

const activeFilterCount = computed(
  () =>
    [
      filters.q,
      filters.type,
      filters.purpose,
      filters.status,
      filters.brokerId,
    ].filter(Boolean).length,
);

const hasFilters = computed(
  () =>
    !!filters.q ||
    !!filters.type ||
    !!filters.purpose ||
    !!filters.status ||
    !!filters.brokerId,
);

const filtered = computed(() => {
  let list = properties.value ?? [];

  const term = filters.q.trim().toLowerCase();
  if (term) {
    list = list.filter((p) =>
      `${p.code} ${p.title} ${p.neighborhood ?? ""} ${p.city ?? ""} ${p.location ?? ""} ${p.ownerName ?? ""} ${p.broker?.name ?? ""}`
        .toLowerCase()
        .includes(term),
    );
  }
  if (filters.type) list = list.filter((p) => p.type === filters.type);
  if (filters.purpose) list = list.filter((p) => p.purpose === filters.purpose);
  if (filters.status) list = list.filter((p) => p.status === filters.status);
  if (filters.brokerId)
    list = list.filter((p) => p.brokerId === filters.brokerId);
  if (filters.featured === "true") list = list.filter((p) => p.featured);

  return list;
});

const featured = computed(() => (properties.value ?? []).filter((p) => p.featured));
const isFeaturedFull = computed(() => featured.value.length >= FEATURED_LIMIT);
const refusedFeatured = ref<string | null>(null);
const togglingId = ref<string | null>(null);

async function toggleFeatured(id: string) {
  const p = properties.value?.find((prop) => prop.id === id);
  if (!p || togglingId.value === id) return;

  const willBeFeatured = !p.featured;
  if (willBeFeatured && isFeaturedFull.value) {
    refusedFeatured.value = id;
    return;
  }

  refusedFeatured.value = null;
  togglingId.value = id;
  try {
    await adminFetch(`/api/admin/properties/${id}/featured`, {
      method: "PATCH",
      body: { featured: willBeFeatured },
    });
    await refresh();
    const action = willBeFeatured ? "marcado como destaque" : "desmarcado como destaque";
    toast.success(`Imóvel ${p.code} ${action}.`);
  } catch {
    toast.error("Não foi possível atualizar o destaque do imóvel.");
  } finally {
    togglingId.value = null;
  }
}

const deleting = ref<string | null>(null);

function waHref(phone?: string | null) {
  const d = (phone || "").replace(/\D/g, "");
  return d ? `https://wa.me/${d}` : "";
}

async function remove(p: Property) {
  const ok = await askConfirm({
    title: `Excluir o imóvel ${p.code}?`,
    description: "As fotos e o histórico dele vão junto. Esta ação não volta.",
    confirmLabel: "Excluir",
    danger: true,
  });
  if (!ok) return;
  deleting.value = p.id;
  try {
    await adminFetch(`/api/admin/properties/${p.id}`, { method: "DELETE" });
    await refresh();
    toast.success(`Imóvel ${p.code} excluído.`);
  } catch {
    toast.error("Não foi possível excluir o imóvel.");
  } finally {
    deleting.value = null;
  }
}

useHead({ title: "Imóveis · Painel" });
</script>

<template>
  <div>
    <div class="page-head">
      <h1>Imóveis</h1>
      <NuxtLink class="admin-btn" to="/admin/imoveis/novo"
        >+ Novo imóvel</NuxtLink
      >
    </div>

    <AdminAvisoPlano recurso="imoveis" />

    <div v-if="properties?.length" class="admin-card filters-card">
      <button
        class="filters-toggle"
        :aria-expanded="filtersOpen"
        @click="filtersOpen = !filtersOpen"
      >
        <span class="filters-toggle-label">
          <AppIcon name="search" />
          Buscar e filtrar
          <span v-if="activeFilterCount" class="filters-badge">{{
            activeFilterCount
          }}</span>
        </span>
        <span class="muted-block filters-summary">
          {{ filtered.length }} de {{ properties.length }} imóveis
          <span class="chevron" :class="{ open: filtersOpen }">▾</span>
        </span>
      </button>

      <div v-show="filtersOpen" class="filters-body">
        <div class="filters-grid">
          <div>
            <label class="admin-label" for="fq">Buscar</label>
            <input
              id="fq"
              v-model="filters.q"
              class="admin-input"
              type="search"
              placeholder="Código, título, bairro, corretor, proprietário..."
              autocomplete="off"
            />
          </div>
          <div>
            <label class="admin-label" for="ftype">Tipo</label>
            <select id="ftype" v-model="filters.type" class="admin-select">
              <option value="">Todos</option>
              <option v-for="t in PROPERTY_TYPES" :key="t" :value="t">
                {{ PROPERTY_TYPE_LABELS[t] }}
              </option>
            </select>
          </div>
          <div>
            <label class="admin-label" for="fpurpose">Pretensão</label>
            <select
              id="fpurpose"
              v-model="filters.purpose"
              class="admin-select"
            >
              <option value="">Todas</option>
              <option value="venda">Venda</option>
              <option value="aluguel">Aluguel</option>
            </select>
          </div>
          <div>
            <label class="admin-label" for="fstatus">Status</label>
            <select id="fstatus" v-model="filters.status" class="admin-select">
              <option value="">Todos</option>
              <option v-for="s in PROPERTY_STATUSES" :key="s" :value="s">
                {{ PROPERTY_STATUS_LABELS[s] }}
              </option>
            </select>
          </div>
          <div>
            <label class="admin-label" for="fbroker">Corretor</label>
            <select
              id="fbroker"
              v-model="filters.brokerId"
              class="admin-select"
            >
              <option value="">Todos</option>
              <option v-for="b in brokers" :key="b.id" :value="b.id">
                {{ b.name }}
              </option>
            </select>
          </div>
        </div>
        <div class="filters-foot">
          <label class="flex items-center gap-2 font-semibold text-sm cursor-pointer min-h-11">
            <input
              :checked="filters.featured === 'true'"
              type="checkbox"
              class="w-5 h-5 accent-current cursor-pointer"
              @change="(e) => { filters.featured = (e.target as HTMLInputElement).checked ? 'true' : '' }"
            />
            Apenas destaques
          </label>
          <button
            v-if="hasFilters"
            class="admin-btn ghost sm"
            @click="resetFilters"
          >
            Limpar filtros
          </button>
        </div>
      </div>
    </div>

    <!-- Info de destaques (sempre visível) -->
    <template v-if="featured.length > 0 && properties?.length">
      <div class="admin-card mb-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <span class="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-gray-50 font-bold text-sm" :class="{ 'text-amber-700': isFeaturedFull }">
              <AppIcon name="star" class="w-4 h-4" /> Destaques na home: {{ featured.length }} de {{ FEATURED_LIMIT }}
            </span>
            <p v-if="isFeaturedFull" class="mt-2 px-3 py-2 rounded-md bg-yellow-50 border border-yellow-300 text-sm text-amber-900 leading-relaxed">
              Os {{ FEATURED_LIMIT }} lugares estão ocupados. Tire o destaque de outro imóvel para marcar um novo.
            </p>
          </div>
        </div>
      </div>
    </template>

    <template v-if="pending && !properties?.length">
      <!-- Skeleton mobile (cards) -->
      <div class="cards" aria-hidden="true">
        <article v-for="i in 5" :key="i" class="admin-card row-card">
          <div class="row-thumb skel"></div>
          <div class="row-info skel-info">
            <div class="skel skel-line w-30"></div>
            <div class="skel skel-line w-70"></div>
            <div class="skel skel-line w-50"></div>
            <div class="skel-btns">
              <div class="skel"></div>
              <div class="skel"></div>
            </div>
          </div>
        </article>
      </div>
      <!-- Skeleton desktop (tabela) -->
      <div class="admin-card table-wrap" aria-hidden="true">
        <table class="admin-table">
          <tbody>
            <tr v-for="i in 6" :key="i">
              <td v-for="j in 9" :key="j">
                <div class="skel skel-line"></div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <span class="sr-only" role="status">Carregando imóveis...</span>
    </template>
    <!--
      Erro ANTES do vazio: a lista nasce com `default: []`, então uma falha de
      rede caía no "Nenhum imóvel cadastrado ainda" — a pessoa achava que o
      catálogo tinha sumido, e não que a internet tinha caído.
    -->
    <div v-else-if="loadError" class="admin-card state-card" role="alert">
      <p>Não foi possível carregar os imóveis. Verifique a conexão.</p>
      <button type="button" class="admin-btn" @click="refresh()">
        Tentar de novo
      </button>
    </div>
    <div v-else-if="!properties?.length" class="admin-card state-card">
      <p>Nenhum imóvel cadastrado ainda.</p>
      <NuxtLink class="admin-btn" to="/admin/imoveis/novo">Cadastrar o primeiro imóvel</NuxtLink>
    </div>
    <div v-else-if="!filtered.length" class="admin-card state-card">
      <p>Nenhum imóvel encontrado com esses filtros.</p>
      <button type="button" class="admin-btn ghost" @click="resetFilters">
        Limpar filtros
      </button>
    </div>

    <template v-else>
      <!-- Mobile: cards -->
      <div class="cards">
        <article v-for="p in filtered" :key="p.id" class="admin-card row-card" :class="{ 'bg-amber-50': p.featured }">
          <div class="row-info">
            <div class="flex gap-2">
              <div class="row-thumb">
                <img
                  v-if="p.images[0]"
                  :src="p.images[0].url"
                  :alt="p.title"
                  loading="lazy"
                />
                <AppIcon v-else name="home" />
              </div>
              <div class="flex flex-col gap-1">
                <div class="flex justify-between">
                  <span class="mono">{{ p.code }}</span>
                  <span class="pill" :class="{ muted: p.status !== 'active' }">
                    {{ PROPERTY_STATUS_LABELS[p.status] }}
                  </span>
                </div>
                <strong class="row-title">{{ p.title }}</strong>
                <div class="row-meta">
                  {{ PROPERTY_TYPE_LABELS[p.type] }} ·
                  {{ p.purpose === "aluguel" ? "Aluguel" : "Venda" }} ·
                  <b>{{ formatBRL(p.price) }}</b>
                </div>
              </div>
            </div>

            <div
              v-if="p.location || p.broker || p.ownerName"
              class="row-internal"
            >
              <div v-if="p.location" class="int-loc"><AppIcon name="pin" /> {{ p.location }}</div>
              <!-- Sem telefone o nome também precisa aparecer: antes o bloco
                   inteiro ficava vazio para corretor sem WhatsApp cadastrado. -->
              <div v-if="p.broker" class="int-line">
                <a
                  v-if="p.broker.name && waHref(p.broker.phone)"
                  class="wa-mini gap-1"
                  :href="waHref(p.broker.phone)"
                  target="_blank"
                  rel="noopener"
                  :aria-label="`WhatsApp do corretor ${p.broker.name}`"
                >
                  <AppIcon name="user" />
                  <span>Corretor: {{ p.broker.name }}</span>
                  <AppIcon name="wa"
                /></a>
                <span v-else><AppIcon name="user" /> Corretor: {{ p.broker.name }}</span>
              </div>
              <div v-if="p.ownerName" class="int-line">
                <a
                  v-if="p.ownerName && waHref(p.ownerPhone)"
                  class="wa-mini gap-1"
                  :href="waHref(p.ownerPhone)"
                  target="_blank"
                  rel="noopener"
                  :aria-label="`WhatsApp do proprietário ${p.ownerName}`"
                >
                  <AppIcon name="key" />
                  <span>Proprietário: {{ p.ownerName }}</span>
                  <AppIcon name="wa" />
                </a>
                <span v-else><AppIcon name="key" /> Proprietário: {{ p.ownerName }}</span>
              </div>
            </div>

            <div class="row-actions">
              <button
                type="button"
                class="admin-btn ghost sm flex items-center gap-2"
                :class="{ 'text-amber-600': p.featured }"
                @click="toggleFeatured(p.id)"
                :disabled="(isFeaturedFull && !p.featured) || togglingId === p.id"
                :title="isFeaturedFull && !p.featured ? `Limite de ${FEATURED_LIMIT} destaques atingido` : ''"
              >
                <AppIcon name="star" class="w-4 h-4" /> {{ p.featured ? "Remover destaque" : "Marcar destaque" }}
              </button>
              <NuxtLink
                class="admin-btn ghost sm"
                :to="`/admin/imoveis/${p.id}`"
                >Editar</NuxtLink
              >
              <!-- Contorno vermelho, não botão cheio: com o mesmo peso do
                   "Editar", colado nele, "Excluir" competia pela atenção como
                   se fosse a ação principal do card — e é a que menos se usa
                   e a única que não volta. A confirmação continua. -->
              <button
                class="admin-btn danger-ghost sm"
                :disabled="deleting === p.id"
                @click="remove(p)"
              >
                {{ deleting === p.id ? "Excluindo…" : "Excluir" }}
              </button>
            </div>
          </div>
        </article>
      </div>

      <!-- Desktop: tabela -->
      <div class="admin-card table-wrap">
        <table class="admin-table">
          <thead>
            <tr>
              <th><span class="sr-only">Foto</span></th>
              <th>Código</th>
              <th>Título</th>
              <th>Tipo</th>
              <th class="th-num">Preço</th>
              <th>Status</th>
              <th>Interno</th>
              <th class="text-center w-12"><span class="sr-only">Destaque</span></th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in filtered" :key="p.id" :class="{ 'bg-amber-50': p.featured }">
              <!-- A foto é o jeito mais rápido de achar o imóvel numa lista de
                   60 títulos parecidos ("Casa no Bela Vista"). -->
              <td class="td-thumb">
                <img
                  v-if="p.images[0]"
                  :src="p.images[0].urlSm || p.images[0].url"
                  alt=""
                  loading="lazy"
                />
                <span v-else class="thumb-ph" />
              </td>
              <td class="mono">{{ p.code }}</td>
              <td>{{ p.title }}</td>
              <td class="td-tipo">
                {{ PROPERTY_TYPE_LABELS[p.type] }}
                <small>{{ p.purpose === "aluguel" ? "Aluguel" : "Venda" }}</small>
              </td>
              <td class="td-num">{{ formatBRL(p.price) }}</td>
              <td>
                <span class="pill" :class="{ muted: p.status !== 'active' }">
                  {{ PROPERTY_STATUS_LABELS[p.status] }}
                </span>
              </td>
              <td class="td-internal">
                <div v-if="p.broker" class="int-line">
                  <span><AppIcon name="user" /> {{ p.broker.name }}</span>
                  <a
                    v-if="waHref(p.broker.phone)"
                    class="wa-mini"
                    :href="waHref(p.broker.phone)"
                    target="_blank"
                    rel="noopener"
                    aria-label="WhatsApp do captador"
                    ><AppIcon name="wa"
                  /></a>
                </div>
                <div v-if="p.ownerName" class="int-line">
                  <span><AppIcon name="key" /> {{ p.ownerName }}</span>
                  <a
                    v-if="waHref(p.ownerPhone)"
                    class="wa-mini"
                    :href="waHref(p.ownerPhone)"
                    target="_blank"
                    rel="noopener"
                    aria-label="WhatsApp do proprietário"
                    ><AppIcon name="wa"
                  /></a>
                </div>
                <div v-if="p.location" class="int-loc"><AppIcon name="pin" /> {{ p.location }}</div>
                <span
                  v-if="!p.broker && !p.ownerName && !p.location"
                  style="color: var(--line-2)"
                  >—</span
                >
              </td>
              <td class="text-center w-12">
                <button
                  type="button"
                  class="inline-flex items-center justify-center w-10 h-10 rounded-full transition-colors hover:bg-gray-100 text-gray-400"
                  :class="{ 'text-amber-600': p.featured }"
                  :aria-pressed="p.featured"
                  :aria-label="`Destaque na home: ${p.code}`"
                  :disabled="(isFeaturedFull && !p.featured) || togglingId === p.id"
                  @click="toggleFeatured(p.id)"
                >
                  <AppIcon name="star" class="w-5 h-5" :class="{ 'fill-current': p.featured }" />
                </button>
              </td>
              <td class="td-actions">
                <NuxtLink
                  class="admin-btn ghost sm"
                  :to="`/admin/imoveis/${p.id}`"
                  :aria-label="`Editar ${p.code}`"
                  >Editar</NuxtLink
                >
                <button
                  class="admin-btn danger-ghost sm"
                  :disabled="deleting === p.id"
                  :aria-label="`Excluir ${p.code}`"
                  @click="remove(p)"
                >
                  {{ deleting === p.id ? "Excluindo…" : "Excluir" }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* ---- Skeleton de carregamento ---- */
.skel {
  position: relative;
  overflow: hidden;
  background: var(--line);
  border-radius: var(--r-sm);
}
.skel::after {
  content: "";
  position: absolute;
  inset: 0;
  transform: translateX(-100%);
  background: linear-gradient(
    90deg,
    transparent,
    rgba(255, 255, 255, 0.5),
    transparent
  );
  animation: skel-shimmer 1.3s ease-in-out infinite;
}
@keyframes skel-shimmer {
  100% {
    transform: translateX(100%);
  }
}
.skel-line {
  height: 12px;
  margin: 6px 0;
}
.skel-info {
  justify-content: center;
}
.w-30 {
  width: 30%;
}
.w-50 {
  width: 50%;
}
.w-70 {
  width: 70%;
}
.skel-btns {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}
.skel-btns .skel {
  height: 30px;
  flex: 1;
}
.row-thumb.skel {
  background: var(--line);
}
.table-wrap .skel-line {
  margin: 0;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (prefers-reduced-motion: reduce) {
  .skel::after {
    animation: none;
  }
}

.page-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}
.filters-card {
  margin-bottom: 16px;
}
.filters-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  font: inherit;
  color: inherit;
  text-align: left;
}
.filters-toggle-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
}
.filters-toggle-label :deep(svg) {
  width: 16px;
  height: 16px;
}
.filters-badge {
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border-radius: var(--r-pill);
  background: var(--brand);
  color: #fff;
  font-size: var(--fs-caption);
  font-weight: 700;
}
.filters-summary {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-label);
  white-space: nowrap;
}
.chevron {
  display: inline-block;
  transition: transform 0.15s ease;
}
.chevron.open {
  transform: rotate(180deg);
}
.filters-body {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}
.filters-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 12px;
}
.filters-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 12px;
  font-size: var(--fs-label);
}
.muted-block {
  color: var(--ink-soft);
}
.mono {
  font-family: var(--font-display);
  font-weight: 600;
  letter-spacing: 0.02em;
}
.admin-btn.sm {
  padding: 8px 12px;
  font-size: var(--fs-label);
}

/* ---- Cards (mobile) ---- */
.cards {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.row-card {
  display: flex;
  gap: 13px;
  padding: 12px;
  align-items: stretch;
}
.row-thumb {
  width: 140px;
  min-width: 84px;
  border-radius: var(--r-md);
  overflow: hidden;
  background: var(--brand);
  color: #fff;
  display: grid;
  place-items: center;
}
.row-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.row-thumb :deep(svg) {
  width: 26px;
  height: 26px;
}
.row-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.row-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.row-title {
  font-size: var(--fs-body);
  line-height: 1.25;
}
.row-meta {
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.row-actions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}
.state-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
}
.state-card p {
  margin: 0;
  color: var(--ink-soft);
}
.int-loc,
.int-line > span {
  display: flex;
  align-items: center;
  gap: 4px;
}
.int-loc :deep(svg),
.int-line :deep(svg) {
  flex: none;
  width: 14px;
  height: 14px;
  vertical-align: -2px;
}
.row-actions .admin-btn {
  min-height: 44px;
  flex: 1;
  text-align: center;
}

/* ---- Tabela (desktop) ---- */
.table-wrap {
  display: none;
  overflow-x: auto;
}
.table-wrap .admin-table {
  /* Sem min-width, `.admin-table { width: 100% }` faz a tabela SEMPRE caber no
     container: ela nunca transborda, o overflow-x não tem o que rolar, e as 8
     colunas apenas espremem. Entre o breakpoint de 760px e ~1000px era esse o
     sintoma — não cabia e também não rolava. */
  min-width: 980px;
}
/*
 * Tipo e pretensão numa célula só. Com as duas em colunas próprias a tabela
 * pedia ~1000px, e no desktop comum (1440px menos a barra lateral) sobravam
 * ~960: o "Excluir" ficava cortado atrás da rolagem horizontal, que ninguém
 * percebia que existia.
 */
@media (min-width: 1200px) {
  .table-wrap .admin-table {
    min-width: 0;
  }
}
.td-tipo small {
  display: block;
  color: var(--ink-soft);
  font-size: var(--fs-caption);
}
.th-num,
.td-num {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.td-actions {
  white-space: nowrap;
  text-align: right;
}
.row-internal {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--line);
  font-size: var(--fs-caption);
  color: var(--ink-soft);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.wa-mini {
  display: flex;
  align-items: center;
}
.int-line {
  display: flex;
  align-items: center;
  gap: 6px;
}
.td-internal {
  font-size: var(--fs-caption);
  color: var(--ink-soft);
  max-width: 220px;
}

.td-actions .admin-btn + .admin-btn {
  margin-left: 6px;
}

/*
 * Tabela só a partir de 1200px. Ela precisa de ~980px (ver min-width acima),
 * e com a barra lateral de 232px isso só cabe numa tela de ~1210px. Entre 760
 * e 1200 — tablet, notebook pequeno, janela dividida — a tabela rolava na
 * horizontal escondendo Status e as ações, e o código quebrava em "VD-/060".
 * Nessa faixa, cards em duas colunas.
 */
@media (min-width: 760px) {
  .cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (min-width: 1200px) {
  .cards {
    display: none;
  }
  .table-wrap {
    display: block;
  }
}
.td-thumb {
  width: 64px;
  padding-right: 0 !important;
}
.td-thumb img,
.td-thumb .thumb-ph {
  width: 56px;
  height: 42px;
  border-radius: var(--r-sm);
  object-fit: cover;
  display: block;
  background: var(--surface);
}
td.mono {
  white-space: nowrap;
}

</style>
