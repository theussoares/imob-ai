import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { EVENTOS } from '~~/shared/models/classificados'

/**
 * 0077: rastreio sem cookie. As tabelas guardam hash de visitante; sem o revoke de `authenticated`
 * qualquer login leria o funil pelo /rest/v1. Lido como texto.
 */
const sql = readFileSync(join(process.cwd(), 'supabase', 'migrations', '0077_classificados_rastreio.sql'), 'utf8')
const semComentario = sql.replace(/--.*$/gm, '')
const comandos = semComentario.split(';').map((c) => c.replace(/\s+/g, ' ').trim().toLowerCase())

const TABELAS = ['classificados_sal', 'classificados_eventos', 'classificados_aparicoes', 'classificados_encerrados']

describe('migration 0077_classificados_rastreio', () => {
  test.each(TABELAS)('%s: criada idempotente, RLS ligada e revoke de anon e authenticated', (t) => {
    expect(comandos.some((c) => c.startsWith(`create table if not exists public.${t} `))).toBe(true)
    expect(comandos).toContain(`alter table public.${t} enable row level security`)
    expect(comandos).toContain(`revoke all on public.${t} from anon, authenticated`)
  })

  test('nenhuma policy; o único grant é o execute da rpc para a service_role', () => {
    expect(semComentario).not.toMatch(/create policy/i)
    const grants = comandos.filter((c) => /\bgrant\b/.test(c) && !c.startsWith('revoke'))
    expect(grants).toHaveLength(1)
    expect(grants[0]).toMatch(/^grant execute on function public\.classificados_somar_aparicoes\(uuid, date, uuid\[\]\) to service_role$/)
  })

  test('o sal é da plataforma: sem tenant_id', () => {
    const c = comandos.find((x) => x.startsWith('create table if not exists public.classificados_sal '))!
    expect(c).not.toContain('tenant_id')
  })

  test('o CHECK de tipo bate com EVENTOS', () => {
    const c = comandos.find((x) => x.includes('classificados_eventos_tipo_check'))!
    const valores = c.match(/tipo in \(([^)]*)\)/)![1]!.split(',').map((v) => v.trim().replace(/'/g, ''))
    expect(valores).toEqual([...EVENTOS])
  })

  test('a deduplicação é índice único parcial só de abertura e clique_whatsapp', () => {
    const c = comandos.find((x) => x.includes('create unique index if not exists classificados_eventos_dedup_idx'))!
    expect(c).toContain('(tenant_id, tipo, property_id, visitante, dia)'.toLowerCase())
    expect(c).toContain("where tipo in ('abertura', 'clique_whatsapp')")
  })

  test('chave_ip existe, com índice por tenant e tempo para o limite por IP', () => {
    const c = comandos.find((x) => x.startsWith('create table if not exists public.classificados_eventos '))!
    expect(c).toMatch(/\bchave_ip text\b/)
    expect(comandos.some((x) => x.includes('create index if not exists classificados_eventos_tenant_chave_ip_idx') && x.includes('(tenant_id, chave_ip, created_at)'))).toBe(true)
  })

  test('a rpc é security definer, com search_path fixo, restrita ao tenant e fechada a anon/authenticated', () => {
    const f = comandos.find((x) => x.includes('create or replace function public.classificados_somar_aparicoes'))!
    expect(f).toContain('security definer')
    expect(f).toContain('set search_path = public')
    expect(f).toContain('p.tenant_id = p_tenant')
    expect(f).toContain('on conflict (property_id, dia) do update')
    expect(comandos).toContain(
      'revoke execute on function public.classificados_somar_aparicoes(uuid, date, uuid[]) from public, anon, authenticated',
    )
  })
})
