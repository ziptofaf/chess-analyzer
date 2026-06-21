// Win/loss + opening aggregation over the stored game library. All pure — the
// "perspective" is a player name, since each PGN has two sides.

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

export function computeStats(games, player) {
  const players = rankPlayers(games)
  if (!player) return { players, perspective: null }

  const target = player.toLowerCase()
  const overall = emptyTally()
  const asWhite = emptyTally()
  const asBlack = emptyTally()
  const openings = new Map()

  for (const game of games) {
    const color = game.white?.toLowerCase() === target ? 'white'
      : game.black?.toLowerCase() === target ? 'black'
        : null
    if (!color) continue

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

  return { players, perspective: player, overall, asWhite, asBlack, openings: openingList }
}
