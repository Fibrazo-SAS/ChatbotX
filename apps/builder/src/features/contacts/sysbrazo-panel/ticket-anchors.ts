/**
 * Anclas compartidas entre el bloque de tickets del panel de contacto y los
 * enlaces de ticket de la tarjeta de la bandeja (#15860 puntos 5 y 6).
 *
 * El enlace de la tarjeta lleva a la sección de tickets; con un solo ticket,
 * al ticket concreto. Ambos lados deben construir exactamente el mismo id.
 */
export const TICKETS_SECTION_ID = "sysbrazo-tickets"

export const ticketRowId = (anchor: string): string =>
  `sysbrazo-ticket-${anchor}`

export const sysbrazoTicketsHref = (
  conversationId: string,
  displayId?: string | null,
): string => {
  const hash = displayId ? ticketRowId(displayId) : TICKETS_SECTION_ID
  return `?conversationId=${encodeURIComponent(conversationId)}#${hash}`
}
