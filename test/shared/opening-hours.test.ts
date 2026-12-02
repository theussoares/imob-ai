import { describe, expect, test } from 'vitest'
import { sanitizeGoogleBusinessUrl, sanitizeOpeningHours } from '~~/shared/utils/opening-hours'

describe('sanitizeOpeningHours', () => {
  test('item válido passa igual', () => {
    const v = [{ days: ['Mo', 'Fr'], opens: '08:00', closes: '18:00' }]
    expect(sanitizeOpeningHours(v)).toEqual(v)
  })

  test('remove dia fora da lista', () => {
    const out = sanitizeOpeningHours([{ days: ['Mo', 'Xx', 'sa'], opens: '08:00', closes: '12:00' }])
    expect(out[0]!.days).toEqual(['Mo'])
  })

  test('descarta item sem dia válido ou com hora inválida', () => {
    expect(sanitizeOpeningHours([{ days: ['Xx'], opens: '08:00', closes: '12:00' }])).toEqual([])
    expect(sanitizeOpeningHours([{ days: ['Mo'], opens: '24:00', closes: '12:00' }])).toEqual([])
    expect(sanitizeOpeningHours([{ days: ['Mo'], opens: '08:00', closes: '8:60' }])).toEqual([])
  })

  test('não array vira []', () => {
    expect(sanitizeOpeningHours(null)).toEqual([])
    expect(sanitizeOpeningHours({})).toEqual([])
  })
})

describe('sanitizeGoogleBusinessUrl', () => {
  test('aceita https', () => {
    expect(sanitizeGoogleBusinessUrl('https://g.page/olmi')).toBe('https://g.page/olmi')
  })

  test('recusa o resto', () => {
    expect(sanitizeGoogleBusinessUrl('http://x')).toBeNull()
    expect(sanitizeGoogleBusinessUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeGoogleBusinessUrl('')).toBeNull()
    expect(sanitizeGoogleBusinessUrl(42)).toBeNull()
  })
})
