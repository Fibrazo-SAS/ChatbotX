import type { BotFieldValue, ReplaceVariableProps } from "./schema"

const foldName = (name: string): string => name.trim().toLowerCase()

/**
 * Resolves a workspace-wide global variable (Account Field) by NAME.
 *
 * Global variable names are stored uppercase (e.g. `CONFIGURACION`) and are
 * unique within a workspace against contact fields too, so a name match can
 * never be ambiguous. The lookup is case-insensitive so `{{configuracion}}`
 * written before the uppercase convention still resolves after the rename
 * instead of silently rendering the literal placeholder.
 *
 * Falls back to a folded scan of the exact map because not every caller
 * builds the optional lowercased map (tests and older fixtures pass only
 * `botFieldsByNameMap`).
 */
export const findBotFieldByName = (
  context: ReplaceVariableProps,
  name: string,
): BotFieldValue | undefined => {
  const exact = context.botFieldsByNameMap?.get(name)
  if (exact) {
    return exact
  }

  const wanted = foldName(name)
  const folded = context.botFieldsByNameLowerMap?.get(wanted)
  if (folded) {
    return folded
  }

  if (!context.botFieldsByNameMap) {
    return
  }
  for (const [key, value] of context.botFieldsByNameMap) {
    if (typeof key === "string" && foldName(key) === wanted) {
      return value
    }
  }
  return
}
