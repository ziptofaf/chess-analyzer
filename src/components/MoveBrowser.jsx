import { classificationLabel } from '../lib/analysis'

function MoveBrowser({ moves, selectedPly, analysisByPly, onSelectPly }) {
  const pairs = []
  for (let i = 0; i < moves.length; i += 2) pairs.push([moves[i], moves[i + 1]])

  return (
    <section className="card move-browser">
      <div className="browser-head">
        <div>
          <p className="eyebrow">Move browser</p>
          <h2>{moves.length ? `${moves.length} plies loaded` : 'No game loaded'}</h2>
        </div>
        <div className="nav-buttons">
          <button type="button" onClick={() => onSelectPly(0)} disabled={!selectedPly}>Start</button>
          <button type="button" onClick={() => onSelectPly(Math.max(0, selectedPly - 1))} disabled={!selectedPly}>Previous</button>
          <button type="button" onClick={() => onSelectPly(Math.min(moves.length, selectedPly + 1))} disabled={selectedPly >= moves.length}>Next</button>
        </div>
      </div>
      <div className="move-list">
        {pairs.map(([white, black]) => (
          <div className="move-row" key={white.ply}>
            <span className="move-number">{white.moveNumber}.</span>
            <MoveButton move={white} selectedPly={selectedPly} analysis={analysisByPly[white.ply]} onSelectPly={onSelectPly} />
            {black && <MoveButton move={black} selectedPly={selectedPly} analysis={analysisByPly[black.ply]} onSelectPly={onSelectPly} />}
          </div>
        ))}
      </div>
    </section>
  )
}

function MoveButton({ move, selectedPly, analysis, onSelectPly }) {
  return (
    <button
      type="button"
      className={`move ${selectedPly === move.ply ? 'selected' : ''} ${analysis?.classification || ''}`}
      onClick={() => onSelectPly(move.ply)}
      title={`${move.color === 'w' ? 'White' : 'Black'} ${move.san}`}
    >
      <span>{move.san}</span>
      {analysis && <small>{classificationLabel(analysis.classification)}</small>}
    </button>
  )
}

export default MoveBrowser