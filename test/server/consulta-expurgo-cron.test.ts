import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { fakeSupabase } from '../helpers/fake-supabase'
import { aplicarRetencaoConsultas } from '~~/server/utils/consulta-retencao'

/**
 * A política de privacidade promete ao consultado que o resultado some em
 * `CONSULTA_RETENCAO_MESES`. Quem cumpre é o cron; se o bloco sair dele, a promessa vira
 * texto. E a reserva órfã (função morta entre reservar e gravar) precisa virar «não
 * concluída, a conferir», senão fica `em-andamento` para sempre no histórico.
 */
describe('aplicarRetencaoConsultas', () => {
  test('expurga antes do corte de 6 meses e encerra reservas com mais de 60 s', async () => {
    const { client, calls } = fakeSupabase({
      gestao_consultas: [
        { data: [{ id: 'C-0001' }, { id: 'C-0002' }], error: null },
        { data: [{ id: 'C-0003' }], error: null },
      ],
    })
    const r = await aplicarRetencaoConsultas(client, new Date('2026-12-17T12:00:00Z'))
    expect(r).toEqual({ expurgadas: 2, orfas: 1 })
    const lts = calls.filter((c) => c.method === 'lt').map((c) => c.args)
    expect(lts).toEqual([
      ['quando', '2026-06-17T12:00:00.000Z'],
      ['quando', '2026-12-17T11:59:00.000Z'],
    ])
  })
})

describe('cron diário', () => {
  const fonte = readFileSync(join(process.cwd(), 'server/api/cron/leads-parados.get.ts'), 'utf8')

  test('chama a retenção da consulta cadastral, num try próprio que grita no log', () => {
    expect(fonte).toMatch(/aplicarRetencaoConsultas\(serviceSupabase\(\), new Date\(\)\)/)
    expect(fonte).toMatch(/logError\('gestao\.consulta_retencao_falhou'/)
    expect(fonte).toMatch(/consultasExpurgadas/)
  })
})
