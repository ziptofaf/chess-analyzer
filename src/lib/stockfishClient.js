import { moveUciToSan, pvUciToSan } from './chessGame'

// The Stockfish JS loaders expect a sibling file literally named
// `stockfish.wasm`. scripts/copy-stockfish.sh copies each loader into its
// own directory with the matching wasm renamed; we point the Worker at
// those static URLs (served by Vite in dev, by the static host in prod).
const BASE = import.meta.env.BASE_URL || '/'
const stockfishSingleUrl = `${BASE}stockfish/single/stockfish.js`
const stockfishThreadedUrl = `${BASE}stockfish/threaded/stockfish.js`

// Capped low on purpose. This app runs many SHORT, fixed-depth searches
// (one per move). Stockfish's Lazy SMP helps deep/fixed-time searches but
// adds per-search thread-sync overhead and extra node-widening that actively
// hurts short fixed-depth ones — more threads measured SLOWER here. 4 is the
// empirical sweet spot; raising it regresses total game-analysis time.
const ENGINE_THREADS = Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))
const STARTUP_TIMEOUT_MS = 8000

export class StockfishClient {
  constructor() {
    this.worker = null
    this.listeners = []
    this.threaded = false
  }

  async init() {
    this.threaded = window.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined'
    this.worker = new Worker(this.threaded ? stockfishThreadedUrl : stockfishSingleUrl)
    this.worker.addEventListener('message', (event) => this.handleMessage(event))
    this.worker.addEventListener('error', (event) => this.handleError(event))
    this.worker.addEventListener('messageerror', (event) => this.handleError(event))
    await this.waitFor('uciok', () => this.send('uci'))
    if (this.threaded) this.send(`setoption name Threads value ${ENGINE_THREADS}`)
    this.send('setoption name MultiPV value 3')
    await this.waitFor('readyok', () => this.send('isready'))
  }

  async analyzeFen(fen, { depth = 10, multiPv = 3 } = {}) {
    const lines = new Map()

    return this.waitFor('bestmove', () => {
      this.send(`setoption name MultiPV value ${multiPv}`)
      this.send(`position fen ${fen}`)
      this.send(`go depth ${depth}`)
    }, (message) => {
      const parsed = parseInfoLine(message, fen)
      if (parsed) lines.set(parsed.rank, parsed)
    }).then(() => ({
      fen,
      depth,
      lines: Array.from(lines.values()).sort((a, b) => a.rank - b.rank).slice(0, multiPv),
    }))
  }

  send(command) {
    this.worker?.postMessage(command)
  }

  waitFor(target, start, onMessage) {
    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        cleanup()
        reject(new Error(`Stockfish did not respond to ${target}. Try restarting the dev server so threaded-engine headers are applied.`))
      }, STARTUP_TIMEOUT_MS)

      const listener = (message) => {
        onMessage?.(message)
        if (message.startsWith('error ')) {
          cleanup()
          reject(new Error(message.slice(6)))
          return
        }

        if (message.startsWith(target)) {
          cleanup()
          resolve(message)
        }
      }

      const cleanup = () => {
        window.clearTimeout(timeout)
        this.listeners = this.listeners.filter((item) => item !== listener)
      }

      this.listeners.push(listener)
      start()
    })
  }

  handleMessage(event) {
    const message = String(event.data)
    this.listeners.forEach((listener) => listener(message))
  }

  handleError(event) {
    const message = event.message || 'Stockfish worker failed to start.'
    this.listeners.forEach((listener) => listener(`error ${message}`))
  }

  terminate() {
    this.worker?.terminate()
    this.worker = null
    this.listeners = []
  }
}

function parseInfoLine(message, fen) {
  if (!message.startsWith('info ') || !message.includes(' pv ')) return null

  const parts = message.split(/\s+/)
  const multipvIndex = parts.indexOf('multipv')
  const scoreIndex = parts.indexOf('score')
  const pvIndex = parts.indexOf('pv')
  const depthIndex = parts.indexOf('depth')

  if (scoreIndex === -1 || pvIndex === -1) return null

  const rank = multipvIndex === -1 ? 1 : Number(parts[multipvIndex + 1])
  const scoreType = parts[scoreIndex + 1]
  const scoreValue = Number(parts[scoreIndex + 2])
  const pv = parts.slice(pvIndex + 1)
  const moveUci = pv[0]

  if (!moveUci) return null

  return {
    rank,
    moveUci,
    moveSan: moveUciToSan(fen, moveUci),
    scoreCp: scoreType === 'cp' ? scoreValue : null,
    mate: scoreType === 'mate' ? scoreValue : null,
    depth: depthIndex === -1 ? null : Number(parts[depthIndex + 1]),
    pv,
    pvSan: pvUciToSan(fen, pv),
  }
}