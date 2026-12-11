import { describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fakeSupabase, hadEq } from '../helpers/fake-supabase'
import {
  erroBairroNovo,
  resolverBairro,
  slugCanonicoDoBairro,
  type CatalogoBairros,
} from '~~/shared/utils/neighborhood'
import { slugify } from '~~/shared/utils/property-url'
import { canonizarBairroDoCadastro } from '~~/server/utils/bairros'
import { getCatalogoBairros } from '~~/server/repositories/neighborhood.repository'

/**
 * Bairro canônico (0072). A ameaça não é segurança, é SEO: cada grafia nova de
 * um bairro é uma página de bairro a menos (o piso de 3 imóveis não é atingido
 * por nenhuma das metades) e um filtro duplicado na listagem. Os casos são os
 * do banco da Olmi em 11/12.
 */
const BELA_VISTA = { id: 'n1', name: 'Bela Vista da Lagoa', slug: 'bela-vista-da-lagoa' }
const SANTA_HELENA = { id: 'n2', name: 'Santa Helena', slug: 'santa-helena' }
const CATALOGO: CatalogoBairros = {
  canonicos: [BELA_VISTA, SANTA_HELENA],
  aliases: [
    { aliasSlug: 'bela-vista-da-laga', neighborhoodId: 'n1' },
    { aliasSlug: 'casa-bairro-santa-helena', neighborhoodId: 'n2' },
  ],
}

describe('resolverBairro', () => {
  test('erro de digitação registrado vira o canônico', () => {
    expect(resolverBairro('BELA VISTA DA LAGA', CATALOGO)).toEqual({ tipo: 'existente', bairro: BELA_VISTA })
  })

  test('caixa e espaço resolvem pelo slug, sem alias', () => {
    expect(resolverBairro(' bela vista da  lagoa ', CATALOGO)).toEqual({ tipo: 'existente', bairro: BELA_VISTA })
  })

  test('título no campo, quando registrado como alias, vira o bairro', () => {
    expect(resolverBairro('CASA BAIRRO SANTA HELENA', CATALOGO)).toEqual({ tipo: 'existente', bairro: SANTA_HELENA })
  })

  // Sem adivinhar por semelhança: fase de loteamento é bairro próprio.
  test('"Bela Vista da Lagoa 2" é bairro novo, não o mesmo', () => {
    expect(resolverBairro('Bela Vista da Lagoa 2', CATALOGO).tipo).toBe('novo')
  })

  test('vazio é vazio', () => {
    expect(resolverBairro('   ', CATALOGO)).toEqual({ tipo: 'vazio' })
  })
})

describe('URL antiga de bairro', () => {
  test('alias registrado redireciona para o canônico', () => {
    expect(slugCanonicoDoBairro('bela-vista-da-laga', CATALOGO)).toBe('bela-vista-da-lagoa')
  })

  test('slug que já é o canônico não redireciona (sem laço)', () => {
    expect(slugCanonicoDoBairro('bela-vista-da-lagoa', CATALOGO)).toBeNull()
  })

  test('slug desconhecido segue para a página (que decide 200 ou 404)', () => {
    expect(slugCanonicoDoBairro('centro', CATALOGO)).toBeNull()
  })
})

describe('erroBairroNovo: título de anúncio e rua no campo bairro', () => {
  test.each([
    'CASA BAIRRO SANTA HELENA',
    'CASA A VENDA IPÊ I',
    'TERRENO VILLA DUMONT',
    'Casa residencial à venda – Próxima à Lagoa Maior',
    'bairro Bosque das Araras',
    '| CONDOMÍNIO TERRAS DO JUPIÁ',
  ])('recusa "%s" como título', (nome) => {
    expect(erroBairroNovo(nome)).toMatch(/título do anúncio/)
  })

  test.each(['AV CAPITAO OLINTO MANCINI', 'Avenida Sobral', 'Rua das Flores'])('recusa "%s" como rua', (nome) => {
    expect(erroBairroNovo(nome)).toMatch(/endereço/)
  })

  // Bairros de verdade que começam com palavra parecida.
  test.each(['Chácara Flora', 'Rancho Alegre', 'Condomínio Village', 'Vila Casa Verde', 'Jardim Alvorada', 'Casablanca'])(
    'aceita "%s"',
    (nome) => {
      expect(erroBairroNovo(nome)).toBeNull()
    },
  )
})

describe('canonizarBairroDoCadastro (escrita do /admin e do /gestao)', () => {
  const comTabela = () =>
    fakeSupabase({
      neighborhoods: [
        { data: [BELA_VISTA, SANTA_HELENA], error: null },
        { data: null, error: null },
        { data: { id: 'n9', name: 'Jardim Novo', slug: 'jardim-novo' }, error: null },
      ],
      neighborhood_aliases: {
        data: [{ alias_slug: 'bela-vista-da-laga', neighborhood_id: 'n1' }],
        error: null,
      },
    })

  test('grava o canônico do alias', async () => {
    const { client } = comTabela()
    expect(await canonizarBairroDoCadastro(client, 't1', 'Bela Vista da Laga')).toBe('Bela Vista da Lagoa')
  })

  test('título de anúncio como bairro novo dá 422 e nada é criado', async () => {
    const { client, calls } = comTabela()
    await expect(canonizarBairroDoCadastro(client, 't1', 'CASA SANTA RITA')).rejects.toMatchObject({ statusCode: 422 })
    expect(calls.some((c) => c.table === 'neighborhoods' && c.method === 'upsert')).toBe(false)
  })

  test('bairro novo legítimo vira canônico, com tenant do contexto', async () => {
    const { client, calls } = comTabela()
    expect(await canonizarBairroDoCadastro(client, 't1', 'JARDIM NOVO')).toBe('Jardim Novo')
    const upsert = calls.find((c) => c.table === 'neighborhoods' && c.method === 'upsert')
    expect(upsert?.args[0]).toEqual({ tenant_id: 't1', name: 'Jardim Novo', slug: 'jardim-novo' })
  })

  // Tenant que não passou pelo runbook: comportamento de 22/09.
  test('sem tabela: alinha à grafia já gravada', async () => {
    const { client } = fakeSupabase({
      neighborhoods: { data: [], error: null },
      neighborhood_aliases: { data: [], error: null },
      properties: { data: [{ neighborhood: 'Mais Parque' }], error: null },
    })
    expect(await canonizarBairroDoCadastro(client, 't1', 'mais parque ')).toBe('Mais Parque')
  })

  // Editar o preço de um imóvel antigo não pode travar por causa do bairro dele.
  test('sem tabela: bairro antigo e sujo continua aceito na edição', async () => {
    const { client } = fakeSupabase({
      neighborhoods: { data: [], error: null },
      neighborhood_aliases: { data: [], error: null },
      properties: { data: [{ neighborhood: 'CASA SANTA RITA' }], error: null },
    })
    expect(await canonizarBairroDoCadastro(client, 't1', 'CASA SANTA RITA')).toBe('CASA SANTA RITA')
  })

  test('sem tabela: título como bairro NOVO dá 422', async () => {
    const { client } = fakeSupabase({
      neighborhoods: { data: [], error: null },
      neighborhood_aliases: { data: [], error: null },
      properties: { data: [], error: null },
    })
    await expect(canonizarBairroDoCadastro(client, 't1', 'Casa Mais Parque')).rejects.toMatchObject({ statusCode: 422 })
  })

  // Falha aberta: a tabela sumir não pode derrubar o cadastro de imóvel.
  test('leitura da tabela falhando cai no comportamento antigo', async () => {
    const { client } = fakeSupabase({
      neighborhoods: { data: null, error: { message: 'relation does not exist' } },
      neighborhood_aliases: { data: [], error: null },
      properties: { data: [{ neighborhood: 'Centro' }], error: null },
    })
    expect(await canonizarBairroDoCadastro(client, 't1', 'centro')).toBe('Centro')
  })
})

describe('isolamento por tenant (service_role, sem RLS)', () => {
  test('as duas tabelas são lidas com tenant_id', async () => {
    const { client, calls } = fakeSupabase({
      neighborhoods: { data: [], error: null },
      neighborhood_aliases: { data: [], error: null },
    })
    await getCatalogoBairros(client, 'tenant-abc')
    expect(hadEq(calls, 'neighborhoods', 'tenant_id')).toBe(true)
    expect(hadEq(calls, 'neighborhood_aliases', 'tenant_id')).toBe(true)
    expect(calls.find((c) => c.table === 'neighborhoods' && c.method === 'eq')?.args).toEqual(['tenant_id', 'tenant-abc'])
  })
})

/**
 * O runbook da Olmi escreve slug em SQL (`pg_temp.slug`). Se ele divergir do
 * `slugify` do JS, o alias gravado nunca casa com a URL que o site gera, e o
 * 301 de bairro antigo simplesmente não acontece, sem erro nenhum. Este teste
 * reimplementa o `translate` do SQL e compara com o JS em toda grafia do mapa.
 */
describe('runbook bairros-olmi.md', () => {
  const md = readFileSync(resolve(__dirname, '../../docs/runbooks/bairros-olmi.md'), 'utf8')
  const trecho = md.slice(md.indexOf('-- bairros-olmi:inicio'), md.indexOf('-- bairros-olmi:fim'))
  const linhasAtivas = trecho.split('\n').filter((l) => !l.trim().startsWith('--'))
  const pares = [...linhasAtivas.join('\n').matchAll(/\('((?:[^']|'')*)', '((?:[^']|'')*)'\)/g)].map((m) => ({
    canonico: m[1]!.replace(/''/g, "'"),
    grafia: m[2]!.replace(/''/g, "'"),
  }))

  const DE = 'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ'
  const PARA = 'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn'
  const slugSql = (t: string) =>
    [...t]
      .map((ch) => (DE.includes(ch) ? PARA[DE.indexOf(ch)] : ch))
      .join('')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-+|-+$)/g, '')

  test('o mapa foi lido', () => {
    expect(pares.length).toBeGreaterThan(40)
  })

  test('slug do SQL = slugify do JS em toda grafia e todo canônico', () => {
    for (const { canonico, grafia } of pares) {
      expect(slugSql(grafia), grafia).toBe(slugify(grafia))
      expect(slugSql(canonico), canonico).toBe(slugify(canonico))
    }
  })

  // Um canônico com cara de título viraria a grafia "oficial" de todo imóvel do bairro.
  test('nenhum canônico tem cara de título ou de rua', () => {
    for (const { canonico } of pares) expect(erroBairroNovo(canonico), canonico).toBeNull()
  })

  test('uma grafia não aponta para dois canônicos', () => {
    const destino = new Map<string, string>()
    for (const { canonico, grafia } of pares) {
      const s = slugify(grafia)
      expect(destino.get(s) ?? canonico, grafia).toBe(canonico)
      destino.set(s, canonico)
    }
  })
})
