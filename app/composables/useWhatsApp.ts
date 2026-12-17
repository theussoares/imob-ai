import type { Property, PropertyCard } from '~~/shared/models/property'
import { PROPERTY_TYPE_LABELS } from '~~/shared/models/property'
import { formatPropertyCode } from '~~/shared/utils/property-specs'

/** Gera links de WhatsApp e telefone a partir do tenant atual. */
export function useContact() {
  const tenant = useTenant()

  // Aceita o modelo completo (página de detalhe) ou o enxuto do card — a mensagem
  // usa só campos que os dois têm.
  function whatsappLink(property?: Property | PropertyCard | null): string {
    // Sempre o número da imobiliária: a conversa é intermediada por ela, mesmo
    // quando o imóvel tem corretor captador. Mandar para o telefone pessoal
    // dele tirava o lead do histórico e da roleta do painel.
    const wa = onlyDigits(tenant.value?.whatsapp)
    let msg: string
    if (property) {
      const price = formatBRL(property.price) + (property.purpose === 'aluguel' ? '/mês' : '')
      const local = property.neighborhood ? ` no ${property.neighborhood}` : ''
      // Código na forma normalizada, a MESMA que a pessoa acabou de ler no
      // card. Mandar a string crua faria ela conferir "V.D- 0010" contra o
      // "VD-0010" da tela e duvidar se é o mesmo imóvel. A chave que casa o
      // lead no banco continua sendo `property.code` cru, no LeadForm.
      msg = `Olá! Tenho interesse no imóvel ${formatPropertyCode(property.code)} — ${PROPERTY_TYPE_LABELS[property.type]}${local} (${property.purpose === 'aluguel' ? 'aluguel' : 'venda'} · ${price}). Ainda está disponível?`
    } else if (tenant.value?.classificados) {
      // No site de classificados este número é o da plataforma, não o de quem anuncia (o contato do anúncio tem
      // rota própria). "Informações sobre os imóveis" levava o visitante a perguntar do imóvel a quem não o conhece.
      msg = `Olá! Tenho uma dúvida sobre o site de anúncios ${tenant.value.name}.`
    } else {
      msg = 'Olá! Vi o site e gostaria de mais informações sobre os imóveis.'
    }
    return `https://wa.me/${wa}?text=${encodeURIComponent(msg)}`
  }

  function telLink(): string {
    return `tel:${tenant.value?.phone || ''}`
  }

  return { whatsappLink, telLink }
}
