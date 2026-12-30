/**
 * Por quanto tempo o CONTEÚDO de uma consulta cadastral (XML, score, restrições e
 * a impressão digital do documento) fica guardado antes do expurgo.
 *
 * 6 meses, decisão do usuário em 17/12/2026 (spec 2026-12-17-consulta-rede-busca):
 * dado de crédito envelhece rápido, e uma análise de locação não espera meio ano.
 * Passado o prazo a linha fica — máscara, quem, quando, para quê e se foi cobrada —,
 * porque é ela que responde «quem consultou e por quê» e confere a fatura.
 *
 * É a MESMA constante que a política de privacidade mostra, como
 * `LEAD_RETENCAO_MESES`: o prazo prometido e o aplicado não têm como divergir.
 */
export const CONSULTA_RETENCAO_MESES = 6

/** Consultas feitas antes deste instante entram no expurgo. */
export function corteDeRetencaoDeConsultas(agora: Date): Date {
  const d = new Date(agora)
  d.setUTCMonth(d.getUTCMonth() - CONSULTA_RETENCAO_MESES)
  return d
}
