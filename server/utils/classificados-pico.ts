/**
 * Lembra, por anúncio, quando o alerta de pico de contatos saiu, para sair uma vez por janela e não a cada clique.
 *
 * Fica em memória, por instância. Alternativa descartada: gravar a marca no banco, que pediria tabela ou coluna nova
 * para um alerta de log. Custo da escolhida: na Vercel cada instância quente tem o seu mapa, então um pico pode gerar
 * um alerta por instância na mesma janela, e uma instância fria alerta de novo. Para um aviso a quem lê o log, é
 * repetição aceitável; o que não pode é virar bloqueio (ver o contato).
 */
const ultimoAlerta = new Map<string, number>()

/** `true` se o alerta desta chave deve sair agora (nenhum nos últimos `janelaMs`). Limpa as marcas vencidas. */
export function alertarPicoUmaVez(chave: string, agoraMs: number, janelaMs: number): boolean {
  for (const [k, quando] of ultimoAlerta) if (agoraMs - quando >= janelaMs) ultimoAlerta.delete(k)
  if (ultimoAlerta.has(chave)) return false
  ultimoAlerta.set(chave, agoraMs)
  return true
}

/** Só para os testes, que reusam o mesmo anúncio. */
export function esquecerPicos(): void {
  ultimoAlerta.clear()
}
