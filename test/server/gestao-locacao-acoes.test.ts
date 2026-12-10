import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { matrizPadrao } from '~~/layers/gestao/domain/permissions'
import { ACOES_LOCACAO, corpoAcaoSchema, permitidoNaLocacao } from '~~/server/utils/gestao-locacao-acoes'
import { agoraBrasil } from '~~/server/utils/gestao-tempo'

describe('mapa de ações da locação', () => {
  test('cobre as 21 ações (13 do plano, a análise do financeiro, as 3 da cobrança do aluguel e as 2 da guarda), e só elas', () => {
    expect(Object.keys(ACOES_LOCACAO).sort()).toEqual(
      [
        'anexarComprovante', 'arquivarLocacao', 'concluirEtapaLocacao', 'encerrarLocacao', 'gerarCobranca', 'registrarPagamento',
        'registrarRepasse', 'renovarLocacao', 'restaurarLocacao', 'salvarAberturaLocacao', 'salvarContrato',
        'salvarGarantia', 'salvarVistoria', 'enviarAnaliseFinanceira', 'aprovarAnaliseFinanceira', 'devolverAnaliseFinanceira',
        'anexarBoleto', 'aceitarComprovanteCliente', 'recusarComprovanteCliente',
        'suspenderGuarda', 'retomarGuarda',
      ].sort(),
    )
  })

  test('toda ação financeira exige «valores»; arquivar exige «arquivar»', () => {
    for (const a of ['gerarCobranca', 'registrarPagamento', 'registrarRepasse', 'anexarComprovante', 'aprovarAnaliseFinanceira', 'devolverAnaliseFinanceira']) {
      expect(ACOES_LOCACAO[a]!.permissao({})).toEqual(['valores'])
    }
    // O contrato (valor e taxa) é o financeiro livre: entra pela porta de `valores` ou `financeiroLivre`, e a regra fina vem depois.
    for (const a of ['salvarContrato', 'enviarAnaliseFinanceira']) {
      expect(ACOES_LOCACAO[a]!.permissao({})).toEqual(['valores', 'financeiroLivre'])
      expect(ACOES_LOCACAO[a]!.permitido).toBeTypeOf('function')
    }
    expect(ACOES_LOCACAO.arquivarLocacao!.permissao({})).toEqual(['arquivar'])
    expect(ACOES_LOCACAO.restaurarLocacao!.permissao({})).toEqual(['arquivar'])
  })

  test('suspender e retomar a guarda exigem «juridico», e o corpo só leva o motivo', () => {
    // Guardar dado pessoal além do prazo da política é decisão de quem responde pelo processo; `arquivar` (quem
    // organiza a lista) não basta. E nenhuma chave do corpo além do motivo chega ao domínio: `desde` e `por`
    // saem do relógio e da sessão.
    expect(ACOES_LOCACAO.suspenderGuarda!.permissao({})).toEqual(['juridico'])
    expect(ACOES_LOCACAO.retomarGuarda!.permissao({})).toEqual(['juridico'])
    expect(ACOES_LOCACAO.suspenderGuarda!.schema.parse({ motivo: 'x', desde: '2000-01-01', por: 'Outro' })).toEqual({ motivo: 'x' })
    // E não contam como movimento: o tempo suspenso não reinicia o encerramento presumido.
    expect(ACOES_LOCACAO.suspenderGuarda!.semMovimento).toBe(true)
    expect(ACOES_LOCACAO.retomarGuarda!.semMovimento).toBe(true)
    expect(Object.entries(ACOES_LOCACAO).filter(([, d]) => d.semMovimento).map(([n]) => n)).toEqual(['suspenderGuarda', 'retomarGuarda'])
  })

  test('boleto e comprovante do cliente: `valores` ou `cobrancasAluguel`; só o boleto carrega documento', () => {
    for (const a of ['anexarBoleto', 'aceitarComprovanteCliente', 'recusarComprovanteCliente']) {
      expect(ACOES_LOCACAO[a]!.permissao({})).toEqual(['valores', 'cobrancasAluguel'])
    }
    expect(ACOES_LOCACAO.anexarBoleto!.documento).toBe(true)
    expect(ACOES_LOCACAO.aceitarComprovanteCliente!.documento).toBeUndefined()
  })

  test('anexarBoleto: o nome do arquivo não entra pelo corpo e o documentoId tem de ser uuid', () => {
    const uuid = '33333333-3333-4333-8333-333333333333'
    expect(ACOES_LOCACAO.anexarBoleto!.schema.parse({ cobrancaId: 'cb-2026-11', documentoId: uuid, nome: 'x.exe' })).toEqual({ cobrancaId: 'cb-2026-11', documentoId: uuid })
    expect(ACOES_LOCACAO.anexarBoleto!.schema.safeParse({ cobrancaId: 'cb-2026-11', documentoId: 'abc' }).success).toBe(false)
    expect(ACOES_LOCACAO.anexarBoleto!.schema.safeParse({ cobrancaId: 'cb-2026-11', documentoId: uuid, linhaDigitavel: '1'.repeat(61) }).success).toBe(false)
  })

  test('salvarGarantia aceita fiadores e recusa mais que o teto', () => {
    const f = { nome: 'Fia', cpf: '12345678901' }
    expect(ACOES_LOCACAO.salvarGarantia!.schema.safeParse({ tipo: 'Fiador', detalhe: '', fiadores: [f] }).success).toBe(true)
    expect(ACOES_LOCACAO.salvarGarantia!.schema.safeParse({ tipo: 'Fiador', detalhe: '', fiadores: [f, f, f, f] }).success).toBe(false)
  })

  test('concluir a etapa 7 é do financeiro; as demais, da edição', () => {
    expect(ACOES_LOCACAO.concluirEtapaLocacao!.permissao({ etapa: 7 })).toEqual(['valores'])
    expect(ACOES_LOCACAO.concluirEtapaLocacao!.permissao({ etapa: 2 })).toEqual(['editar'])
  })

  test('o corpo não injeta campo do agregado: status, etapa, tenant e arquivado são descartados', () => {
    const r = ACOES_LOCACAO.salvarGarantia!.schema.parse({ tipo: 'Caução', detalhe: 'x', status: 'Ativa', etapa: 8, tenantId: 'outro', arquivado: true })
    expect(r).toEqual({ tipo: 'Caução', detalhe: 'x' })
  })

  test('dados inválidos são recusados', () => {
    expect(ACOES_LOCACAO.salvarGarantia!.schema.safeParse({ tipo: 'Hipoteca', detalhe: '' }).success).toBe(false)
    expect(ACOES_LOCACAO.registrarPagamento!.schema.safeParse({ cobrancaId: 'x', valor: 1, data: '17/11/2026', forma: 'PIX' }).success).toBe(false)
    expect(corpoAcaoSchema.safeParse({ acao: 'arquivarLocacao' }).success).toBe(false) // sem versao
    expect(corpoAcaoSchema.safeParse({ acao: 'arquivarLocacao', versao: 0 }).success).toBe(false)
  })

  test('contrato vazio chega à regra do domínio, que tem a mensagem certa', () => {
    expect(ACOES_LOCACAO.salvarContrato!.schema.safeParse({ valor: '', diaVencimento: null, inicio: '2026-01-01', fim: '2027-01-01', reajuste: 'IPCA', taxaPct: '' }).success).toBe(true)
  })
})

describe('permitidoNaLocacao', () => {
  const m = matrizPadrao()
  const meu = { corretorId: 'b1' }
  const deOutro = { corretorId: 'b2' }

  test('«proprio» só vale na locação do corretor logado', () => {
    expect(permitidoNaLocacao(m, 'corretor', 'b1', ['editar'], meu)).toBe(true)
    expect(permitidoNaLocacao(m, 'corretor', 'b1', ['editar'], deOutro)).toBe(false)
    expect(permitidoNaLocacao(m, 'corretor', null, ['editar'], meu)).toBe(false)
  })

  test('«nao» nunca passa; basta uma chave da lista', () => {
    expect(permitidoNaLocacao(m, 'recepcao', null, ['valores'], meu)).toBe(false)
    expect(permitidoNaLocacao(m, 'juridico', null, ['editar', 'valores'], meu)).toBe(true)
  })
})

describe('relógio do painel (Campo Grande, UTC-4)', () => {
  test('21h em Campo Grande ainda é o mesmo dia, embora seja 01h UTC do dia seguinte', () => {
    const d = agoraBrasil(new Date('2026-11-18T01:00:00Z'))
    expect([d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours()]).toEqual([2026, 11, 17, 21])
  })
})

describe('invariante 1 nos arquivos novos', () => {
  const lê = (...p: string[]) => readFileSync(join(process.cwd(), ...p), 'utf8')
  test('nenhum endpoint/caso de uso lê tenant, perfil ou corretor do corpo', () => {
    const fontes = [
      lê('server', 'utils', 'gestao-locacao-servico.ts'),
      lê('server', 'api', 'gestao', 'locacoes.post.ts'),
      lê('server', 'api', 'gestao', 'locacoes', '[id]', 'acoes.post.ts'),
    ].join('\n')
    expect(fontes).not.toMatch(/(body|corpo|d|c\.data)\.tenant/i)
    expect(fontes).not.toMatch(/useTenantContext/) // tenant sai do requireGestaoMember
  })
})

describe('idDeLocacao', () => {
  test('aceita L-AAAA-NNNN e recusa o resto com 400', async () => {
    const { idDeLocacao } = await import('~~/server/utils/gestao-locacao-servico')
    expect(idDeLocacao(' L-2026-0001 ')).toBe('L-2026-0001')
    for (const ruim of [undefined, null, '', 'abc', "L-2026-1'; --", '../x', 'L-26-1']) {
      expect(() => idDeLocacao(ruim), String(ruim)).toThrow(expect.objectContaining({ statusCode: 400 }))
    }
  })
})
