import { classificationLabel } from '../lib/analysis'

function ImpactMoves({ moves, selectedPly, onSelectPly, hasAnalysis }) {
  return (
    <section className="card impact-moves">
      <div>
        <p className="eyebrow">Post-game tab</p>
        <h2>Most impactful moves</h2>
      </div>
      {!hasAnalysis ? (
        <p>Run analysis to find the biggest evaluation swings in the game.</p>
      ) : moves.length ? (
        <div className="impact-list">
          {moves.map((move, index) => (
            <button
              type="button"
              className={`impact-item ${selectedPly === move.ply ? 'selected' : ''} ${move.classification}`}
              key={move.ply}
              onClick={() => onSelectPly(move.ply)}
            >
              <span className="impact-rank">#{index + 1}</span>
              <span>
                <strong>{move.moveNumber}{move.color === 'w' ? '.' : '...'} {move.san}</strong>
                <small>{move.color === 'w' ? 'White' : 'Black'} · {classificationLabel(move.classification)}</small>
              </span>
              <span className="impact-score">
                <strong>{formatCpSwing(move.impact)}</strong>
                <small>{move.impactNote}</small>
                <small>{formatCp(move.evalBeforeCp)} → {formatCp(move.evalAfterCp)}</small>
              </span>
            </button>
          ))}
        </div>
      ) : <p>No analyzed moves found.</p>}
    </section>
  )
}

function formatCp(value) {
  if (value === null || value === undefined) return '—'
  return `${value > 0 ? '+' : ''}${(value / 100).toFixed(2)}`
}

function formatCpSwing(value) {
  return `${(value / 100).toFixed(2)} swing`
}

export default ImpactMoves