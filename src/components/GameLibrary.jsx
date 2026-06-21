import { useMemo, useState } from 'react'

const PAGE_SIZE = 50

function formatAccuracy(accuracy) {
  if (!accuracy || (accuracy.white == null && accuracy.black == null)) return null
  const white = accuracy.white == null ? '–' : `${Math.round(accuracy.white)}%`
  const black = accuracy.black == null ? '–' : `${Math.round(accuracy.black)}%`
  return `${white} / ${black}`
}

// PGN dates are "YYYY.MM.DD"; <input type="date"> gives "YYYY-MM-DD". Normalize
// to ISO so the two compare lexicographically.
function isoDate(pgnDate) {
  return (pgnDate || '').replaceAll('.', '-')
}

function GameLibrary({ games, onOpen, onDelete, isOpen, onToggle }) {
  const [query, setQuery] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [page, setPage] = useState(0)

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    return games.filter((game) => {
      if (term && !game.white.toLowerCase().includes(term) && !game.black.toLowerCase().includes(term)) {
        return false
      }
      if (dateFrom || dateTo) {
        const date = isoDate(game.date)
        if (!date) return false
        if (dateFrom && date < dateFrom) return false
        if (dateTo && date > dateTo) return false
      }
      return true
    })
  }, [games, query, dateFrom, dateTo])

  // Any filter change returns to page 1 — adjusted during render (no effect) so
  // the new page is used immediately. A shrinking list is handled by safePage.
  const filterKey = `${query}|${dateFrom}|${dateTo}`
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey)
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey)
    setPage(0)
  }

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount - 1)
  const start = safePage * PAGE_SIZE
  const visible = filtered.slice(start, start + PAGE_SIZE)
  const hasFilters = Boolean(query || dateFrom || dateTo)

  return (
    <details className="card collapsible library" open={isOpen} onToggle={(event) => onToggle(event.currentTarget.open)}>
      <summary>
        <span className="eyebrow">Library</span>
        <span className="summary-title">Saved games {games.length > 0 && `(${games.length})`}</span>
        <span className="summary-hint">{isOpen ? '' : 'click to expand'}</span>
      </summary>

      <div className="library-filters">
        <input
          type="search"
          className="library-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by player name…"
        />
        <label className="library-date">
          <span>From</span>
          <input type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => setDateFrom(event.target.value)} />
        </label>
        <label className="library-date">
          <span>To</span>
          <input type="date" value={dateTo} min={dateFrom || undefined} onChange={(event) => setDateTo(event.target.value)} />
        </label>
        {hasFilters && (
          <button type="button" className="library-clear" onClick={() => { setQuery(''); setDateFrom(''); setDateTo('') }}>
            Clear
          </button>
        )}
      </div>

      {games.length === 0 ? (
        <p className="helper-text">No saved games yet. Import a PGN with player names to start your library.</p>
      ) : filtered.length === 0 ? (
        <p className="helper-text">No games match the current filters.</p>
      ) : (
        <>
          <ul className="library-list">
            {visible.map((game) => {
              const accuracy = formatAccuracy(game.accuracy)
              const meta = [game.date, game.event, game.opening].filter(Boolean).join(' · ')
              return (
                <li key={game.id} className="library-row">
                  <button type="button" className="library-open" onClick={() => onOpen(game)}>
                    <span className="library-players">
                      {game.white} <span className="library-vs">vs</span> {game.black}
                      <span className="library-result">{game.result}</span>
                    </span>
                    <span className="library-meta">
                      {meta && <span>{meta}</span>}
                      <span>{game.moveCount} moves</span>
                      {accuracy && <span className="library-accuracy">Acc {accuracy}</span>}
                      {game.analysis?.moves?.length > 0 && <span className="library-analyzed">⚡ analyzed</span>}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="library-delete"
                    onClick={() => onDelete(game.id)}
                    aria-label={`Delete ${game.white} vs ${game.black}`}
                  >
                    ✕
                  </button>
                </li>
              )
            })}
          </ul>

          {pageCount > 1 && (
            <div className="library-pagination">
              <button type="button" onClick={() => setPage(safePage - 1)} disabled={safePage === 0}>← Prev</button>
              <span>
                {start + 1}–{Math.min(start + PAGE_SIZE, filtered.length)} of {filtered.length}
              </span>
              <button type="button" onClick={() => setPage(safePage + 1)} disabled={safePage >= pageCount - 1}>Next →</button>
            </div>
          )}
        </>
      )}
    </details>
  )
}

export default GameLibrary
