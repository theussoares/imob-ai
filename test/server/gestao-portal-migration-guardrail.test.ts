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

  test('FK composta para a locação, com cascade, e FK para o usuário do portal', () => {
    expect(SQL).toMatch(
      /foreign key \(tenant_id, locacao_id\) references public\.gestao_locacoes \(tenant_id, id\) on delete cascade/,
    )
    expect(SQL).toMatch(/portal_user_id uuid not null references public\.portal_users\(id\) on delete cascade/)
    expect(SQL).toMatch(/tenant_id uuid not null references public\.tenants\(id\) on delete cascade/)
  })

  test('vínculo só aceita usuário do portal do mesmo tenant (FK composta + unique index)', () => {
    expect(SQL).toMatch(
      /foreign key \(tenant_id, portal_user_id\) references public\.portal_users \(tenant_id, id\) on delete cascade/,
    )
    expect(SQL).toMatch(/create unique index if not exists \w+ on public\.portal_users \(tenant_id, id\)/)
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

  test('rollback existe e desfaz tabela e colunas', () => {
    const rb = readFileSync(join(DIR, 'rollback', '0065_rollback.sql'), 'utf8')
    expect(rb).toMatch(/drop table if exists public\.gestao_portal_vinculos/)
    expect(rb).toMatch(/drop column if exists visivel_cliente/)
    expect(rb).toMatch(/drop column if exists encerrada_em/)
    expect(rb).toMatch(/drop index if exists public\.portal_users_tenant_id_id_idx/)
  })
})
