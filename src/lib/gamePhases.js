// Split a game into opening / middlegame / endgame, in the spirit of the
// lichess divider: the middlegame starts once enough pieces have been traded
// or developed off the back ranks, the endgame once few majors/minors remain.

const MIDDLEGAME_MAX_MAJORS_MINORS = 10
const ENDGAME_MAX_MAJORS_MINORS = 6
const BACK_RANK_SPARSE_COUNT = 4

export const PHASES = ['opening', 'middlegame', 'endgame']

export const PHASE_LABELS = {
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
}

function countMajorsMinors(boardFen) {
  let count = 0
  for (const char of boardFen) {
    if (char === 'n' || char === 'b' || char === 'r' || char === 'q'
      || char === 'N' || char === 'B' || char === 'R' || char === 'Q') {
      count += 1
    }
  }
  return count
}

// A side has "left the opening" when its home rank holds fewer than four of
// its own pieces (development or trades emptied it).
function backRankSparse(boardFen) {
  const ranks = boardFen.split('/')
  const blackHome = ranks[0] || ''
  const whiteHome = ranks[7] || ''
  let black = 0
  let white = 0
  for (const char of blackHome) if (char >= 'a' && char <= 'z') black += 1
  for (const char of whiteHome) if (char >= 'A' && char <= 'Z') white += 1
  return black < BACK_RANK_SPARSE_COUNT || white < BACK_RANK_SPARSE_COUNT
}

// Phase of each move (by the position it was played in). Monotonic: once the
// game reaches a later phase it never goes back.
export function annotatePhases(moves) {
  let phase = 'opening'

  return moves.map((move) => {
    if (phase !== 'endgame') {
      const board = (move.fenBefore || '').split(' ')[0]
      const majorsMinors = countMajorsMinors(board)
      if (majorsMinors <= ENDGAME_MAX_MAJORS_MINORS) {
        phase = 'endgame'
      } else if (phase === 'opening'
        && (majorsMinors <= MIDDLEGAME_MAX_MAJORS_MINORS || backRankSparse(board))) {
        phase = 'middlegame'
      }
    }
    return phase
  })
}
