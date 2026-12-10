import type { PapelPortal } from '~~/shared/models/portal-gestao'
import { normalizeWhatsapp } from './phone'

/**
 * A imobiliária tem por onde ser chamada: WhatsApp que normaliza (o `PortalContato` monta o `wa.me` com o
 * mesmo `normalizeWhatsapp`) ou e-mail preenchido. Ajuda e Solicitações escondem textos que só fazem sentido
 * com canal; a regra mora aqui para as três telas não divergirem quando entrar um canal novo.
 */
export function temCanalDeContato(t: { whatsapp?: string | null; email?: string | null } | null | undefined): boolean {
  return Boolean(normalizeWhatsapp(t?.whatsapp) || t?.email?.trim())
}

/**
 * `mailto:` com a mesma mensagem que o WhatsApp já leva. Sem `subject`: o assunto seria texto novo
 * para a política de privacidade descrever. O corpo vai com `encodeURIComponent` porque `&`, `?` e `#`
 * do endereço do imóvel abririam outro parâmetro ou cortariam a mensagem.
 */
export function mailtoComMensagem(email: string, mensagem?: string): string {
  return mensagem ? `mailto:${email}?body=${encodeURIComponent(mensagem)}` : `mailto:${email}`
}

/**
 * O atalho «Problema no imóvel?» só aparece onde o relato funciona: o servidor recusa em locação
 * encerrada e a quem não é inquilino. Mostrar o atalho e deixar o toque falhar seria pior que omitir.
 */
export function mostraAtalhoDeProblema(s: { papel: PapelPortal | null; encerrada: boolean; temVistorias: boolean }): boolean {
  return s.papel === 'inquilino' && !s.encerrada && s.temVistorias
}
