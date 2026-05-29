function PgnImporter({ pgn, error, isAnalyzing, progress, onPgnChange, onParse, onAnalyze, onCancel }) {
  async function handleFile(event) {
    const file = event.target.files?.[0]
    if (file) onPgnChange(await file.text())
  }

  return (
    <section className="card importer">
      <div>
        <p className="eyebrow">PGN import</p>
        <h2>Analyze a chess game</h2>
      </div>
      <textarea
        value={pgn}
        onChange={(event) => onPgnChange(event.target.value)}
        placeholder="Paste PGN here, for example: 1. e4 e5 2. Nf3 Nc6 3. Bb5 a6"
      />
      <div className="import-actions">
        <label className="file-button">
          Upload PGN
          <input type="file" accept=".pgn,text/plain" onChange={handleFile} />
        </label>
        <button type="button" onClick={onParse} disabled={isAnalyzing}>Load game</button>
        <button type="button" className="primary" onClick={onAnalyze} disabled={isAnalyzing}>
          {isAnalyzing ? 'Analyzing…' : 'Run Stockfish analysis'}
        </button>
        {isAnalyzing && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>
      {progress.total > 0 && (
        <div className="progress" aria-label="Analysis progress">
          <span style={{ width: `${(progress.completed / progress.total) * 100}%` }} />
          <strong>{progress.completed}/{progress.total}</strong>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  )
}

export default PgnImporter