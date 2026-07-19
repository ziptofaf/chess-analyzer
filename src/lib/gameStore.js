// Local "database" of analyzed games, backed by IndexedDB. Client-only — survives
// reloads, holds a growing collection, and supports dedup by player + time.

import { parsePgn } from './chessGame'
import { BOOK_VERSION, detectOpening } from './openings'
import { cleanTag as clean, parseElo, playedAtFromHeaders } from './pgnTags.js'

// Bump when recordFromParsed learns new fields, so backfillRecords re-derives
// them for games saved by older versions.
const SCHEMA_VERSION = 2

const DB_NAME = 'chess-analyzer'
const DB_VERSION = 1
const STORE = 'games'

let dbPromise = null

function openDb() {
  if (dbPromise) return dbPromise

  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this browser.'))
      return
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('byWhite', 'white', { unique: false })
        store.createIndex('byBlack', 'black', { unique: false })
        store.createIndex('bySavedAt', 'savedAt', { unique: false })
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

  return dbPromise
}

function tx(mode) {
  return openDb().then((db) => db.transaction(STORE, mode).objectStore(STORE))
}

function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function normalize(value) {
  return clean(value).toLowerCase()
}

// Tiny stable string hash (djb2) — used to keep distinct same-day games apart
// when a PGN carries no clock/time header.
function hashMoves(moves) {
  const text = moves.map((move) => move.san).join(' ')
  let hash = 5381
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0
  }
  return (hash >>> 0).toString(36)
}

// Dedup identity: same players + same date + same start time => same game.
// Falls back to a movetext hash when no time header is present.
export function gameKey(headers, moves) {
  const white = normalize(headers.White)
  const black = normalize(headers.Black)
  const date = normalize(headers.UTCDate || headers.Date)
  const time = normalize(headers.UTCTime || headers.Time)
  const tail = time || hashMoves(moves)
  return [white, black, date, tail].join('__')
}

// A library is only meaningful for games we can identify — skip headerless
// move dumps (e.g. the built-in sample PGN).
export function isLibraryWorthy(headers) {
  return Boolean(clean(headers.White) || clean(headers.Black))
}

export function recordFromParsed(pgnText, parsed) {
  const headers = parsed.headers || {}
  // Prefer the PGN's own opening tags (lichess/chess.com include them); fall
  // back to detecting from the moves against the bundled opening book.
  const detected = detectOpening(parsed.positions)
  return {
    id: gameKey(headers, parsed.moves),
    pgn: pgnText,
    white: clean(headers.White) || 'Unknown',
    black: clean(headers.Black) || 'Unknown',
    result: clean(parsed.result) || clean(headers.Result) || '*',
    date: clean(headers.UTCDate) || clean(headers.Date),
    time: clean(headers.UTCTime) || clean(headers.Time),
    event: clean(headers.Event),
    site: clean(headers.Site),
    round: clean(headers.Round),
    eco: clean(headers.ECO) || detected?.eco || '',
    opening: clean(headers.Opening) || detected?.name || '',
    moveCount: parsed.moves.length,
    whiteElo: parseElo(headers.WhiteElo),
    blackElo: parseElo(headers.BlackElo),
    timeControl: clean(headers.TimeControl),
    playedAt: playedAtFromHeaders(headers),
    accuracy: { white: null, black: null },
    bookVersion: BOOK_VERSION,
    schemaVersion: SCHEMA_VERSION,
  }
}

// Merge an incoming record onto what's stored: existing rows keep their
// original savedAt and any accuracy/analysis already computed, so a re-import
// never clobbers prior analysis (recordFromParsed carries neither).
function mergeRecord(existing, record, now) {
  const hasExistingAccuracy = existing?.accuracy?.white != null || existing?.accuracy?.black != null
  return {
    ...record,
    savedAt: existing?.savedAt ?? now,
    accuracy: hasExistingAccuracy ? existing.accuracy : record.accuracy,
    ...(existing?.analysis ? { analysis: existing.analysis } : {}),
    lastOpenedAt: now,
  }
}

// Insert or refresh a game.
export async function upsertGame(record, now = Date.now()) {
  const store = await tx('readwrite')
  const existing = await promisify(store.get(record.id))
  const merged = mergeRecord(existing, record, now)
  await promisify(store.put(merged))
  return merged
}

// Bulk insert/refresh (multi-game PGN imports) in a single transaction —
// hundreds of games cost one transaction instead of one each.
export async function upsertGames(records, now = Date.now()) {
  const store = await tx('readwrite')
  for (const record of records) {
    const existing = await promisify(store.get(record.id))
    store.put(mergeRecord(existing, record, now))
  }
  return records.length
}

export async function patchGame(id, fields, now = Date.now()) {
  if (!id) return null
  const store = await tx('readwrite')
  const existing = await promisify(store.get(id))
  if (!existing) return null
  const merged = { ...existing, ...fields, lastOpenedAt: fields.lastOpenedAt ?? now }
  await promisify(store.put(merged))
  return merged
}

export async function listGames() {
  const store = await tx('readonly')
  const all = await promisify(store.getAll())
  return all.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))
}

export async function getGame(id) {
  const store = await tx('readonly')
  return promisify(store.get(id))
}

export async function deleteGame(id) {
  const store = await tx('readwrite')
  await promisify(store.delete(id))
}

// Re-derive fields for games stored by older app versions: openings for stale
// book versions, plus Elo / time control / playedAt for records saved before
// those existed. Returns the count updated.
export async function backfillRecords() {
  const games = await listGames()
  const stale = games.filter((game) =>
    game.bookVersion !== BOOK_VERSION || (game.schemaVersion || 1) < SCHEMA_VERSION)
  let updated = 0

  for (const game of stale) {
    try {
      const parsed = parsePgn(game.pgn)
      const headers = parsed.headers || {}
      const detected = detectOpening(parsed.positions)
      await patchGame(game.id, {
        eco: game.eco || detected?.eco || '',
        opening: game.opening || detected?.name || '',
        whiteElo: game.whiteElo ?? parseElo(headers.WhiteElo),
        blackElo: game.blackElo ?? parseElo(headers.BlackElo),
        timeControl: game.timeControl || clean(headers.TimeControl),
        playedAt: game.playedAt ?? playedAtFromHeaders(headers),
        bookVersion: BOOK_VERSION,
        schemaVersion: SCHEMA_VERSION,
      }, game.lastOpenedAt)
      updated += 1
    } catch {
      // skip games whose PGN no longer parses
    }
  }

  return updated
}

// Strip the cached Stockfish analysis off every game (keeps the game + accuracy
// summary). Returns how many were cleared. Done in one transaction.
export async function clearAnalyses() {
  const db = await openDb()
  const all = await listGames()
  const targets = all
    .filter((game) => game.analysis)
    // eslint-disable-next-line no-unused-vars
    .map(({ analysis, ...rest }) => rest)

  if (targets.length === 0) return 0

  await new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite')
    const store = transaction.objectStore(STORE)
    for (const record of targets) store.put(record)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
  })

  return targets.length
}

// Browser's estimate of how much storage this origin uses (mostly our IndexedDB).
export async function estimateStorage() {
  if (!navigator.storage?.estimate) return null
  try {
    const { usage, quota } = await navigator.storage.estimate()
    return { usage: usage ?? 0, quota: quota ?? 0 }
  } catch {
    return null
  }
}
