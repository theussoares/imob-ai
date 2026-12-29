import { describe, expect, it } from 'vitest'
import { CAMPOS_SITE, escolherCamposSite, normalizarInstagram, urlImagemDoTenant } from '../../layers/gestao/domain/site'

describe('escolherCamposSite', () => {
  // A ameaça: `site` é da Recepção e do Jurídico; cor da marca, tom da IA e recursos contratados exigem `admin`.
  it('descarta o que é de Configurações, mesmo que o corpo mande', () => {
    const r = escolherCamposSite({
      heroTitle: 'Olá',
      brandPrimary: '#000000',
      brandAccent: '#ffffff',
      aiTone: 'caloroso',
      portalEnabled: true,
      aboutEnabled: true,
      name: 'Outro nome',
      creci: '123',
      siteLayout: 'portal',
      aboutContent: {},
    })
    expect(r).toEqual({ heroTitle: 'Olá' })
  })

  it('chave ausente continua ausente (undefined não vira coluna)', () => {
    expect(Object.keys(escolherCamposSite({ email: 'a@b.com' }))).toEqual(['email'])
    expect(escolherCamposSite(null)).toEqual({})
    expect(escolherCamposSite('x')).toEqual({})
  })

  it('null é valor (limpa o campo) e passa', () => {
    expect(escolherCamposSite({ logoDarkUrl: null })).toEqual({ logoDarkUrl: null })
  })

  it('a logo de fundo escuro está na lista', () => {
    expect(CAMPOS_SITE).toContain('logoDarkUrl')
  })
})

describe('urlImagemDoTenant', () => {
  const o = { bucket: 'tenant-logos', slug: 'olmi', supabaseUrl: 'https://abc.supabase.co/', atual: null as string | null }
  const boa = 'https://abc.supabase.co/storage/v1/object/public/tenant-logos/olmi/logo-1.png'

  it('aceita a URL do bucket da própria imobiliária', () => {
    expect(urlImagemDoTenant(boa, o)).toBe(true)
  })

  it('aceita vazio e null (remover a logo)', () => {
    expect(urlImagemDoTenant('', o)).toBe(true)
    expect(urlImagemDoTenant(null, o)).toBe(true)
  })

  it('recusa endereço externo', () => {
    expect(urlImagemDoTenant('https://evil.example/logo.png', o)).toBe(false)
  })

  it('recusa a pasta de outra imobiliária e o outro bucket', () => {
    expect(urlImagemDoTenant(boa.replace('/olmi/', '/outra/'), o)).toBe(false)
    expect(urlImagemDoTenant(boa.replace('tenant-logos', 'tenant-hero'), o)).toBe(false)
  })

  it('recusa prefixo parecido sem a barra do slug ("olmi2") e travessia de pasta', () => {
    expect(urlImagemDoTenant(boa.replace('/olmi/', '/olmi2/'), o)).toBe(false)
    expect(urlImagemDoTenant(boa.replace('/olmi/logo-1.png', '/olmi/../outra/logo.png'), o)).toBe(false)
  })

  it('o valor que já está gravado segue valendo, de onde for', () => {
    const antigo = 'https://cdn.antigo.com/logo.png'
    expect(urlImagemDoTenant(antigo, { ...o, atual: antigo })).toBe(true)
  })

  it('recusa sufixo livre: %2e%2e, vírgula, > e query', () => {
    const base = boa.replace('logo-1.png', '')
    for (const ruim of ['%2e%2e/outra/hero-1.jpg', 'x.jpg>; rel=preload, <https://t.example/p.gif', 'logo-1.png?x=1', 'qualquer.png', 'sub/logo-1.png']) {
      expect(urlImagemDoTenant(base + ruim, o), ruim).toBe(false)
    }
  })

  it('tipo errado não passa', () => {
    expect(urlImagemDoTenant(42, o)).toBe(false)
  })
})

describe('permissão `site`', () => {
  it('padrão: Recepção, Jurídico e Dono editam o site; Corretor e Vistoriador não', async () => {
    const { matrizPadrao, menuVisivel } = await import('../../layers/gestao/domain/permissions')
    const m = matrizPadrao()
    expect(menuVisivel(m, 'recepcao', 'site')).toBe(true)
    expect(menuVisivel(m, 'juridico', 'site')).toBe(true)
    expect(menuVisivel(m, 'dono', 'site')).toBe(true)
    expect(menuVisivel(m, 'corretor', 'site')).toBe(false)
    expect(menuVisivel(m, 'vistoriador', 'site')).toBe(false)
  })
})

describe('normalizarInstagram', () => {
  it('@perfil e perfil viram link; http(s) passa; vazio limpa', () => {
    expect(normalizarInstagram('@olmi')).toBe('https://instagram.com/olmi')
    expect(normalizarInstagram('olmi.imoveis')).toBe('https://instagram.com/olmi.imoveis')
    expect(normalizarInstagram('https://instagram.com/olmi')).toBe('https://instagram.com/olmi')
    expect(normalizarInstagram('  ')).toBe('')
    expect(normalizarInstagram(undefined)).toBeUndefined()
  })
  it('recusa javascript: e lixo', () => {
    expect(normalizarInstagram('javascript:alert(1)')).toBeNull()
    expect(normalizarInstagram('a b')).toBeNull()
    expect(normalizarInstagram(5)).toBeNull()
  })
})
