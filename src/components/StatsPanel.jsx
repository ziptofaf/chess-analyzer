import { useMemo, useState } from 'react'
import { computeStats, scorePct } from '../lib/stats'

const MAX_SUGGESTIONS = 8
const WINDOWS = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: null, label: 'All time' },
]
// Rough per-game wall time at the current analysis depth — only for the hint.
const BATCH_SECONDS_PER_GAME = 25

function Tally({ label, tally }) {
  const pct = scorePct(tally)
  return (
    <div className="stat-tally">
      <span className="stat-tally-label">{label}</span>
      <span className="stat-record">
        <span className="stat-win">{tally.wins}W</span>
        <span className="stat-draw">{tally.draws}D</span>
        <span className="stat-loss">{tally.losses}L</span>
      </span>
      <span className="stat-score">{pct == null ? '—' : `${pct}%`}</span>
    </div>
  )
}

function Sparkline({ series }) {
  if (series.length < 2) return null
  const width = 120
  const height = 28
  const elos = series.map((point) => point.elo)
  const min = Math.min(...elos)
  const span = Math.max(1, Math.max(...elos) - min)
  const points = series
    .map((point, index) =>
      `${((index / (series.length - 1)) * width).toFixed(1)},${(height - 3 - ((point.elo - min) / span) * (height - 6)).toFixed(1)}`)
    .join(' ')
  return (
    <svg className="stat-sparkline" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <polyline points={points} />
    </svg>
  )
}

function RatingList({ ratings }) {
  if (ratings.length === 0) {
    return <p className="helper-text">No Elo data in this window — chess.com and lichess PGNs carry ratings automatically.</p>
  }
  return (
    <>
      <ul className="rating-list">
        {ratings.map((rating) => (
          <li key={rating.class} className="rating-row">
            <span className="rating-class">
              {rating.label}
              <small>{rating.games} game{rating.games === 1 ? '' : 's'}</small>
            </span>
            <Sparkline series={rating.series} />
            <span className="rating-now">
              <strong>{rating.last}</strong>
              <small className={rating.delta > 0 ? 'up' : rating.delta < 0 ? 'down' : ''}>
                {rating.delta > 0 ? '+' : ''}{rating.delta}
              </small>
            </span>
          </li>
        ))}
      </ul>
      {ratings.length > 1 && (
        <p className="helper-text">Ratings are separate per time control — bullet, blitz and rapid numbers don’t compare 1:1.</p>
      )}
    </>
  )
}

function AccuracyStat({ label, value, suffix = '%' }) {
  return (
    <div className="stat-metric">
      <span>{label}</span>
      <strong>{value == null ? '—' : `${value}${suffix}`}</strong>
    </div>
  )
}

function AccuracySection({ accuracy, batch, isBusy, onBatchAnalyze, onCancelBatch }) {
  const remaining = accuracy.unanalyzedIds.length
  const estimateMin = Math.max(1, Math.round((remaining * BATCH_SECONDS_PER_GAME) / 60))

  return (
    <>
      <h3>Accuracy across games</h3>
      {accuracy.analyzedGames === 0 ? (
        <p className="helper-text">
          {accuracy.totalGames === 0
            ? 'No games in this window.'
            : `None of the ${accuracy.totalGames} games in this window have been analyzed yet.`}
        </p>
      ) : (
        <>
          <div className="stat-metrics">
            <AccuracyStat label="Average" value={accuracy.average} />
            <AccuracyStat label="Opening" value={accuracy.phases.opening} />
            <AccuracyStat label="Middlegame" value={accuracy.phases.middlegame} />
            <AccuracyStat label="Endgame" value={accuracy.phases.endgame} />
            <AccuracyStat label="Blunders / game" value={accuracy.blundersPerGame} suffix="" />
            <AccuracyStat label="WTF?? / game" value={accuracy.wtfPerGame} suffix="" />
            <AccuracyStat label="Inaccuracies / game" value={accuracy.inaccuraciesPerGame} suffix="" />
          </div>
          <p className="helper-text">Based on {accuracy.analyzedGames} of {accuracy.totalGames} games in this window.</p>
        </>
      )}

      {batch ? (
        <div className="batch-status">
          <div className="progress" aria-label="Batch analysis progress">
            <span style={{ width: `${((batch.completed + (batch.moveTotal ? batch.moveCompleted / batch.moveTotal : 0)) / batch.total) * 100}%` }} />
            <strong>{batch.completed}/{batch.total}</strong>
          </div>
          <span className="batch-label">
            {batch.label ? `Analyzing ${batch.label} · move ${batch.moveCompleted}/${batch.moveTotal}` : 'Starting…'}
          </span>
          <button type="button" onClick={onCancelBatch}>Cancel</button>
        </div>
      ) : remaining > 0 && (
        <button type="button" className="primary batch-start" disabled={isBusy} onClick={() => onBatchAnalyze(accuracy.unanalyzedIds)}>
          Analyze {remaining} remaining game{remaining === 1 ? '' : 's'} (≈ {estimateMin} min)
        </button>
      )}
    </>
  )
}

function StatsPanel({ games, player, onPlayerChange, isOpen, onToggle, batch, isBusy, onBatchAnalyze, onCancelBatch }) {
  const [windowDays, setWindowDays] = useState(30)
  const stats = useMemo(() => computeStats(games, player, { windowDays }), [games, player, windowDays])
  const [query, setQuery] = useState('')

  // Filtered, capped suggestions — never renders the full player list, so it
  // stays fast with thousands of distinct opponents.
  const suggestions = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return []
    return stats.players.filter((entry) => entry.name.toLowerCase().includes(term)).slice(0, MAX_SUGGESTIONS)
  }, [stats.players, query])

  function pick(name) {
    onPlayerChange(name)
    setQuery('')
  }

  return (
    <details className="card collapsible stats" open={isOpen} onToggle={(event) => onToggle(event.currentTarget.open)}>
      <summary>
        <span className="eyebrow">Stats</span>
        <span className="summary-title">Player statistics</span>
        <span className="summary-hint">{isOpen ? '' : 'click to expand'}</span>
      </summary>

      {stats.players.length === 0 ? (
        <p className="helper-text">Save a few games with player names to see your record and openings.</p>
      ) : (
        <>
          <div className="stat-player-picker">
            <span className="stat-player-current">
              Player: <strong>{player || '—'}</strong>
            </span>
            <div className="stat-player-search">
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Switch player…"
              />
              {suggestions.length > 0 && (
                <ul className="stat-suggestions">
                  {suggestions.map((entry) => (
                    <li key={entry.name}>
                      <button type="button" onClick={() => pick(entry.name)}>
                        <span>{entry.name}</span>
                        <span className="stat-suggestion-count">{entry.count}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {query.trim() && suggestions.length === 0 && (
                <p className="helper-text">No players match “{query}”.</p>
              )}
            </div>
          </div>

          {stats.perspective && (
            <>
              <div className="stat-windows" role="group" aria-label="Time window">
                {WINDOWS.map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    className={windowDays === option.days ? 'active' : ''}
                    onClick={() => setWindowDays(option.days)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="helper-text">
                {stats.window.games} game{stats.window.games === 1 ? '' : 's'}
                {stats.window.days ? ` in the last ${stats.window.days} days` : ' overall'}
                {stats.window.undated > 0 && ` · ${stats.window.undated} undated game${stats.window.undated === 1 ? '' : 's'} excluded`}
              </p>

              <div className="stat-tallies">
                <Tally label="Overall" tally={stats.overall} />
                <Tally label="White" tally={stats.asWhite} />
                <Tally label="Black" tally={stats.asBlack} />
              </div>

              <h3>Rating by time control</h3>
              <RatingList ratings={stats.ratings} />

              <AccuracySection
                accuracy={stats.accuracy}
                batch={batch}
                isBusy={isBusy}
                onBatchAnalyze={onBatchAnalyze}
                onCancelBatch={onCancelBatch}
              />

              <h3>Openings used</h3>
              {stats.openings.length === 0 ? (
                <p className="helper-text">No games found for this player.</p>
              ) : (
                <ul className="opening-list">
                  {stats.openings.map((op) => {
                    const pct = scorePct(op)
                    return (
                      <li key={op.name} className="opening-row">
                        <span className="opening-name">
                          {op.eco && <span className="opening-eco">{op.eco}</span>}
                          {op.name}
                        </span>
                        <span className="opening-stats">
                          <span className="opening-count">{op.games}×</span>
                          <span className="stat-record">
                            <span className="stat-win">{op.wins}</span>
                            <span className="stat-draw">{op.draws}</span>
                            <span className="stat-loss">{op.losses}</span>
                          </span>
                          <span className="stat-score">{pct == null ? '—' : `${pct}%`}</span>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </details>
  )
}

export default StatsPanel
