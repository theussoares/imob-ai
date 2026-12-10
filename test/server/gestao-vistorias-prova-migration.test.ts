import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

/**
 * 0069: o laudo publicado travado pelo banco e o evento gravado junto do estado (lacunas L5 e L7 do parecer
 * jurídico). Os testes de serviço rodam num banco em memória que não tem trigger nem função: se a trava sumir
 * desta migration, nenhum outro teste cai, e o laudo que o inquilino aceitou volta a poder mudar sem rastro.
 * Lido como texto, no padrão de `gestao-vistorias-migration`.
 */
const ler = (nome: string) => readFileSync(join(process.cwd(), 'supabase', 'migrations', nome), 'utf8')
const normal = (sql: string) => sql.replace(/--.*$/gm, '').replace(/\s+/g, ' ').toLowerCase()
const sql = normal(ler('0069_gestao_vistorias_prova.sql'))
const rollback = normal(ler('rollback/0069_rollback.sql'))
const corpo = (funcao: string) => sql.slice(sql.indexOf(`function public.${funcao}(`)).split('$$')[1] ?? ''

describe('migration 0069: trava do laudo (L5)', () => {
  const trava = corpo('gestao_vistorias_trava_laudo')

  test('roda antes de todo update da vistoria, idempotente', () => {
    expect(sql).toContain('drop trigger if exists gestao_vistorias_trava_laudo on public.gestao_vistorias')
    expect(sql).toContain('before update on public.gestao_vistorias for each row execute function public.gestao_vistorias_trava_laudo()')
  })

  test('o laudo só muda em rascunho ou devolvida', () => {
    expect(trava).toContain("new.laudo is distinct from old.laudo and old.estado not in ('rascunho', 'devolvida')")
  })

  test('adendo só entra: não sai, e o publicado não muda', () => {
    expect(trava).toContain('jsonb_array_length(new.adendos) < jsonb_array_length(old.adendos)')
    expect(trava).toContain('new.adendos -> i is distinct from old.adendos -> i')
  })

  test('a data de publicação, uma vez gravada, não muda', () => {
    expect(trava).toContain('old.publicada_em is not null and new.publicada_em is distinct from old.publicada_em')
  })

  test('search_path vazio, como as outras funções do schema', () => {
    expect(sql).toMatch(/function public\.gestao_vistorias_trava_laudo\(\) returns trigger language plpgsql set search_path = ''/)
  })
})

describe('migration 0069: transição com evento (L7)', () => {
  const transicao = corpo('gestao_vistoria_transicao')

  test('o update filtra por tenant, id e versão: a service role não tem RLS', () => {
    expect(transicao).toContain('where g.tenant_id = p_tenant_id and g.id = p_id and g.versao = p_versao')
  })

  test('o laudo não está entre as colunas que a transição escreve', () => {
    // Quem escreve o laudo é o vistoriador, em `gravarLaudoDaVistoria`. Se a transição o aceitasse, `p_campos`
    // voltaria a ser o caminho para reescrever o laudo publicado (a trava recusaria, mas como erro 500).
    const set = transicao.slice(transicao.indexOf(' set '), transicao.indexOf(' where '))
    expect(set).not.toMatch(/\blaudo\s*=/)
  })

  test('o evento sai na mesma função, com o hash do laudo calculado sobre a linha gravada', () => {
    expect(transicao).toContain('returning g.* into v')
    expect(transicao).toContain("encode(sha256(convert_to(v.laudo::text, 'utf8')), 'hex')")
    expect(transicao).toContain("encode(sha256(convert_to(v.adendos::text, 'utf8')), 'hex')")
    expect(transicao).toContain('insert into public.gestao_vistoria_eventos')
    // O tenant e a locação do evento vêm da linha, não do pedido: o evento não pode cair em outra imobiliária.
    expect(transicao).toMatch(/values \( v\.tenant_id, v\.id, v\.locacao_id,/)
  })

  test('só a service role executa: pelo /rest/v1/rpc um usuário logado publicaria a vistoria de outro tenant', () => {
    const assinatura = 'public.gestao_vistoria_transicao(uuid, uuid, integer, text, jsonb, jsonb)'
    expect(sql).toContain(`revoke execute on function ${assinatura} from public, anon, authenticated`)
    expect(sql).toContain(`grant execute on function ${assinatura} to service_role`)
    expect(sql).not.toContain('security definer')
  })
})

test('um aviso de entrega ou devolução por mensagem: o índice único decide a corrida dos reenvios (L2)', () => {
  // Sem ele, dois reenvios simultâneos do provedor gravam o evento em dobro num histórico que não se corrige.
  expect(sql).toContain("create unique index if not exists gestao_vistoria_eventos_entrega_unica on public.gestao_vistoria_eventos (tenant_id, vistoria_id, tipo, (dados ->> 'mensagemid')) where tipo in ('email_entregue', 'email_devolvido')")
})

test('o rollback desfaz as três peças', () => {
  expect(rollback).toContain('drop index if exists public.gestao_vistoria_eventos_entrega_unica')
  expect(rollback).toContain('drop trigger if exists gestao_vistorias_trava_laudo on public.gestao_vistorias')
  expect(rollback).toContain('drop function if exists public.gestao_vistorias_trava_laudo()')
  expect(rollback).toContain('drop function if exists public.gestao_vistoria_transicao(uuid, uuid, integer, text, jsonb, jsonb)')
})
