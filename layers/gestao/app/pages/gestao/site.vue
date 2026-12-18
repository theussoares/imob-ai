<script setup lang="ts">
import { CAMPOS_SITE, type DadosSite } from '../../../domain/site'
import { HEADER_STYLE_LABELS, HEADER_STYLES, SITE_THEME_LABELS, SITE_THEMES, type HeaderStyle, type SiteTheme } from '~~/shared/models/site-theme'
import type { HeroImagePosition, Tenant } from '~~/shared/models/tenant'
import { safeBrandColor } from '~~/shared/utils/brand-color'
import { paraFalha } from '../../services/clienteGestao'

// Rota estática: vence `[secao].vue`. A guarda do middleware barra quem não tem a permissão `site`.
definePageMeta({ layout: 'gestao', middleware: 'gestao' })
useHead({ title: 'Site · Gestão' })

const http = useGestaoHttp()
const api = useGestaoApi()
const toast = useToast()
const tenant = useTenant()

type Form = {
  siteTheme: SiteTheme
  headerStyle: HeaderStyle
  logoUrl: string
  logoDarkUrl: string
  faviconUrl: string
  heroTitle: string
  heroSubtitle: string
  heroImage: string
  heroImagePosition: HeroImagePosition
  heroCtaLabel: string
  heroCtaHref: string
  whatsapp: string
  phone: string
  email: string
  city: string
  state: string
  instagram: string
  footerText: string
}

const vazio = (): Form => ({
  siteTheme: 'classico', headerStyle: 'claro', logoUrl: '', logoDarkUrl: '', faviconUrl: '',
  heroTitle: '', heroSubtitle: '', heroImage: '', heroImagePosition: 'right', heroCtaLabel: '', heroCtaHref: '',
  whatsapp: '', phone: '', email: '', city: '', state: '', instagram: '', footerText: '',
})

const form = reactive<Form>(vazio())
const carregando = ref(true)
const erroCarga = ref('')
const salvando = ref(false)
const erro = ref('')
let salvo = ''

function aplicar(d: Partial<Record<string, unknown>>) {
  const base = vazio()
  for (const k of Object.keys(base) as (keyof Form)[]) {
    const v = d[k]
    ;(form as Record<string, unknown>)[k] = typeof v === 'string' && v ? v : base[k]
  }
  salvo = JSON.stringify(form)
}

onMounted(async () => {
  if (!http) {
    carregando.value = false
    return
  }
  try {
    aplicar(await api.get<Record<string, unknown>>('/api/gestao/site'))
  } catch (e) {
    erroCarga.value = paraFalha(e).erro || 'Não foi possível carregar o site.'
  } finally {
    carregando.value = false
  }
})

const alterado = computed(() => JSON.stringify(form) !== salvo)

const whats = usePhoneInput(toRef(form, 'whatsapp'), 'whatsapp')
const fone = usePhoneInput(toRef(form, 'phone'), 'br')

/**
 * A prévia é o COMPONENTE do site (`AppHeader`, `Hero`, `AppFooter`) recebendo o tenant com o formulário por
 * cima, e não uma maquete: o que a pessoa vê aqui é o que o CSS do site desenha. Os campos vazios viram `null`,
 * que é como o banco os guarda e como os componentes decidem o que esconder.
 */
const vazioNulo = (v: string) => (v.trim() ? v.trim() : null)
const previa = computed<Tenant | null>(() =>
  tenant.value
    ? {
        ...tenant.value,
        siteTheme: form.siteTheme,
        headerStyle: form.headerStyle,
        logoUrl: vazioNulo(form.logoUrl),
        logoDarkUrl: vazioNulo(form.logoDarkUrl),
        heroTitle: vazioNulo(form.heroTitle),
        heroSubtitle: vazioNulo(form.heroSubtitle),
        heroImage: vazioNulo(form.heroImage),
        heroImagePosition: form.heroImagePosition,
        heroCtaLabel: vazioNulo(form.heroCtaLabel),
        heroCtaHref: vazioNulo(form.heroCtaHref),
        whatsapp: vazioNulo(form.whatsapp),
        phone: vazioNulo(form.phone),
        email: vazioNulo(form.email),
        city: vazioNulo(form.city),
        state: vazioNulo(form.state),
        instagram: vazioNulo(form.instagram),
        footerText: vazioNulo(form.footerText),
      }
    : null,
)

/**
 * O painel redefine --brand, --ink etc. para o tema preto e amarelo (`.gestao-tema`), e os componentes do site
 * leem essas mesmas variáveis. Sem refazê-las aqui a prévia sairia com a cor do painel e não com a da marca.
 * Valores = o :root do main.css, com a cor da marca da imobiliária por cima.
 */
const varsDaVitrine = computed(() => {
  const brand = safeBrandColor(tenant.value?.brandPrimary)
  const accent = safeBrandColor(tenant.value?.brandAccent)
  return {
    colorScheme: 'light', color: '#14161a',
    '--paper': '#ffffff', '--surface': '#f3f5f2', '--ink': '#14161a', '--ink-soft': '#4b515a',
    '--line': '#e2e5e1', '--line-2': '#cfd4ce',
    '--brand': brand, '--accent': accent,
    '--brand-2': `color-mix(in srgb, ${brand} 88%, white)`,
    '--brand-ghost': `color-mix(in srgb, ${brand} 10%, white)`,
  } as Record<string, string>
})

// --- envio de imagens ---------------------------------------------------------------------------

type Alvo = 'logo' | 'logo-escura' | 'favicon' | 'hero'
const CAMPO_DO_ALVO: Record<Alvo, 'logoUrl' | 'logoDarkUrl' | 'faviconUrl' | 'heroImage'> = {
  logo: 'logoUrl', 'logo-escura': 'logoDarkUrl', favicon: 'faviconUrl', hero: 'heroImage',
}
const MAIOR_LADO: Record<Alvo, number> = { logo: 256, 'logo-escura': 256, favicon: 128, hero: IMAGE_SIZE_LG }
const enviando = ref<Alvo | null>(null)

const blobParaDataUrl = (b: Blob) =>
  new Promise<string>((ok, falha) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.onerror = () => falha(r.error)
    r.readAsDataURL(b)
  })

async function enviar(alvo: Alvo, e: Event) {
  const input = e.target as HTMLInputElement
  const arquivo = input.files?.[0]
  input.value = ''
  if (!arquivo) return
  // SVG e HEIC o canvas não abre, e o servidor não aceita SVG (script dentro de imagem num bucket público).
  if (!isResizableImage(arquivo)) {
    toast.error('Use uma imagem PNG, JPG ou WebP.')
    return
  }
  enviando.value = alvo
  try {
    // Logo e ícone caem para PNG, não JPEG: o fundo transparente viraria preto.
    const img = await resizeForUpload(arquivo, MAIOR_LADO[alvo], alvo === 'hero' ? 'image/jpeg' : 'image/png')
    const r = await api.post<{ url: string }>('/api/gestao/site/imagem', { alvo, url: await blobParaDataUrl(img.blob) })
    form[CAMPO_DO_ALVO[alvo]] = r.url
  } catch (err) {
    toast.error(paraFalha(err).erro || 'Não foi possível enviar a imagem. Tente de novo.')
  } finally {
    enviando.value = null
  }
}

// --- salvar -------------------------------------------------------------------------------------

async function salvar() {
  salvando.value = true
  erro.value = ''
  try {
    const corpo: Record<string, unknown> = {}
    for (const k of CAMPOS_SITE) {
      if (!(k in form)) continue
      const v = (form as Record<string, unknown>)[k]
      corpo[k] = typeof v === 'string' && !v.trim() ? null : v
    }
    await api.put('/api/gestao/site', corpo as DadosSite)
    // O tenant global alimenta o site e a barra do painel: atualizar aqui evita voltar ao valor antigo até o F5.
    if (tenant.value) tenant.value = { ...tenant.value, ...(previa.value as Tenant) }
    salvo = JSON.stringify(form)
    toast.success('Site salvo. As mudanças chegam aos visitantes em até 1 minuto.')
  } catch (e) {
    erro.value = paraFalha(e).erro || 'Não foi possível salvar o site.'
  } finally {
    salvando.value = false
  }
}

const POSICOES: [HeroImagePosition, string][] = [['right', 'Foto à direita'], ['left', 'Foto à esquerda'], ['background', 'Foto de fundo']]

const campo =
  'min-h-11 w-full rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-3 text-[length:var(--fs-ui)] text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--brand)]'
const rotulo = '[display:grid] gap-1 text-[length:var(--fs-label)] font-semibold'
const card = 'rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4 shadow-[0_1px_2px_rgba(20,22,26,0.05)] md:p-5'
const botao =
  'min-h-10 cursor-pointer rounded-[10px] border border-[var(--line-2)] bg-[var(--paper)] px-4 text-[length:var(--fs-label)] font-bold hover:bg-[var(--paper-2)] disabled:cursor-not-allowed disabled:opacity-50'
</script>

<template>
  <div class="flex flex-col gap-4" data-testid="site-pagina">
    <header>
      <h1 class="m-0 text-[length:var(--fs-title)] leading-tight font-bold">Site</h1>
      <p class="mt-1 text-[var(--ink-soft)]">
        Aparência, logos, destaque da página inicial, contato e rodapé. A prévia ao lado usa o próprio site, com o que você está digitando.
      </p>
    </header>

    <p v-if="!http" class="m-0 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4 text-[var(--ink-soft)]" data-testid="site-sem-backend">
      Esta tela edita o site de verdade e só funciona com o painel ligado ao servidor.
    </p>
    <p v-else-if="carregando" class="m-0 text-[var(--ink-soft)]">Carregando…</p>
    <p v-else-if="erroCarga" role="alert" class="m-0 font-semibold text-[var(--danger)]" data-testid="site-erro-carga">{{ erroCarga }}</p>

    <div v-else class="[display:grid] gap-4 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <form class="flex flex-col gap-4" novalidate @submit.prevent="salvar">
        <section :class="card" aria-labelledby="site-aparencia">
          <h2 id="site-aparencia" class="m-0 mb-3 text-[length:var(--fs-title-sm)] font-bold">Aparência</h2>
          <div class="[display:grid] gap-3">
            <label :class="rotulo">Tema
              <select v-model="form.siteTheme" :class="campo" data-testid="site-tema">
                <option v-for="t in SITE_THEMES" :key="t" :value="t">{{ SITE_THEME_LABELS[t] }}</option>
              </select>
            </label>
            <label :class="rotulo">Cabeçalho
              <select v-model="form.headerStyle" :class="campo" data-testid="site-cabecalho">
                <option v-for="h in HEADER_STYLES" :key="h" :value="h">{{ HEADER_STYLE_LABELS[h] }}</option>
              </select>
            </label>
          </div>
          <p class="m-0 mt-3 text-[length:var(--fs-caption)] text-[var(--ink-soft)]">
            O layout das páginas (Vitrine, Editorial, Portal) continua em Configurações.
          </p>
        </section>

        <section :class="card" aria-labelledby="site-logos">
          <h2 id="site-logos" class="m-0 mb-1 text-[length:var(--fs-title-sm)] font-bold">Logos</h2>
          <p class="m-0 mb-3 text-[length:var(--fs-caption)] text-[var(--ink-soft)]">
            PNG com fundo transparente funciona melhor. A logo para fundo escuro é opcional: sem ela, o cabeçalho colorido e o rodapé usam a logo clara.
          </p>
          <div class="[display:grid] gap-4">
            <div v-for="l in ([
              { alvo: 'logo', campo: 'logoUrl', titulo: 'Para fundo claro', fundo: '#ffffff' },
              { alvo: 'logo-escura', campo: 'logoDarkUrl', titulo: 'Para fundo escuro (opcional)', fundo: '#14181c' },
              { alvo: 'favicon', campo: 'faviconUrl', titulo: 'Ícone da aba do navegador', fundo: '#ffffff' },
            ] as const)" :key="l.alvo" class="flex items-center gap-3">
              <span class="[display:grid] h-16 w-28 flex-none place-items-center overflow-hidden rounded-[10px] border border-[var(--line-2)]" :style="{ background: l.fundo }">
                <img v-if="form[l.campo]" :src="form[l.campo]" :alt="`Prévia: ${l.titulo}`" class="max-h-full max-w-full object-contain" />
                <span v-else class="px-2 text-center text-[length:var(--fs-caption)]" :style="{ color: l.fundo === '#ffffff' ? '#71717a' : '#a1a1aa' }">sem imagem</span>
              </span>
              <div class="flex flex-col gap-1.5">
                <strong class="text-[length:var(--fs-label)]">{{ l.titulo }}</strong>
                <div class="flex flex-wrap gap-2">
                  <label :class="[botao, 'inline-flex items-center']" :aria-disabled="enviando !== null">
                    {{ enviando === l.alvo ? 'Enviando…' : form[l.campo] ? 'Trocar' : 'Enviar' }}
                    <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" :disabled="enviando !== null" :data-testid="`site-envio-${l.alvo}`" @change="enviar(l.alvo, $event)" />
                  </label>
                  <button v-if="form[l.campo]" type="button" :class="botao" @click="form[l.campo] = ''">Remover</button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section :class="card" aria-labelledby="site-hero">
          <h2 id="site-hero" class="m-0 mb-3 text-[length:var(--fs-title-sm)] font-bold">Destaque da página inicial</h2>
          <div class="[display:grid] gap-3">
            <label :class="rotulo">Título
              <input v-model="form.heroTitle" :class="campo" maxlength="120" placeholder="Encontre o imóvel certo sem rodeios." data-testid="site-hero-titulo" />
            </label>
            <label :class="rotulo">Subtítulo
              <textarea v-model="form.heroSubtitle" :class="[campo, 'py-2']" rows="2" maxlength="240" />
            </label>
            <div class="flex items-center gap-3">
              <span class="[display:grid] h-16 w-28 flex-none place-items-center overflow-hidden rounded-[10px] border border-[var(--line-2)] bg-[var(--paper-2)]">
                <img v-if="form.heroImage" :src="form.heroImage" alt="Prévia da foto do destaque" class="h-full w-full object-cover" />
                <span v-else class="text-[length:var(--fs-caption)] text-[var(--ink-soft)]">sem foto</span>
              </span>
              <div class="flex flex-wrap gap-2">
                <label :class="[botao, 'inline-flex items-center']">
                  {{ enviando === 'hero' ? 'Enviando…' : form.heroImage ? 'Trocar foto' : 'Enviar foto' }}
                  <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" :disabled="enviando !== null" data-testid="site-envio-hero" @change="enviar('hero', $event)" />
                </label>
                <button v-if="form.heroImage" type="button" :class="botao" @click="form.heroImage = ''">Remover</button>
              </div>
            </div>
            <label v-if="form.heroImage" :class="rotulo">Posição da foto
              <select v-model="form.heroImagePosition" :class="campo">
                <option v-for="[v, r] in POSICOES" :key="v" :value="v">{{ r }}</option>
              </select>
            </label>
            <div class="[display:grid] gap-3 sm:grid-cols-2">
              <label :class="rotulo">Texto do botão
                <input v-model="form.heroCtaLabel" :class="campo" maxlength="40" />
              </label>
              <label :class="rotulo">Link do botão
                <input v-model="form.heroCtaHref" :class="campo" placeholder="/imoveis ou https://…" />
              </label>
            </div>
          </div>
        </section>

        <section :class="card" aria-labelledby="site-contato">
          <h2 id="site-contato" class="m-0 mb-3 text-[length:var(--fs-title-sm)] font-bold">Contato</h2>
          <div class="[display:grid] gap-3">
            <label :class="rotulo">WhatsApp
              <input :class="campo" inputmode="tel" :value="whats.display.value" data-testid="site-whatsapp" @input="whats.onInput" />
            </label>
            <label :class="rotulo">Telefone
              <input :class="campo" inputmode="tel" :value="fone.display.value" @input="fone.onInput" />
            </label>
            <label :class="rotulo">E-mail
              <input v-model="form.email" type="email" :class="campo" />
            </label>
            <div class="[display:grid] gap-3 sm:grid-cols-[1fr_5rem]">
              <label :class="rotulo">Cidade
                <input v-model="form.city" :class="campo" />
              </label>
              <label :class="rotulo">UF
                <input v-model="form.state" :class="campo" maxlength="2" />
              </label>
            </div>
            <label :class="rotulo">Instagram
              <input v-model="form.instagram" :class="campo" placeholder="@usuario ou link" />
            </label>
          </div>
        </section>

        <section :class="card" aria-labelledby="site-rodape">
          <h2 id="site-rodape" class="m-0 mb-3 text-[length:var(--fs-title-sm)] font-bold">Rodapé</h2>
          <label :class="rotulo">Texto de apresentação
            <textarea v-model="form.footerText" :class="[campo, 'py-2']" rows="3" maxlength="300" />
          </label>
        </section>

        <p v-if="erro" role="alert" class="m-0 font-semibold text-[var(--danger)]" data-testid="site-erro">{{ erro }}</p>
        <div class="sticky bottom-0 -mx-1 flex items-center gap-3 bg-[var(--surface)] px-1 py-2">
          <button
            type="submit"
            class="min-h-11 cursor-pointer rounded-[10px] bg-[var(--gestao-amarelo)] px-5 font-bold text-[var(--brand)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            :disabled="salvando || !alterado"
            data-testid="site-salvar"
          >
            {{ salvando ? 'Salvando…' : 'Salvar site' }}
          </button>
          <span v-if="alterado" class="text-[length:var(--fs-caption)] text-[var(--ink-soft)]">Há alterações não salvas.</span>
        </div>
      </form>

      <!--
        Prévia: sticky para acompanhar a rolagem do formulário. `isolate` + `overflow-hidden` prendem o
        cabeçalho sticky do site dentro da moldura. Só a largura de desktop: as media queries do site
        respondem à largura da JANELA, não da moldura, então uma prévia «celular» estreita mostraria o menu
        de desktop e enganaria.
      -->
      <aside class="xl:sticky xl:top-4 xl:self-start" aria-label="Prévia do site" data-testid="site-previa">
        <div class="overflow-hidden rounded-xl border border-[var(--line)] shadow-[0_1px_2px_rgba(20,22,26,0.05)]">
          <div class="border-b border-[var(--line)] bg-[var(--paper)] px-3 py-2 text-[length:var(--fs-caption)] font-semibold text-[var(--ink-soft)]">
            Prévia · não publicado até salvar
          </div>
          <div
            class="pointer-events-none relative isolate max-h-[78vh] select-none overflow-y-auto"
            :data-tema="form.siteTheme"
            :data-cabecalho="form.headerStyle"
            :style="varsDaVitrine"
            inert
          >
            <AppHeader :tenant="previa" />
            <Hero :tenant="previa" />
            <AppFooter :tenant="previa" />
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
