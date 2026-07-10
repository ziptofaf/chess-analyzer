import { useMemo, useState } from 'react'
import { Chess } from 'chess.js'
import ChessPiece from './ChessPiece'

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 }

function ChessBoard({
  position,
  movesLength = 0,
  selectedPly = 0,
  isFlipped = false,
  lineReplay,
  evalCp = null,
  onFlip,
  onSelectPly,
  onCloseLineReplay,
  onPlayLineReplay,
  onPauseLineReplay,
  onStepLineReplay,
  onMove,
}) {
  const [selectedSquare, setSelectedSquare] = useState(null)
  const isInteractive = typeof onMove === 'function' && !lineReplay

  const legalDestinations = useMemo(() => {
    if (!isInteractive || !selectedSquare || !position?.fen) return new Set()
    try {
      const chess = new Chess(position.fen)
      return new Set(chess.moves({ square: selectedSquare, verbose: true }).map((move) => move.to))
    } catch {
      return new Set()
    }
  }, [isInteractive, selectedSquare, position?.fen])

  function handleSquareClick(square) {
    if (!isInteractive) return
    if (selectedSquare === square) {
      setSelectedSquare(null)
      return
    }
    if (selectedSquare && legalDestinations.has(square)) {
      onMove(selectedSquare, square)
      setSelectedSquare(null)
      return
    }
    const cell = position.board.flat().find((entry) => entry.square === square)
    if (cell?.piece) {
      const stm = position.fen?.split(' ')[1]
      if (cell.color === stm) setSelectedSquare(square)
    } else {
      setSelectedSquare(null)
    }
  }

  const lastSquares = new Set(position?.lastMove ? [position.lastMove.from, position.lastMove.to] : [])
  const squares = isFlipped ? position.board.flat().toReversed() : position.board.flat()
  const material = materialDifference(position?.fen)

  return (
    <section className="card board-card">
      <div className="board-heading">
        <p className="eyebrow">Board</p>
        <div className="board-actions">
          <button type="button" onClick={onFlip}>Flip board</button>
          <strong>Ply {position?.ply ?? 0}</strong>
        </div>
      </div>
      <div className="board-with-bar">
        <EvalBar evalCp={evalCp} isFlipped={isFlipped} />
        <div className="board" aria-label="Chess board">
        {squares.map((square, index) => {
          const classes = [
            'square',
            (Math.floor(index / 8) + index) % 2 ? 'dark' : 'light',
            lastSquares.has(square.square) ? 'last' : '',
            selectedSquare === square.square ? 'selected' : '',
            legalDestinations.has(square.square) ? (square.piece ? 'legal-capture' : 'legal-move') : '',
            isInteractive ? 'interactive' : '',
          ].filter(Boolean).join(' ')
          return (
            <div
              key={square.square}
              className={classes}
              onClick={() => handleSquareClick(square.square)}
            >
              <span className="coord">{square.square}</span>
              {square.piece && <ChessPiece type={square.piece} color={square.color} />}
            </div>
          )
        })}
        </div>
      </div>
      <div className="material-difference" aria-label="Material difference">
        <span>White material {formatMaterial(material.white)}</span>
        <strong>{formatMaterialLead(material.diff)}</strong>
        <span>Black material {formatMaterial(material.black)}</span>
      </div>
      {lineReplay && (
        <div className="line-replay" aria-label="Engine line replay">
          <div>
            <span>Previewing</span>
            <strong>{lineReplay.label}</strong>
            <small>Move {lineReplay.currentPly} of {lineReplay.positions.length - 1}</small>
          </div>
          <div className="line-replay-actions">
            <button type="button" onClick={() => onStepLineReplay(-1)} disabled={lineReplay.currentPly === 0}>←</button>
            {lineReplay.isPlaying ? (
              <button type="button" onClick={onPauseLineReplay}>Pause</button>
            ) : (
              <button type="button" onClick={onPlayLineReplay} disabled={lineReplay.currentPly >= lineReplay.positions.length - 1}>Play</button>
            )}
            <button type="button" onClick={() => onStepLineReplay(1)} disabled={lineReplay.currentPly >= lineReplay.positions.length - 1}>→</button>
            <button type="button" onClick={onCloseLineReplay}>Close</button>
          </div>
        </div>
      )}
      <div className="board-nav" aria-label="Board navigation">
        <button type="button" onClick={() => onSelectPly(0)} disabled={!selectedPly}>Start</button>
        <button type="button" onClick={() => onSelectPly(Math.max(0, selectedPly - 1))} disabled={!selectedPly}>←</button>
        <button type="button" onClick={() => onSelectPly(Math.min(movesLength, selectedPly + 1))} disabled={selectedPly >= movesLength}>→</button>
      </div>
    </section>
  )
}

function EvalBar({ evalCp, isFlipped }) {
  const hasEval = evalCp !== null && evalCp !== undefined
  const isMate = hasEval && Math.abs(evalCp) > 50000

  let whitePct = 50
  let label = ''
  if (isMate) {
    whitePct = evalCp > 0 ? 100 : 0
    const mateMoves = Math.max(1, Math.round((100000 - Math.abs(evalCp)) / 100))
    label = `${evalCp > 0 ? '+' : '-'}M${mateMoves}`
  } else if (hasEval) {
    whitePct = 50 + 50 * Math.tanh(evalCp / 400)
    const pawns = (evalCp / 100).toFixed(1)
    label = evalCp > 0 ? `+${pawns}` : pawns
  }
  const blackPct = 100 - whitePct
  const labelOnTop = isFlipped ? evalCp >= 0 : evalCp < 0
  // Order children top→bottom: when isFlipped, white is on top
  const segments = isFlipped
    ? [{ side: 'white', pct: whitePct }, { side: 'black', pct: blackPct }]
    : [{ side: 'black', pct: blackPct }, { side: 'white', pct: whitePct }]

  return (
    <div className="eval-bar" aria-label="Engine evaluation">
      {segments.map((s) => (
        <div key={s.side} className={`eval-bar-segment ${s.side}`} style={{ height: `${s.pct}%` }} />
      ))}
      {hasEval && (
        <span className={`eval-bar-label ${labelOnTop ? 'top' : 'bottom'}`}>{label}</span>
      )}
    </div>
  )
}

function materialDifference(fen) {
  const material = { white: 0, black: 0 }
  const placement = fen?.split(' ')[0] || ''

  for (const piece of placement) {
    const value = PIECE_VALUES[piece.toLowerCase()] || 0
    if (!value) continue
    if (piece === piece.toUpperCase()) material.white += value
    else material.black += value
  }

  return { ...material, diff: material.white - material.black }
}

function formatMaterial(value) {
  return value.toString()
}

function formatMaterialLead(diff) {
  if (diff === 0) return 'Even material'
  return `${diff > 0 ? 'White' : 'Black'} +${Math.abs(diff)}`
}

export default ChessBoard