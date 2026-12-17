import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * 0078: tentativas para o limite por IP. Guarda hash de IP, então o revoke de `authenticated` importa
 * (a anon key está no HTML de toda página). Lido como texto.
 */
const sql = readFileSync(join(process.cwd(), 'supabase', 'migrations', '0078_classificados_tentativas.sql'), 'utf8')
const semComentario = sql.replace(/--.*$/gm, '')
const comandos = semComentario.split(';').map((c) => c.replace(/\s+/g, ' ').trim().toLowerCase())

describe('migration 0078_classificados_tentativas', () => {
  test('tabela idempotente, RLS ligada e revoke de anon e authenticated', () => {
    expect(comandos.some((c) => c.startsWith('create table if not exists public.classificados_tentativas '))).toBe(true)
    expect(comandos).toContain('alter table public.classificados_tentativas enable row level security')
    expect(comandos).toContain('revoke all on public.classificados_tentativas from anon, authenticated')
  })

  test('nenhuma policy nem grant', () => {
    expect(semComentario).not.toMatch(/create policy/i)
    expect(semComentario).not.toMatch(/\bgrant\b/i)
  })

  test('ação restrita a cadastro, denuncia e recuperacao, tenant com cascade e índice do limite', () => {
    expect(sql).toMatch(/acao in \('cadastro', 'denuncia', 'recuperacao'\)/)
    expect(sql).toMatch(/tenant_id uuid not null references public\.tenants\(id\) on delete cascade/)
    expect(comandos.some((c) => c.includes('create index if not exists classificados_tentativas_limite_idx') && c.includes('(tenant_id, acao, ip_hash, created_at)'))).toBe(true)
  })

  test('não guarda dado pessoal: só tenant, ação, hash e data', () => {
    const corpo = comandos.find((c) => c.startsWith('create table'))!
    for (const proibido of ['email', 'nome', 'whatsapp', 'telefone', 'phone']) expect(corpo).not.toContain(proibido)
  })
})
