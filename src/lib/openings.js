// Opening detection against the bundled lichess-org/chess-openings dataset.
// See scripts/build-openings.mjs for how openings.json is generated.

import book from './openings.json'

export const BOOK_VERSION = 1

function epd(fen) {
  return fen.split(' ').slice(0, 4).join(' ')
}

// Walks the game's positions and returns the deepest opening that matches a
// reached position (so "Ruy Lopez: Berlin Defense" wins over plain "Ruy Lopez").
// `positions` is the array from parsePgn() — each entry has a `fen`.
export function detectOpening(positions) {
  if (!positions?.length) return null

  let match = null
  // Opening theory rarely runs past ~20 moves; cap the scan for cheapness.
  const limit = Math.min(positions.length, 41)
  for (let i = 1; i < limit; i += 1) {
    const entry = book[epd(positions[i].fen)]
    if (entry) {
      const [eco, name] = entry.split('\t')
      match = { eco, name }
    }
  }
  return match
}
