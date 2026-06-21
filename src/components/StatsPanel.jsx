import { useMemo, useState } from 'react'
import { computeStats, scorePct } from '../lib/stats'

const MAX_SUGGESTIONS = 8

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

function StatsPanel({ games, player, onPlayerChange, isOpen, onToggle }) {
  const stats = useMemo(() => computeStats(games, player), [games, player])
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
        <span className="summary-title">Win / loss & openings</span>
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
              <div className="stat-tallies">
                <Tally label="Overall" tally={stats.overall} />
                <Tally label="White" tally={stats.asWhite} />
                <Tally label="Black" tally={stats.asBlack} />
              </div>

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
