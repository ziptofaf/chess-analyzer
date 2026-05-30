import { useState } from 'react'

function PositionImporter({
  fen,
  screenshotUrl,
  isAnalyzing,
  isRecognizing,
  visionStatus,
  positionAnalysis,
  onFenChange,
  onScreenshotChange,
  onLoadPosition,
  onAnalyzePosition,
}) {
  const [selectedPiece, setSelectedPiece] = useState('')

  function handleScreenshot(event) {
    const file = event.target.files?.[0]
    if (!file) return

    onScreenshotChange(file)
  }

  function handleSquareChange(squareIndex, piece) {
    const parts = fen.trim().split(/\s+/)
    const placement = parts[0] || '8/8/8/8/8/8/8/8'
    const board = placementToBoard(placement)
    board[squareIndex] = piece
    const nextPlacement = boardToPlacement(board)
    const nextParts = normalizeFenParts(parts)
    nextParts[0] = nextPlacement
    onFenChange(nextParts.join(' '))
  }

  function handleFenMetadataChange(index, value) {
    const nextParts = normalizeFenParts(fen.trim().split(/\s+/))
    nextParts[index] = value
    onFenChange(nextParts.join(' '))
  }

  function handleCastlingChange(right, enabled) {
    const nextParts = normalizeFenParts(fen.trim().split(/\s+/))
    const rights = new Set(nextParts[2] === '-' ? [] : nextParts[2].split(''))

    if (enabled) {
      rights.add(right)
    } else {
      rights.delete(right)
    }

    nextParts[2] = CASTLING_RIGHTS.filter((option) => rights.has(option)).join('') || '-'
    onFenChange(nextParts.join(' '))
  }

  const fenParts = normalizeFenParts(fen.trim().split(/\s+/))
  const castlingRights = new Set(fenParts[2] === '-' ? [] : fenParts[2].split(''))

  return (
    <details className="card importer position-importer collapsible">
      <summary>
        <span className="eyebrow">Chessvision import</span>
        <span className="summary-title">Analyze a board screenshot</span>
        <span className="summary-hint">click to expand</span>
      </summary>
      <p className="helper-text">Upload a square, upright board screenshot and the app will detect the piece placement, convert it to FEN, and analyze this position only.</p>
      <div className="vision-grid">
        <label className="screenshot-drop">
          {screenshotUrl ? <img src={screenshotUrl} alt="Detected chess board crop" /> : <span>{isRecognizing ? 'Detecting…' : 'Upload board screenshot'}</span>}
          <input type="file" accept="image/*" onChange={handleScreenshot} disabled={isAnalyzing || isRecognizing} />
        </label>
        <div className="fen-editor">
          <label htmlFor="position-fen">Current position FEN</label>
          <textarea
            id="position-fen"
            value={fen}
            onChange={(event) => onFenChange(event.target.value)}
            placeholder="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
          />
          <div className="fen-options" aria-label="Position details">
            <label htmlFor="side-to-move">
              Side to move
              <select id="side-to-move" value={fenParts[1]} onChange={(event) => handleFenMetadataChange(1, event.target.value)}>
                <option value="w">White</option>
                <option value="b">Black</option>
              </select>
            </label>
            <fieldset>
              <legend>Castling rights</legend>
              {CASTLING_RIGHTS.map((right) => (
                <label key={right}>
                  <input
                    type="checkbox"
                    checked={castlingRights.has(right)}
                    onChange={(event) => handleCastlingChange(right, event.target.checked)}
                  />
                  {CASTLING_LABELS[right]}
                </label>
              ))}
            </fieldset>
            <label htmlFor="en-passant-square">
              En passant
              <input
                id="en-passant-square"
                type="text"
                value={fenParts[3]}
                onChange={(event) => handleFenMetadataChange(3, event.target.value.trim() || '-')}
                placeholder="-"
              />
            </label>
          </div>
          <FenBoardEditor fen={fen} selectedPiece={selectedPiece} onSelectedPieceChange={setSelectedPiece} onSquareChange={handleSquareChange} />
          <p className="helper-text">Tip: choose a piece (or empty square), click any wrong square, then set side to move and castling before analyzing.</p>
          {visionStatus && <p className="helper-text vision-status">{visionStatus}</p>}
        </div>
      </div>
      <div className="import-actions">
        <button type="button" onClick={onLoadPosition} disabled={isAnalyzing || isRecognizing}>Load position</button>
        <button type="button" className="primary" onClick={onAnalyzePosition} disabled={isAnalyzing || isRecognizing}>
          {isAnalyzing ? 'Analyzing…' : 'Analyze current position'}
        </button>
      </div>
      {positionAnalysis && (
        <p className="helper-text">Analyzed at depth {positionAnalysis.depth} with {positionAnalysis.lines.length} engine candidate{positionAnalysis.lines.length === 1 ? '' : 's'}.</p>
      )}
    </details>
  )
}

const PIECE_OPTIONS = ['', 'P', 'N', 'B', 'R', 'Q', 'K', 'p', 'n', 'b', 'r', 'q', 'k']
const CASTLING_RIGHTS = ['K', 'Q', 'k', 'q']
const CASTLING_LABELS = {
  K: 'White kingside',
  Q: 'White queenside',
  k: 'Black kingside',
  q: 'Black queenside',
}
const PIECE_SYMBOLS = {
  P: '♙', N: '♘', B: '♗', R: '♖', Q: '♕', K: '♔',
  p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚',
}

function normalizeFenParts(parts) {
  return [parts[0] || '8/8/8/8/8/8/8/8', parts[1] || 'w', parts[2] || '-', parts[3] || '-', parts[4] || '0', parts[5] || '1']
}

function FenBoardEditor({ fen, selectedPiece, onSelectedPieceChange, onSquareChange }) {
  const placement = fen.trim().split(/\s+/)[0] || '8/8/8/8/8/8/8/8'
  const board = placementToBoard(placement)

  return (
    <div className="fen-board-tools">
      <div className="piece-palette" aria-label="Piece picker">
        {PIECE_OPTIONS.map((piece) => (
          <button
            key={piece || 'empty'}
            type="button"
            className={`piece-option ${selectedPiece === piece ? 'selected' : ''}`}
            onClick={() => onSelectedPieceChange(piece)}
            title={piece ? `Place ${piece}` : 'Clear square'}
            aria-pressed={selectedPiece === piece}
          >
            {PIECE_SYMBOLS[piece] || '×'}
          </button>
        ))}
      </div>
      <div className="fen-board-editor" aria-label="Editable detected position">
        {board.map((piece, index) => (
          <button
            key={index}
            type="button"
            className={`fen-square ${(Math.floor(index / 8) + index) % 2 ? 'dark' : 'light'}`}
            onClick={() => onSquareChange(index, selectedPiece)}
            title={`${'abcdefgh'[index % 8]}${8 - Math.floor(index / 8)}: click to place selected piece`}
          >
            {PIECE_SYMBOLS[piece] || ''}
          </button>
        ))}
      </div>
    </div>
  )
}

function placementToBoard(placement) {
  const board = []

  for (const rank of placement.split('/')) {
    for (const char of rank) {
      if (/\d/.test(char)) {
        board.push(...Array(Number(char)).fill(''))
      } else {
        board.push(char)
      }
    }
  }

  return Array.from({ length: 64 }, (_, index) => board[index] || '')
}

function boardToPlacement(board) {
  const ranks = []

  for (let rank = 0; rank < 8; rank += 1) {
    let empty = 0
    let text = ''

    for (let file = 0; file < 8; file += 1) {
      const piece = board[rank * 8 + file]
      if (!piece) {
        empty += 1
      } else {
        if (empty) text += empty
        empty = 0
        text += piece
      }
    }

    if (empty) text += empty
    ranks.push(text || '8')
  }

  return ranks.join('/')
}

export default PositionImporter