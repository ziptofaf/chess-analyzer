const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 }

function ChessBoard({
  position,
  movesLength = 0,
  selectedPly = 0,
  isFlipped = false,
  lineReplay,
  onFlip,
  onSelectPly,
  onCloseLineReplay,
  onPlayLineReplay,
  onPauseLineReplay,
  onStepLineReplay,
}) {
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
      <div className="board" aria-label="Chess board">
        {squares.map((square, index) => (
          <div
            key={square.square}
            className={`square ${(Math.floor(index / 8) + index) % 2 ? 'dark' : 'light'} ${lastSquares.has(square.square) ? 'last' : ''}`}
          >
            <span className="coord">{square.square}</span>
            <span className={`piece ${square.color || ''}`}>{square.piece}</span>
          </div>
        ))}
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