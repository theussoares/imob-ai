import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { MOTIVOS_DENUNCIA } from '~~/shared/models/classificados'

/**
 * 0076: classificados. O anunciante loga no mesmo pool do Auth, então o papel `authenticated` dele
 * existe: sem o revoke, leria WhatsApp e e-mail dos outros pelo /rest/v1. Lido como texto.
 */
const sql = readFileSync(join(process.cwd(), 'supabase', 'migrations', '0076_classificados.sql'), 'utf8')
const semComentario = sql.replace(/--.*$/gm, '')
const comandos = semComentario.split(';').map((c) => c.replace(/\s+/g, ' ').trim().toLowerCase())

const TABELAS = ['classificados_config', 'classificados_anunciantes', 'classificados_anuncios', 'classificados_denuncias']

describe('migration 0076_classificados', () => {
  test.each(TABELAS)('%s: criada idempotente, RLS ligada e revoke de anon e authenticated', (t) => {
    expect(comandos.some((c) => c.startsWith(`create table if not exists public.${t} `))).toBe(true)
    expect(comandos).toContain(`alter table public.${t} enable row level security`)
    expect(comandos).toContain(`revoke all on public.${t} from anon, authenticated`)
  })

  test('nenhuma policy e nenhum grant: o acesso é só pelo servidor', () => {
    expect(semComentario).not.toMatch(/create policy/i)
    expect(semComentario).not.toMatch(/\bgrant\b/i)
  })

  test('a flag classificados mantém a lista da 0072 (lição da 0056)', () => {
    const c = comandos.find((x) => x.includes('add constraint tenant_features_feature_check'))!
    const valores = c.match(/feature in \(([^)]*)\)/)![1]!.split(',').map((v) => v.trim().replace(/'/g, ''))
    expect(valores).toEqual([
      'portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias',
      'destaques_editoriais', 'tour_fotos', 'classificados',
    ])
  })

  test('o CHECK de motivo da denúncia bate com MOTIVOS_DENUNCIA', () => {
    const c = comandos.find((x) => x.includes('classificados_denuncias_motivo_check'))!
    const valores = c.match(/motivo in \(([^)]*)\)/)![1]!.split(',').map((v) => v.trim().replace(/'/g, ''))
    expect(valores).toEqual([...MOTIVOS_DENUNCIA])
  })

  test('bucket pendente é privado e sem policy de storage', () => {
    expect(sql).toMatch(/'classificados-pendentes', 'classificados-pendentes', false/)
    expect(semComentario).not.toMatch(/storage\.objects/)
  })
})
