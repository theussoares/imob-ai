import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { COLUNAS_CONSULTA, quandoBrasil, toConsultaModel } from '~~/server/mappers/gestao-consulta'

describe('consulta: mapper e migration 0063', () => {
  test('a row vira o modelo do domínio, sem o uuid do autor, e a hora sai no fuso do painel', () => {
    const m = toConsultaModel({
      id: 'C-0001', documento_mascarado: '529.***.***-25', tipo: 'cpf', finalidade: 'Venda', contrato_id: null,
      ator_nome: 'Ana', ator_user_id: 'segredo', situacao: 'sem-restricoes', score: 700, restricoes: [], quando: '2026-11-17T01:30:00Z',
    })
    expect(m).toMatchObject({ quem: 'Ana', quando: '16/11/2026 21:30', simulada: true })
    expect(JSON.stringify(m)).not.toContain('segredo')
    expect(quandoBrasil('2026-01-01T03:00:00Z')).toBe('31/12/2025 23:00')
  })

  test('a tabela não tem coluna para o documento inteiro e o check exige a máscara', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase/migrations/0063_gestao_consultas.sql'), 'utf8').replace(/--.*$/gm, '')
    expect(sql).not.toMatch(/\b(documento|cpf|cnpj)\s+text\b/i)
    expect(sql).toMatch(/documento_mascarado text not null\s+check/)
    expect(sql).toMatch(/revoke all on public\.gestao_consultas from anon, authenticated/)
  })

  test('consulta real: produto, status e cobrança chegam ao modelo; sem resultado quando não concluiu', () => {
    const m = toConsultaModel({
      id: 'C-0002', documento_mascarado: '529.***.***-25', tipo: 'cpf', finalidade: 'Locação', contrato_id: null,
      ator_nome: 'Ana', situacao: null, score: null, restricoes: [], quando: '2026-12-17T13:00:00Z',
      provedor: 'rede-busca', produto: 28, status: 'sem-dados', codigo_retorno: 811,
      mensagem_retorno: 'Documento não encontrado', faturavel: 'nao', expurgada_em: null,
    })
    expect(m).toMatchObject({ simulada: false, provedor: 'rede-busca', produto: 28, status: 'sem-dados', faturavel: 'nao', situacao: null, score: null, expurgada: false })
  })

  test('linha expurgada vira `expurgada: true`', () => {
    const m = toConsultaModel({
      id: 'C-0003', documento_mascarado: '529.***.***-25', tipo: 'cpf', finalidade: 'Locação', contrato_id: null,
      ator_nome: 'Ana', situacao: null, score: null, restricoes: [], quando: '2026-01-01T13:00:00Z',
      provedor: 'rede-busca', produto: 29, status: 'concluida', codigo_retorno: 0, mensagem_retorno: null,
      faturavel: 'sim', expurgada_em: '2026-07-02T03:00:00Z',
    })
    expect(m.expurgada).toBe(true)
  })

  test('linha antiga (simulada, defaults da 0076) continua lendo', () => {
    const m = toConsultaModel({
      id: 'C-0001', documento_mascarado: '529.***.***-25', tipo: 'cpf', finalidade: 'Venda', contrato_id: null,
      ator_nome: 'Ana', situacao: 'sem-restricoes', score: 700, restricoes: [{ fonte: 'SPC', credor: 'X', valor: 1, desde: '2025-01-15' }],
      quando: '2026-11-17T01:30:00Z', provedor: 'simulado', produto: null, status: 'concluida', codigo_retorno: null,
      mensagem_retorno: null, faturavel: null, expurgada_em: null,
    })
    expect(m).toMatchObject({ simulada: true, status: 'concluida', score: 700 })
  })

  test('`em-andamento` velho (função morreu no meio) chega à tela como não concluída, cobrança a conferir', () => {
    const row = {
      id: 'C-0004', documento_mascarado: '529.***.***-25', tipo: 'cpf', finalidade: 'Locação', contrato_id: null,
      ator_nome: 'Ana', situacao: null, score: null, restricoes: [], quando: '2026-12-17T13:00:00Z',
      provedor: 'rede-busca', produto: 28, status: 'em-andamento', codigo_retorno: null, mensagem_retorno: null,
      faturavel: null, expurgada_em: null,
    }
    expect(toConsultaModel(row, new Date('2026-12-17T13:01:01Z'))).toMatchObject({ status: 'nao-concluida', faturavel: 'indefinido' })
    expect(toConsultaModel(row, new Date('2026-12-17T13:00:30Z'))).toMatchObject({ status: 'em-andamento' })
  })

  test('a listagem nunca lê o XML cifrado nem o HMAC do documento', () => {
    expect(COLUNAS_CONSULTA).not.toMatch(/xml_cifrado|documento_hmac/)
    expect(COLUNAS_CONSULTA).toMatch(/\bstatus\b/)
    expect(COLUNAS_CONSULTA).toMatch(/\bfaturavel\b/)
  })

  test('0076: no máximo UMA reserva em andamento por documento e produto, garantido pelo banco', () => {
    // A checagem «já em andamento?» e o insert da reserva são idas separadas ao banco: duas abas
    // que intercalam passam as duas pela checagem e as duas pagam. Só um índice único fecha a
    // janela — o segundo insert cai em 23505 e vira 409, antes de chamar a Rede Busca.
    const sql = readFileSync(join(process.cwd(), 'supabase/migrations/0076_gestao_consulta_rede_busca.sql'), 'utf8').replace(/--.*$/gm, '')
    expect(sql).toMatch(
      /create unique index if not exists gestao_consultas_reserva_uidx\s+on public\.gestao_consultas \(tenant_id, produto, documento_hmac\)\s+where status = 'em-andamento'/,
    )
  })

  test('0076: impressão digital e XML cifrado, mas ainda nenhuma coluna com o documento inteiro', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase/migrations/0076_gestao_consulta_rede_busca.sql'), 'utf8').replace(/--.*$/gm, '')
    expect(sql).not.toMatch(/\b(documento|cpf|cnpj)\s+text\b/i)
    expect(sql).toMatch(/documento_hmac text/)
    expect(sql).toMatch(/xml_cifrado text/)
    expect(sql).toMatch(/create table if not exists public\.gestao_rede_busca_conta/)
    expect(sql).toMatch(/alter table public\.gestao_rede_busca_conta enable row level security/)
    expect(sql).toMatch(/revoke all on public\.gestao_rede_busca_conta from anon, authenticated/)
    for (const s of ['em-andamento', 'concluida', 'sem-dados', 'credencial-invalida', 'erro', 'nao-concluida']) expect(sql).toContain(`'${s}'`)
    // `concluida` exige situação. Score não: nem todo produto devolve pontuação.
    expect(sql).toMatch(/status = 'concluida' and situacao is not null\)/)
    expect(sql).not.toMatch(/score is not null/)
  })
})
