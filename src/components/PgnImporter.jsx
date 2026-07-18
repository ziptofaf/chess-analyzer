function PgnImporter({ pgn, error, notice, isAnalyzing, disabled, progress, isOpen, onToggle, onPgnChange, onParse, onAnalyze, onCancel }) {
  async function handleFiles(event) {
    const files = Array.from(event.target.files || [])
    if (files.length === 0) return
    const texts = await Promise.all(files.map((file) => file.text()))
    onPgnChange(texts.join('\n\n'))
    event.target.value = ''
  }

  return (
    <details className="card importer collapsible" open={isOpen} onToggle={(event) => onToggle(event.currentTarget.open)}>
      <summary>
        <span className="eyebrow">PGN import</span>
        <span className="summary-title">Analyze a chess game</span>
        <span className="summary-hint">{isOpen ? '' : 'click to expand'}</span>
      </summary>
      <textarea
        value={pgn}
        onChange={(event) => onPgnChange(event.target.value)}
        placeholder="Paste PGN here — a single game or a whole chess.com/lichess export with many games"
      />
      <div className="import-actions">
        <label className="file-button">
          Upload PGN file(s)
          <input type="file" accept=".pgn,text/plain" multiple onChange={handleFiles} />
        </label>
        <button type="button" onClick={onParse} disabled={isAnalyzing}>Load game(s)</button>
        <button type="button" className="primary" onClick={onAnalyze} disabled={isAnalyzing || disabled}>
          {isAnalyzing ? 'Analyzing…' : disabled ? 'Batch analysis running…' : 'Run Stockfish analysis'}
        </button>
        {isAnalyzing && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>
      {progress.total > 0 && (
        <div className="progress" aria-label="Analysis progress">
          <span style={{ width: `${(progress.completed / progress.total) * 100}%` }} />
          <strong>{progress.completed}/{progress.total}</strong>
        </div>
      )}
      {notice && <p className="notice">{notice}</p>}
      {error && <p className="error">{error}</p>}
    </details>
  )
}

export default PgnImporter
