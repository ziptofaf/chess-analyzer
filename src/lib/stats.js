// Win/loss + opening aggregation over the stored game library. All pure — the
// "perspective" is a player name, since each PGN has two sides.

const DAY_MS = 86400000

function emptyTally() {
  return { wins: 0, draws: 0, losses: 0, played: 0 }
}

// Outcome of a finished game from one player's point of view.
// Returns 'win' | 'draw' | 'loss' | null (unfinished / unknown).
function outcomeFor(result, color) {
  if (result === '1/2-1/2') return 'draw'
  if (result === '1-0') return color === 'white' ? 'win' : 'loss'
  if (result === '0-1') return color === 'black' ? 'win' : 'loss'
  return null
}

function record(tally, outcome) {
  if (!outcome) return
  tally.played += 1
  if (outcome === 'win') tally.wins += 1
  else if (outcome === 'draw') tally.draws += 1
  else tally.losses += 1
}

export function scorePct(tally) {
  if (!tally.played) return null
  return Math.round(((tally.wins + tally.draws * 0.5) / tally.played) * 100)
}

// PGN tag helpers ------------------------------------------------------------
// (Mirrors gameStore's clean(): chess.js fills missing tags with "?" runs.)

function cleanTag(value) {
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

// Elo per time control isn't comparable 1:1 (a 900 blitz ≠ 900 rapid), so all
// rating stats are grouped by speed class, chess.com-style. Estimated game
// duration = base + 40×increment, in seconds.
export const TIME_CLASS_LABELS = {
  bullet: 'Bullet',
  blitz: 'Blitz',
  rapid: 'Rapid',
  classical: 'Classical',
  daily: 'Daily',
  unknown: 'Unspecified',
}

const TIME_CLASS_ORDER = ['bullet', 'blitz', 'rapid', 'classical', 'daily', 'unknown']

export function timeControlClass(timeControl) {
  const tc = cleanTag(timeControl)
  if (!tc) return 'unknown'
  if (tc.includes('/')) return 'daily'
  const [base, increment] = tc.split('+').map(Number)
  if (!Number.isFinite(base)) return 'unknown'
  const estimate = base + 40 * (increment || 0)
  if (estimate < 180) return 'bullet'
  if (estimate < 600) return 'blitz'
  if (estimate < 1800) return 'rapid'
  return 'classical'
}

// Players ranked by how many library games they appear in — drives the selector
// and lets us default the "perspective" to whoever shows up most (likely you).
export function rankPlayers(games) {
  const counts = new Map()
  for (const game of games) {
    for (const name of [game.white, game.black]) {
      if (!name || name === 'Unknown') continue
      counts.set(name, (counts.get(name) || 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

export function computeStats(games, player, { windowDays = null, now = Date.now() } = {}) {
  const players = rankPlayers(games)
  if (!player) return { players, perspective: null }

  const target = player.toLowerCase()
  const mine = games
    .map((game) => {
      const color = game.white?.toLowerCase() === target ? 'white'
        : game.black?.toLowerCase() === target ? 'black'
          : null
      return color ? { game, color } : null
    })
    .filter(Boolean)

  const cutoff = windowDays ? now - windowDays * DAY_MS : null
  const undated = cutoff === null ? 0 : mine.filter(({ game }) => game.playedAt == null).length
  const inWindow = cutoff === null
    ? mine
    : mine.filter(({ game }) => game.playedAt != null && game.playedAt >= cutoff)

  const overall = emptyTally()
  const asWhite = emptyTally()
  const asBlack = emptyTally()
  const openings = new Map()

  for (const { game, color } of inWindow) {
    const outcome = outcomeFor(game.result, color)
    record(overall, outcome)
    record(color === 'white' ? asWhite : asBlack, outcome)

    const name = game.opening || 'Unknown opening'
    if (!openings.has(name)) openings.set(name, { name, eco: game.eco || '', games: 0, ...emptyTally() })
    const entry = openings.get(name)
    entry.games += 1
    record(entry, outcome)
  }

  const openingList = [...openings.values()]
    .sort((a, b) => b.games - a.games || (scorePct(b) ?? 0) - (scorePct(a) ?? 0))

  return {
    players,
    perspective: player,
    window: { days: windowDays, games: inWindow.length, undated },
    overall,
    asWhite,
    asBlack,
    openings: openingList,
    ratings: computeRatings(inWindow),
    accuracy: computeAccuracySummary(inWindow),
  }
}

function computeRatings(entries) {
  const groups = new Map()

  for (const { game, color } of entries) {
    const elo = color === 'white' ? game.whiteElo : game.blackElo
    if (elo == null) continue
    const cls = timeControlClass(game.timeControl)
    if (!groups.has(cls)) groups.set(cls, [])
    groups.get(cls).push({ playedAt: game.playedAt ?? 0, elo })
  }

  return TIME_CLASS_ORDER
    .filter((cls) => groups.has(cls))
    .map((cls) => {
      const series = groups.get(cls).sort((a, b) => a.playedAt - b.playedAt)
      const elos = series.map((point) => point.elo)
      return {
        class: cls,
        label: TIME_CLASS_LABELS[cls],
        games: series.length,
        last: elos[elos.length - 1],
        delta: elos[elos.length - 1] - elos[0],
        min: Math.min(...elos),
        max: Math.max(...elos),
        series,
      }
    })
}

// Aggregate the cached Stockfish analyses (only games that have one) from the
// player's side: average accuracy, per-phase accuracy, mistake rates.
function computeAccuracySummary(entries) {
  const accuracies = []
  const phases = { opening: [], middlegame: [], endgame: [] }
  const counts = { blunder: 0, inaccuracy: 0, best: 0, great: 0 }
  const unanalyzedIds = []
  let analyzedGames = 0

  for (const { game, color } of entries) {
    const moves = game.analysis?.moves
    if (!moves?.length) {
      unanalyzedIds.push(game.id)
      continue
    }
    analyzedGames += 1

    const summary = game.analysis?.accuracy || game.accuracy
    if (summary?.[color] != null) accuracies.push(summary[color])
    for (const phase of Object.keys(phases)) {
      const side = summary?.phases?.[phase]?.[color]
      if (side?.accuracy != null) phases[phase].push(side.accuracy)
    }

    for (const entry of moves) {
      const moverIsWhite = entry.ply % 2 === 1
      if ((color === 'white') !== moverIsWhite) continue
      if (counts[entry.classification] !== undefined) counts[entry.classification] += 1
    }
  }

  return {
    analyzedGames,
    totalGames: entries.length,
    unanalyzedIds,
    average: mean(accuracies),
    phases: {
      opening: mean(phases.opening),
      middlegame: mean(phases.middlegame),
      endgame: mean(phases.endgame),
    },
    blundersPerGame: perGame(counts.blunder, analyzedGames),
    inaccuraciesPerGame: perGame(counts.inaccuracy, analyzedGames),
    bestPerGame: perGame(counts.best + counts.great, analyzedGames),
  }
}

function mean(values) {
  if (!values.length) return null
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
}

function perGame(count, games) {
  if (!games) return null
  return Math.round((count / games) * 10) / 10
}
