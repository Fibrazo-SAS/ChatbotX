import { parsePhoneNumberFromString } from "libphonenumber-js"

const ISO_COUNTRY_RE = /^[A-Za-z]{2}$/

/**
 * ISO-3166 country code used to render the flag on a conversation row.
 *
 * Sources, in order:
 * 1. `Contact.country` when it already holds a two-letter code (the column is
 *    free text, so country names are ignored rather than guessed).
 * 2. The contact's phone number, parsed with libphonenumber — this covers
 *    WhatsApp, Telegram and any channel that stores an international number.
 *
 * Channels without a phone (webchat, Messenger, Instagram) yield `null`, and
 * the row simply renders without a flag.
 */
export const resolveConversationCountryCode = (
  contact:
    | { country?: string | null; phoneNumber?: string | null }
    | null
    | undefined,
): string | null => {
  if (!contact) {
    return null
  }

  const storedCountry = contact.country?.trim()
  if (storedCountry && ISO_COUNTRY_RE.test(storedCountry)) {
    return storedCountry.toUpperCase()
  }

  const phone = contact.phoneNumber?.trim()
  if (!phone) {
    return null
  }

  const parsed = parsePhoneNumberFromString(
    phone.startsWith("+") ? phone : `+${phone}`,
  )
  return parsed?.country ?? null
}
