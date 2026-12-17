import { createHash, randomUUID } from 'node:crypto'

type Row = Record<string, unknown>

export interface ConsultaGravada {
  table: string
  op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' | 'rpc'
  /** pares coluna=valor dos `.eq(...)`, para o teste afirmar o escopo de tenant. */
  eq: Record<string, unknown>
}

/**
 * Supabase em memória, só o que o repository de documentos usa: `eq`, `neq`, `not`,
 * `is`, `in`, `gt`, `gte`, `lt`, `lte`, `order`, `limit`, `range`, `select` (com projeção de
 * colunas), `insert`, `update`, `delete`, `maybeSingle`, `single`, e `storage.list`.
 *
 * Filtro por caminho de jsonb (`dados->>campo`) também vale, como no PostgREST: o cron de
 * retenção depende dele para não pegar de novo, todo dia, as locações já expurgadas — um fake
 * que ignorasse o filtro deixaria esse defeito passar.
 *
 * Existe, além do `fakeSupabase` (que devolve respostas roteirizadas), porque
 * aqui o que se testa é ISOLAMENTO: o teste precisa que a query de verdade
 * filtre por tenant e por corretor, senão ele passa mesmo sem o `where`. A
 * projeção de colunas também vale: um `select` sem `storage_path` não devolve
 * `storage_path`, como o PostgREST.
 */
export function memoriaSupabase(inicial: Record<string, Row[]> = {}) {
  const tabelas: Record<string, Row[]> = Object.fromEntries(Object.entries(inicial).map(([k, v]) => [k, v.map((r) => ({ ...r }))]))
  const TABELAS_COM_CRIADO_EM = ['gestao_vistoria_eventos', 'gestao_vistoria_ocorrencias']
  const consultas: ConsultaGravada[] = []
  let relogio = Date.parse('2026-11-17T12:00:00Z')

  /** Coluna, ou `coluna->>chave` de um jsonb (devolve texto ou null, como o operador do Postgres). */
  const valor = (r: Row, c: string): unknown => {
    if (!c.includes('->>')) return r[c]
    const [col, chave] = c.split('->>') as [string, string]
    const v = (r[col] as Row | null | undefined)?.[chave]
    return v == null ? null : String(v)
  }
  /** Comparação de ordem do SQL: null nunca casa. */
  const compara = (r: Row, c: string, ok: (a: string) => boolean) => valor(r, c) != null && ok(String(valor(r, c)))

  function from(table: string) {
    tabelas[table] ??= []
    const preds: ((r: Row) => boolean)[] = []
    const eq: Record<string, unknown> = {}
    let op: ConsultaGravada['op'] = 'select'
    let colunas: string[] | null = null
    let patch: Row = {}
    let novo: Row | Row[] | null = null
    let conflito: { colunas: string[]; ignorar: boolean } | null = null
    let ordenar: string | null = null
    let crescente = false
    let limite = Infinity
    let inicio = 0
    let unico: 'maybe' | 'single' | null = null
    let contar = false

    const chain: Record<string, unknown> = {
      select(c?: string, opcoes?: { count?: string; head?: boolean }) {
        if (opcoes?.count) contar = true
        colunas = !c || c.trim() === '*' ? null : c.split(',').map((x) => x.trim())
        return chain
      },
      insert(v: Row | Row[]) { op = 'insert'; novo = v; return chain },
      // Como o PostgREST com `ignoreDuplicates`: linha que já existe pela chave do `onConflict` não volta no select.
      upsert(v: Row, o: { onConflict?: string; ignoreDuplicates?: boolean } = {}) {
        op = 'upsert'; novo = v
        conflito = { colunas: (o.onConflict ?? 'id').split(',').map((x) => x.trim()), ignorar: o.ignoreDuplicates === true }
        return chain
      },
      update(v: Row) { op = 'update'; patch = v; return chain },
      delete() { op = 'delete'; return chain },
      eq(c: string, v: unknown) { eq[c] = v; preds.push((r) => valor(r, c) === v); return chain },
      gt(c: string, v: unknown) { preds.push((r) => compara(r, c, (a) => a > String(v))); return chain },
      gte(c: string, v: unknown) { preds.push((r) => String(r[c]) >= String(v)); return chain },
      lt(c: string, v: unknown) { preds.push((r) => compara(r, c, (a) => a < String(v))); return chain },
      lte(c: string, v: unknown) { preds.push((r) => compara(r, c, (a) => a <= String(v))); return chain },
      neq(c: string, v: unknown) { preds.push((r) => valor(r, c) !== v); return chain },
      not(c: string, o: string, v: unknown) {
        preds.push((r) => (o === 'is' ? valor(r, c) !== v && !(v === null && valor(r, c) == null) : valor(r, c) !== v))
        return chain
      },
      is(c: string, v: unknown) { preds.push((r) => (v === null ? valor(r, c) == null : valor(r, c) === v)); return chain },
      in(c: string, vs: unknown[]) { preds.push((r) => vs.includes(valor(r, c))); return chain },
      // Decrescente salvo `ascending: true` explícito: era o único sentido antes, e os testes antigos contam com ele.
      order(c: string, o?: { ascending?: boolean }) { ordenar = c; crescente = o?.ascending === true; return chain },
      limit(n: number) { limite = n; return chain },
      range(de: number, ate: number) { inicio = de; limite = ate - de + 1; return chain },
      maybeSingle() { unico = 'maybe'; return chain },
      single() { unico = 'single'; return chain },
    }

    const proj = (r: Row): Row => (colunas ? Object.fromEntries(colunas.map((c) => [c, r[c]])) : { ...r })

    chain.then = (ok: (v: unknown) => unknown, err?: (e: unknown) => unknown) => {
      consultas.push({ table, op, eq: { ...eq } })
      let data: unknown
      let error: unknown = null
      const existente = op === 'upsert' ? tabelas[table]!.find((r) => conflito!.colunas.every((c) => r[c] === novo![c])) : undefined
      if (op === 'upsert' && existente) {
        if (!conflito!.ignorar) Object.assign(existente, novo)
        data = conflito!.ignorar ? [] : [existente]
      } else if (op === 'insert' || op === 'upsert') {
        const agora = new Date((relogio += 1000)).toISOString()
        // `criado_em` só onde a 0067 tem esse default: nas outras tabelas a coluna não existe, e testes conferem o
        // conjunto exato de colunas gravadas (ex.: `gestao_eventos` em portal-acoes.test.ts).
        const criadoEm = TABELAS_COM_CRIADO_EM.includes(table) ? { criado_em: agora } : {}
        // Insert em lote (array), como o PostgREST: `insertPropertyImages` grava várias fotos de uma vez.
        const linhasNovas = (Array.isArray(novo) ? novo : [novo]).map((n) => ({ id: randomUUID(), created_at: agora, updated_at: agora, quando: agora, ...criadoEm, ...n }))
        tabelas[table]!.push(...linhasNovas)
        data = linhasNovas
      } else {
        const alvo = tabelas[table]!.filter((r) => preds.every((p) => p(r)))
        if (op === 'update') { for (const r of alvo) Object.assign(r, patch); data = alvo }
        else if (op === 'delete') { tabelas[table] = tabelas[table]!.filter((r) => !alvo.includes(r)); data = alvo }
        else data = alvo
      }
      let lista = data as Row[]
      if (ordenar) {
        const o = ordenar
        lista = [...lista].sort((a, b) => (crescente ? String(a[o]).localeCompare(String(b[o])) : String(b[o]).localeCompare(String(a[o]))))
      }
      lista = lista.slice(inicio, inicio + limite).map(proj)
      if (unico) {
        if (!lista.length && unico === 'single') { data = null; error = { code: 'PGRST116', message: 'sem linha' } }
        else data = lista[0] ?? null
      } else data = lista
      if (contar) return Promise.resolve({ data: null, error, count: (data as Row[] | null)?.length ?? 0 }).then(ok, err)
      return Promise.resolve({ data, error }).then(ok, err)
    }
    return chain
  }

  const objetos = new Map<string, Blob>()
  /**
   * Bucket de quem entrou por `upload`. `objetos` segue chaveado só pelo caminho (testes antigos escrevem direto
   * nele); este mapa deixa o teste de classificados afirmar "no privado e NÃO no público".
   */
  const bucketDe = new Map<string, string>()
  const eventosStorage: { op: string; caminho: string; extra?: unknown; opcoes?: unknown }[] = []
  const storage = {
    from(bucket: string) {
      return {
        async createSignedUploadUrl(caminho: string, opcoes?: unknown) {
          eventosStorage.push({ op: 'upload-url', caminho, extra: bucket, opcoes })
          return { data: { signedUrl: `https://storage.exemplo/${bucket}/${caminho}?up`, token: 'tok', path: caminho }, error: null }
        },
        async upload(caminho: string, corpo: Buffer | Uint8Array | Blob, opcoes?: { upsert?: boolean }) {
          eventosStorage.push({ op: 'upload', caminho, extra: bucket, opcoes })
          if (objetos.has(caminho) && opcoes?.upsert !== true) return { data: null, error: { message: 'The resource already exists' } }
          objetos.set(caminho, corpo instanceof Blob ? corpo : new Blob([corpo as BlobPart]))
          bucketDe.set(caminho, bucket)
          return { data: { path: caminho }, error: null }
        },
        getPublicUrl(caminho: string) {
          return { data: { publicUrl: `https://storage.exemplo/${bucket}/${caminho}` } }
        },
        async download(caminho: string) {
          const b = objetos.get(caminho)
          return b ? { data: b, error: null } : { data: null, error: { message: 'Object not found' } }
        },
        /**
         * Um nível, como o Storage: arquivo com `id`, "pasta" (prefixo de outros objetos) com `id: null`.
         * Paginado por `limit`/`offset` para quem lê em blocos.
         */
        async list(prefixo: string, opcoes: { limit?: number; offset?: number } = {}) {
          eventosStorage.push({ op: 'list', caminho: prefixo })
          const nomes = new Map<string, { name: string; id: string | null }>()
          for (const chave of objetos.keys()) {
            if (!chave.startsWith(`${prefixo}/`)) continue
            const resto = chave.slice(prefixo.length + 1).split('/')
            if (!nomes.has(resto[0]!)) nomes.set(resto[0]!, { name: resto[0]!, id: resto.length > 1 ? null : `obj:${chave}` })
          }
          const de = opcoes.offset ?? 0
          return { data: [...nomes.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(de, de + (opcoes.limit ?? 100)), error: null }
        },
        async remove(caminhos: string[]) {
          for (const c of caminhos) { objetos.delete(c); bucketDe.delete(c) }
          eventosStorage.push({ op: 'remove', caminho: caminhos.join(',') })
          return { data: null, error: null }
        },
        async createSignedUrl(caminho: string, segundos: number, opcoes?: unknown) {
          eventosStorage.push({ op: 'signed-url', caminho, extra: { segundos, opcoes } })
          return { data: { signedUrl: `https://storage.exemplo/${bucket}/${caminho}?sig` }, error: null }
        },
      }
    },
  }

  /**
   * `gestao_vistoria_transicao` (0069), com a mesma garantia da função no banco: o UPDATE da vistoria e o INSERT do
   * evento ficam os dois ou nenhum. O evento entra por `db.from(...)` — e não pelo `from` daqui — para o teste que
   * troca `m.db.from` e faz o insert de eventos falhar continuar valendo: a falha agora desfaz o estado.
   *
   * O hash é de `JSON.stringify`, não de `jsonb::text` como no banco: o teste confere que ele vai no evento, e não
   * o número.
   */
  const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
  const funcoes: Record<string, (a: Row) => Promise<{ data: unknown; error: unknown }>> = {
    async gestao_vistoria_transicao(a) {
      const v = (tabelas.gestao_vistorias ??= []).find(
        (r) => r.tenant_id === a.p_tenant_id && r.id === a.p_id && r.versao === a.p_versao && (a.p_estado_exigido == null || r.estado === a.p_estado_exigido),
      )
      if (!v) return { data: false, error: null }
      const antes = { ...v }
      Object.assign(v, a.p_campos as Row, { versao: (v.versao as number) + 1 })
      const ev = a.p_evento as Row
      const adendos = (v.adendos as unknown[] | undefined) ?? []
      const dados = { ...(ev.dados as Row), laudoSha256: sha(v.laudo), ...(adendos.length ? { adendosSha256: sha(adendos) } : {}) }
      const { error } = await db.from('gestao_vistoria_eventos').insert({
        tenant_id: v.tenant_id, vistoria_id: v.id, locacao_id: v.locacao_id, tipo: ev.tipo,
        ator_member_id: ev.ator_member_id ?? null, ator_portal_user_id: ev.ator_portal_user_id ?? null, ator_nome: ev.ator_nome ?? '', dados,
      })
      if (error) {
        for (const k of Object.keys(v)) delete v[k]
        Object.assign(v, antes)
        return { data: null, error }
      }
      return { data: true, error: null }
    },
  }
  function rpc(nome: string, args: Row) {
    consultas.push({ table: `rpc:${nome}`, op: 'rpc', eq: { tenant_id: args.p_tenant_id } })
    const f = funcoes[nome]
    return f ? f(args) : Promise.resolve({ data: null, error: { message: `função ${nome} não simulada` } })
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db: any = { from, storage, rpc }
  /** Caminhos que subiram por `upload` e continuam no bucket. */
  const noBucket = (bucket: string) => [...bucketDe].filter(([c, b]) => b === bucket && objetos.has(c)).map(([c]) => c).sort()
  return { db, tabelas, consultas, objetos, eventosStorage, noBucket }
}
