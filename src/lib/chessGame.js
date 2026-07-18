import { Chess } from 'chess.js'

// Split a multi-game PGN (e.g. a chess.com "download my games" export) into
// individual game texts. A new game starts at a header tag line that follows
// movetext. Inline annotations like {[%clk 0:02:58]} never start a line with
// a letter after "[", so they don't trigger a split.
export function splitPgn(text) {
  const games = []
  let current = []
  let seenMovetext = false

  for (const line of (text || '').split(/\r?\n/)) {
    const isHeader = /^\s*\[[A-Za-z]/.test(line)
    if (isHeader && seenMovetext) {
      games.push(current.join('\n').trim())
      current = []
      seenMovetext = false
    }
    if (!isHeader && line.trim()) seenMovetext = true
    current.push(line)
  }

  const last = current.join('\n').trim()
  if (last) games.push(last)
  return games.filter(Boolean)
}

export function parsePgn(pgn) {
  const text = pgn.trim()

  if (!text) {
    throw new Error('Paste or upload a PGN before starting analysis.')
  }

  const game = new Chess()

  try {
    game.loadPgn(text, { strict: false })
  } catch (error) {
    throw new Error(error?.message || 'The PGN could not be parsed.', { cause: error })
  }

  const replay = new Chess()
  const history = game.history({ verbose: true })
  const positions = [{ ply: 0, fen: replay.fen(), board: boardFromChess(replay), lastMove: null }]
  const moves = history.map((move, index) => {
    const fenBefore = replay.fen()
    const applied = replay.move(move.san)
    const fenAfter = replay.fen()
    const ply = index + 1
    const uci = `${applied.from}${applied.to}${applied.promotion || ''}`

    positions.push({
      ply,
      fen: fenAfter,
      board: boardFromChess(replay),
      lastMove: { from: applied.from, to: applied.to },
    })

    return {
      ply,
      moveNumber: Math.ceil(ply / 2),
      color: applied.color,
      san: applied.san,
      uci,
      fenBefore,
      fenAfter,
      from: applied.from,
      to: applied.to,
    }
  })

  if (moves.length === 0) {
    throw new Error('The PGN does not contain any playable moves.')
  }

  return { headers: game.header(), moves, positions, result: game.header().Result || '*' }
}

export function boardFromFen(fen) {
  return boardFromChess(new Chess(fen))
}

export function linePositionsFromUci(fen, pv) {
  const chess = new Chess(fen)
  const positions = [{ ply: 0, fen: chess.fen(), board: boardFromChess(chess), lastMove: null }]

  for (const uci of pv) {
    const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    if (!move) break

    positions.push({
      ply: positions.length,
      fen: chess.fen(),
      board: boardFromChess(chess),
      lastMove: { from: move.from, to: move.to },
      san: move.san,
    })
  }

  return positions
}

export function boardFromChess(chess) {
  return chess.board().map((rank, rankIndex) =>
    rank.map((piece, fileIndex) => ({
      square: `${'abcdefgh'[fileIndex]}${8 - rankIndex}`,
      piece: piece?.type || '',
      color: piece?.color || null,
    })),
  )
}

export function moveUciToSan(fen, uci) {
  const chess = new Chess(fen)
  const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
  return move?.san || uci
}

export function pvUciToSan(fen, pv) {
  const chess = new Chess(fen)

  return pv.map((uci) => {
    const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    return move?.san || uci
  })
}

export function sideToMove(fen) {
  return fen.split(' ')[1]
}