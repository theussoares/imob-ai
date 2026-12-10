import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { criarClienteGestao, type Fetcher } from '../../app/services/clienteGestao'
import type { GestaoRepository } from '../../app/services/GestaoRepository'
import { HttpGestaoRepository, type Subir } from '../../app/services/HttpGestaoRepository'
import { MockGestaoRepository, type VistoriaDemo } from '../../app/services/MockGestaoRepository'
import { ehVistoriaDaGestao } from '../../domain/vistoria-respostas'
import { armazemEmMemoria, criarServidorFalso, MSG_409 } from '../helpers/servidor-falso'

/**
 * Contrato do `GestaoRepository`: a MESMA suíte roda contra o mock (domínio sobre localStorage) e
 * contra o http (cliente + `$fetch` falso). Se um passar e o outro não, trocar
 * `NUXT_PUBLIC_GESTAO_BACKEND` mudaria o comportamento da tela — que é o que este teste impede.
 */

const pdf = () => new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'RG.pdf', { type: 'application/pdf' })
const arquivo = () => {
  const file = pdf()
  return { name: file.name, size: file.size, file }
}

interface Fabrica {
  nome: string
  criar(): { repo: GestaoRepository }
}

function montarHttp(servidor = criarServidorFalso()): GestaoRepository {
  const versoes = new Map<string, number>()
  const api = criarClienteGestao({ fetcher: servidor.fetcher, token: () => 'tok' })
  const subir: Subir = async (url) => void servidor.subidas.push(url)
  return new HttpGestaoRepository(api, { ler: (k) => versoes.get(k), gravar: (k, v) => void versoes.set(k, v) }, () => 'dono', subir)
}

const fabricas: Fabrica[] = [
  {
    nome: 'mock',
    criar: () => ({ repo: new MockGestaoRepository(armazemEmMemoria(), () => ({ nome: 'Helena' }), async () => { throw new Error('sem semente') }, () => '17/11/2026 10:00') }),
  },
  { nome: 'http', criar: () => ({ repo: montarHttp() }) },
]

describe.each(fabricas)('GestaoRepository — $nome', ({ criar }) => {
  it('carrega vendas, locações, matriz e corretores', async () => {
    const { repo } = criar()
    const d = await repo.carregar()
    expect(d.processos.length).toBeGreaterThan(0)
    expect(d.locacoes.length).toBeGreaterThan(0)
    expect(d.corretores.length).toBeGreaterThan(0)
    expect(d.matriz.valores.dono).toBe('sim')
    expect(d.processos.every((p) => Array.isArray(p.adiantamentos) && p.fin)).toBe(true)
  })

  it('abre uma venda e a ação de status chega ao agregado', async () => {
    const { repo } = criar()
    const dados = await repo.carregar()
    const aberta = await repo.abrirVenda({ imovel: 'Casa 12', vendedor: 'Ana', comprador: 'Beto', corretorId: dados.corretores[0]!.id })
    expect(aberta.ok).toBe(true)
    const id = aberta.ok ? aberta.processo!.id : ''
    expect(id).toMatch(/^V-\d{4}-\d{4}$/)
    const r = await repo.executar('venda', id, 'mudarStatus', { status: 'Proposta realizada' })
    expect(r.ok && r.processo!.status).toBe('Proposta realizada')
    // O histórico registra a ação; o ator é de quem executa (servidor/sessão), nunca do corpo.
    expect(r.ok && r.processo!.hist[0]!.acao).toMatch(/status/i)
  })

  it('devolve a frase do domínio quando a regra recusa (422)', async () => {
    const { repo } = criar()
    const dados = await repo.carregar()
    const id = dados.processos[0]!.id
    const r = await repo.executar('venda', id, 'salvarObservacao', { obs: 'x'.repeat(2500) })
    expect(r.ok).toBe(false)
    expect(!r.ok && r.erro).toMatch(/2000|caracteres/i)
    expect(!r.ok && r.conflito).toBeFalsy()
  })

  it('abre locação e roda ações pelo nome', async () => {
    const { repo } = criar()
    const dados = await repo.carregar()
    const aberta = await repo.abrirLocacao({ locador: 'Lia', locatario: 'Caio', imovelId: 'im-101', imovel: 'Apto 3', corretorId: dados.corretores[0]!.id })
    expect(aberta.ok).toBe(true)
    const id = aberta.ok ? aberta.locacao!.id : ''
    const g = await repo.executar('locacao', id, 'salvarGarantia', { tipo: 'Caução', detalhe: '3 meses' })
    expect(g.ok && g.locacao!.garantia?.tipo).toBe('Caução')
    const de_novo = await repo.executar('locacao', id, 'salvarGarantia', { tipo: 'Seguro-fiança', detalhe: 'Maria' })
    expect(de_novo.ok && de_novo.locacao!.garantia?.tipo).toBe('Seguro-fiança')
  })

  it('abre contrato já vigente: Ativa, etapa 8, 2 a 6 dispensadas; erro de contrato volta como frase', async () => {
    const { repo } = criar()
    const dados = await repo.carregar()
    const base = {
      locador: { nome: 'Ana', cpf: '' },
      locatario: { nome: 'Bruno', cpf: '' },
      imovelId: 'im-101',
      imovel: 'Apto 3',
      corretorId: dados.corretores[0]!.id,
      contrato: { valor: 2500, diaVencimento: 10, inicio: '2025-03-01', fim: '2027-03-01', reajuste: 'IGP-M' as const, taxaPct: 10 },
    }
    const r = await repo.abrirLocacaoVigente(base)
    expect(r.ok && r.locacao).toMatchObject({ status: 'Ativa', etapa: 8, dispensadas: [2, 3, 4, 5, 6] })
    const ruim = await repo.abrirLocacaoVigente({ ...base, contrato: { ...base.contrato, valor: 0 } })
    expect(!ruim.ok && ruim.erro).toBe('Informe o valor do aluguel.')
  })

  it('documento: envia, confere, apaga, restaura e baixa', async () => {
    const { repo } = criar()
    const dados = await repo.carregar()
    const alvo = { tipo: 'venda' as const, id: dados.processos[0]!.id }
    const env = await repo.enviarDocumento(alvo, arquivo(), { categoria: 'pessoas' })
    expect(env.ok).toBe(true)
    const doc = env.ok ? env.documento! : null
    expect(doc?.nome).toBe('RG.pdf')
    expect((await repo.documentosDoAlvo(alvo.tipo, alvo.id)).some((d) => d.id === doc!.id)).toBe(true)

    const conf = await repo.conferirDocumento(doc!)
    expect(conf.ok && conf.documento!.estado).toBe('conferido')
    const apag = await repo.apagarDocumento(doc!)
    expect(apag.ok && apag.documento!.apagado).toBeTruthy()
    expect((await repo.lixeira()).some((d) => d.id === doc!.id)).toBe(true)
    expect((await repo.documentosDoAlvo(alvo.tipo, alvo.id)).some((d) => d.id === doc!.id)).toBe(false)
    const rest = await repo.restaurarDocumento(doc!)
    expect(rest.ok && rest.documento!.apagado).toBeNull()

    const baixar = await repo.baixarDocumento(doc!)
    expect(baixar.ok).toBe(true)
  })

  it('nova versão de documento sobe o número de versões', async () => {
    const { repo } = criar()
    const dados = await repo.carregar()
    const alvo = { tipo: 'venda' as const, id: dados.processos[0]!.id }
    const env = await repo.enviarDocumento(alvo, arquivo(), { categoria: 'pessoas' })
    const doc = env.ok ? env.documento! : null
    const v2 = await repo.novaVersaoDocumento(doc!, alvo.tipo, arquivo())
    expect(v2.ok && v2.documento!.versoes).toBe(doc!.versoes + 1)
  })

  it('salva matriz e configurações e faz a consulta cadastral (simulada, documento mascarado)', async () => {
    const { repo } = criar()
    const dados = await repo.carregar()
    const m = { ...dados.matriz, financeiro: dados.matriz.financeiro }
    expect((await repo.salvarMatriz(m)).ok).toBe(true)
    const c = await repo.salvarConfig({ ...dados.config, comissaoPct: 4 })
    expect(c.ok && c.config.comissaoPct).toBe(4)
    const q = await repo.consultar({ documento: '529.982.247-25', finalidade: 'Locação' })
    expect(q.ok && q.consulta.documentoMascarado).not.toContain('529.982.247')
    const ruim = await repo.consultar({ documento: '123', finalidade: 'Locação' })
    expect(ruim.ok).toBe(false)
  })

  it('vistoria: cria, lista, lê, grava o laudo pela versão, envia e devolve', async () => {
    const { repo } = criar()
    const dados = await repo.carregar()
    const aberta = await repo.abrirLocacao({ locador: 'Lia', locatario: 'Caio', imovelId: 'im-101', imovel: 'Apto 3', corretorId: dados.corretores[0]!.id })
    const locacaoId = aberta.ok ? aberta.locacao!.id : ''
    const vs = await repo.listarVistoriadores()
    expect(vs.ok && vs.vistoriadores.length).toBeGreaterThan(0)
    // O primeiro da lista é quem está no painel («ou a si mesmo», spec): é o que deixa o demo percorrer o ciclo.
    const eu = vs.ok ? vs.vistoriadores[0]!.id : ''

    const criada = await repo.criarVistoria({ locacaoId, tipo: 'entrada', vistoriadorId: eu })
    expect(criada.ok).toBe(true)
    const v = criada.ok ? criada.vistoria : null!
    expect(v).toMatchObject({ tipo: 'entrada', estado: 'rascunho', locacaoId, podeEditar: true })
    expect(v.laudo.ambientes.length).toBeGreaterThan(0)

    const lista = await repo.listarVistorias({ locacaoId })
    expect(lista.ok && lista.vistorias.map((x) => x.id)).toEqual([v.id])
    const lida = await repo.obterVistoria(v.id)
    expect(lida.ok && lida.vistoria.versao).toBe(v.versao)

    const laudo = { ambientes: v.laudo.ambientes.slice(0, 1) }
    const velha = await repo.gravarLaudo(v.id, laudo, v.versao - 1)
    expect(velha).toMatchObject({ ok: false, conflito: true })
    const gravada = await repo.gravarLaudo(v.id, laudo, v.versao)
    expect(gravada.ok && gravada.vistoria.laudo.ambientes).toHaveLength(1)
    const versao = gravada.ok ? gravada.vistoria.versao : 0
    expect(versao).toBe(v.versao + 1)

    const enviada = await repo.acaoVistoria(v.id, 'enviarRevisao', versao)
    expect(enviada.ok && enviada.vistoria.estado).toBe('em_revisao')
    const devolvida = await repo.acaoVistoria(v.id, 'devolver', versao + 1, { motivo: 'Faltou a cozinha.' })
    expect(devolvida.ok && devolvida.vistoria.estado).toBe('devolvida')
    expect(devolvida.ok && ehVistoriaDaGestao(devolvida.vistoria) && devolvida.vistoria.eventos.map((e) => e.tipo)).toEqual(['criada', 'enviada_revisao', 'devolvida'])
  })

  it('vistoria: publicar sem inquilino com acesso é recusado com a frase, não como conflito', async () => {
    const { repo } = criar()
    const dados = await repo.carregar()
    const aberta = await repo.abrirLocacao({ locador: 'Lia', locatario: 'Caio', imovelId: 'im-101', imovel: 'Apto 3', corretorId: dados.corretores[0]!.id })
    const locacaoId = aberta.ok ? aberta.locacao!.id : ''
    const vs = await repo.listarVistoriadores()
    const criada = await repo.criarVistoria({ locacaoId, tipo: 'entrada', vistoriadorId: vs.ok ? vs.vistoriadores[0]!.id : '' })
    const v = criada.ok ? criada.vistoria : null!
    const r = await repo.acaoVistoria(v.id, 'publicar', v.versao)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.erro).toMatch(/Área do Cliente/)
    expect(!r.ok && r.conflito).toBeFalsy()
    // Segunda vistoria de entrada na mesma locação: a regra «uma por tipo» chega como frase.
    const outra = await repo.criarVistoria({ locacaoId, tipo: 'entrada', vistoriadorId: vs.ok ? vs.vistoriadores[0]!.id : '' })
    expect(!outra.ok && outra.erro).toMatch(/já tem uma vistoria de entrada/)
    const midias = await repo.midiasDaVistoria(v.id)
    expect(midias).toEqual({ ok: true, midias: [] })
  })

  it('problema relatado: lista, marca como visto uma vez só e sai da fila dos não vistos', async () => {
    // O demo traz um relato fictício: sem ele a fila «Problemas não vistos» só existiria em produção, onde
    // ninguém testa a tela antes do primeiro inquilino com goteira.
    const { repo } = criar()
    await repo.carregar()
    const todas = await repo.listarOcorrencias()
    const o = todas.ok ? todas.ocorrencias.find((x) => !x.vistoEm) : undefined
    expect(o).toBeTruthy()

    const vista = await repo.marcarOcorrenciaVista(o!.id)
    expect(vista.ok && vista.ocorrencia.vistoEm).toBeTruthy()
    expect(vista.ok && vista.ocorrencia.vistoPorNome).toBeTruthy()
    // O segundo clique (outra aba, outro membro) não troca quem viu nem quando.
    const deNovo = await repo.marcarOcorrenciaVista(o!.id)
    expect(deNovo.ok && deNovo.ocorrencia.vistoEm).toBe(vista.ok && vista.ocorrencia.vistoEm)

    const naoVistas = await repo.listarOcorrencias({ naoVistas: true })
    expect(naoVistas.ok && naoVistas.ocorrencias.map((x) => x.id)).not.toContain(o!.id)
    const daLocacao = await repo.listarOcorrencias({ locacaoId: o!.locacaoId })
    expect(daLocacao.ok && daLocacao.ocorrencias.map((x) => x.id)).toContain(o!.id)
    expect(daLocacao.ok && daLocacao.ocorrencias.every((x) => x.locacaoId === o!.locacaoId)).toBe(true)

    const nenhuma = await repo.marcarOcorrenciaVista('ocorrencia-que-nao-existe')
    expect(!nenhuma.ok && nenhuma.erro).toMatch(/não encontrado/)
  })
})

describe('GestaoRepository — http: erros e concorrência', () => {
  it('age num contrato que a tela nunca leu (fila do Financeiro): lê a versão antes, em vez de enviar `versao` vazia', async () => {
    const servidor = criarServidorFalso()
    const id = (await montarHttp(servidor).carregar()).locacoes[0]!.id
    const enviados: { versao?: unknown }[] = []
    const espiao = { ...servidor, fetcher: ((url: string, opts?: { method?: string; body?: unknown }) => {
      if (opts?.method === 'POST') enviados.push(opts.body as { versao?: unknown })
      return (servidor.fetcher as (u: string, o?: unknown) => unknown)(url, opts)
    }) as typeof servidor.fetcher }
    const semLeitura = montarHttp(espiao) // nenhuma versão guardada
    const r = await semLeitura.executar('locacao', id, 'salvarGarantia', { tipo: 'Caução', detalhe: 'a' })
    expect(r.ok).toBe(true)
    expect(typeof enviados.at(-1)?.versao).toBe('number')
  })

  it('erro cru de validação (inglês) nunca chega à tela', async () => {
    const { paraFalha } = await import('../../app/services/clienteGestao')
    const f = paraFalha({ statusCode: 422, statusMessage: 'Invalid input: expected number, received undefined' })
    expect(f.ok === false && f.erro).toBe('Dados inválidos. Confira os campos e tente de novo.')
  })

  it('409 de versão vira conflito com a frase «alterado por outra pessoa»', async () => {
    const servidor = criarServidorFalso()
    const aba1 = montarHttp(servidor)
    const aba2 = montarHttp(servidor)
    const d1 = await aba1.carregar()
    await aba2.carregar()
    const id = d1.locacoes[0]!.id
    // A aba 1 grava; a aba 2 ainda tem a versão antiga.
    expect((await aba1.executar('locacao', id, 'salvarGarantia', { tipo: 'Caução', detalhe: 'a' })).ok).toBe(true)
    const r = await aba2.executar('locacao', id, 'salvarGarantia', { tipo: 'Seguro-fiança', detalhe: 'b' })
    expect(r).toMatchObject({ ok: false, conflito: true, erro: MSG_409 })
    // Recarregar traz a versão nova e a tentativa seguinte vale.
    expect((await aba2.recarregar('locacao', id)).ok).toBe(true)
    expect((await aba2.executar('locacao', id, 'salvarGarantia', { tipo: 'Seguro-fiança', detalhe: 'b' })).ok).toBe(true)
  })

  it('venda: aba defasada recebe o conflito e, relida, grava (o servidor exige a versão)', async () => {
    const servidor = criarServidorFalso()
    const aba1 = montarHttp(servidor)
    const aba2 = montarHttp(servidor)
    const d1 = await aba1.carregar()
    await aba2.carregar()
    const id = d1.processos.find((p) => !p.arquivado)!.id
    expect((await aba1.executar('venda', id, 'salvarObservacao', { obs: 'a' })).ok).toBe(true)
    expect(await aba2.executar('venda', id, 'salvarObservacao', { obs: 'b' })).toMatchObject({ ok: false, conflito: true, erro: MSG_409 })
    expect((await aba2.recarregar('venda', id)).ok).toBe(true)
    expect((await aba2.executar('venda', id, 'salvarObservacao', { obs: 'b' })).ok).toBe(true)
  })

  it('contrato de venda enviado: devolve o processo com `pdf` e a versão nova, e a ação seguinte não toma 409', async () => {
    const servidor = criarServidorFalso()
    const repo = montarHttp(servidor)
    const d = await repo.carregar()
    const p = d.processos.find((x) => !x.arquivado && !x.pdf)!
    const env = await repo.enviarDocumento({ tipo: 'venda', id: p.id }, arquivo(), { categoria: 'venda' })
    expect(env.ok && env.processo).toMatchObject({ id: p.id, pdf: true })
    expect((await repo.executar('venda', p.id, 'salvarObservacao', { obs: 'depois do contrato' })).ok).toBe(true)

    const doc = env.ok ? env.documento! : null
    const apagado = await repo.apagarDocumento(doc!)
    expect(apagado.ok && apagado.processo).toMatchObject({ id: p.id, pdf: false })
    expect((await repo.executar('venda', p.id, 'salvarObservacao', { obs: 'sem contrato' })).ok).toBe(true)
    const volta = await repo.restaurarDocumento(doc!)
    expect(volta.ok && volta.processo).toMatchObject({ pdf: true })
  })

  it('documento de outra categoria não relê o processo (nenhuma chamada a mais)', async () => {
    const servidor = criarServidorFalso()
    const repo = montarHttp(servidor)
    const d = await repo.carregar()
    const antes = servidor.chamadas.length
    const env = await repo.enviarDocumento({ tipo: 'venda', id: d.processos[0]!.id }, arquivo(), { categoria: 'pessoas' })
    expect(env.ok && env.processo).toBeUndefined()
    expect(servidor.chamadas.slice(antes).some((c) => /vendas\//.test(c.url))).toBe(false)
  })

  it('página de vendas: o servidor filtra e conta; q e status vazios nem vão na query', async () => {
    const servidor = criarServidorFalso()
    const repo = montarHttp(servidor) as HttpGestaoRepository
    await repo.carregar()
    const r = await repo.paginaVendas({ pagina: 1, q: '  ', status: '' })
    expect(r).toMatchObject({ pagina: 1, porPagina: 24 })
    expect(r.total).toBeGreaterThan(0)
    const chamada = servidor.chamadas.at(-1)!
    expect(chamada).toMatchObject({ metodo: 'GET', url: '/api/gestao/vendas' })
    expect(servidor.consultas.at(-1)).toEqual({ pagina: 1 })

    const filtrada = await repo.paginaVendas({ pagina: 1, q: ' Roberto ', status: 'Em negociação' })
    expect(servidor.consultas.at(-1)).toEqual({ pagina: 1, q: 'Roberto', status: 'Em negociação' })
    expect(filtrada.total).toBeLessThanOrEqual(r.total)
  })

  it('página de vendas: guarda a versão de cada item, então agir direto da lista não toma 409', async () => {
    const repo = montarHttp(criarServidorFalso()) as HttpGestaoRepository
    const pag = await repo.paginaVendas({ pagina: 1, q: '', status: '' })
    const p = pag.itens.find((x) => !x.arquivado)!
    expect((await repo.executar('venda', p.id, 'salvarObservacao', { obs: 'da lista' })).ok).toBe(true)
  })

  it('página de locações: mesma forma, sem arquivadas', async () => {
    const repo = montarHttp(criarServidorFalso()) as HttpGestaoRepository
    const pag = await repo.paginaLocacoes({ pagina: 1, q: '', status: '' })
    expect(pag.itens.length).toBeGreaterThan(0)
    expect(pag.itens.every((l) => !l.arquivado)).toBe(true)
    expect(pag).toMatchObject({ pagina: 1, porPagina: 24, paginas: 1 })
    const alem = await repo.paginaLocacoes({ pagina: 9, q: '', status: '' })
    expect(alem.itens).toEqual([])
    expect(alem.total).toBe(pag.total)
  })

  it('arquivados: a página pede `arquivados=1` (venda) e `arquivadas=1` (locação) e só traz arquivados', async () => {
    const servidor = criarServidorFalso()
    const repo = montarHttp(servidor) as HttpGestaoRepository
    const v = await repo.paginaVendas({ pagina: 1, q: '', status: '', arquivados: true })
    expect(servidor.consultas.at(-1)).toEqual({ pagina: 1, arquivados: 1 })
    expect(v.itens.every((p) => p.arquivado)).toBe(true)
    await repo.paginaLocacoes({ pagina: 2, q: 'x', status: '', arquivados: true })
    expect(servidor.consultas.at(-1)).toEqual({ pagina: 2, arquivadas: 1, q: 'x' })
  })

  it('página de documentos: manda aba, categoria, busca e processo; recebe contagem das abas', async () => {
    const servidor = criarServidorFalso()
    const repo = montarHttp(servidor) as HttpGestaoRepository
    const r = await repo.paginaDocumentos({ pagina: 1, q: 'rg', aba: 'documentos', categoria: 'pessoas', processo: '', de: '' })
    expect(servidor.chamadas.at(-1)).toMatchObject({ metodo: 'GET', url: '/api/gestao/documentos/pagina' })
    expect(servidor.consultas.at(-1)).toEqual({ categoria: 'pessoas', q: 'rg' })
    expect(r.abas).toMatchObject({ documentos: expect.any(Number), lixeira: expect.any(Number), 'sem-pdf': expect.any(Number) })
    expect(r.itens.every((d) => d.categoria === 'pessoas')).toBe(true)
  })

  it('manda Authorization: Bearer em toda chamada autenticada', async () => {
    const servidor = criarServidorFalso()
    const repo = montarHttp(servidor)
    await repo.carregar()
    expect(servidor.chamadas.length).toBeGreaterThan(3)
    expect(servidor.chamadas.every((c) => c.auth === 'Bearer tok')).toBe(true)
  })

  it('token recusado (401) vira sessaoExpirada e avisa quem escuta', async () => {
    const servidor = criarServidorFalso({ tokenValido: 'outro' })
    let avisos = 0
    const api = criarClienteGestao({ fetcher: servidor.fetcher, token: () => 'tok', aoSessaoExpirada: () => void avisos++ })
    const repo = new HttpGestaoRepository(api, { ler: () => undefined, gravar: () => {} }, () => 'dono')
    await expect(repo.carregar()).rejects.toMatchObject({ status: 401 })
    expect(avisos).toBeGreaterThan(0)
    const r = await repo.executar('venda', 'V-2026-0001', 'mudarStatus', { status: 'Proposta realizada' })
    expect(r).toMatchObject({ ok: false, sessaoExpirada: true })
  })

  it('o arquivo sobe para a URL assinada que o servidor devolveu, antes de confirmar', async () => {
    const servidor = criarServidorFalso()
    const repo = montarHttp(servidor)
    const d = await repo.carregar()
    await repo.enviarDocumento({ tipo: 'venda', id: d.processos[0]!.id }, arquivo(), { categoria: 'pessoas' })
    expect(servidor.subidas).toHaveLength(1)
    expect(servidor.subidas[0]).toMatch(/^https:\/\/storage\.falso\/pend-/)
    const ordem = servidor.chamadas.map((c) => c.url).filter((u) => u.includes('documentos'))
    expect(ordem[0]).toBe('/api/gestao/documentos/upload')
    expect(ordem[1]).toMatch(/\/confirmar$/)
  })

  it('sem arquivo de verdade não há envio (nada de «documento» só com nome)', async () => {
    const repo = montarHttp()
    const d = await repo.carregar()
    const r = await repo.enviarDocumento({ tipo: 'venda', id: d.processos[0]!.id }, { name: 'RG.pdf', size: 4 }, { categoria: 'pessoas' })
    expect(r).toMatchObject({ ok: false, erro: 'Escolha um arquivo.' })
  })

  it('vistoria: 409 que não é de versão (inquilino sem acesso, publicada) mantém a frase do servidor', async () => {
    const api = criarClienteGestao({
      fetcher: async () => {
        throw Object.assign(new Error('x'), { status: 409, data: { statusCode: 409, statusMessage: 'O inquilino precisa ativar a Área do Cliente antes da publicação.' } })
      },
      token: () => 'tok',
    })
    const repo = new HttpGestaoRepository(api, { ler: () => undefined, gravar: () => {} }, () => 'dono')
    const r = await repo.acaoVistoria('v-1', 'publicar', 3)
    expect(r).toEqual({ ok: false, erro: 'O inquilino precisa ativar a Área do Cliente antes da publicação.' })
  })

  it('vistoria: 409 de versão continua sendo conflito', async () => {
    const api = criarClienteGestao({
      fetcher: async () => {
        throw Object.assign(new Error('x'), { status: 409, data: { statusCode: 409, statusMessage: 'Esta vistoria foi alterada em outro lugar. Recarregue.' } })
      },
      token: () => 'tok',
    })
    const repo = new HttpGestaoRepository(api, { ler: () => undefined, gravar: () => {} }, () => 'dono')
    const r = await repo.gravarLaudo('v-1', { ambientes: [] }, 3)
    expect(r).toMatchObject({ ok: false, conflito: true, erro: 'Esta vistoria foi alterada em outro lugar. Recarregue.' })
  })
})

/**
 * Envio da fila do aparelho. A fila decide pelo status e pelo `data.motivo`, não pela frase: estas respostas
 * são cruas de propósito. A ameaça é a fila tratar como definitiva uma falha passageira (a foto some da fila)
 * ou como passageira uma recusa definitiva (insiste para sempre).
 */
describe('GestaoRepository — http: envio da fila de vistoria', () => {
  type Chamada = { method: string; url: string; body?: unknown }
  const midia = { midiaId: '11111111-1111-4111-8111-111111111111', vistoriaId: 'v-1', alvoId: 'i-1', tipo: 'foto' as const, mime: 'image/jpeg', capturadaEm: null, bytes: new Uint8Array([0xff, 0xd8, 0xff]).buffer }
  function montar(responde: (c: Chamada) => unknown, subir: Subir = async () => {}) {
    const chamadas: Chamada[] = []
    const api = criarClienteGestao({
      fetcher: (async (url: string, o?: { method?: string; body?: unknown }) => {
        const c = { method: o?.method ?? 'GET', url, body: o?.body }
        chamadas.push(c)
        return responde(c)
      }) as Fetcher,
      token: () => 'tok',
    })
    return { chamadas, repo: new HttpGestaoRepository(api, { ler: () => undefined, gravar: () => {} }, () => 'vistoriador', subir) }
  }
  const recusa = (status: number, data?: unknown) => Object.assign(new Error('x'), { status, data: { statusCode: status, statusMessage: 'recusado', data } })

  it('reserva, sobe e confirma; o pedido leva o id do aparelho e o tamanho real', async () => {
    const subidas: string[] = []
    const { chamadas, repo } = montar((c) => (c.url.endsWith('/midias') ? { jaConfirmada: false, uploadUrl: 'https://storage.falso/u', token: 't' } : {}), async (u) => void subidas.push(u))
    expect(await repo.enviarMidiaVistoria(midia)).toEqual({ ok: true })
    expect(chamadas.map((c) => c.url)).toEqual(['/api/gestao/vistorias/v-1/midias', `/api/gestao/vistorias/v-1/midias/${midia.midiaId}/confirmar`])
    expect(chamadas[0]!.body).toMatchObject({ id: midia.midiaId, alvoTipo: 'item', alvoId: 'i-1', tipo: 'foto', mime: 'image/jpeg', tamanho: 3 })
    expect(subidas).toEqual(['https://storage.falso/u'])
  })

  it('já confirmada (resposta anterior perdida na rede) não sobe de novo', async () => {
    let subiu = false
    const { chamadas, repo } = montar(() => ({ jaConfirmada: true }), async () => void (subiu = true))
    expect(await repo.enviarMidiaVistoria(midia)).toEqual({ ok: true })
    expect(subiu).toBe(false)
    expect(chamadas).toHaveLength(1)
  })

  it('upload recusado (caminho já ocupado por um envio anterior) ainda tenta confirmar', async () => {
    const { chamadas, repo } = montar(
      (c) => (c.url.endsWith('/midias') ? { jaConfirmada: false, uploadUrl: 'https://storage.falso/u', token: 't' } : {}),
      async () => {
        throw new Error('upload 400')
      },
    )
    expect(await repo.enviarMidiaVistoria(midia)).toEqual({ ok: true })
    expect(chamadas.at(-1)!.url).toMatch(/\/confirmar$/)
  })

  it('recusa com motivo chega à fila com status e motivo', async () => {
    const { repo } = montar(() => {
      throw recusa(409, { motivo: 'publicada' })
    })
    expect(await repo.enviarMidiaVistoria(midia)).toEqual({ ok: false, status: 409, motivo: 'publicada' })
  })

  it('motivo desconhecido não vira definitivo; rede fora vira status 0', async () => {
    const { repo } = montar(() => {
      throw recusa(422, { motivo: 'outro' })
    })
    expect(await repo.enviarMidiaVistoria(midia)).toEqual({ ok: false, status: 422 })
    const semRede = montar(() => {
      throw new TypeError('Failed to fetch')
    })
    expect(await semRede.repo.enviarMidiaVistoria(midia)).toEqual({ ok: false, status: 0 })
  })

  it('laudo: o 200 devolve a versão nova; o 409 de versão vem sem motivo (é o conflito que o vistoriador resolve)', async () => {
    const ok = montar(() => ({ id: 'v-1', versao: 4 }))
    expect(await ok.repo.sincronizarLaudo('v-1', { ambientes: [] }, 3)).toEqual({ ok: true, versao: 4 })
    expect(ok.chamadas[0]).toMatchObject({ method: 'PUT', url: '/api/gestao/vistorias/v-1/laudo', body: { laudo: { ambientes: [] }, versao: 3 } })
    const conflito = montar(() => {
      throw recusa(409)
    })
    expect(await conflito.repo.sincronizarLaudo('v-1', { ambientes: [] }, 3)).toEqual({ ok: false, status: 409 })
  })
})

describe('GestaoRepository — mock: envio da fila de vistoria', () => {
  // O demo não tem rede de verdade: sem a simulação do «sem sinal», a fila do aparelho nunca teria o que
  // mostrar na demonstração, e quem testa o modo avião veria tudo «enviado» na hora.
  async function montar(online = true) {
    const repo = new MockGestaoRepository(armazemEmMemoria(), () => ({ nome: 'Helena' }), async () => { throw new Error('sem semente') }, () => '17/11/2026 10:00', { online: () => online })
    const dados = await repo.carregar()
    const aberta = await repo.abrirLocacao({ locador: 'Lia', locatario: 'Caio', imovelId: 'im-101', imovel: 'Apto 3', corretorId: dados.corretores[0]!.id })
    const vs = await repo.listarVistoriadores()
    const criada = await repo.criarVistoria({ locacaoId: aberta.ok ? aberta.locacao!.id : '', tipo: 'entrada', vistoriadorId: vs.ok ? vs.vistoriadores[0]!.id : '' })
    return { repo, v: criada.ok ? criada.vistoria : null! }
  }
  const midia = (vistoriaId: string) => ({ midiaId: 'm-1', vistoriaId, alvoId: 'i-1', tipo: 'foto' as const, mime: 'image/jpeg', capturadaEm: null, bytes: new ArrayBuffer(3) })

  it('com rede, aceita a mídia e grava o laudo devolvendo a versão nova', async () => {
    const { repo, v } = await montar()
    expect(await repo.enviarMidiaVistoria(midia(v.id))).toEqual({ ok: true })
    expect(await repo.sincronizarLaudo(v.id, v.laudo, v.versao)).toEqual({ ok: true, versao: v.versao + 1 })
    expect(await repo.sincronizarLaudo(v.id, v.laudo, v.versao)).toEqual({ ok: false, status: 409 })
  })

  it('sem rede, responde como o navegador sem sinal (status 0)', async () => {
    const { repo, v } = await montar(false)
    expect(await repo.enviarMidiaVistoria(midia(v.id))).toEqual({ ok: false, status: 0 })
    expect(await repo.sincronizarLaudo(v.id, v.laudo, v.versao)).toEqual({ ok: false, status: 0 })
  })
})

describe('GestaoRepository — mock: vistoria publicada no demo', () => {
  it('com o acesso do inquilino liberado, publicar abre o prazo e marca a locação (etapa 6)', async () => {
    const armazem = armazemEmMemoria()
    const repo = new MockGestaoRepository(armazem, () => ({ nome: 'Helena' }), async () => { throw new Error('sem semente') }, () => '17/11/2026 10:00', { inquilinoComAcesso: () => true })
    const dados = await repo.carregar()
    const aberta = await repo.abrirLocacao({ locador: 'Lia', locatario: 'Caio', imovelId: 'im-101', imovel: 'Apto 3', corretorId: dados.corretores[0]!.id })
    const locacaoId = aberta.ok ? aberta.locacao!.id : ''
    const vs = await repo.listarVistoriadores()
    const criada = await repo.criarVistoria({ locacaoId, tipo: 'entrada', vistoriadorId: vs.ok ? vs.vistoriadores[0]!.id : '' })
    const v = criada.ok ? criada.vistoria : null!
    const r = await repo.acaoVistoria(v.id, 'publicar', v.versao)
    // Com o prazo correndo, o que sobra à gestão é lançar a contestação que chegar por fora (L10).
    expect(r.ok && r.vistoria).toMatchObject({ estado: 'publicada', acoes: ['registrarContestacao'] })
    expect(r.ok && ehVistoriaDaGestao(r.vistoria) && r.vistoria.prazoAte).toBeTruthy()
    expect(armazem.atual().locacoes.find((l) => l.id === locacaoId)!.vistoriaEntradaPublicada?.vistoriaId).toBe(v.id)
  })
})

describe('GestaoRepository — mock: vistorias guardadas em estado reativo', () => {
  // No navegador o armazém do demo é um `useState`: `ler()` devolve Proxy, e o `structuredClone` de
  // `laudoVigente` recusa Proxy (DataCloneError). Foi assim que a vistoria de saída quebrou o demo depois da
  // entrada publicada; o armazém em array puro dos outros testes não pega isso.
  it('cria a saída a partir da entrada publicada e devolve a entrada vigente', async () => {
    const armazem = armazemEmMemoria()
    const estado = ref<VistoriaDemo[]>([])
    const vistorias = { ler: () => estado.value, gravar: (l: VistoriaDemo[]) => ((estado.value = l), true) }
    const repo = new MockGestaoRepository(armazem, () => ({ nome: 'Helena' }), async () => { throw new Error('sem semente') }, () => '17/11/2026 10:00', { vistorias, inquilinoComAcesso: () => true })
    const dados = await repo.carregar()
    const aberta = await repo.abrirLocacao({ locador: 'Lia', locatario: 'Caio', imovelId: 'im-101', imovel: 'Apto 3', corretorId: dados.corretores[0]!.id })
    const locacaoId = aberta.ok ? aberta.locacao!.id : ''
    const vs = await repo.listarVistoriadores()
    const vistoriadorId = vs.ok ? vs.vistoriadores[0]!.id : ''
    const entrada = await repo.criarVistoria({ locacaoId, tipo: 'entrada', vistoriadorId })
    const e = entrada.ok ? entrada.vistoria : null!
    expect((await repo.acaoVistoria(e.id, 'publicar', e.versao)).ok).toBe(true)
    // A saída só abre com o contrato concluído (etapa 7); o atalho aqui é o que a tela faria em várias etapas.
    const d = armazem.atual()
    armazem.gravar({ ...d, locacoes: d.locacoes.map((l) => (l.id === locacaoId ? { ...l, concluidas: l.concluidas.map(() => true) } : l)) })

    const saida = await repo.criarVistoria({ locacaoId, tipo: 'saida', vistoriadorId })
    expect(saida.ok).toBe(true)
    const lida = await repo.obterVistoria(saida.ok ? saida.vistoria.id : '')
    expect(lida.ok && lida.vistoria.entradaVigente?.ambientes.length).toBeGreaterThan(0)
  })
})
