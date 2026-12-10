import { describe, expect, test } from 'vitest'
import type { EventoVistoria, MidiaVistoria, VistoriaModulo } from '~~/layers/gestao/domain/types'
import { laudoPadrao } from '~~/layers/gestao/domain/vistoria-modelo'
import { resumoVistoriaParaPortal, vistoriaParaPortal } from '~~/server/mappers/portal-vistoria.mapper'

/**
 * Guardrail do payload de vistoria da Área do Cliente: LISTA FECHADA de chaves por papel.
 *
 * A vistoria do gestão carrega o que o cliente não pode ver: `vistoriadorId` (o vistoriador pode ser terceiro
 * contratado), `emailEnviadoEm`, e nos eventos e mídias o autor, o caminho no bucket e o `dados` cru do jsonb.
 * O proprietário, pela spec, vê o laudo e a situação, mas não a contestação. O fiador não recebe vistoria.
 *
 * Uma chave nova no payload faz este teste cair: entrar na lista é um ato consciente que aparece na revisão,
 * como `SELECT_ALL_PERMITIDO` em `public-payload-guardrail.test.ts`. O teste não confere só as chaves de cima:
 * varre o JSON inteiro atrás de chaves e VALORES proibidos, porque o vazamento costuma vir aninhado (um `ator`
 * dentro de um evento, um `cpf` esquecido no `dados`).
 */

const VISTORIADOR = '40000000-0000-4000-8000-000000000001'
const INQ = '50000000-0000-4000-8000-000000000001'
const OUTRO_INQ = '50000000-0000-4000-8000-000000000003'
const CPF_FICTICIO = '000.000.000-00'
const TEXTO_CONTESTACAO = 'Texto ficticio da contestacao'
let n = 0
const id = () => `90000000-0000-4000-8000-${String(++n).padStart(12, '0')}`

const v: VistoriaModulo = {
  id: id(),
  locacaoId: 'L-2026-0001',
  tipo: 'saida',
  estado: 'contestada',
  vistoriadorId: VISTORIADOR,
  publicadaEm: '2026-12-01T10:00:00.000Z',
  emailEnviadoEm: '2026-12-01T10:00:05.000Z',
  prazoAte: '2026-12-06T10:00:05.000Z',
  origemId: null,
  entradaId: id(),
  laudo: laudoPadrao(id),
  adendos: [],
  criadaEm: '2026-11-30T10:00:00.000Z',
}
const item = v.laudo.ambientes[0]!.itens[0]!.id
v.adendos = [{ id: id(), numero: 1, publicadoEm: '2026-12-02T10:00:00.000Z', correcoes: [{ itemId: item, campos: { observacao: 'corrigido' } }] }]

const midia = (o: Partial<MidiaVistoria>): MidiaVistoria => ({
  id: id(), vistoriaId: v.id, locacaoId: v.locacaoId, alvoTipo: 'item', alvoId: item, tipo: 'foto', storagePath: `t/${v.id}/x.jpg`,
  mime: 'image/jpeg', tamanho: 10, sha256: 'a'.repeat(64), capturadaEm: null, recebidaEm: '2026-12-01T10:00:00.000Z',
  enviadoPor: { tipo: 'membro', id: VISTORIADOR }, confirmada: true, ...o,
})
const midias = [
  midia({}),
  midia({ alvoTipo: 'adendo' }),
  midia({ alvoTipo: 'contestacao', enviadoPor: { tipo: 'portal_user', id: INQ } }),
  midia({ alvoTipo: 'contestacao', enviadoPor: { tipo: 'portal_user', id: OUTRO_INQ } }),
  midia({ alvoTipo: 'ocorrencia', vistoriaId: null, enviadoPor: { tipo: 'portal_user', id: INQ } }),
]
const evento = (tipo: string, dados: Record<string, unknown> = {}): EventoVistoria => ({
  id: id(), vistoriaId: v.id, locacaoId: v.locacaoId, tipo, ator: { tipo: 'portal_user', id: INQ, nome: 'Cliente Ficticio' }, dados, criadoEm: '2026-12-02T12:00:00.000Z',
})
const eventos = [
  { ...evento('criada', { vistoriadorId: VISTORIADOR }), ator: { tipo: 'membro' as const, id: VISTORIADOR, nome: 'Vistoriador Ficticio' } },
  evento('aberta_pelo_inquilino'),
  // `cpf` e `email` simulam um campo que alguém passe a gravar no jsonb sem rever o portal.
  evento('contestada', { itens: [{ itemId: item, texto: TEXTO_CONTESTACAO, midiaIds: [], cpf: CPF_FICTICIO }], email: 'cliente@exemplo.test' }),
]

const montar = (papel: 'inquilino' | 'proprietario') =>
  vistoriaParaPortal(v, papel, { endereco: 'Rua Exemplo, 1', entrada: undefined, midias, eventos, portalUserId: INQ, podeResponder: false, agora: new Date('2026-12-03T00:00:00Z') })

// `integridade` (L5): o SHA-256 do laudo e dos adendos, gravado pelo banco no evento de publicação. É o selo que o
// laudo impresso mostra, para quem recebeu conferir que o texto não mudou; não identifica ninguém.
const COMUNS = ['adendos', 'desfecho', 'estado', 'id', 'imovel', 'integridade', 'laudo', 'locacaoId', 'midias', 'original', 'papel', 'prazoAte', 'publicadaEm', 'tipo']
const CHAVES = {
  inquilino: [...COMUNS, 'contestacao', 'podeResponder'].sort(),
  proprietario: [...COMUNS].sort(),
  midia: ['alvoId', 'alvoTipo', 'capturadaEm', 'id', 'sha256', 'tipo'],
  resumo: ['estado', 'id', 'prazoAte', 'publicadaEm', 'tipo'],
  contestacao: ['enviadaEm', 'itens'],
  itemContestado: ['itemId', 'midiaIds', 'texto'],
}

/** Chaves que não podem aparecer em nenhum nível do JSON, em nenhum papel. */
const PROIBIDAS = [
  'vistoriadorId', 'emailEnviadoEm', 'storagePath', 'enviadoPor', 'ator', 'dados', 'eventos', 'ocorrencias', 'contestacoes',
  'portalUserId', 'recebidaEm', 'mime', 'tamanho', 'cpf', 'email', 'telefone', 'criadaEm', 'origemId', 'entradaId',
]

function chavesEmQualquerNivel(x: unknown, acc = new Set<string>()): Set<string> {
  if (Array.isArray(x)) x.forEach((y) => chavesEmQualquerNivel(y, acc))
  else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) { acc.add(k); chavesEmQualquerNivel(y, acc) }
  return acc
}
const chaves = (o: object) => Object.keys(o).sort()

describe('payload de vistoria da Área do Cliente: lista fechada', () => {
  test.each(['inquilino', 'proprietario'] as const)('%s: chaves de cima exatamente as da lista', (papel) => {
    expect(chaves(montar(papel))).toEqual(CHAVES[papel])
  })

  test.each(['inquilino', 'proprietario'] as const)('%s: nenhuma chave proibida em nenhum nível', (papel) => {
    const achadas = [...chavesEmQualquerNivel(montar(papel))].filter((k) => PROIBIDAS.includes(k))
    expect(achadas).toEqual([])
  })

  test.each(['inquilino', 'proprietario'] as const)('%s: nem o id do vistoriador, nem o CPF, nem o e-mail como valor', (papel) => {
    const json = JSON.stringify(montar(papel))
    for (const valor of [VISTORIADOR, CPF_FICTICIO, 'cliente@exemplo.test', OUTRO_INQ, INQ]) expect(json).not.toContain(valor)
  })

  test('mídia, contestação e item contestado: chaves fechadas', () => {
    const r = montar('inquilino')
    for (const m of r.midias) expect(chaves(m)).toEqual(CHAVES.midia)
    if (r.papel !== 'inquilino' || !r.contestacao) throw new Error('esperava contestação do inquilino')
    expect(chaves(r.contestacao)).toEqual(CHAVES.contestacao)
    for (const i of r.contestacao.itens) expect(chaves(i)).toEqual(CHAVES.itemContestado)
  })

  test('resumo da lista: chaves fechadas', () => {
    expect(chaves(resumoVistoriaParaPortal(v, new Date()))).toEqual(CHAVES.resumo)
  })

  test('proprietário: sem o texto da contestação e sem a foto dela; ocorrência e foto de outro inquilino para ninguém', () => {
    const prop = montar('proprietario')
    expect(JSON.stringify(prop)).not.toContain(TEXTO_CONTESTACAO)
    expect(prop.midias.map((m) => m.alvoTipo)).toEqual(['item', 'adendo'])
    const inq = montar('inquilino')
    expect(inq.midias.map((m) => m.alvoTipo)).toEqual(['item', 'adendo', 'contestacao'])
    expect(inq.midias.map((m) => m.id)).toEqual(midias.slice(0, 3).map((m) => m.id))
  })
})
