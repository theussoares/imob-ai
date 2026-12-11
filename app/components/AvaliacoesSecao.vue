<script setup lang="ts">
import type { PublicReview } from "~~/shared/models/review";
import { dataBr } from "~~/shared/utils/mcmv";

/**
 * Avaliações publicadas no painel. Só desenha o que recebe: sem avaliação, a
 * seção não existe (nada de "seja o primeiro a avaliar", que é placeholder).
 *
 * Sem `Review`/`AggregateRating` no JSON-LD, de propósito: avaliação da
 * empresa no próprio site é "self-serving" para o Google e não gera estrela no
 * resultado (spec 2026-12-11 fase 2).
 */
defineProps<{
  reviews: PublicReview[];
  googleReviewUrl?: string | null;
  googleBusinessUrl?: string | null;
  titulo?: string;
}>();

const estrelas = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);
// Sem média: a lista é a que a imobiliária escolheu publicar, e a média dela
// leria como a nota da empresa. A nota de verdade está no Google, e o link vai lá.
</script>

<template>
  <section v-if="reviews.length" class="aval" aria-labelledby="aval-t">
    <div class="aval-head">
      <h2 id="aval-t">{{ titulo || "O que dizem nossos clientes" }}</h2>
    </div>
    <ul class="aval-lista">
      <li v-for="(r, i) in reviews" :key="i" class="aval-card">
        <p class="aval-nota" :aria-label="`Nota ${r.rating} de 5`">
          <span aria-hidden="true">{{ estrelas(r.rating) }}</span>
        </p>
        <blockquote>{{ r.body }}</blockquote>
        <p class="aval-autor">
          <b>{{ r.authorName }}</b>
          <span>
            {{ dataBr(r.reviewedOn) }}<template v-if="r.source === 'google'"> · no Google</template>
          </span>
        </p>
      </li>
    </ul>
    <div v-if="googleReviewUrl || googleBusinessUrl" class="aval-ctas">
      <a v-if="googleReviewUrl" :href="googleReviewUrl" class="btn-detail" target="_blank" rel="noopener">
        <AppIcon name="star" /> Avaliar no Google
      </a>
      <a v-if="googleBusinessUrl" :href="googleBusinessUrl" class="aval-link" target="_blank" rel="noopener">
        Ver todas no Google <AppIcon name="external" />
      </a>
    </div>
  </section>
</template>

<style scoped>
.aval {
  margin: 48px 0 8px;
}
.aval-head h2 {
  font-size: var(--fs-h3, 24px);
  margin: 0 0 6px;
}
.aval-head h2 {
  margin-bottom: 18px;
}
.aval-nota {
  color: #b7791f;
  letter-spacing: 1px;
}
.aval-lista {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 16px;
}
.aval-card {
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #fff;
}
.aval-nota {
  margin: 0;
  font-size: 18px;
}
.aval-card blockquote {
  margin: 0;
  line-height: 1.6;
  color: var(--ink);
  white-space: pre-line;
}
.aval-autor {
  margin: auto 0 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.aval-autor b {
  color: var(--ink);
}
.aval-ctas {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px 22px;
  margin-top: 20px;
}
.aval-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  color: var(--brand);
  font-weight: 600;
}
</style>
