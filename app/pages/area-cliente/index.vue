<script setup lang="ts">
import { ROTULO_SITUACAO_CLIENTE, proximoRepasse, resumoFiador, valorDoRepasse } from '~~/shared/utils/portal-financeiro'
import { primeiroNome, proximoAluguel } from '~~/shared/utils/portal-visao'

definePageMeta({ layout: 'portal', middleware: 'portal' })
useHead({ title: 'Visão geral · Área do Cliente', meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

/**
 * Visão geral: o imóvel, o número que importa para o papel (próximo aluguel, próximo repasse ou a situação
 * do fiador) e o que mudou por último. Tudo vem do detalhe que o layout já carregou (`usePortalLocacao`);
 * esta tela não chama o servidor, para trocar de papel no seletor não custar uma ida a mais.
 */
const tenant = useTenant()
const { nome, carregar } = usePortalNome()
const { selecionada, detalhe } = usePortalLocacao()
onMounted(() => carregar(tenant.value?.id))

const titulo = computed(() => {
  const primeiro = primeiroNome(nome.value)
  return primeiro ? `Olá, ${primeiro}` : 'Olá'
})
const query = computed(() => (selecionada.value ? { l: selecionada.value.id, p: selecionada.value.papel } : undefined))

const local = computed(() => {
  const i = detalhe.value?.imovel
  return i ? [i.bairro, i.cidade].filter(Boolean).join(', ') : ''
})

/** O cartão do papel, montado aqui num formato só para o template não ter três ramos de marcação. */
const cartao = computed(() => {
  const d = detalhe.value
  if (!d) return null
  if (d.papel === 'inquilino') {
    const c = proximoAluguel(d.cobrancas)
    return c
      ? { rotulo: 'Próximo aluguel', valor: dinheiroBR(c.saldo), linha: `Vencimento ${dataBR(c.vencimento)}`, estado: ROTULO_SITUACAO_CLIENTE[c.situacao], alerta: c.situacao === 'atrasada' }
      : { rotulo: 'Próximo aluguel', valor: 'Tudo em dia', linha: 'Nenhum aluguel em aberto.', estado: '', alerta: false }
  }
  if (d.papel === 'proprietario') {
    const p = proximoRepasse(d.repasses)
    if (!p) return { rotulo: 'Próximo repasse', valor: '—', linha: 'Nenhum repasse ainda.', estado: '', alerta: false }
    return p.pendente
      ? { rotulo: 'Próximo repasse', valor: dinheiroBR(valorDoRepasse(p.repasse)), linha: `Aluguel de ${mesPorExtenso(p.repasse.competencia)}`, estado: 'A repassar', alerta: false }
      : { rotulo: 'Último repasse', valor: dinheiroBR(valorDoRepasse(p.repasse)), linha: p.repasse.data ? `Feito em ${dataBR(p.repasse.data)}` : `Aluguel de ${mesPorExtenso(p.repasse.competencia)}`, estado: 'Repassado', alerta: false }
  }
  const r = resumoFiador(d.situacao)
  return { rotulo: 'Situação da locação', valor: r.titulo, linha: r.detalhe, estado: '', alerta: !d.situacao.emDia }
})

const atividades = computed(() => detalhe.value?.atividades.slice(0, 5) ?? [])
</script>

<template>
  <PortalPagina :titulo="titulo" subtitulo="Que bom ter você por aqui.">
    <div v-if="detalhe" class="vg">
      <div class="vg-principal">
        <p v-if="detalhe.encerrada" class="vg-encerrada" role="status">
          Esta locação foi encerrada. Você ainda pode consultar os dados e baixar os documentos por um tempo.
        </p>

        <div class="vg-cartoes">
          <NuxtLink :to="{ path: '/area-cliente/imovel', query }" class="vg-cartao">
            <span class="vg-ic" aria-hidden="true"><AppIcon name="home" /></span>
            <small>Meu imóvel</small>
            <b class="vg-valor">{{ detalhe.imovel.titulo }}</b>
            <span class="vg-linha">{{ local || detalhe.imovel.endereco }}</span>
            <span class="vg-rodape">
              <span>{{ detalhe.encerrada ? 'Contrato encerrado' : 'Contrato ativo' }}</span>
              <span class="vg-ver">Ver imóvel <AppIcon name="arrow-right" /></span>
            </span>
          </NuxtLink>

          <NuxtLink v-if="cartao" :to="{ path: '/area-cliente/financeiro', query }" :class="['vg-cartao', { 'vg-alerta': cartao.alerta }]">
            <span class="vg-ic" aria-hidden="true"><AppIcon :name="detalhe.papel === 'fiador' ? (cartao.alerta ? 'alert' : 'check') : 'calendar'" /></span>
            <small>{{ cartao.rotulo }}</small>
            <b class="vg-valor">{{ cartao.valor }}</b>
            <span class="vg-linha">{{ cartao.linha }}</span>
            <span class="vg-rodape">
              <span>{{ cartao.estado }}</span>
              <span class="vg-ver">Ver financeiro <AppIcon name="arrow-right" /></span>
            </span>
          </NuxtLink>
        </div>

        <section aria-labelledby="vg-rapido">
          <h2 id="vg-rapido" class="vg-h2">O que você precisa hoje?</h2>
          <div class="vg-rapidos">
            <NuxtLink :to="{ path: '/area-cliente/documentos', query }" class="vg-rapido">
              <span class="vg-ic" aria-hidden="true"><AppIcon name="notes" /></span>
              <span><b>Meus documentos</b><small>Contrato, vistoria e outros arquivos</small></span>
              <AppIcon name="chevron-right" />
            </NuxtLink>
            <NuxtLink :to="{ path: '/area-cliente/solicitacoes', query }" class="vg-rapido">
              <span class="vg-ic" aria-hidden="true"><AppIcon name="mail" /></span>
              <span><b>Falar com a imobiliária</b><small>WhatsApp e e-mail</small></span>
              <AppIcon name="chevron-right" />
            </NuxtLink>
          </div>
        </section>
      </div>

      <aside class="vg-lado">
        <section class="vg-bloco" aria-labelledby="vg-imovel">
          <h2 id="vg-imovel" class="vg-h2">Seu imóvel</h2>
          <img v-if="detalhe.imovel.foto" :src="detalhe.imovel.foto" :alt="`Foto do imóvel ${detalhe.imovel.titulo}`" class="vg-foto" loading="lazy" />
          <p v-if="detalhe.imovel.tipo" class="vg-tipo">{{ detalhe.imovel.tipo }}</p>
          <p class="vg-titulo">{{ detalhe.imovel.titulo }}</p>
          <p class="vg-end">{{ detalhe.imovel.endereco }}</p>
        </section>

        <section class="vg-bloco" aria-labelledby="vg-ativ">
          <h2 id="vg-ativ" class="vg-h2">Atividades recentes</h2>
          <p v-if="!atividades.length" class="vg-end">Nada por aqui ainda.</p>
          <ol v-else class="vg-ativ">
            <li v-for="(a, i) in atividades" :key="`${a.quando}-${i}`">
              <b>{{ a.acao }}</b>
              <small>{{ a.quando }}</small>
            </li>
          </ol>
        </section>
      </aside>
    </div>
  </PortalPagina>
</template>

<style scoped>
/* Corte por `max-width`, como o layout: `portal-mobile.test.ts` lê qualquer `min-width: Npx`, até o de media query. */
.vg {
  display: grid;
  gap: 20px;
  grid-template-columns: minmax(0, 1fr) 300px;
}
@media (max-width: 1023px) {
  .vg {
    grid-template-columns: minmax(0, 1fr);
  }
}
.vg-principal,
.vg-lado {
  display: grid;
  align-content: start;
  gap: 20px;
  min-width: 0;
}
.vg-encerrada {
  margin: 0;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--surface);
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
.vg-cartoes,
.vg-rapidos {
  display: grid;
  gap: 14px;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
}
.vg-cartao {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
  color: var(--ink);
  text-decoration: none;
  transition: border-color 0.15s ease;
}
.vg-cartao:hover,
.vg-rapido:hover {
  border-color: var(--line-2);
}
.vg-cartao:focus-visible,
.vg-rapido:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
.vg-alerta {
  border-color: var(--danger-line);
}
.vg-ic {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  margin-bottom: 10px;
  border-radius: 10px;
  background: var(--brand-ghost);
  font-size: 20px;
}
.vg-alerta .vg-ic {
  background: var(--danger-ghost);
  color: var(--danger);
}
.vg-cartao small {
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.vg-valor {
  font-size: var(--fs-title);
  font-weight: 800;
  overflow-wrap: anywhere;
}
.vg-linha {
  font-size: var(--fs-ui);
  color: var(--ink-soft);
}
.vg-rodape {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.vg-ver {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-weight: 700;
  color: var(--ink);
}
.vg-h2 {
  margin: 0 0 12px;
  font-size: var(--fs-body);
  font-weight: 800;
}
.vg-rapido {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 64px;
  padding: 12px 16px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
  color: var(--ink);
  text-decoration: none;
}
.vg-rapido .vg-ic {
  margin: 0;
}
.vg-rapido > span:nth-child(2) {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}
.vg-rapido small {
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.vg-bloco {
  padding: 18px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--paper);
}
.vg-foto {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  margin-bottom: 12px;
  border-radius: 10px;
  object-fit: cover;
}
.vg-tipo {
  margin: 0;
  font-size: var(--fs-caption);
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ink-soft);
}
.vg-titulo {
  margin: 2px 0 0;
  font-weight: 700;
}
.vg-end {
  margin: 4px 0 0;
  font-size: var(--fs-label);
  color: var(--ink-soft);
}
.vg-ativ {
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.vg-ativ li {
  display: flex;
  flex-direction: column;
  padding-left: 12px;
  border-left: 3px solid var(--gestao-amarelo);
}
.vg-ativ b {
  font-size: var(--fs-ui);
}
.vg-ativ small {
  font-size: var(--fs-caption);
  color: var(--ink-soft);
}
</style>
