import { PHASES, PHASE_LABELS } from '../lib/gamePhases'

// All accuracy bars live here — overall plus per-phase — as their own
// section below the post-game tab. Phases the game never reached are hidden.
function AccuracyReport({ accuracy, hasAnalysis }) {
  const groups = [
    { key: 'overall', label: 'Overall', white: { accuracy: accuracy.white }, black: { accuracy: accuracy.black } },
    ...PHASES.map((phase) => ({
      key: phase,
      label: PHASE_LABELS[phase],
      white: accuracy.phases?.[phase]?.white,
      black: accuracy.phases?.[phase]?.black,
    })),
  ].filter((group) => group.white?.accuracy != null || group.black?.accuracy != null)

  return (
    <section className="card accuracy-report">
      <div>
        <p className="eyebrow">Accuracy tab</p>
        <h2>Accuracy report</h2>
      </div>
      {groups.length === 0 ? (
        <p>{hasAnalysis ? 'No accuracy data for this game.' : 'Run analysis to see each side’s accuracy across game phases.'}</p>
      ) : (
        <div className="accuracy-groups">
          {groups.map((group) => (
            <div className="accuracy-group" key={group.key}>
              <h3>{group.label}</h3>
              <AccuracyBar side="White" data={group.white} />
              <AccuracyBar side="Black" data={group.black} />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function AccuracyBar({ side, data }) {
  const value = data?.accuracy ?? null
  return (
    <div className={`accuracy-bar ${side.toLowerCase()}`}>
      <span className="accuracy-bar-side">{side}</span>
      <div className="accuracy-bar-track">
        <span className="accuracy-bar-fill" style={{ width: `${value ?? 0}%` }} />
      </div>
      <span className="accuracy-bar-value">{value === null ? '—' : `${value}%`}</span>
      {value !== null && data.acpl != null && (
        <small className="accuracy-bar-detail">{data.acpl} acpl · {data.moves} mv</small>
      )}
    </div>
  )
}

export default AccuracyReport
