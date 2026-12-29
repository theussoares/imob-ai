import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { exigirLocal } from '../../hmg/local.mjs'

/**
 * Client de service role para o provisionamento, só na homologação local.
 *
 * Até 29/12/2026 isto escrevia no projeto de produção. `exigirLocal` se repete
 * aqui, além do `playwright.config.ts`, porque é este client que apaga: quem o
 * importar de outro script passa pela mesma trava.
 */
export function service(): SupabaseClient {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error(
      'SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY precisam estar no .env.hmg. Rode `pnpm hmg subir`.',
    )
  }
  return createClient(exigirLocal(url), key, { auth: { persistSession: false, autoRefreshToken: false } })
}
