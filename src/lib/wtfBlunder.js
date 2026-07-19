// Decision logic for the "WTF" blunder category: the position offered plenty
// of perfectly fine moves, and the player still found one of the very worst
// legal options. Pure — the engine scan that produces the scores lives in
// analysis.js.

export const WTF_MIN_LOSS = 200 // only losses this big are candidates
export const WTF_SCAN_DEPTH = 10
export const WTF_MIN_LEGAL_MOVES = 8 // few options → "most moves were fine" is meaningless

const WTF_OK_LOSS = 150 // a move within this of best counts as "alright to okay"
const WTF_OK_MAJORITY = 0.5 // at least half the legal moves had to be okay
const WTF_BOTTOM_FRACTION = 0.15 // played move must rank in the worst 15%

// scores: cp for every legal move (mover's perspective); playedScore: cp of
// the played move (-Infinity when the scan ranked it below everything it
// reported). Returns the WTF verdict details, or null when it's just a
// regular blunder.
export function judgeWtf(scores, playedScore) {
  if (scores.length < WTF_MIN_LEGAL_MOVES) return null

  const best = Math.max(...scores)
  const okMoves = scores.filter((score) => best - score <= WTF_OK_LOSS).length
  if (okMoves / scores.length < WTF_OK_MAJORITY) return null

  const worseMoves = scores.filter((score) => score < playedScore).length
  if (worseMoves > Math.max(1, Math.floor(scores.length * WTF_BOTTOM_FRACTION))) return null

  return { legalMoves: scores.length, okMoves, worseMoves }
}
