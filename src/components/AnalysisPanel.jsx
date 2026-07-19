import { classificationLabel } from '../lib/analysis'

function AnalysisPanel({ game, selectedMove, selectedAnalysis, positionAnalysis, positionFen, isAnalyzing, onPlayEngineLine }) {
  return (
    <section className="card analysis-panel">
      <p className="eyebrow">Engine report</p>
      <h2>{positionAnalysis ? 'Position analysis' : 'Move quality'}</h2>
      {positionAnalysis ? (
        <div className="current-analysis">
          <h3>Best moves from current position</h3>
          <ol className="best-lines">
            {positionAnalysis.lines.map((line) => (
              <li key={line.rank}>
                <button type="button" onClick={() => onPlayEngineLine(line, positionFen, `Candidate ${line.rank}: ${line.moveSan}`)}>
                  <strong>{line.moveSan}</strong>
                  <span>{line.mate === null ? formatCp(line.scoreCp) : `Mate ${line.mate}`}</span>
                  <small>{(line.pvSan || line.pv).slice(0, 8).join(' ')}</small>
                </button>
              </li>
            ))}
          </ol>
        </div>
      ) : selectedMove ? (
        <div className="current-analysis">
          <h3>{selectedMove.moveNumber}{selectedMove.color === 'w' ? '.' : '...'} {selectedMove.san}</h3>
          {selectedAnalysis ? (
            <>
              <dl>
                <div><dt>Classification</dt><dd className={selectedAnalysis.classification}>{classificationLabel(selectedAnalysis.classification)}</dd></div>
                <div><dt>Eval before</dt><dd>{formatCp(selectedAnalysis.evalBeforeCp)}</dd></div>
                <div><dt>Eval after</dt><dd>{formatCp(selectedAnalysis.evalAfterCp)}</dd></div>
                <div><dt>Centipawn loss</dt><dd>{selectedAnalysis.centipawnLoss}</dd></div>
              </dl>
              {selectedAnalysis.wtf && (
                <p className="wtf-note">
                  {selectedAnalysis.wtf.okMoves} of {selectedAnalysis.wtf.legalMoves} legal moves kept the position fine
                  {selectedAnalysis.wtf.worseMoves === 0
                    ? ' — this was the single worst move on the board.'
                    : ` — only ${selectedAnalysis.wtf.worseMoves} ${selectedAnalysis.wtf.worseMoves === 1 ? 'was' : 'were'} worse than the one played.`}
                </p>
              )}
              <h3>Top engine choices</h3>
              <ol className="best-lines">
                {selectedAnalysis.bestMoves.map((line) => (
                  <li key={line.rank}>
                    <button type="button" onClick={() => onPlayEngineLine(line, selectedMove.fenBefore, `Top choice ${line.rank}: ${line.moveSan}`)}>
                      <strong>{line.moveSan}</strong>
                      <span>{line.mate === null ? formatCp(line.scoreCp) : `Mate ${line.mate}`}</span>
                      <small>{(line.pvSan || line.pv).slice(0, 5).join(' ')}</small>
                    </button>
                  </li>
                ))}
              </ol>
              {selectedAnalysis.followUp && (
                <div className="follow-up-line">
                  <h3>What happens next</h3>
                  <button type="button" onClick={() => onPlayEngineLine(selectedAnalysis.followUp, selectedMove.fenAfter, 'What happens next')}>
                    <strong>{selectedAnalysis.followUp.mate === null ? formatCp(selectedAnalysis.followUp.scoreCp) : `Mate ${selectedAnalysis.followUp.mate}`}</strong>
                    <span>{(selectedAnalysis.followUp.pvSan || selectedAnalysis.followUp.pv).slice(0, 8).join(' ')}</span>
                  </button>
                </div>
              )}
            </>
          ) : <p>{isAnalyzing ? 'Waiting for this move analysis…' : 'Run analysis to see Stockfish candidates and accuracy.'}</p>}
        </div>
      ) : <p>{game ? 'Select a move to inspect it.' : 'Load a PGN or screenshot position to begin.'}</p>}
    </section>
  )
}

function formatCp(value) {
  if (value === null || value === undefined) return '—'
  return `${value > 0 ? '+' : ''}${(value / 100).toFixed(2)}`
}

export default AnalysisPanel