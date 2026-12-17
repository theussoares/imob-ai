import type { Anuncio, CamposAnuncio, SituacaoAnuncio } from '~~/shared/models/classificados'

/**
 * Regras puras do painel do anunciante (`/anunciar`). Moram aqui, e não nas telas, porque
 * são as que dão errado em silêncio: um `volta` mal filtrado vira redirect aberto, e um
 * rótulo trocado diz ao dono que o anúncio dele está no ar quando não está.
 */

/**
 * Destino depois do login. Só caminho interno do próprio painel: o `volta` vem da URL, e
 * aceitar qualquer coisa faria `/anunciar/entrar?volta=https://golpe.example` mandar a
 * pessoa, já logada e confiante, para fora. `//host` e `/\host` são lidos como outra origem
 * pelo navegador, por isso a barra seguinte também é conferida.
 */
export function voltaSegura(volta: unknown): string {
  const padrao = '/anunciar'
  if (typeof volta !== 'string') return padrao
  if (volta !== '/anunciar' && !volta.startsWith('/anunciar/') && !volta.startsWith('/anunciar?')) return padrao
  if (/[\\\s]/.test(volta) || volta.includes('//')) return padrao
  return volta
}

export const ROTULO_SITUACAO_ANUNCIO: Record<SituacaoAnuncio, string> = {
  em_analise: 'Em análise',
  recusado: 'Recusado',
  no_ar: 'No ar',
  fora_do_ar: 'Fora do ar',
  encerrado: 'Encerrado',
}

/** Frase de uma linha que explica o que cada situação significa para o dono e o que ele pode fazer. */
export function explicacaoDaSituacao(a: Pick<Anuncio, 'situacao' | 'encerramento'>): string {
  switch (a.situacao) {
    case 'em_analise':
      return 'Estamos conferindo o anúncio. Você recebe um e-mail quando ele for ao ar.'
    case 'recusado':
      return 'O anúncio não foi aprovado. Corrija o que está indicado e envie de novo.'
    case 'no_ar':
      return 'O anúncio está visível para quem procura imóveis.'
    case 'fora_do_ar':
      return 'O anúncio não aparece mais no site. Renove para voltar ao ar.'
    case 'encerrado':
      return a.encerramento === 'vendido'
        ? 'Imóvel vendido. Anúncio encerrado.'
        : a.encerramento === 'alugado'
          ? 'Imóvel alugado. Anúncio encerrado.'
          : 'Anúncio encerrado.'
  }
}

/** Dias inteiros (arredondado para cima) até a data; 0 se já passou ou não há data. */
export function diasAte(iso: string | null, agora: Date = new Date()): number {
  if (!iso) return 0
  const ms = Date.parse(iso) - agora.getTime()
  return ms > 0 ? Math.ceil(ms / 86_400_000) : 0
}

/**
 * Edição aguardando moderação de um anúncio que JÁ tem versão aprovada (`no_ar`/`fora_do_ar`), e só se mudou alguma
 * coisa. Olhar só a pendência não basta: o anúncio em análise também guarda as fotos como plano pendente, e a tela
 * dizia "o site mostra a versão aprovada" a quem nunca teve uma (B1).
 */
export function temAlteracaoEmAnalise(a: Pick<Anuncio, 'pendencia' | 'situacao'>): boolean {
  if (a.situacao !== 'no_ar' && a.situacao !== 'fora_do_ar') return false
  const p = a.pendencia
  return !!p && (Object.keys(p.campos).length > 0 || p.fotos !== null)
}

/** Só o que mudou em relação ao anúncio, para o PUT não mandar campo igual e criar pendência à toa. */
export function camposAlterados(atual: CamposAnuncio, novo: CamposAnuncio): Partial<CamposAnuncio> {
  const saida: Partial<CamposAnuncio> = {}
  for (const k of Object.keys(novo) as (keyof CamposAnuncio)[]) {
    if (novo[k] !== atual[k]) (saida as Record<string, unknown>)[k] = novo[k]
  }
  return saida
}

/** Campos que, num anúncio no ar, só entram depois da moderação (tudo, menos o preço). */
export const CAMPOS_COM_MODERACAO_NOTA = 'Preço muda na hora. Os demais campos e as fotos passam por conferência antes de aparecer no site.'

/**
 * Link de confirmação de e-mail do cadastro (`/anunciar/confirmar?token_hash=…&type=signup`).
 *
 * Não reaproveita `credencialDaUrl`: aquela lista fechada de tipos (convite, recuperação, magic link) recusa
 * `signup` de propósito, como link adulterado, e alargá-la mudaria o que as telas de definir senha do painel e da
 * Área do Cliente aceitam. `email` entra porque é o nome que versões novas do GoTrue dão ao mesmo tipo.
 */
export function confirmacaoDaUrl(href: string): { tokenHash: string; otp: 'signup' | 'email' } | null {
  try {
    const url = new URL(href)
    const tokenHash = url.searchParams.get('token_hash')
    const tipo = url.searchParams.get('type')
    if (tokenHash && (tipo === 'signup' || tipo === 'email')) return { tokenHash, otp: tipo }
  } catch {
    /* URL inválida cai em "link inválido" */
  }
  return null
}

/** Ação que o e-mail diário pede (`?acao=renovar|encerrar`); qualquer outra coisa é ignorada, nunca executada. */
export function acaoDoEmail(valor: unknown): 'renovar' | 'encerrar' | null {
  return valor === 'renovar' || valor === 'encerrar' ? valor : null
}
