/**
 * T12: Format POI names into a short highlight string for the card.
 */

const MAX_LENGTH = 40
const MAX_ITEMS = 2
const SEP = ' / '

export function pickHighlight(names: string[]): string | null {
  const trimmed = names
    .map((n) => n.trim())
    .filter(Boolean)
    .slice(0, MAX_ITEMS)
  if (trimmed.length === 0) return null
  let out = trimmed.join(SEP)
  if (out.length > MAX_LENGTH) {
    out = out.slice(0, MAX_LENGTH - 1).trim()
    const lastSep = out.lastIndexOf(SEP)
    if (lastSep > 0) out = out.slice(0, lastSep).trim()
  }
  return out || null
}
