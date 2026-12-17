import { DIAS_FORA_DO_AR, type Anuncio } from '~~/shared/models/classificados'

export type AcaoCiclo =
  | { tipo: 'tirar_do_ar'; propertyId: string }
  | { tipo: 'apagar'; propertyId: string; registrar: boolean }

const DIA_MS = 86_400_000

/**
 * O que o cron diário deve fazer. Pura de propósito: o relógio entra por
 * parâmetro, e o cron só executa a lista.
 *
 * `em_analise` nunca é tocado: o prazo só começa na aprovação, e apagar o que
 * espera fila puniria o anunciante pela demora do moderador.
 * `registrar` marca o que já foi público e entra em classificados_encerrados.
 * Sai de `publicadoEm`, não só da situação: um `fora_do_ar` que nunca foi
 * aprovado (dado antigo do "tirar do ar" de anúncio em análise) viraria um
 * resumo de anúncio que nunca existiu para o público. Recusado também some sem
 * rastro, mesmo o derrubado por denúncia: o resumo é de anúncio que saiu do ar
 * pelo curso normal, não de golpe removido.
 */
export function acoesDoCiclo(
  anuncios: Pick<Anuncio, 'propertyId' | 'situacao' | 'expiraEm' | 'saiuDoArEm' | 'recusadoEm' | 'publicadoEm'>[],
  agora: Date,
): AcaoCiclo[] {
  const t = agora.getTime()
  const passou = (iso: string | null, dias: number) =>
    iso !== null && new Date(iso).getTime() + dias * DIA_MS <= t
  const acoes: AcaoCiclo[] = []
  for (const a of anuncios) {
    if (a.situacao === 'no_ar' && passou(a.expiraEm, 0)) {
      acoes.push({ tipo: 'tirar_do_ar', propertyId: a.propertyId })
    } else if ((a.situacao === 'fora_do_ar' || a.situacao === 'encerrado') && passou(a.saiuDoArEm, DIAS_FORA_DO_AR)) {
      acoes.push({ tipo: 'apagar', propertyId: a.propertyId, registrar: a.publicadoEm !== null })
    } else if (a.situacao === 'recusado' && passou(a.recusadoEm, DIAS_FORA_DO_AR)) {
      acoes.push({ tipo: 'apagar', propertyId: a.propertyId, registrar: false })
    }
  }
  return acoes
}
