import type { NovoImovel } from './imoveis-acoes.ts'

/**
 * O que o formulário precisa ter preenchido para a IA ter do que falar. Espelha as exigências do servidor
 * (`sanitizarEntradaDescricao`: título, tipo e finalidade); checar aqui evita gastar uma geração da cota — o
 * servidor recusa antes da reserva, mas a ida e volta e a mensagem em inglês do 422 não ajudam ninguém.
 */
export function faltaParaGerar(m: Pick<NovoImovel, 'title' | 'type' | 'purpose'>): string | null {
  if (!m.title.trim()) return 'Preencha o título do anúncio para a IA ter o que descrever.'
  if (!m.type) return 'Escolha o tipo do imóvel.'
  if (!m.purpose) return 'Escolha se o imóvel é para venda ou aluguel.'
  return null
}

/**
 * Corpo do POST de geração, montado campo a campo. Fica de fora, de propósito, tudo o que é interno (dono,
 * telefone do dono, localização, corretor): o servidor também monta a entrada chave por chave, mas o que nunca
 * sai do navegador não precisa ser barrado depois.
 *
 * `descricaoAtual` é o que liga o modo reescrita: sem parâmetro de modo, não há dois lugares para a mesma
 * informação discordar.
 */
export function corpoGeracaoDescricao(m: NovoImovel, dicas: string, imagemUrl: string | null) {
  return {
    title: m.title,
    type: m.type,
    purpose: m.purpose,
    neighborhood: m.neighborhood,
    city: m.city,
    state: m.state,
    bedrooms: m.bedrooms,
    suites: m.suites,
    bathrooms: m.bathrooms,
    parking: m.parking,
    area: m.area,
    highStandard: m.highStandard,
    features: m.features,
    dicas,
    descricaoAtual: m.description,
    imagemUrl,
  }
}

/** Resposta de `GET /api/gestao/recursos/descricao-ia`. Sem o recurso contratado vem só `ativo: false`. */
export type RecursoDescricaoIa =
  | { ativo: false }
  | { ativo: true; restantes: number; tom: 'sobrio' | 'caloroso' | 'alto_padrao' }
