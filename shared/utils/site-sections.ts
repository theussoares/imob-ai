import { SITE_SECTIONS, type SiteSections } from '../models/site-sections'

/** Nada ligado: o site de antes. É o valor de quem não tem o recurso e o de qualquer leitura que falhou. */
export const SITE_SECTIONS_OFF: SiteSections = Object.fromEntries(SITE_SECTIONS.map((k) => [k, false])) as SiteSections
