const EVALUATION_CAP = 1000
const CHART_WIDTH = 1000
const CHART_HEIGHT = 260
const PADDING = { top: 20, right: 24, bottom: 42, left: 48 }

function EvaluationChart({ moves, analysis, selectedPly, onSelectPly }) {
  const points = analysis
    .map((entry) => {
      const move = moves.find((candidate) => candidate.ply === entry.ply)
      if (!move || entry.evalAfterCp === null || entry.evalAfterCp === undefined) return null
      return { ...entry, move, value: practicalEval(entry.evalAfterCp) }
    })
    .filter(Boolean)

  if (!points.length) return null

  const plotWidth = CHART_WIDTH - PADDING.left - PADDING.right
  const plotHeight = CHART_HEIGHT - PADDING.top - PADDING.bottom
  const xFor = (index) => PADDING.left + (points.length === 1 ? plotWidth / 2 : (index / (points.length - 1)) * plotWidth)
  const yFor = (value) => PADDING.top + ((EVALUATION_CAP - value) / (EVALUATION_CAP * 2)) * plotHeight
  const baseline = yFor(0)
  const line = points.map((point, index) => `${xFor(index)},${yFor(point.value)}`).join(' ')
  const area = `${PADDING.left},${baseline} ${line} ${xFor(points.length - 1)},${baseline}`
  const tickCount = Math.min(6, points.length)
  const ticks = Array.from({ length: tickCount }, (_, index) => Math.round((index * (points.length - 1)) / Math.max(1, tickCount - 1)))

  function selectPoint(index) {
    onSelectPly(points[index].ply)
  }

  function handleKeyDown(event, index) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      selectPoint(Math.max(0, index - 1))
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      selectPoint(Math.min(points.length - 1, index + 1))
    }
  }

  return (
    <section className="card evaluation-chart">
      <div className="evaluation-chart-head">
        <div>
          <p className="eyebrow">Post-game tab</p>
          <h2>Evaluation graph</h2>
        </div>
        <span>Click a point to jump to that move</span>
      </div>
      <div className="evaluation-chart-scroll">
        <svg viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} role="img" aria-label="White-perspective engine evaluation by move">
          <defs>
            <linearGradient id="evaluation-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.42" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.04" />
            </linearGradient>
          </defs>
          {[-1000, -500, 0, 500, 1000].map((value) => (
            <g key={value}>
              <line className={value === 0 ? 'evaluation-grid baseline' : 'evaluation-grid'} x1={PADDING.left} x2={CHART_WIDTH - PADDING.right} y1={yFor(value)} y2={yFor(value)} />
              <text className="evaluation-axis" x={PADDING.left - 8} y={yFor(value) + 4} textAnchor="end">{formatEval(value)}</text>
            </g>
          ))}
          <polygon className="evaluation-area" points={area} />
          <polyline className="evaluation-line" points={line} />
          {ticks.map((index) => (
            <text className="evaluation-axis" key={index} x={xFor(index)} y={CHART_HEIGHT - 15} textAnchor="middle">
              {moveLabel(points[index].move)}
            </text>
          ))}
          {points.map((point, index) => {
            const selected = point.ply === selectedPly
            return (
              <g
                className={`evaluation-point ${selected ? 'selected' : ''} ${point.classification || ''}`}
                key={point.ply}
                role="button"
                tabIndex={selected ? 0 : -1}
                aria-label={`${moveLabel(point.move)} ${point.move.san}, evaluation ${formatEval(point.evalAfterCp)}`}
                onClick={() => selectPoint(index)}
                onKeyDown={(event) => handleKeyDown(event, index)}
              >
                <title>{`${moveLabel(point.move)} ${point.move.san}: ${formatEval(point.evalAfterCp)}`}</title>
                <circle cx={xFor(index)} cy={yFor(point.value)} r={selected ? 7 : 4} />
              </g>
            )
          })}
        </svg>
      </div>
      <div className="evaluation-chart-legend"><span>White advantage</span><span>Black advantage</span></div>
    </section>
  )
}

function practicalEval(value) {
  return Math.round(EVALUATION_CAP * Math.tanh(value / EVALUATION_CAP))
}

function formatEval(value) {
  return `${value > 0 ? '+' : ''}${(value / 100).toFixed(1)}`
}

function moveLabel(move) {
  return `${move.moveNumber}${move.color === 'w' ? '.' : '...'}`
}

export default EvaluationChart