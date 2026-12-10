import { shallowRef } from 'vue'
import { criarUrlsDeMidia, type UrlsDeMidia } from '../../domain/urls-de-midia'

/** O mapa vai num `shallowRef` trocado por cópia a cada URL: quem lê `url(id)` num template re-renderiza sozinho. */
export function useUrlsDeMidia(buscar: (midiaId: string) => Promise<string | null>): UrlsDeMidia {
  const mapa = shallowRef<Readonly<Record<string, string | null>>>({})
  const nucleo = criarUrlsDeMidia(buscar, (m) => {
    mapa.value = m
  })
  return {
    url: (id) => mapa.value[id],
    pedir: nucleo.pedir,
    renovar: nucleo.renovar,
    repetir: nucleo.repetir,
  }
}
