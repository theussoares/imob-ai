import type { NovoImovel } from './imoveis-acoes.ts'
import { temQuartos } from '~~/shared/models/property-type'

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
  // Trocar «Casa» por «Terreno» esconde estes campos sem apagar o valor. Salvar zera (`validarImovel`); sem zerar
  // aqui também, a IA receberia «3 quartos» como fato de um terreno.
  const comQuartos = !m.type || temQuartos(m.type)
  return {
    title: m.title,
    type: m.type,
    purpose: m.purpose,
    neighborhood: m.neighborhood,
    city: m.city,
    state: m.state,
    bedrooms: comQuartos ? m.bedrooms : 0,
    suites: comQuartos ? m.suites : 0,
    bathrooms: comQuartos ? m.bathrooms : 0,
    parking: comQuartos ? m.parking : 0,
    area: m.area,
    highStandard: m.highStandard,
    features: m.features,
    dicas,
    descricaoAtual: m.description,
    imagemUrl,
  }
}

/**
 * O que dizer quando a geração falha. A frase do servidor serve quando fala com a pessoa (cota, permissão,
 * campo longo demais); de 500 em diante ela fala com quem opera (nome de variável de ambiente), e o que a
 * pessoa precisa saber é que não perdeu o texto.
 */
export function mensagemDeFalha(status: number, erro: string): string {
  return status >= 500 ? 'A IA não respondeu agora. Sua descrição continua como estava: tente de novo em alguns minutos.' : erro
}

/** Resposta de `GET /api/gestao/recursos/descricao-ia`. Sem o recurso contratado vem só `ativo: false`. */
export type RecursoDescricaoIa =
  | { ativo: false }
  | { ativo: true; restantes: number; tom: 'sobrio' | 'caloroso' | 'alto_padrao' }
