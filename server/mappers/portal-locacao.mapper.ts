import type { Cobranca, Locacao } from '~~/layers/gestao/domain/types'
import { devidoDaCobranca, situacaoParaCliente, type EncargosConfig } from '~~/layers/gestao/domain/cobranca'
import { repassado, resumoLocacoes } from '~~/layers/gestao/domain/financeiro'
import { locacaoFinal } from '~~/layers/gestao/domain/locacao-status'
import { disponivelAtePortal } from '~~/layers/gestao/domain/retencao-portal'
import { atividadesDoPapel } from '~~/layers/gestao/domain/portal-atividades'
import { pendenciaDoContrato } from '~~/layers/gestao/domain/portal-pendencia'
import type {
  CobrancaInquilino,
  ContratoPortal,
  DocumentoPortal,
  ImovelPortal,
  LocacaoFiador,
  LocacaoInquilino,
  LocacaoPortal,
  LocacaoProprietario,
  PapelPortal,
  ResumoLocacaoPortal,
} from '~~/shared/models/portal-gestao'

/**
 * Locação do painel de gestão -> o que cada papel vê na Área do Cliente.
 *
 * `Locacao` guarda CPF, telefone e e-mail do locador, do locatário e dos fiadores, a taxa da imobiliária,
 * o autor de cada evento do histórico e os dados internos do comprovante (`enviadoPor`, `decididoPor`,
 * `documentoId`). Um spread de `Locacao`, de `Cobranca` ou de `Pessoa` devolveria tudo isso ao cliente, e
 * pior: o que o proprietário recebe não pode chegar ao inquilino, nem o que o inquilino enviou ao
 * proprietário. Por isso cada objeto sai montado campo a campo (allowlist): campo novo em `Locacao` fica
 * de fora até alguém decidir, na revisão, a quem ele serve. É o mesmo princípio do invariante 3 do
 * CLAUDE.md; `test/server/portal-locacao-recorte.test.ts` procura o dado no JSON final.
 *
 * Função pura: `imovel` e `documentos` chegam prontos em `ctx`, já escopados por tenant e filtrados para
 * o papel pelo chamador. O mapper não lê o banco.
 */

export interface ContextoPortal {
  /** dia no fuso do painel, ISO */
  hoje: string
  encargos: EncargosConfig
  imovel: ImovelPortal
  documentos: DocumentoPortal[]
}

const contratoPortal = (l: Locacao): ContratoPortal | null =>
  l.contrato ? { inicio: l.contrato.inicio, fim: l.contrato.fim, diaVencimento: l.contrato.diaVencimento, valor: l.contrato.valor } : null

/** Sem `encerradaEm` (encerrada antes de a data ser gravada) não há prazo a mostrar: `null`, não um chute. */
const disponivelAte = (l: Locacao): string | null =>
  locacaoFinal(l.status) && l.encerradaEm ? disponivelAtePortal(l.encerradaEm) : null

const base = <P extends PapelPortal>(l: Locacao, papel: P, ctx: ContextoPortal) => ({
  id: l.id,
  papel,
  imovel: { titulo: ctx.imovel.titulo, endereco: ctx.imovel.endereco, tipo: ctx.imovel.tipo, bairro: ctx.imovel.bairro, cidade: ctx.imovel.cidade, foto: ctx.imovel.foto },
  encerrada: locacaoFinal(l.status),
  disponivelAte: disponivelAte(l),
  contrato: contratoPortal(l),
  documentos: ctx.documentos.map((d) => ({ id: d.id, nome: d.nome, categoria: d.categoria, tamanho: d.tamanho })),
  atividades: atividadesDoPapel(l.hist, papel),
})

function cobrancaInquilino(c: Cobranca, ctx: ContextoPortal): CobrancaInquilino {
  const d = devidoDaCobranca(c, ctx.hoje, ctx.encargos)
  return {
    id: c.id,
    competencia: c.competencia,
    vencimento: c.vencimento,
    valor: c.valor,
    atualizado: d.encargos.atualizado,
    saldo: d.saldo,
    situacao: situacaoParaCliente(c, ctx.hoje),
    boleto: c.boleto ? { nome: c.boleto.nome, linhaDigitavel: c.boleto.linhaDigitavel ?? null } : null,
    segundaViaPedidaEm: c.segundaVia?.pedidoEm ?? null,
    comprovantes: (c.comprovantesCliente ?? []).map((x) => ({ id: x.id, nome: x.nome, valor: x.valor, data: x.data, estado: x.estado, motivo: x.motivo ?? null })),
  }
}

function paraInquilino(l: Locacao, ctx: ContextoPortal): LocacaoInquilino {
  return { ...base(l, 'inquilino', ctx), cobrancas: l.cobrancas.map((c) => cobrancaInquilino(c, ctx)) }
}

function paraProprietario(l: Locacao, ctx: ContextoPortal): LocacaoProprietario {
  // Taxa e repasse vêm do cálculo do Financeiro (`resumoLocacoes`), não de uma conta paralela aqui.
  const linhas = new Map(resumoLocacoes([l], ctx.hoje, '', ctx.encargos).linhas.map((x) => [x.cobrancaId, x]))
  return {
    ...base(l, 'proprietario', ctx),
    taxaPct: l.contrato?.taxaPct ?? 0,
    cobrancas: l.cobrancas.map((c) => {
      const d = devidoDaCobranca(c, ctx.hoje, ctx.encargos)
      // Parcial não existe para o proprietário: vencida conta como atrasada, senão aberta.
      const situacao = d.situacao === 'paga' ? 'paga' : d.vencida ? 'atrasada' : 'aberta'
      return { id: c.id, competencia: c.competencia, vencimento: c.vencimento, valor: c.valor, situacao }
    }),
    repasses: l.cobrancas.flatMap((c) =>
      c.repasse
        ? [{
            competencia: c.competencia,
            aluguel: c.valor,
            // Repasse feito: a taxa é a de fato descontada. O valor foi congelado na quitação e editar o
            // `taxaPct` do contrato depois não pode reescrever o extrato do proprietário. Só enquanto o
            // repasse não saiu vale a percentagem atual do contrato.
            taxa: c.repasse.feito ? Math.round((c.valor - repassado(c)) * 100) / 100 : (linhas.get(c.id)?.taxa ?? 0),
            repassado: repassado(c),
            data: c.repasse.data ?? null,
            feito: c.repasse.feito,
          }]
        : [],
    ),
  }
}

function paraFiador(l: Locacao, ctx: ContextoPortal): LocacaoFiador {
  // Multa e juros entram no total sem aparecer separados: o fiador responde pelo valor devido, não pelo cálculo.
  const emAtraso = l.cobrancas.map((c) => devidoDaCobranca(c, ctx.hoje, ctx.encargos)).filter((d) => d.situacao !== 'paga' && d.vencida)
  const valorEmAtraso = Math.round(emAtraso.reduce((t, d) => t + d.saldo, 0) * 100) / 100
  return { ...base(l, 'fiador', ctx), situacao: { emDia: emAtraso.length === 0, mesesEmAtraso: emAtraso.length, valorEmAtraso } }
}

export function paraPapel(l: Locacao, papel: PapelPortal, ctx: ContextoPortal): LocacaoPortal {
  if (papel === 'inquilino') return paraInquilino(l, ctx)
  if (papel === 'proprietario') return paraProprietario(l, ctx)
  return paraFiador(l, ctx)
}

/** Linha da lista «minhas locações»: só o que identifica e rotula. Campo a campo, como o resto do arquivo. */
export function resumoParaPortal(l: Locacao, papel: PapelPortal, ctx: { hoje: string; temVistoriaParaConferir: boolean }): ResumoLocacaoPortal {
  return {
    id: l.id,
    papel,
    imovel: l.imovel,
    encerrada: locacaoFinal(l.status),
    disponivelAte: disponivelAte(l),
    pendencia: pendenciaDoContrato(l, papel, ctx.hoje, ctx.temVistoriaParaConferir),
  }
}
