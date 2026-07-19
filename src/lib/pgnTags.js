// Shared PGN header-tag parsing. The single home for placeholder stripping and
// derived header fields — gameStore (records), stats (aggregation), and the UI
// all import from here rather than keeping their own copies.

// chess.js fills the Seven-Tag Roster with placeholders ("?", "????.??.??")
// when a PGN omits them — treat those as absent.
export function cleanTag(value) {
  const text = (value || '').trim()
  if (!text || /^[?]+$/.test(text) || /^[?.]+$/.test(text)) return ''
  return text
}

export function parseElo(value) {
  const elo = parseInt(cleanTag(value), 10)
  return Number.isFinite(elo) && elo > 0 ? elo : null
}

// UTC timestamp of the game from its headers, or null when undated. Falls back
// to midday when no clock is present so day-window boundaries behave sanely.
export function playedAtFromHeaders(headers = {}) {
  const date = cleanTag(headers.UTCDate) || cleanTag(headers.Date)
  if (!date) return null
  const [year, month, day] = date.split('.').map(Number)
  if (!year || !month || !day) return null

  const time = cleanTag(headers.UTCTime) || cleanTag(headers.Time) || cleanTag(headers.EndTime)
  const clock = time.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/)
  const [hours, minutes, seconds] = clock ? [+clock[1], +clock[2], +(clock[3] || 0)] : [12, 0, 0]
  return Date.UTC(year, month - 1, day, hours, minutes, seconds)
}