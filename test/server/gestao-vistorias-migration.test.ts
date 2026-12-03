import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * 0067: vistorias. Laudo, fotos de dentro de casa habitada e a prova de quem viu o quê — só a service
 * role chega nestas tabelas e no bucket. Lido como texto, no padrão de `gestao-locacoes-migration`;
 * o `gestao-migration-guardrail` já varre RLS e revoke de toda `gestao_*`, aqui ficam as regras da 0067.
 */
const sql = readFileSync(join(process.cwd(), 'supabase', 'migrations', '0067_gestao_vistorias.sql'), 'utf8')
const semComentario = sql.replace(/--.*$/gm, '')
const comandos = semComentario
  .replace(/\$\$[\s\S]*?\$\$/g, '$$')
  .split(';')
  .map((c) => c.replace(/\s+/g, ' ').trim().toLowerCase())
const tabela = (nome: string) => comandos.find((c) => c.startsWith(`create table if not exists public.${nome} `))

const TABELAS = ['gestao_vistorias', 'gestao_vistoria_midias', 'gestao_vistoria_eventos', 'gestao_vistoria_ocorrencias']

describe('migration 0067_gestao_vistorias', () => {
  test('cria as quatro tabelas', () => {
    for (const t of TABELAS) expect(tabela(t), t).toBeDefined()
  })

  test.each(TABELAS)('%s: RLS ligada e revoke de anon e authenticated', (t) => {
    expect(comandos).toContain(`alter table public.${t} enable row level security`)
    expect(comandos).toContain(`revoke all on public.${t} from anon, authenticated`)
  })

  test('nenhuma policy e nenhum grant: o acesso é só pelo servidor', () => {
    expect(semComentario).not.toMatch(/create policy/i)
    expect(semComentario).not.toMatch(/\bgrant\b/i)
  })

  test('a flag vistorias entra sem derrubar nenhum recurso existente (lição da 0056)', () => {
    const c = comandos.find((x) => x.includes('add constraint tenant_features_feature_check'))!
    expect(c).toBeDefined()
    const valores = c.match(/feature in \(([^)]*)\)/)![1]!.split(',').map((v) => v.trim().replace(/'/g, ''))
    expect(valores).toEqual(['portal', 'about', 'ai', 'crm', 'cobranca', 'gestao', 'vistorias'])
    expect(comandos).toContain('alter table public.tenant_features drop constraint if exists tenant_features_feature_check')
  })

  test('o check de perfil aceita o vistoriador e mantém os quatro anteriores', () => {
    const c = comandos.find((x) => /add constraint gestao_members_perfil_check/.test(x))!
    expect(c).toBeDefined()
    expect(c).toContain("check (perfil in ('corretor', 'recepcao', 'juridico', 'dono', 'vistoriador'))")
    expect(comandos).toContain('alter table public.gestao_members drop constraint if exists gestao_members_perfil_check')
  })

  test('estado da vistoria fechado nos oito valores do domínio, sem acento', () => {
    const t = tabela('gestao_vistorias')!
    for (const e of ['rascunho', 'em_revisao', 'devolvida', 'publicada', 'aceita', 'contestada', 'aprovada_por_decurso', 'substituida']) {
      expect(t).toContain(`'${e}'`)
    }
    expect(t).toMatch(/tipo text not null check \(tipo in \('entrada', 'saida'\)\)/)
  })

  test('vistoria tem versão para a concorrência otimista e o vistoriador é membro do MESMO tenant', () => {
    const t = tabela('gestao_vistorias')!
    expect(t).toMatch(/versao integer not null default 1/)
    expect(t).toMatch(/primary key \(tenant_id, id\)/)
    expect(t).toMatch(/foreign key \(vistoriador_member_id, tenant_id\) references public\.gestao_members \(id, tenant_id\)/)
  })

  test('a locação da vistoria é do mesmo tenant e apagá-la não apaga a prova em cascata', () => {
    const t = tabela('gestao_vistorias')!
    expect(t).toMatch(/foreign key \(tenant_id, locacao_id\) references public\.gestao_locacoes \(tenant_id, id\)/)
    expect(t).not.toMatch(/gestao_locacoes \(tenant_id, id\) on delete cascade/)
  })

  test('origem e entrada são da MESMA locação, não só do mesmo tenant', () => {
    // Com FK só por (tenant_id, id), a saída da locação X podia apontar para a entrada de Y: o inquilino de X
    // veria na comparação as fotos de dentro da casa de Y, e o expurgo de Y travaria na FK.
    const t = tabela('gestao_vistorias')!
    expect(t).toMatch(/foreign key \(tenant_id, origem_id, locacao_id\) references public\.gestao_vistorias \(tenant_id, id, locacao_id\)/)
    expect(t).toMatch(/foreign key \(tenant_id, entrada_id, locacao_id\) references public\.gestao_vistorias \(tenant_id, id, locacao_id\)/)
  })

  test('o objeto da mídia mora na pasta do próprio tenant', () => {
    // Uma linha do tenant B apontando para `<tenant A>/...` faria o servidor assinar URL do arquivo de A para B.
    expect(tabela('gestao_vistoria_midias')!).toContain("check (split_part(storage_path, '/', 1) = tenant_id::text)")
  })

  test('rollback roda numa transação explícita: falhar no bucket não pode deixar as tabelas da prova apagadas', () => {
    const rb = readFileSync(join(process.cwd(), 'supabase', 'migrations', 'rollback', '0067_rollback.sql'), 'utf8').replace(/--.*$/gm, '').trim().toLowerCase()
    expect(rb.startsWith('begin;')).toBe(true)
    expect(rb.endsWith('commit;')).toBe(true)
  })

  test('mídia: id vem do aparelho (sem default), alvo e tipo fechados', () => {
    const t = tabela('gestao_vistoria_midias')!
    expect(t).toMatch(/^create table if not exists public\.gestao_vistoria_midias \( id uuid not null,/)
    expect(t).not.toMatch(/\bid uuid[^,]*default/)
    expect(t).toMatch(/alvo_tipo text not null check \(alvo_tipo in \('item', 'adendo', 'contestacao', 'ocorrencia'\)\)/)
    expect(t).toMatch(/tipo text not null check \(tipo in \('foto', 'video'\)\)/)
  })

  test('eventos são append-only por trigger', () => {
    expect(semComentario.toLowerCase()).toMatch(/before update or delete on public\.gestao_vistoria_eventos/)
    const fn = semComentario.toLowerCase().match(/function public\.gestao_vistoria_eventos_append_only\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/)
    expect(fn?.[1]).toMatch(/raise exception/)
  })

  test('mídia de item não entra em vistoria travada: a trava é do banco, com a linha da vistoria bloqueada', () => {
    // Conferir o estado no serviço e depois confirmar deixa uma janela: o hash de um vídeo leva segundos, e o
    // escritório pode publicar nesse meio-tempo; a foto apareceria num laudo que o inquilino já recebeu.
    const baixo = semComentario.toLowerCase()
    expect(baixo).toMatch(/before insert or update on public\.gestao_vistoria_midias/)
    const fn = baixo.match(/function public\.gestao_vistoria_midias_trava_item\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/)
    expect(fn?.[1]).toMatch(/for share/)
    // Só o campo: enviada para revisão, a vistoria já não recebe foto (a mesma regra do serviço).
    expect(fn?.[1]).toMatch(/not in \('rascunho', 'devolvida'\)/)
    expect(fn?.[1]).toMatch(/raise exception/)
  })

  test('bucket privado com os mimes exatos da spec', () => {
    const insert = comandos.find((c) => c.startsWith('insert into storage.buckets'))!
    expect(insert).toContain("'gestao-vistorias', 'gestao-vistorias', false")
    const mimes = [...insert.matchAll(/array\[([^\]]*)\]/g)].map((m) => m[1]!.split(',').map((v) => v.trim().replace(/'/g, '')))
    expect(mimes.length).toBeGreaterThan(0)
    for (const lista of mimes) expect(lista).toEqual(['image/jpeg', 'image/webp', 'video/mp4', 'video/quicktime'])
    expect(insert).toMatch(/on conflict \(id\) do update set public = false/)
  })

  test('idempotente: create com if not exists e constraint com drop antes', () => {
    for (const m of semComentario.matchAll(/create (table|index|unique index) (?!if not exists)/gi)) throw new Error(`sem if not exists: ${m[0]}`)
    for (const x of semComentario.matchAll(/add constraint (\w+)/g)) expect(semComentario).toContain(`drop constraint if exists ${x[1]}`)
    for (const x of semComentario.matchAll(/create trigger (\w+)/g)) expect(semComentario).toContain(`drop trigger if exists ${x[1]}`)
  })
})
