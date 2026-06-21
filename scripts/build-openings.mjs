// Build a compact opening lookup from the lichess-org/chess-openings dataset.
//
// Each opening is keyed by its EPD (FEN board + side-to-move + castling + en
// passant) so detection handles transpositions correctly. Run with:
//   node scripts/build-openings.mjs
// Output: src/lib/openings.json  ({ "<epd>": "<eco>\t<name>" })

import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { Chess } from 'chess.js'

const BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master'
const FILES = ['a.tsv', 'b.tsv', 'c.tsv', 'd.tsv', 'e.tsv']
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lib', 'openings.json')

function epdFromPgn(pgn) {
  const chess = new Chess()
  // The dataset's pgn column is a plain SAN move sequence (with move numbers).
  chess.loadPgn(pgn, { strict: false })
  return chess.fen().split(' ').slice(0, 4).join(' ')
}

const book = {}
let count = 0

for (const file of FILES) {
  const res = await fetch(`${BASE}/${file}`)
  if (!res.ok) throw new Error(`Failed to fetch ${file}: ${res.status}`)
  const text = await res.text()
  const rows = text.split('\n').slice(1) // drop header

  for (const row of rows) {
    if (!row.trim()) continue
    const [eco, name, pgn] = row.split('\t')
    if (!eco || !name || !pgn) continue
    try {
      book[epdFromPgn(pgn)] = `${eco}\t${name}`
      count += 1
    } catch {
      // skip any line chess.js can't replay
    }
  }
}

writeFileSync(OUT, JSON.stringify(book))
console.log(`Wrote ${count} openings (${Object.keys(book).length} unique positions) to ${OUT}`)
