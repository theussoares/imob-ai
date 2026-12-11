import { describe, expect, test } from 'vitest'
import type { CobrancaInquilino, DocumentoPortal, LocacaoFiador, LocacaoInquilino, LocacaoProprietario } from '~~/shared/models/portal-gestao'
import type { ResumoVistoriaPortal } from '~~/shared/models/portal-vistoria'
import { acessosRapidos, documentosDoPortal, enderecoAbaixoDoTitulo, linhaDoArquivo, nomeSemExtensao, primeiroNome, SELO_CONTRATO, tamanhoArquivo, tipoDoArquivo } from '~~/shared/utils/portal-visao'

/**
 * Visão geral e Documentos da Área do Cliente.
 *
 * A lista de Documentos é a segunda barreira (a primeira é o repositório) contra boleto e comprovante
 * aparecerem fora da cobrança, sem o recorte dela.
 */

const cob = (over: Partial<CobrancaInquilino>): CobrancaInquilino => ({
  id: 'C-1',
  competencia: '2026-11',
  vencimento: '2026-11-10',
  valor: 2000,
  atualizado: 2000,
  saldo: 2000,
  situacao: 'aberta',
  boleto: null,
  segundaViaPedidaEm: null,
  comprovantes: [],
  ...over,
})

describe('primeiroNome', () => {
  test('só o primeiro nome, sem espaço sobrando', () => {
    expect(primeiroNome('  Maria   da Silva ')).toBe('Maria')
  })
  test('sem nome: vazio, e a tela diz só «Olá»', () => {
    expect(primeiroNome(null)).toBe('')
    expect(primeiroNome('   ')).toBe('')
  })
})

describe('documentosDoPortal', () => {
  const doc = (id: string, categoria: string, nome = id): DocumentoPortal => ({ id, nome, categoria, tamanho: 1 })

  test('financeiro nunca aparece em Documentos, mesmo que chegue', () => {
    const r = documentosDoPortal([doc('a', 'locacao'), doc('b', 'financeiro'), doc('c', 'vistoria')])
    expect(r.flatMap((g) => g.documentos.map((d) => d.id))).toEqual(['a', 'c'])
  })

  test('agrupa por categoria com o rótulo do painel, em ordem alfabética dentro do grupo', () => {
    const r = documentosDoPortal([doc('1', 'vistoria', 'Vistoria de saída'), doc('2', 'locacao', 'Contrato'), doc('3', 'locacao', 'Aditivo')])
    expect(r.map((g) => g.rotulo)).toEqual(['Locação', 'Vistoria'])
    expect(r[0]!.documentos.map((d) => d.nome)).toEqual(['Aditivo', 'Contrato'])
  })

  test('categoria desconhecida não some: cai em «Outros»', () => {
    expect(documentosDoPortal([doc('x', 'nova')])[0]!.rotulo).toBe('Outros')
  })
})

describe('tamanhoArquivo', () => {
  test('KB abaixo de 1 MB, MB com uma casa acima', () => {
    expect(tamanhoArquivo(0)).toBe('')
    expect(tamanhoArquivo(512)).toBe('1 KB')
    expect(tamanhoArquivo(250 * 1024)).toBe('250 KB')
    expect(tamanhoArquivo(1.5 * 1024 * 1024)).toBe('1,5 MB')
  })
})

describe('acessosRapidos', () => {
  /*
   * O «Acesso rápido» é a primeira coisa que o cliente lê depois da saudação, e cada cartão afirma um estado.
   * O risco é o cartão dizer «Nenhum em aberto» com um aluguel atrasado — a pessoa confia e leva multa — ou
   * oferecer ao fiador um atalho para boletos que o recorte dele não tem.
   */
  const base = {
    id: 'L-2026-0001',
    imovel: { titulo: 'Apartamento 12', endereco: 'Rua das Flores, 200', tipo: null, bairro: null, cidade: null, foto: null },
    encerrada: false,
    disponivelAte: null,
    contrato: { inicio: '2026-01-10', fim: '2028-01-09', diaVencimento: 10, valor: 2000 },
    documentos: [] as DocumentoPortal[],
    atividades: [],
  }
  const inquilino = (over: Partial<LocacaoInquilino> = {}): LocacaoInquilino => ({ ...base, papel: 'inquilino', cobrancas: [], ...over })
  const doc = (id: string, categoria: string): DocumentoPortal => ({ id, nome: id, categoria, tamanho: 1 })
  const chaves = (r: ReturnType<typeof acessosRapidos>) => r.map((a) => a.chave)
  const de = (r: ReturnType<typeof acessosRapidos>, chave: string) => r.find((a) => a.chave === chave)

  test('inquilino com atraso: o cartão de boletos diz quantos, em alerta, mesmo com um em aberto mais novo', () => {
    const r = acessosRapidos(inquilino({
      cobrancas: [cob({ id: 'a', situacao: 'atrasada', vencimento: '2026-10-10' }), cob({ id: 'b', situacao: 'aberta', vencimento: '2026-11-10' })],
    }))
    expect(de(r, 'boletos')).toMatchObject({ linha: '1 aluguel em atraso', alerta: true, rota: '/area-cliente/financeiro' })
  })

  test('inquilino em dia: próximo vencimento, sem alerta; tudo pago: diz que não há nada em aberto', () => {
    const aberto = acessosRapidos(inquilino({ cobrancas: [cob({ situacao: 'aberta', vencimento: '2026-12-10' })] }))
    expect(de(aberto, 'boletos')).toMatchObject({ linha: 'Próximo vence 10/12', alerta: false })
    const pago = acessosRapidos(inquilino({ cobrancas: [cob({ situacao: 'paga' })] }))
    expect(de(pago, 'boletos')).toMatchObject({ linha: 'Nenhum aluguel em aberto', alerta: false })
  })

  test('comprovante em conferência aparece no cartão, para o inquilino não mandar de novo', () => {
    const r = acessosRapidos(inquilino({ cobrancas: [cob({ situacao: 'em-conferencia' })] }))
    expect(de(r, 'boletos')?.linha).toBe('Comprovante em conferência')
  })

  test('histórico só com pagamento, e leva à seção de pagos', () => {
    expect(chaves(acessosRapidos(inquilino()))).not.toContain('historico')
    const r = acessosRapidos(inquilino({ cobrancas: [cob({ id: 'x', situacao: 'paga' }), cob({ id: 'y', situacao: 'paga' })] }))
    expect(de(r, 'historico')).toMatchObject({ linha: '2 aluguéis pagos', hash: '#fin-hist' })
  })

  test('vistoria só com laudo visível; documentos contam sem o financeiro', () => {
    expect(chaves(acessosRapidos(inquilino()))).not.toContain('vistoria')
    const r = acessosRapidos(inquilino({ documentos: [doc('c', 'locacao'), doc('v', 'vistoria'), doc('f', 'financeiro')] }))
    expect(de(r, 'vistoria')).toMatchObject({ rota: '/area-cliente/documentos', hash: '#doc-vistoria', linha: '1 laudo' })
    expect(de(r, 'documentos')?.linha).toBe('2 arquivos')
  })

  test('com o módulo de vistorias: o cartão leva à tela de vistorias, e o inquilino com laudo a responder lê isso', () => {
    // A lista só chega não vazia com a flag ligada e um laudo publicado (o servidor dá 404 ou [] no resto):
    // sem ela o cartão continua sendo o do documento de vistoria, como antes do módulo.
    const resumo = (estado: ResumoVistoriaPortal['estado']): ResumoVistoriaPortal =>
      ({ id: 'v1', tipo: 'entrada', estado, publicadaEm: '2026-12-01T10:00:00Z', prazoAte: '2026-12-09T10:00:00Z' })
    const r = acessosRapidos(inquilino({ documentos: [doc('v', 'vistoria')] }), [resumo('publicada')])
    expect(de(r, 'vistoria')).toEqual(expect.objectContaining({ rota: '/area-cliente/vistorias', linha: 'Aguardando sua resposta', alerta: false }))
    expect(de(r, 'vistoria')?.hash).toBeUndefined()
    expect(de(acessosRapidos(inquilino(), [resumo('aceita'), resumo('substituida')]), 'vistoria')).toMatchObject({ linha: '2 vistorias' })
    const prop: LocacaoProprietario = { ...base, papel: 'proprietario', taxaPct: 10, cobrancas: [], repasses: [] }
    expect(de(acessosRapidos(prop, [resumo('publicada')]), 'vistoria')).toMatchObject({ rota: '/area-cliente/vistorias', linha: '1 vistoria' })
    expect(de(acessosRapidos(inquilino({ documentos: [doc('v', 'vistoria')] }), []), 'vistoria')).toMatchObject({ rota: '/area-cliente/documentos' })
  })

  test('ordem do inquilino: dinheiro primeiro, conversa por último', () => {
    const r = acessosRapidos(inquilino({ cobrancas: [cob({ situacao: 'paga' })], documentos: [doc('v', 'vistoria')] }))
    expect(chaves(r)).toEqual(['boletos', 'historico', 'imovel', 'documentos', 'vistoria', 'solicitacoes'])
  })

  test('proprietário: repasse pendente e mês atrasado do inquilino, nunca boleto', () => {
    const p: LocacaoProprietario = {
      ...base,
      papel: 'proprietario',
      taxaPct: 10,
      cobrancas: [{ id: 'c', competencia: '2026-10', vencimento: '2026-10-10', valor: 2000, situacao: 'atrasada' }],
      repasses: [{ competencia: '2026-09', aluguel: 2000, taxa: 200, repassado: 0, data: null, feito: false }],
    }
    const r = acessosRapidos(p)
    expect(chaves(r)).not.toContain('boletos')
    expect(de(r, 'repasses')).toMatchObject({ linha: '1 repasse a receber', hash: '#ext-rep' })
    expect(de(r, 'aluguel')).toMatchObject({ linha: '1 mês em atraso', alerta: true, hash: '#ext-mes' })
  })

  test('fiador: só a situação, sem boleto nem histórico, e o imóvel é o que ele garante', () => {
    const f: LocacaoFiador = { ...base, papel: 'fiador', situacao: { emDia: false, mesesEmAtraso: 2, valorEmAtraso: 4000 } }
    const r = acessosRapidos(f)
    expect(chaves(r)).toEqual(['situacao', 'imovel', 'documentos', 'solicitacoes'])
    expect(de(r, 'situacao')).toMatchObject({ linha: '2 meses em atraso', alerta: true })
    expect(de(r, 'imovel')?.titulo).toBe('Imóvel garantido')
  })

  test('fiador: nenhum cartão de vistoria, nem com laudo no detalhe nem com o módulo de vistorias', () => {
    // O servidor já não entrega o laudo ao fiador; o cartão repete a regra para não oferecer um atalho que
    // a política diz não existir, se um dia o detalhe ou a lista do módulo chegarem com um laudo por engano.
    const f: LocacaoFiador = { ...base, papel: 'fiador', documentos: [doc('c', 'locacao'), doc('v', 'vistoria')], situacao: { emDia: true, mesesEmAtraso: 0, valorEmAtraso: 0 } }
    const resumo: ResumoVistoriaPortal = { id: 'v1', tipo: 'entrada', estado: 'aceita', publicadaEm: '2026-12-01T10:00:00Z', prazoAte: '2026-12-09T10:00:00Z' }
    expect(chaves(acessosRapidos(f))).not.toContain('vistoria')
    expect(chaves(acessosRapidos(f, [resumo]))).not.toContain('vistoria')
    expect(de(acessosRapidos(f), 'documentos')?.linha).toBe('1 arquivo')
  })

  test('imóvel mostra o fim do contrato; encerrada diz que encerrou', () => {
    expect(de(acessosRapidos(inquilino()), 'imovel')?.linha).toBe('Contrato até 01/2028')
    expect(de(acessosRapidos(inquilino({ encerrada: true })), 'imovel')?.linha).toBe('Contrato encerrado')
  })

  test('inquilino de locação encerrada: o atalho fala com a imobiliária, porque imóvel devolvido não tem reparo', () => {
    const r = de(acessosRapidos(inquilino({ encerrada: true })), 'solicitacoes')
    expect(r).toMatchObject({ titulo: 'Falar com a imobiliária', linha: 'WhatsApp e e-mail', icone: 'mail' })
    expect(de(acessosRapidos(inquilino()), 'solicitacoes')).toMatchObject({ titulo: 'Solicitar serviço' })
  })
})

describe('Imóvel e Documentos', () => {
  test('o endereço igual ao título não aparece de novo', () => {
    expect(enderecoAbaixoDoTitulo({ titulo: 'Apto 12 · Ed. Aurora', endereco: 'Apto 12 · Ed. Aurora' })).toBeNull()
    expect(enderecoAbaixoDoTitulo({ titulo: 'Apto 12 · Ed. Aurora', endereco: '  apto 12 ·  Ed. Aurora ' })).toBeNull()
    expect(enderecoAbaixoDoTitulo({ titulo: 'Casa', endereco: '' })).toBeNull()
    expect(enderecoAbaixoDoTitulo({ titulo: 'Casa', endereco: ' Rua dos Ipês, 45 ' })).toBe('Rua dos Ipês, 45')
  })

  test('o tipo do arquivo sai da extensão', () => {
    expect(tipoDoArquivo('Contrato de locação assinado.pdf')).toBe('PDF')
    expect(tipoDoArquivo('FOTO.JPEG')).toBe('JPG')
    expect(tipoDoArquivo('Laudo v2.final')).toBe('FINAL')
    expect(tipoDoArquivo('Ficha cadastral')).toBe('ARQUIVO')
    expect(tipoDoArquivo('.pdf')).toBe('ARQUIVO')
    expect(tipoDoArquivo('Contrato.')).toBe('ARQUIVO')
    expect(tipoDoArquivo('Contrato.backup-antigo')).toBe('ARQUIVO')
    // Espaço sobrando: «" .pdf"» não tem nome de verdade, e o espaço no fim não pode esconder a extensão.
    expect(tipoDoArquivo(' .pdf')).toBe('ARQUIVO')
    expect(tipoDoArquivo('Contrato.pdf ')).toBe('PDF')
    expect(tipoDoArquivo('Contrato.v2.pdf')).toBe('PDF')
  })

  test('o nome perde a extensão e nunca fica vazio', () => {
    expect(nomeSemExtensao('Contrato de locação assinado.pdf')).toBe('Contrato de locação assinado')
    expect(nomeSemExtensao('Ficha cadastral')).toBe('Ficha cadastral')
    expect(nomeSemExtensao('.pdf')).toBe('.pdf')
    expect(nomeSemExtensao('Contrato.backup-antigo')).toBe('Contrato.backup-antigo')
    expect(nomeSemExtensao(' .pdf')).toBe('.pdf')
    expect(nomeSemExtensao('Contrato.pdf ')).toBe('Contrato')
    expect(nomeSemExtensao('Contrato.v2.pdf')).toBe('Contrato.v2')
  })

  test('a linha do arquivo junta tipo e tamanho', () => {
    expect(linhaDoArquivo({ nome: 'Contrato.pdf', tamanho: 812_032 })).toBe('PDF · 793 KB')
    expect(linhaDoArquivo({ nome: 'Contrato.pdf', tamanho: 0 })).toBe('PDF')
  })

  test('o selo do contrato tem símbolo e texto', () => {
    expect(SELO_CONTRATO.ativo).toEqual({ simbolo: '✓', texto: 'Ativo' })
    expect(SELO_CONTRATO.encerrado).toEqual({ simbolo: 'i', texto: 'Encerrado' })
  })
})
