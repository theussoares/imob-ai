import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * O vínculo decide qual locação o cliente enxerga no portal: uma trava frouxa aqui
 * mostra contrato de um inquilino a outro. Lê o SQL SEM comentários, porque comentar
 * o `revoke` é a mutação mais barata e, lida com comentário, passaria verde.
 */
const DIR = join(process.cwd(), 'supabase', 'migrations')
const SQL = readFileSync(join(DIR, '0065_gestao_portal.sql'), 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')

describe('0065 — vínculos do portal com a locação do gestão', () => {
  test('tabela: RLS ligada, revoke de anon e authenticated, nenhuma policy nem grant', () => {
    expect(SQL).toMatch(/alter table public\.gestao_portal_vinculos enable row level security/)
    expect(SQL).toMatch(/revoke all on public\.gestao_portal_vinculos from anon, authenticated/)
    expect(SQL).not.toMatch(/create policy/)
    expect(SQL).not.toMatch(/grant\s/i)
  })

  test('uma pessoa da locação, um acesso: unique (tenant_id, locacao_id, pessoa_ref)', () => {
    expect(SQL).toMatch(/unique \(tenant_id, locacao_id, pessoa_ref\)/)
  })

  test('FK composta para a locação, com cascade', () => {
    expect(SQL).toMatch(
      /foreign key \(tenant_id, locacao_id\) references public\.gestao_locacoes \(tenant_id, id\) on delete cascade/,
    )
    expect(SQL).toMatch(/portal_user_id uuid not null,/)
    expect(SQL).toMatch(/tenant_id uuid not null references public\.tenants\(id\) on delete cascade/)
  })

  test('vínculo só aceita usuário do portal do mesmo tenant (FK composta + unique index)', () => {
    expect(SQL).toMatch(
      /foreign key \(tenant_id, portal_user_id\) references public\.portal_users \(tenant_id, id\) on delete cascade/,
    )
    // Reusa o unique da 0041: a 0065 não pode criar um segundo, equivalente, em portal_users.
    expect(SQL).not.toMatch(/create (unique )?index[^;]*on public\.portal_users/)
    const s41 = readFileSync(join(DIR, '0041_modelo_financeiro.sql'), 'utf8').replace(/--[^\n]*/g, '').replace(/\s+/g, ' ')
    expect(s41).toMatch(/create unique index if not exists portal_users_id_tenant_idx on public\.portal_users \(id, tenant_id\)/)
    expect(SQL).not.toMatch(/references public\.portal_users\(id\)/)
  })

  test('papel e pessoa_ref coerentes entre si', () => {
    expect(SQL).toMatch(
      /check \( \(papel = 'inquilino' and pessoa_ref = 'locatario'\) or \(papel = 'proprietario' and pessoa_ref = 'locador'\) or \(papel = 'fiador' and pessoa_ref like 'fiador:%'\) \)/,
    )
  })

  test('papel e pessoa_ref fechados por check', () => {
    expect(SQL).toMatch(/check \(papel in \('inquilino', 'proprietario', 'fiador'\)\)/)
    expect(SQL).toMatch(/check \(pessoa_ref ~ '\^\(locatario\|locador\|fiador:\[0-2\]\)\$'\)/)
  })

  test('idempotente: toda criação de tabela, coluna e índice tem if not exists', () => {
    const criacoes = SQL.match(/create (unique )?(table|index)\s+(?!if not exists)/gi) ?? []
    expect(criacoes).toEqual([])
    const colunas = SQL.match(/add column\s+(?!if not exists)/gi) ?? []
    expect(colunas).toEqual([])
    expect(SQL).toMatch(/add column if not exists visivel_cliente boolean not null default false/)
    expect(SQL).toMatch(/add column if not exists encerrada_em date/)
  })

  test('índices: por usuário do portal e parcial de encerradas', () => {
    expect(SQL).toMatch(/on public\.gestao_portal_vinculos \(tenant_id, portal_user_id\)/)
    expect(SQL).toMatch(/on public\.gestao_locacoes \(tenant_id, encerrada_em\) where encerrada_em is not null/)
  })

  // Sem o backfill, locação encerrada antes da coluna fica com `encerrada_em` null até ser regravada, e o cron
  // de retenção — que filtra pela coluna — nunca revoga o acesso nem expurga os dados dela.
  test('backfill de encerrada_em a partir de dados, idempotente e sem derrubar a migration por data fora do formato', () => {
    const backfill = SQL.match(/update public\.gestao_locacoes set encerrada_em = [^;]*;/)?.[0] ?? ''
    expect(backfill).toMatch(/where[^;]*encerrada_em is null/)
    expect(SQL).toMatch(/select [^;]*dados->>'encerradaEm'[^;]* from public\.gestao_locacoes where encerrada_em is null/)
    // Só converte o que casa com aaaa-mm-dd; o resto fica null em vez de abortar a migration inteira.
    expect(SQL).toMatch(/dados->>'encerradaEm' ~ '\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$'/)
    // E data no formato mas impossível (31/02) também não aborta.
    expect(SQL).toMatch(/exception when (datetime_field_overflow|invalid_datetime_format)/)
    // Depois de criar a coluna, senão o update não tem onde escrever.
    expect(SQL.indexOf('add column if not exists encerrada_em')).toBeLessThan(SQL.indexOf(backfill))
  })

  test('rollback existe e desfaz tabela e colunas', () => {
    const rb = readFileSync(join(DIR, 'rollback', '0065_rollback.sql'), 'utf8')
    expect(rb).toMatch(/drop table if exists public\.gestao_portal_vinculos/)
    expect(rb).toMatch(/drop column if exists visivel_cliente/)
    expect(rb).toMatch(/drop column if exists encerrada_em/)
    expect(rb.replace(/--[^\n]*/g, '')).not.toMatch(/drop index[^;]*portal_users/)
  })
})
