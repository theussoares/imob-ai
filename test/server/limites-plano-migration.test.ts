import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ADICIONAIS, LIMITES, PLANOS, RECURSOS_LIMITADOS } from '~~/shared/models/planos'

/**
 * 0084, lida como texto: a suíte não tem Postgres. Cobre o que dá para perder sem
 * perceber numa edição. A corrida entre duas publicações NÃO está coberta aqui; o
 * roteiro para rodá-la num banco é docs/runbooks/limites-por-plano.md.
 */
const sql = readFileSync(join(process.cwd(), 'supabase/migrations/0084_limites_por_plano.sql'), 'utf8').replace(/--.*$/gm, '')
const plano = sql.replace(/\s+/g, ' ').toLowerCase()
const funcao = (nome: string) => plano.match(new RegExp(`function public\\.${nome}\\([^$]*\\$\\$(.*?)\\$\\$`))![1]!
const FUNCOES = [...plano.matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1]!)

describe('os números do banco são os da landing', () => {
  test('limites por plano, com o Corretor em zero contratos', () => {
    const linhas = [...funcao('limites_do_plano').matchAll(/\('(\w+)', (\d+), (\d+), (\d+)\)/g)]
    const doBanco = Object.fromEntries(
      linhas.map(([, p, imoveis, usuarios, contratos]) => [p, { imoveis: +imoveis!, usuarios: +usuarios!, contratos: +contratos! }]),
    )
    expect(doBanco).toEqual({
      corretor: { ...LIMITES.corretor, contratos: 0 },
      essencial: LIMITES.essencial,
      imobiliaria: LIMITES.imobiliaria,
    })
  })

  test('tamanho do pacote de imóveis', () => {
    expect(funcao('limites_do_plano')).toContain(`l.contratos, ${ADICIONAIS.pacoteImoveis.quantidade} from`)
  })

  test('os mesmos planos e recursos dos dois lados', () => {
    expect(plano).toContain(`check (plano in (${PLANOS.map((p) => `'${p}'`).join(', ')}))`)
    for (const r of RECURSOS_LIMITADOS) expect(funcao('uso_do_plano')).toContain(`select '${r}', p.plano, p.${r},`)
  })
})

describe('tenant_planos e as funções só para o servidor', () => {
  test('RLS ligada, sem policy, e revoke de anon e authenticated: a imobiliária não muda o próprio plano', () => {
    expect(plano).toContain('alter table public.tenant_planos enable row level security')
    expect(plano).toContain('revoke all on public.tenant_planos from anon, authenticated')
    expect(plano).not.toContain('create policy')
  })

  test('toda função tem EXECUTE revogado; só uso_do_plano é dada, e só à service_role', () => {
    expect(FUNCOES).toHaveLength(13)
    for (const f of FUNCOES) {
      expect(plano, f).toMatch(new RegExp(`revoke all on function public\\.${f}\\([^)]*\\) from public, anon, authenticated;`))
    }
    expect([...plano.matchAll(/grant [^;]*;/g)].map((m) => m[0])).toEqual([
      'grant execute on function public.uso_do_plano(uuid) to service_role;',
    ])
  })

  test('toda função fixa o search_path', () => {
    expect([...plano.matchAll(/set search_path = public, pg_temp/g)]).toHaveLength(FUNCOES.length)
  })
})

describe('a trava', () => {
  test.each([
    ['properties', 'insert or update of status, tenant_id'],
    ['tenant_members', 'insert'],
    ['gestao_members', 'insert'],
    ['contracts', 'insert or update of status, property_id, tenant_id'],
    ['gestao_locacoes', 'insert or update of status, arquivado, imovel_id'],
  ])('%s tem trigger antes de gravar', (tabela, eventos) => {
    expect(plano).toMatch(new RegExp(`create trigger \\w+ before ${eventos} on public\\.${tabela} for each row`))
  })

  test('flag, quem chama e só então o lock', () => {
    const f = funcao('entrar_na_trava')
    const ordem = [f.indexOf('public.tenant_features'), f.indexOf('public.is_tenant_member(p_tenant_id)'), f.indexOf('pg_advisory_xact_lock')]
    expect(ordem.every((i) => i > 0)).toBe(true)
    expect(ordem).toEqual([...ordem].sort((x, y) => x - y))
    expect(f).toContain('hashtext(p_tenant_id::text)')
  })

  test('quem não é membro sai sem erro: o trigger roda antes da RLS e entregaria o uso alheio', () => {
    expect(funcao('entrar_na_trava')).toContain(
      'if auth.uid() is not null and not public.is_tenant_member(p_tenant_id) then return false;',
    )
  })

  test('todo trigger entra na trava antes de contar ou consultar isenção', () => {
    for (const f of FUNCOES.filter((n) => n.startsWith('trava_'))) {
      const corpo = funcao(f)
      const entrada = corpo.indexOf('if public.entrar_na_trava(new.tenant_id) then')
      expect(entrada, f).toBeGreaterThan(0)
      for (const c of ['recusar_se_cheio', 'pessoas_do_tenant', 'chave_de_pessoa', 'contrato_soma', 'locacao_soma']) {
        const i = corpo.indexOf(`public.${c}(`)
        if (i >= 0) expect(i, `${f}: ${c}`).toBeGreaterThan(entrada)
      }
    }
  })

  test('trocar o imóvel de um contrato que já conta é livre; excluir o imóvel também', () => {
    for (const [f, soma] of [['trava_limite_contrato', 'contrato_soma'], ['trava_limite_locacao', 'locacao_soma']] as const) {
      expect(funcao(f)).toMatch(new RegExp(`if public\\.${soma}\\(old\\.[^;]*?then return new;`))
      expect(funcao(f)).toContain('not exists (select 1 from public.properties p where p.id = old.')
    }
  })

  test('só a locação ativa conta: a proposta abandonada não pode ser encerrada e prenderia a vaga', () => {
    expect(plano).not.toContain("'encerrada'")
    expect(funcao('uso_do_plano').match(/not g\.arquivado and g\.status = 'ativa'/g)).toHaveLength(2)
    expect(funcao('contrato_soma')).toContain("not g.arquivado and g.status = 'ativa'")
    expect(funcao('locacao_soma')).toContain("select not p_arquivado and p_status = 'ativa' and not (")
    // Sai cedo só quem já era ativa: a passagem de proposta para ativa tem de chegar à contagem.
    expect(funcao('trava_limite_locacao')).toContain("if new.arquivado or new.status <> 'ativa' then return new;")
    expect(funcao('trava_limite_locacao')).toContain("if not old.arquivado and old.status = 'ativa' then")
  })

  test('nenhuma função de contagem é STABLE: ela usaria a fotografia de antes do lock', () => {
    expect(plano).not.toMatch(/\bstable\b/)
  })

  test('limite nulo não trava (Sob medida sem número combinado)', () => {
    expect(funcao('recusar_se_cheio')).toContain('if found and v.limite is not null and v.uso >= v.limite then')
  })

  test('o tenant de cada trigger é o da linha gravada', () => {
    for (const f of FUNCOES.filter((n) => n.startsWith('trava_'))) {
      expect(funcao(f), f).toMatch(/perform public\.recusar_se_cheio\(new\.tenant_id, '/)
    }
  })

  test('editar imóvel já ativo não passa pela trava', () => {
    expect(funcao('trava_limite_imovel')).toContain(
      "new.status = 'active' and (tg_op = 'insert' or old.status <> 'active' or old.tenant_id <> new.tenant_id)",
    )
  })

  test('passar um item ativo para outra imobiliária é entrada nova: membro das duas furaria o limite', () => {
    // As duas saídas antecipadas do contrato só valem dentro da mesma imobiliária.
    expect(funcao('trava_limite_contrato').match(/if tg_op = 'update' and old\.tenant_id = new\.tenant_id then/g)).toHaveLength(2)
    expect(funcao('trava_limite_contrato')).not.toContain("if tg_op = 'update' then")
  })

  test('toda contagem filtra por imobiliária', () => {
    const f = funcao('uso_do_plano') + funcao('pessoas_do_tenant')
    const tabelas = [...f.matchAll(/from public\.(?:properties|gestao_locacoes|contracts|tenant_members|gestao_members) \w (where .*?tenant_id = )/g)]
    expect(tabelas).toHaveLength(6)
  })
})

describe('aplicar não muda nada para ninguém', () => {
  test('não registra plano, não liga flag e não toca em dado existente', () => {
    expect(plano).not.toMatch(/insert into|update public\.|delete from/)
  })

  test('a lista de flags é lida do banco: uma lista fixa apagaria a de outra branch', () => {
    expect(plano).toContain('pg_get_constraintdef')
    expect(plano).not.toContain("'vistorias'")
  })
})
