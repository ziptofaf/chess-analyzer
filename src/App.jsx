import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import AccuracyReport from './components/AccuracyReport'
import AnalysisPanel from './components/AnalysisPanel'
import ChessBoard from './components/ChessBoard'
import EvaluationChart from './components/EvaluationChart'
import GameLibrary from './components/GameLibrary'
import ImpactMoves from './components/ImpactMoves'
import MoveBrowser from './components/MoveBrowser'
import PgnImporter from './components/PgnImporter'
import PositionImporter from './components/PositionImporter'
import StatsPanel from './components/StatsPanel'
import { analyzeGame, analyzePosition, buildMoveRecord } from './lib/analysis'
import { boardFromFen, linePositionsFromUci, parsePgn, splitPgn } from './lib/chessGame'
import { recognizeChessPosition } from './lib/chessVision'
import {
  backfillRecords,
  clearAnalyses,
  deleteGame,
  estimateStorage,
  getGame,
  isLibraryWorthy,
  listGames,
  patchGame,
  recordFromParsed,
  upsertGame,
  upsertGames,
} from './lib/gameStore'
import { cleanTag } from './lib/pgnTags.js'
import { setMuted, soundForMove } from './lib/sounds'
import { rankPlayers } from './lib/stats'
import { StockfishClient } from './lib/stockfishClient'
import './App.css'

const LIVE_ANALYSIS_DEPTH = 12
const GAME_ANALYSIS_DEPTH = 14

const SAMPLE_PGN = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7'
const DECISIVE_CP = 700
const PRACTICAL_EVAL_CAP = 1000
const IMPACT_WINDOW_SIZE = 10
const NOTICEABLE_IMPACT_CP = 100
const LINE_REPLAY_INTERVAL_MS = 900
const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const initialAccuracy = { white: null, black: null }
const PLAYER_STORAGE_KEY = 'chess-analyzer:player'
const SOUND_STORAGE_KEY = 'chess-analyzer:sound'

function App() {
  const [pgn, setPgn] = useState(SAMPLE_PGN)
  const [game, setGame] = useState(null)
  const [selectedPly, setSelectedPly] = useState(0)
  const [analysis, setAnalysis] = useState({ moves: [], accuracy: initialAccuracy })
  const [progress, setProgress] = useState({ completed: 0, total: 0 })
  const [error, setError] = useState('')
  const [importSummary, setImportSummary] = useState('')
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [isBoardFlipped, setIsBoardFlipped] = useState(false)
  const [lineReplay, setLineReplay] = useState(null)
  const [positionFen, setPositionFen] = useState(STARTING_FEN)
  const [positionGame, setPositionGame] = useState(null)
  const [positionAnalysis, setPositionAnalysis] = useState(null)
  const [screenshotUrl, setScreenshotUrl] = useState('')
  const [visionStatus, setVisionStatus] = useState('')
  const [isRecognizing, setIsRecognizing] = useState(false)
  const [isPgnImporterOpen, setIsPgnImporterOpen] = useState(true)
  const [libraryGames, setLibraryGames] = useState([])
  const [isLibraryOpen, setIsLibraryOpen] = useState(false)
  const [isStatsOpen, setIsStatsOpen] = useState(false)
  const [statsPlayer, setStatsPlayer] = useState(() => localStorage.getItem(PLAYER_STORAGE_KEY) || '')
  const [storage, setStorage] = useState(null)
  const [soundOn, setSoundOn] = useState(() => localStorage.getItem(SOUND_STORAGE_KEY) !== 'off')
  const [currentGameId, setCurrentGameId] = useState(null)
  const [liveMoves, setLiveMoves] = useState([])
  const [liveFen, setLiveFen] = useState(null)
  const [liveAnalysisStatus, setLiveAnalysisStatus] = useState('')
  const [batch, setBatch] = useState(null)
  const abortRef = useRef(null)
  const batchAbortRef = useRef(null)
  const liveEngineRef = useRef(null)
  const liveEngineQueueRef = useRef(Promise.resolve())
  const liveAnalysisIdRef = useRef(0)
  const liveAnalysisCacheRef = useRef(new Map())

  useEffect(() => () => {
    liveEngineRef.current?.terminate()
    liveEngineRef.current = null
  }, [])

  useEffect(() => () => {
    if (screenshotUrl) URL.revokeObjectURL(screenshotUrl)
  }, [screenshotUrl])

  useEffect(() => {
    // Populate the library immediately; the backfill migration (which can take
    // a while on a large library after a schema bump) re-refreshes when done.
    refreshLibrary()
    backfillRecords()
      .catch(() => {})
      .finally(refreshLibrary)
  }, [])

  useEffect(() => {
    setMuted(!soundOn)
  }, [soundOn])

  function toggleSound() {
    setSoundOn((on) => {
      const next = !on
      localStorage.setItem(SOUND_STORAGE_KEY, next ? 'on' : 'off')
      return next
    })
  }

  function refreshLibrary() {
    listGames()
      .then((games) => {
        setLibraryGames(games)
        // Default the stats perspective to the most frequent player (likely you).
        setStatsPlayer((current) => {
          if (current && games.some((g) => g.white === current || g.black === current)) return current
          return rankPlayers(games)[0]?.name || ''
        })
      })
      .catch(() => {})
    estimateStorage().then(setStorage).catch(() => {})
  }

  function changeStatsPlayer(name) {
    setStatsPlayer(name)
    if (name) localStorage.setItem(PLAYER_STORAGE_KEY, name)
    else localStorage.removeItem(PLAYER_STORAGE_KEY)
  }

  function clearCachedAnalyses() {
    const analyzed = libraryGames.filter((g) => g.analysis?.moves?.length).length
    if (analyzed === 0) return
    const ok = window.confirm(`Clear cached Stockfish analysis from ${analyzed} game${analyzed === 1 ? '' : 's'}? The games stay; you can re-analyze any time.`)
    if (!ok) return
    clearAnalyses().then(refreshLibrary).catch(() => {})
  }

  const analyzedCount = useMemo(() => libraryGames.filter((g) => g.analysis?.moves?.length).length, [libraryGames])
  const analysisBytes = useMemo(
    () => libraryGames.reduce((sum, g) => sum + analysisSize(g.analysis), 0),
    [libraryGames],
  )

  const analysisByPly = useMemo(() => Object.fromEntries(analysis.moves.map((entry) => [entry.ply, entry])), [analysis])
  // Name plates for the board — only when the loaded PGN actually names players
  // (the built-in sample and screenshot positions don't).
  const boardPlayers = useMemo(() => {
    const headers = game?.headers
    if (!headers) return null
    const white = cleanTag(headers.White)
    const black = cleanTag(headers.Black)
    if (!white && !black) return null
    return {
      white: { name: white || 'White', elo: cleanTag(headers.WhiteElo) },
      black: { name: black || 'Black', elo: cleanTag(headers.BlackElo) },
    }
  }, [game])
  const impactMoves = useMemo(() => getImpactMoves(game?.moves || [], analysis.moves), [game, analysis.moves])
  const lastLiveMove = liveMoves.length > 0 ? liveMoves[liveMoves.length - 1] : null
  const pgnSelectedMove = game?.moves.find((move) => move.ply === selectedPly) || null
  const selectedMove = lastLiveMove || pgnSelectedMove
  const baselinePosition = positionGame?.positions[0] || game?.positions[selectedPly] || null
  const livePosition = useMemo(() => {
    if (!liveFen) return null
    return {
      ply: liveMoves.length,
      fen: liveFen,
      board: boardFromFen(liveFen),
      lastMove: lastLiveMove ? { from: lastLiveMove.from, to: lastLiveMove.to } : null,
    }
  }, [liveFen, liveMoves, lastLiveMove])
  const selectedPosition = livePosition || baselinePosition
  const selectedAnalysis = lastLiveMove
    ? lastLiveMove.analysis
    : pgnSelectedMove ? analysisByPly[pgnSelectedMove.ply] : null
  const previewPosition = lineReplay?.positions[lineReplay.currentPly] || null
  const boardEvalCp = useMemo(() => {
    if (selectedAnalysis?.evalAfterCp !== undefined && selectedAnalysis?.evalAfterCp !== null) {
      return selectedAnalysis.evalAfterCp
    }
    const fen = selectedPosition?.fen
    const source = livePosition ? null : positionAnalysis
    const line = source?.lines?.[0]
    if (line && fen) {
      const stm = fen.split(' ')[1] || 'w'
      const flip = stm === 'b' ? -1 : 1
      if (line.mate !== null && line.mate !== undefined) {
        const mateForWhite = stm === 'w' ? line.mate : -line.mate
        return mateForWhite >= 0
          ? 100000 - Math.min(Math.abs(line.mate), 100) * 100
          : -(100000 - Math.min(Math.abs(line.mate), 100) * 100)
      }
      return (line.scoreCp ?? 0) * flip
    }
    return null
  }, [selectedAnalysis, livePosition, positionAnalysis, selectedPosition?.fen])

  useEffect(() => {
    if (!lineReplay?.isPlaying || lineReplay.currentPly >= lineReplay.positions.length - 1) return undefined

    const timeout = window.setTimeout(() => {
      const nextPly = Math.min(lineReplay.positions.length - 1, lineReplay.currentPly + 1)
      soundForMove(lineReplay.positions[nextPly]?.san)
      setLineReplay((current) => {
        if (!current) return null
        const ply = Math.min(current.positions.length - 1, current.currentPly + 1)
        return { ...current, currentPly: ply, isPlaying: ply < current.positions.length - 1 }
      })
    }, LINE_REPLAY_INTERVAL_MS)

    return () => window.clearTimeout(timeout)
  }, [lineReplay])

  function loadGame(pgnText) {
    const source = typeof pgnText === 'string' ? pgnText : pgn
    const chunks = splitPgn(source)
    const primary = chunks[0] || source
    try {
      const parsed = parsePgn(primary)
      setGame(parsed)
      setSelectedPly(0)
      setLineReplay(null)
      setPositionGame(null)
      setPositionAnalysis(null)
      setAnalysis({ moves: [], accuracy: initialAccuracy })
      setProgress({ completed: 0, total: 0 })
      setError('')
      setImportSummary('')
      resetExploration()
      saveToLibrary(primary, parsed)
      if (chunks.length > 1) importRemainingGames(chunks.slice(1))
      return parsed
    } catch (parseError) {
      setGame(null)
      setCurrentGameId(null)
      setSelectedPly(0)
      setLineReplay(null)
      setPositionGame(null)
      setPositionAnalysis(null)
      setAnalysis({ moves: [], accuracy: initialAccuracy })
      setProgress({ completed: 0, total: 0 })
      setError(parseError.message)
      setImportSummary('')
      resetExploration()
      return null
    }
  }

  // A multi-game PGN (chess.com export) puts the first game on the board and
  // files the rest straight into the library.
  async function importRemainingGames(chunks) {
    const records = []
    let skipped = 0

    for (const chunk of chunks) {
      try {
        const parsed = parsePgn(chunk)
        if (!isLibraryWorthy(parsed.headers || {})) {
          skipped += 1
          continue
        }
        records.push(recordFromParsed(chunk, parsed))
      } catch {
        skipped += 1
      }
    }

    let saved = 0
    if (records.length > 0) {
      try {
        await upsertGames(records)
        saved = records.length
      } catch {
        skipped += records.length
      }
    }
    refreshLibrary()
    const total = chunks.length + 1
    setImportSummary(
      `Imported ${total - skipped} of ${total} games — first game is on the board, ${saved} more in the library`
      + (skipped > 0 ? ` (${skipped} skipped)` : '') + '.',
    )
    if (saved > 0) setIsLibraryOpen(true)
  }

  function saveToLibrary(pgnText, parsed) {
    if (!isLibraryWorthy(parsed.headers || {})) {
      setCurrentGameId(null)
      return
    }
    const record = recordFromParsed(pgnText, parsed)
    setCurrentGameId(record.id)
    upsertGame(record)
      .then(refreshLibrary)
      .catch(() => {})
  }

  function openLibraryGame(record) {
    setPgn(record.pgn)
    const parsed = loadGame(record.pgn)
    if (!parsed) return

    setIsLibraryOpen(false)
    setIsPgnImporterOpen(false)

    // Restore cached analysis if present. loadGame() just reset it, so this runs
    // after. Older records may carry only an accuracy summary (no per-move data).
    if (record.analysis?.moves?.length) {
      setAnalysis({ moves: record.analysis.moves, accuracy: record.analysis.accuracy || record.accuracy || initialAccuracy })
    } else if (record.accuracy && (record.accuracy.white != null || record.accuracy.black != null)) {
      setAnalysis({ moves: [], accuracy: record.accuracy })
    }
  }

  function deleteLibraryGame(id) {
    deleteGame(id)
      .then(() => {
        if (id === currentGameId) setCurrentGameId(null)
        refreshLibrary()
      })
      .catch(() => {})
  }

  function loadPosition() {
    try {
      const chess = new Chess(positionFen.trim())
      const fen = chess.fen()

      setPositionFen(fen)
      setPositionGame({
        positions: [{ ply: 0, fen, board: boardFromFen(fen), lastMove: null }],
        moves: [],
        result: '*',
      })
      setGame(null)
      setSelectedPly(0)
      setLineReplay(null)
      setAnalysis({ moves: [], accuracy: initialAccuracy })
      setPositionAnalysis(null)
      setProgress({ completed: 0, total: 0 })
      setError('')
      resetExploration()
      return fen
    } catch (fenError) {
      setError(fenError.message || 'The FEN could not be parsed.')
      return null
    }
  }

  async function importScreenshot(file) {
    if (!file) return

    if (screenshotUrl) URL.revokeObjectURL(screenshotUrl)
    setScreenshotUrl(URL.createObjectURL(file))
    setIsRecognizing(true)
    setVisionStatus('Detecting board and matching pieces against the chess.com Neo set…')
    setError('')

    try {
      const result = await recognizeChessPosition(file, { sideToMove: positionFen.split(' ')[1] || 'w' })
      setScreenshotUrl((currentUrl) => {
        if (currentUrl) URL.revokeObjectURL(currentUrl)
        return result.cropUrl
      })
      setPositionFen(result.fen)
      const sideText = result.detectedSide
        ? `${result.detectedSide === 'w' ? 'White' : 'Black'} to move (from last-move highlight)`
        : 'side to move not auto-detected — set it manually'
      setVisionStatus(`Detected ${result.theme === 'lichess' ? 'lichess' : 'chess.com'} board, ${result.orientation === 'black' ? 'White' : 'Black'} at the bottom. ${sideText}. Verify castling, then analyze.`)
    } catch (visionError) {
      setVisionStatus('Could not auto-detect this screenshot. Try a square, upright board crop or correct the FEN manually.')
      setError(visionError.message || 'Chessvision recognition failed.')
    } finally {
      setIsRecognizing(false)
    }
  }

  // The one shape a cached analysis is stored in — shared by single-game and
  // batch analysis so the record layout can't drift between the two.
  function analysisPatch(result) {
    return {
      accuracy: result.accuracy,
      analysis: { moves: result.moves, accuracy: result.accuracy, depth: GAME_ANALYSIS_DEPTH, analyzedAt: Date.now() },
    }
  }

  // Analyze every unanalyzed library game in `ids`, one at a time, caching each
  // result. One game failing (or its PGN no longer parsing) skips it, not the run.
  async function runBatchAnalysis(ids) {
    if (!ids?.length || batch) return

    batchAbortRef.current = new AbortController()
    const signal = batchAbortRef.current.signal
    setBatch({ completed: 0, total: ids.length, label: '', moveCompleted: 0, moveTotal: 0 })

    try {
      for (const [index, id] of ids.entries()) {
        if (signal.aborted) break
        const record = await getGame(id)
        if (!record?.pgn) continue

        let parsed
        try {
          parsed = parsePgn(record.pgn)
        } catch {
          continue
        }

        setBatch({
          completed: index,
          total: ids.length,
          label: `${record.white} vs ${record.black}`,
          moveCompleted: 0,
          moveTotal: parsed.moves.length,
        })

        try {
          const result = await analyzeGame(parsed, {
            depth: GAME_ANALYSIS_DEPTH,
            signal,
            onProgress: ({ completed, total }) =>
              setBatch((current) => current ? { ...current, moveCompleted: completed, moveTotal: total } : current),
          })
          const merged = await patchGame(id, {
            ...analysisPatch(result),
            // Batch analysis isn't "opening" the game — keep its recency.
            lastOpenedAt: record.lastOpenedAt ?? record.savedAt,
          })
          setBatch((current) => current ? { ...current, completed: index + 1 } : current)
          // Swap just the finished record into state — a full refreshLibrary
          // here would re-read every analysis blob in the library per game.
          if (merged) setLibraryGames((games) => games.map((g) => (g.id === id ? merged : g)))
        } catch (batchError) {
          if (batchError.name === 'AbortError') break
        }
      }
    } finally {
      setBatch(null)
      refreshLibrary()
    }
  }

  function cancelBatchAnalysis() {
    batchAbortRef.current?.abort()
  }

  async function runAnalysis() {
    if (batch) return
    const parsed = game || loadGame()
    if (!parsed) return

    abortRef.current?.abort()
    abortRef.current = new AbortController()
    setIsAnalyzing(true)
    setError('')
    setProgress({ completed: 0, total: parsed.moves.length })
    setAnalysis({ moves: [], accuracy: initialAccuracy })

    try {
      const result = await analyzeGame(parsed, {
        depth: GAME_ANALYSIS_DEPTH,
        signal: abortRef.current.signal,
        onProgress: setProgress,
      })
      setAnalysis(result)
      setIsPgnImporterOpen(false)
      if (currentGameId) {
        // Cache the full analysis so reopening this game is instant (no re-run).
        patchGame(currentGameId, analysisPatch(result))
          .then(refreshLibrary)
          .catch(() => {})
      }
    } catch (analysisError) {
      if (analysisError.name !== 'AbortError') {
        setError(analysisError.message || 'Stockfish analysis failed.')
      }
    } finally {
      setIsAnalyzing(false)
    }
  }

  async function runPositionAnalysis() {
    const fen = loadPosition()
    if (!fen) return

    abortRef.current?.abort()
    abortRef.current = new AbortController()
    setIsAnalyzing(true)
    setError('')
    setProgress({ completed: 0, total: 1 })
    setPositionAnalysis(null)

    try {
      const result = await analyzePosition(fen, {
        depth: 15,
        multiPv: 5,
        signal: abortRef.current.signal,
      })
      setPositionAnalysis(result)
      setProgress({ completed: 1, total: 1 })
    } catch (analysisError) {
      if (analysisError.name !== 'AbortError') {
        setError(analysisError.message || 'Stockfish position analysis failed.')
      }
    } finally {
      setIsAnalyzing(false)
    }
  }

  function cancelAnalysis() {
    abortRef.current?.abort()
    setIsAnalyzing(false)
  }

  async function ensureLiveEngine() {
    if (liveEngineRef.current) return liveEngineRef.current
    setLiveAnalysisStatus('Starting Stockfish…')
    const client = new StockfishClient()
    try {
      await client.init()
    } catch (initError) {
      client.terminate()
      throw initError
    }
    liveEngineRef.current = client
    setLiveAnalysisStatus('')
    return client
  }

  function getCachedAnalysis(fen) {
    return liveAnalysisCacheRef.current.get(fen) || null
  }

  function setCachedAnalysis(fen, result) {
    liveAnalysisCacheRef.current.set(fen, result)
  }

  function enqueueLiveAnalysis(task) {
    const id = ++liveAnalysisIdRef.current
    liveEngineQueueRef.current = liveEngineQueueRef.current
      .catch(() => {})
      .then(async () => {
        if (id !== liveAnalysisIdRef.current) return
        try {
          const engine = await ensureLiveEngine()
          if (id !== liveAnalysisIdRef.current) return
          await task(engine, () => id === liveAnalysisIdRef.current)
        } catch (engineError) {
          if (id === liveAnalysisIdRef.current) {
            setLiveAnalysisStatus(engineError.message || 'Stockfish analysis failed.')
          }
        }
      })
  }

  async function analyzeFen(engine, fen) {
    const cached = getCachedAnalysis(fen)
    if (cached) return cached
    const result = await engine.analyzeFen(fen, { depth: LIVE_ANALYSIS_DEPTH, multiPv: 3 })
    const stored = { ...result, fen }
    setCachedAnalysis(fen, stored)
    return stored
  }

  function handleBoardMove(from, to) {
    const sourceFen = liveFen || selectedPosition?.fen
    if (!sourceFen) return

    const chess = new Chess(sourceFen)
    const move = chess.move({ from, to, promotion: 'q' })
    if (!move) return

    soundForMove(move.san)
    const nextFen = chess.fen()
    const fullMoveNumber = parseInt(sourceFen.split(' ')[5], 10) || 1
    const newMove = {
      from,
      to,
      san: move.san,
      uci: `${move.from}${move.to}${move.promotion || ''}`,
      color: move.color,
      moveNumber: fullMoveNumber,
      fenBefore: sourceFen,
      fenAfter: nextFen,
      ply: liveMoves.length + 1,
      analysis: null,
    }

    setLiveFen(nextFen)
    setLiveMoves((moves) => [...moves, newMove])

    enqueueLiveAnalysis(async (engine, stillFresh) => {
      const before = await analyzeFen(engine, sourceFen)
      if (!stillFresh()) return
      const after = await analyzeFen(engine, nextFen)
      if (!stillFresh()) return
      const record = buildMoveRecord(before, after, newMove)
      setLiveMoves((moves) => moves.map((m) => (m.ply === newMove.ply ? { ...m, analysis: record } : m)))
    })
  }

  function undoLiveMove() {
    setLiveMoves((moves) => {
      if (moves.length === 0) return moves
      const next = moves.slice(0, -1)
      const nextFen = next.length === 0 ? null : next[next.length - 1].fenAfter
      setLiveFen(nextFen)
      liveAnalysisIdRef.current += 1
      return next
    })
  }

  function resetExploration() {
    liveAnalysisIdRef.current += 1
    setLiveMoves([])
    setLiveFen(null)
    setLiveAnalysisStatus('')
    liveAnalysisCacheRef.current.clear()
  }

  function selectGamePly(ply) {
    // Cue the move you're navigating to (skip ply 0 — the starting position).
    if (ply >= 1 && ply !== selectedPly) {
      soundForMove(game?.moves.find((move) => move.ply === ply)?.san)
    }
    setSelectedPly(ply)
    setLineReplay(null)
    resetExploration()
  }

  function playEngineLine(line, sourceFen, label) {
    if (!line?.pv?.length || !sourceFen) return

    const positions = linePositionsFromUci(sourceFen, line.pv.slice(0, 8))
    if (positions.length <= 1) return

    setLineReplay({
      id: `${selectedPly}-${label}-${line.rank || 'follow-up'}`,
      label,
      positions,
      currentPly: 0,
      isPlaying: true,
    })
  }

  function stepLineReplay(delta) {
    if (lineReplay && delta > 0) {
      const target = Math.min(lineReplay.positions.length - 1, lineReplay.currentPly + delta)
      if (target !== lineReplay.currentPly) soundForMove(lineReplay.positions[target]?.san)
    }
    setLineReplay((current) => current ? {
      ...current,
      currentPly: Math.max(0, Math.min(current.positions.length - 1, current.currentPly + delta)),
      isPlaying: false,
    } : null)
  }

  return (
    <main className="app-shell">
      <PgnImporter
        pgn={pgn}
        error={error}
        notice={importSummary}
        isAnalyzing={isAnalyzing}
        disabled={Boolean(batch)}
        progress={progress}
        isOpen={isPgnImporterOpen}
        onToggle={setIsPgnImporterOpen}
        onPgnChange={setPgn}
        onParse={() => loadGame()}
        onAnalyze={runAnalysis}
        onCancel={cancelAnalysis}
      />

      <GameLibrary
        games={libraryGames}
        isOpen={isLibraryOpen}
        onToggle={setIsLibraryOpen}
        onOpen={openLibraryGame}
        onDelete={deleteLibraryGame}
      />

      <StatsPanel
        games={libraryGames}
        player={statsPlayer}
        onPlayerChange={changeStatsPlayer}
        isOpen={isStatsOpen}
        onToggle={setIsStatsOpen}
        batch={batch}
        isBusy={isAnalyzing}
        onBatchAnalyze={runBatchAnalysis}
        onCancelBatch={cancelBatchAnalysis}
      />

      <PositionImporter
        fen={positionFen}
        screenshotUrl={screenshotUrl}
        isAnalyzing={isAnalyzing}
        isRecognizing={isRecognizing}
        visionStatus={visionStatus}
        positionAnalysis={positionAnalysis}
        onFenChange={setPositionFen}
        onScreenshotChange={importScreenshot}
        onLoadPosition={loadPosition}
        onAnalyzePosition={runPositionAnalysis}
      />

      <section className="workspace">
        <div className="board-column">
          {selectedPosition ? (
            <>
              <ChessBoard
                position={previewPosition || selectedPosition}
                players={boardPlayers}
                movesLength={game?.moves.length || 0}
                selectedPly={selectedPly}
                isFlipped={isBoardFlipped}
                lineReplay={lineReplay}
                evalCp={boardEvalCp}
                onFlip={() => setIsBoardFlipped((flipped) => !flipped)}
                onSelectPly={selectGamePly}
                onCloseLineReplay={() => setLineReplay(null)}
                onPlayLineReplay={() => setLineReplay((current) => current ? { ...current, isPlaying: true } : null)}
                onPauseLineReplay={() => setLineReplay((current) => current ? { ...current, isPlaying: false } : null)}
                onStepLineReplay={stepLineReplay}
                onMove={lineReplay ? undefined : handleBoardMove}
              />
              {(liveMoves.length > 0 || liveAnalysisStatus) && (
                <div className="card exploration-bar">
                  <div className="exploration-info">
                    <strong>Exploring</strong>
                    <span>{liveMoves.length === 0 ? 'no moves yet' : liveMoves.map((m) => m.san).join(' ')}</span>
                    {liveAnalysisStatus && <small>{liveAnalysisStatus}</small>}
                  </div>
                  <div className="exploration-actions">
                    <button type="button" onClick={undoLiveMove} disabled={liveMoves.length === 0}>Undo</button>
                    <button type="button" onClick={resetExploration} disabled={liveMoves.length === 0}>Reset</button>
                  </div>
                </div>
              )}
            </>
          ) : <div className="card empty-board">Load a PGN or screenshot position to show the board.</div>}
          {game && (
            <MoveBrowser
              moves={game.moves}
              selectedPly={selectedPly}
              analysisByPly={analysisByPly}
              onSelectPly={selectGamePly}
            />
          )}
        </div>
        <div className="analysis-column">
          <AnalysisPanel
            game={game}
            selectedMove={selectedMove}
            selectedAnalysis={selectedAnalysis}
            positionAnalysis={livePosition ? null : positionAnalysis}
            positionFen={livePosition?.fen || positionGame?.positions[0]?.fen || ''}
            isAnalyzing={isAnalyzing || (lastLiveMove && !lastLiveMove.analysis)}
            onPlayEngineLine={playEngineLine}
          />
          {game && (
            <EvaluationChart
              moves={game.moves}
              analysis={analysis.moves}
              selectedPly={selectedPly}
              onSelectPly={selectGamePly}
            />
          )}
          {game && (
            <AccuracyReport
              accuracy={analysis.accuracy}
              hasAnalysis={analysis.moves.length > 0}
            />
          )}
        </div>
      </section>

      {game && (
        <ImpactMoves
          moves={impactMoves}
          selectedPly={selectedPly}
          onSelectPly={selectGamePly}
          hasAnalysis={analysis.moves.length > 0}
        />
      )}

      <footer className="app-footer">
        <span>{libraryGames.length} game{libraryGames.length === 1 ? '' : 's'} in library · {analyzedCount} analyzed</span>
        <span>Cached analysis ≈ {formatBytes(analysisBytes)}</span>
        {storage && <span>Site storage used: {formatBytes(storage.usage)}{storage.quota ? ` of ${formatBytes(storage.quota)}` : ''}</span>}
        <button type="button" className="footer-sound" onClick={toggleSound} aria-pressed={soundOn}>
          {soundOn ? '🔊 Sound on' : '🔇 Sound off'}
        </button>
        {analyzedCount > 0 && (
          <button type="button" className="footer-clear" onClick={clearCachedAnalyses}>
            Clear cached analyses
          </button>
        )}
      </footer>
    </main>
  )
}

// Size estimates are cached per analysis object, so recomputing the footer
// total only stringifies blobs it hasn't seen (e.g. the one game a batch
// iteration just swapped into state), not the whole library every time.
const analysisSizeCache = new WeakMap()
function analysisSize(analysis) {
  if (!analysis) return 0
  let size = analysisSizeCache.get(analysis)
  if (size === undefined) {
    size = new Blob([JSON.stringify(analysis)]).size
    analysisSizeCache.set(analysis, size)
  }
  return size
}

function formatBytes(bytes) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const exp = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** exp
  return `${value.toFixed(value >= 10 || exp === 0 ? 0 : 1)} ${units[exp]}`
}

function getImpactMoves(moves, analysisMoves) {
  const candidates = analysisMoves
    .map((entry) => {
      const move = moves[entry.ply - 1]
      if (!move) return null

      const impact = practicalImpact(entry.evalBeforeCp, entry.evalAfterCp)

      return {
        ...entry,
        moveNumber: move.moveNumber,
        color: move.color,
        san: move.san,
        impact: impact.score,
        rawImpact: Math.abs(entry.evalBeforeCp - entry.evalAfterCp),
        impactNote: impact.note,
      }
    })
    .filter(Boolean)
    .sort((a, b) => a.ply - b.ply)

  const impactMoves = []
  let carriedCandidate = null

  for (let index = 0; index < candidates.length; index += IMPACT_WINDOW_SIZE) {
    const windowCandidates = candidates.slice(index, index + IMPACT_WINDOW_SIZE)
    const windowBest = bestImpactCandidate(windowCandidates)

    if (!windowBest) continue

    if (windowBest.impact >= NOTICEABLE_IMPACT_CP) {
      if (carriedCandidate && !impactMoves.some((move) => move.ply === carriedCandidate.ply)) {
        impactMoves.push({ ...carriedCandidate, impactNote: `${carriedCandidate.impactNote} · carried from quiet stretch` })
      }
      impactMoves.push(windowBest)
      carriedCandidate = null
    } else {
      carriedCandidate = bestImpactCandidate([carriedCandidate, windowBest].filter(Boolean))
    }
  }

  return impactMoves.sort((a, b) => a.ply - b.ply)
}

function bestImpactCandidate(candidates) {
  return candidates
    .filter(Boolean)
    .toSorted((a, b) => b.impact - a.impact || b.centipawnLoss - a.centipawnLoss)[0]
}

function practicalImpact(beforeCp, afterCp) {
  const before = practicalEval(beforeCp)
  const after = practicalEval(afterCp)
  const rawScore = Math.abs(before - after)
  const sameDecisiveSide = Math.sign(before) === Math.sign(after)
    && Math.abs(before) >= DECISIVE_CP
    && Math.abs(after) >= DECISIVE_CP

  if (sameDecisiveSide) {
    return {
      score: Math.round(rawScore * 0.15),
      note: 'Already decisive',
    }
  }

  return {
    score: Math.round(rawScore),
    note: crossedOutcomeBand(before, after) ? 'Outcome swing' : 'Eval swing',
  }
}

function practicalEval(value) {
  if (!Number.isFinite(value)) return 0
  return Math.round(PRACTICAL_EVAL_CAP * Math.tanh(value / PRACTICAL_EVAL_CAP))
}

function crossedOutcomeBand(before, after) {
  return outcomeBand(before) !== outcomeBand(after)
}

function outcomeBand(value) {
  if (value >= DECISIVE_CP) return 'winning'
  if (value <= -DECISIVE_CP) return 'losing'
  if (value >= 150) return 'better'
  if (value <= -150) return 'worse'
  return 'balanced'
}

export default App
