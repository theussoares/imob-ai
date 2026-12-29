import { createClient } from '@supabase/supabase-js'
import { exigirLocal } from './local.mjs'

/** Senha fixa e pública: só existe num banco que não sai da máquina. */
export const SENHA = 'homologacao-local'

/**
 * Uma imobiliária por plano, com nomes evidentemente fictícios.
 *
 * O Corretor nasce com 29 de 30 imóveis e dois rascunhos porque é a borda que
 * importa: publicar um passa, publicar o segundo tem de ser recusado. É o
 * cenário de docs/runbooks/limites-por-plano.md.
 *
 * Uma marca por imobiliária: com todas na cor padrão, uma cor escrita no código
 * passa por cor do tenant. A amarela é clara de propósito, para a letra branca
 * sobre ela aparecer ilegível aqui e não no cliente. A demo fica com a padrão.
 */
export const IMOBILIARIAS = [
  { slug: 'demo', nome: 'Aurora Imóveis', plano: null, ativos: 8, rascunhos: 1, layout: 'vitrine' },
  { slug: 'hmg-corretor', nome: 'Corretor de Teste', plano: 'corretor', ativos: 29, rascunhos: 2, layout: 'vitrine', marca: ['#1e3a8a', '#b45309'] },
  { slug: 'hmg-essencial', nome: 'Essencial de Teste', plano: 'essencial', ativos: 4, rascunhos: 1, layout: 'editorial', marca: ['#7f1d1d', '#a16207'] },
  { slug: 'hmg-imobiliaria', nome: 'Imobiliária de Teste', plano: 'imobiliaria', ativos: 4, rascunhos: 1, layout: 'portal', marca: ['#f2b705', '#1f2937'] },
]
const FLAGS = ['portal', 'about', 'crm', 'gestao', 'vistorias']
// Como nos planos: só o Imobiliária inclui a descrição por IA. A demo tem tudo.
const COM_IA = ['demo', 'hmg-imobiliaria']
const TIPOS = ['casa', 'apartamento', 'sobrado', 'terreno']
const BAIRROS = ['Centro', 'Jardim Exemplo', 'Vila Modelo']

async function ok(consulta, oque) {
  const { data, error } = await consulta
  if (error) throw new Error(`semente: ${oque}: ${error.message}`)
  return data
}

/** Idempotente: imobiliária que já existe é pulada, para não desfazer o que você estava testando. */
export async function semear({ url, chave }) {
  const db = createClient(exigirLocal(url), chave, { auth: { persistSession: false, autoRefreshToken: false } })
  const comPlanos = !(await db.from('tenant_planos').select('tenant_id').limit(1)).error

  for (const i of IMOBILIARIAS) {
    const existe = await ok(db.from('tenants').select('id').eq('slug', i.slug).maybeSingle(), i.slug)
    if (existe) continue
    const tenant = await ok(db.from('tenants').insert({
      slug: i.slug, name: i.nome, tagline: 'Dados fictícios de homologação', site_layout: i.layout,
      city: 'Cidade Exemplo', state: 'MS', whatsapp: '5500900000000', phone: '5500900000000', email: `contato@${i.slug}.invalid`,
      ...(i.marca && { brand_primary: i.marca[0], brand_accent: i.marca[1] }),
    }).select('id').single(), `criar ${i.slug}`)

    try {
      await preencher(db, tenant.id, i, comPlanos)
    } catch (e) {
      // Pela metade, a próxima subida a pularia por já existir.
      await db.from('tenants').delete().eq('id', tenant.id)
      throw e
    }
    console.log(`  ${i.slug}: ${i.ativos} imóveis ativos · admin@${i.slug}.invalid / ${SENHA}`)
  }
}

async function preencher(db, tenant_id, i, comPlanos) {
  await ok(db.from('tenant_features').insert([...FLAGS, ...(COM_IA.includes(i.slug) ? ['ai'] : [])].map((feature) => ({ tenant_id, feature, enabled: true }))), 'flags')

  const email = `admin@${i.slug}.invalid`
  const { data, error } = await db.auth.admin.createUser({ email, password: SENHA, email_confirm: true })
  // Conta de uma semente interrompida: o e-mail já está lá, reaproveita.
  let user = data?.user
  if (error) user = (await db.auth.admin.listUsers({ perPage: 1000 })).data.users.find((u) => u.email === email)
  if (!user) throw new Error(`semente: conta ${email}: ${error?.message}`)
  await ok(db.from('tenant_members').insert({ tenant_id, user_id: user.id, role: 'owner' }), 'membro do /admin')
  await ok(db.from('gestao_members').insert({ tenant_id, user_id: user.id, email, nome: 'Admin de teste', perfil: 'dono' }), 'membro do /gestao')
  const corretor = await ok(db.from('brokers').insert({ tenant_id, name: 'Corretor Fictício', phone: '5500900000000', active: true }).select('id').single(), 'corretor')

  await ok(db.from('properties').insert(Array.from({ length: i.ativos + i.rascunhos }, (_, n) => {
    const terreno = n % 4 === 3
    return {
      tenant_id, code: `HMG-${String(n + 1).padStart(3, '0')}`, title: `Imóvel fictício ${n + 1}`,
      type: TIPOS[n % 4], purpose: n % 3 ? 'venda' : 'aluguel', price: n % 3 ? 200000 + n * 15000 : 1200 + n * 50,
      neighborhood: BAIRROS[n % 3], city: 'Cidade Exemplo', state: 'MS',
      bedrooms: terreno ? 0 : 2 + (n % 3), bathrooms: terreno ? 0 : 1 + (n % 2), parking: terreno ? 0 : 1, area: 60 + n * 5,
      description: 'Descrição fictícia para homologação.', status: n < i.ativos ? 'active' : 'draft', featured: n < 3,
      // Preenchidos para que um vazamento de coluna interna apareça no teste.
      broker_id: corretor.id, location: 'INTERNO-endereco', owner_name: 'INTERNO-proprietario', owner_phone: 'INTERNO-telefone',
    }
  })), 'imóveis')

  // Plano e trava por último: se viessem antes, a própria semente seria barrada.
  if (i.plano && comPlanos) {
    await ok(db.from('tenant_planos').insert({ tenant_id, plano: i.plano }), 'plano')
    await ok(db.from('tenant_features').insert({ tenant_id, feature: 'limites', enabled: true }), 'flag limites')
  }
}
