import { Chess } from 'chess.js'
import { sideToMove } from './chessGame'
import { PHASES, annotatePhases } from './gamePhases'
import { mean } from './stats'
import { StockfishClient } from './stockfishClient'
import { WTF_MIN_LEGAL_MOVES, WTF_MIN_LOSS, WTF_SCAN_DEPTH, judgeWtf } from './wtfBlunder'

const MATE_SCORE = 100000

function scoreToCp(line) {
  if (!line) return 0
  if (line.mate !== null && line.mate !== undefined) {
    return (line.mate > 0 ? 1 : -1) * (MATE_SCORE - Math.min(Math.abs(line.mate), 100) * 100)
  }
  return line.scoreCp ?? 0
}

function scoreForWhite(scoreCp, fen) {
  return sideToMove(fen) === 'w' ? scoreCp : -scoreCp
}

function lineScoreForWhite(line, fen) {
  return scoreForWhite(scoreToCp(line), fen)
}

function playedMoveScoreForMover(before, after, move) {
  const playedLine = before.lines.find((line) => line.moveUci === move.uci)

  if (playedLine) {
    return scoreToCp(playedLine)
  }

  return -scoreToCp(after.lines[0])
}

function playedMoveScoreForWhite(before, after, move) {
  const playedLine = before.lines.find((line) => line.moveUci === move.uci)

  if (playedLine) {
    return lineScoreForWhite(playedLine, move.fenBefore)
  }

  return lineScoreForWhite(after.lines[0], move.fenAfter)
}

function isGreatMove(move, lines, bestScore) {
  const [bestLine, ...alternatives] = lines

  return bestLine?.moveUci === move.uci
    && alternatives.length > 0
    && alternatives.every((line) => bestScore - scoreToCp(line) >= 100)
}

export function classifyMove(loss, move, lines, bestScore) {
  if (isGreatMove(move, lines, bestScore)) return 'great'
  if (lines[0]?.moveUci === move.uci) return 'best'
  if (loss <= 30) return 'good'
  if (loss >= 100) return 'blunder'
  return 'inaccuracy'
}

export function classificationLabel(classification) {
  return classification === 'wtf' ? 'WTF??' : classification
}

// Full-width MultiPV scan (one line per legal move) at reduced depth, then the
// pure judgeWtf() verdict on the resulting score distribution.
async function detectWtfBlunder(client, move) {
  try {
    const legalMoves = new Chess(move.fenBefore).moves().length
    if (legalMoves < WTF_MIN_LEGAL_MOVES) return null

    const scan = await client.analyzeFen(move.fenBefore, { depth: WTF_SCAN_DEPTH, multiPv: legalMoves })
    const scores = scan.lines.map(scoreToCp)
    const playedLine = scan.lines.find((line) => line.moveUci === move.uci)
    // Missing from a full-width scan means the engine ranked it below
    // everything it reported — treat it as bottom of the barrel.
    const playedScore = playedLine ? scoreToCp(playedLine) : -Infinity

    return judgeWtf(scores, playedScore)
  } catch {
    return null // a failed scan never blocks the main analysis
  }
}

export function accuracyFromLoss(loss) {
  return Math.max(0, Math.min(100, 100 - Math.pow(Math.max(0, loss), 0.85)))
}

export function buildMoveRecord(before, after, move) {
  const bestScore = scoreToCp(before.lines[0])
  const playedScore = playedMoveScoreForMover(before, after, move)
  const followUpLine = after.lines[0] || null
  const centipawnLoss = Math.max(0, Math.round(bestScore - playedScore))

  return {
    ply: move.ply,
    playedSan: move.san,
    playedUci: move.uci,
    bestMoves: before.lines,
    evalBeforeCp: Math.round(lineScoreForWhite(before.lines[0], move.fenBefore)),
    evalAfterCp: Math.round(playedMoveScoreForWhite(before, after, move)),
    centipawnLoss,
    classification: classifyMove(centipawnLoss, move, before.lines, bestScore),
    followUp: followUpLine ? {
      scoreCp: followUpLine.scoreCp,
      mate: followUpLine.mate,
      pv: followUpLine.pv,
      pvSan: followUpLine.pvSan,
    } : null,
  }
}

export async function analyzeGame(game, { depth = 10, signal, onProgress } = {}) {
  const client = new StockfishClient()
  const results = []

  try {
    await client.init()

    for (const [index, move] of game.moves.entries()) {
      if (signal?.aborted) throw new DOMException('Analysis cancelled', 'AbortError')

      const before = await client.analyzeFen(move.fenBefore, { depth })
      const after = await client.analyzeFen(move.fenAfter, { depth: Math.max(6, depth - 2), multiPv: 1 })

      let record = buildMoveRecord(before, after, move)
      // Re-check the signal: the WTF scan is a whole extra engine search, and
      // a cancel clicked during the main evals should not have to wait it out.
      if (!signal?.aborted && record.classification === 'blunder' && record.centipawnLoss >= WTF_MIN_LOSS) {
        const wtf = await detectWtfBlunder(client, move)
        if (wtf) record = { ...record, classification: 'wtf', wtf }
      }
      results.push(record)

      onProgress?.({ completed: index + 1, total: game.moves.length })
    }
  } finally {
    client.terminate()
  }

  return { moves: results, accuracy: calculateAccuracy(game.moves, results) }
}

export async function analyzePosition(fen, { depth = 15, multiPv = 5, signal } = {}) {
  if (signal?.aborted) throw new DOMException('Analysis cancelled', 'AbortError')

  const client = new StockfishClient()

  try {
    await client.init()
    if (signal?.aborted) throw new DOMException('Analysis cancelled', 'AbortError')
    return await client.analyzeFen(fen, { depth, multiPv })
  } finally {
    client.terminate()
  }
}

export function calculateAccuracy(moves, analysis) {
  const phaseByMove = annotatePhases(moves)
  const overall = { w: [], b: [] }
  const phaseBuckets = Object.fromEntries(PHASES.map((phase) => [phase, { w: [], b: [] }]))

  analysis.forEach((entry, index) => {
    const move = moves[index]
    if (!move?.color) return
    overall[move.color].push(entry.centipawnLoss)
    phaseBuckets[phaseByMove[index]]?.[move.color].push(entry.centipawnLoss)
  })

  return {
    white: accuracyOfLosses(overall.w),
    black: accuracyOfLosses(overall.b),
    phases: Object.fromEntries(PHASES.map((phase) => [phase, {
      white: sideSummary(phaseBuckets[phase].w),
      black: sideSummary(phaseBuckets[phase].b),
    }])),
  }
}

function sideSummary(losses) {
  return {
    accuracy: accuracyOfLosses(losses),
    acpl: mean(losses),
    moves: losses.length,
  }
}

function accuracyOfLosses(losses) {
  return mean(losses.map(accuracyFromLoss))
}