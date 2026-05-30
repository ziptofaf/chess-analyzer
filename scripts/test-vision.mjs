// Standalone Node-side test of the chess vision pipeline against ss1.png.
// Mirrors the browser implementation in src/lib/chessVision.js using pngjs
// in place of Canvas. Run with: node scripts/test-vision.mjs

import fs from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'
import { Resvg } from '@resvg/resvg-js'

const TILE_PX = 64
const BOARD_PX = TILE_PX * 8
const EMPTY_FOREGROUND_THRESHOLD = 0.04
const LIGHT_PIXEL_BRIGHTNESS = 180
const DARK_PIXEL_BRIGHTNESS = 80
const WHITE_LIGHT_RATIO_THRESHOLD = 0.4

const PIECE_SETS = {
  chesscom: {
    dir: 'public/pieces',
    files: {
      K: 'wk.png', Q: 'wq.png', R: 'wr.png', B: 'wb.png', N: 'wn.png', P: 'wp.png',
      k: 'bk.png', q: 'bq.png', r: 'br.png', b: 'bb.png', n: 'bn.png', p: 'bp.png',
    },
  },
  lichess: {
    dir: 'public/pieces/lichess',
    files: {
      K: 'wK.svg', Q: 'wQ.svg', R: 'wR.svg', B: 'wB.svg', N: 'wN.svg', P: 'wP.svg',
      k: 'bK.svg', q: 'bQ.svg', r: 'bR.svg', b: 'bB.svg', n: 'bN.svg', p: 'bP.svg',
    },
  },
}

const EXPECTED_SS1 = 'r7/p1qk1p2/1p1bp1p1/3p4/8/2B2Q1P/PPP2PP1/R4RK1'
const EXPECTED_SS2 = 'r4rk1/p4pp1/2R1p2p/8/P2Pq3/4P3/5PPP/R1Q3K1'
const EXPECTED_SS3 = 'r3r1k1/pp2bppp/2n2p2/3p4/2pP4/P1P2N1P/1P3PP1/R3R1K1'

function expandLocal(p) { return p.split('/').map((r) => r.replace(/[1-8]/g, (d) => '1'.repeat(Number(d)))) }
function rotate180(fen) {
  const rows = expandLocal(fen)
  const out = []
  for (let r = 7; r >= 0; r -= 1) {
    let s = ''
    for (let f = 7; f >= 0; f -= 1) s += rows[r][f]
    out.push(s.replace(/1+/g, (m) => String(m.length)))
  }
  return out.join('/')
}

function readPng(file) {
  const buffer = fs.readFileSync(file)
  return PNG.sync.read(buffer)
}

function isBoardColor(r, g, b) {
  if (r >= 215 && r <= 250 && g >= 200 && g <= 250 && b >= 170 && b <= 220 && r - b >= 18 && r >= g - 5) return true
  if (r >= 90 && r <= 150 && g >= 130 && g <= 180 && b >= 60 && b <= 120 && g > r && g > b) return true
  if (r >= 150 && r <= 215 && g >= 110 && g <= 170 && b >= 70 && b <= 135 && r > g && g > b && r - b >= 45) return true
  if (isHighlightColor(r, g, b)) return true
  return false
}

function isHighlightColor(r, g, b) {
  if (r >= 220 && g >= 200 && b >= 60 && b <= 175 && (r + g) / 2 - b >= 55) return true
  if (r >= 165 && r <= 215 && g >= 180 && g <= 220 && b >= 60 && b <= 115 && g >= r - 5) return true
  if (r >= 180 && r <= 230 && g >= 180 && g <= 230 && b >= 60 && b <= 150 && Math.abs(r - g) < 25 && (r + g) / 2 - b >= 55) return true
  if (r >= 145 && r <= 200 && g >= 140 && g <= 195 && b >= 25 && b <= 100 && Math.abs(r - g) < 25 && (r + g) / 2 - b >= 65) return true
  return false
}

function detectTheme(boardData) {
  let green = 0
  let brown = 0
  for (let i = 0; i < boardData.length; i += 4) {
    const r = boardData[i], g = boardData[i + 1], b = boardData[i + 2]
    if (r >= 90 && r <= 150 && g >= 130 && g <= 180 && b >= 60 && b <= 120 && g > r && g > b) green += 1
    else if (r >= 150 && r <= 215 && g >= 110 && g <= 170 && b >= 70 && b <= 135 && r > g && g > b && r - b >= 45) brown += 1
  }
  return brown > green ? 'lichess' : 'chesscom'
}

function detectBoardBounds(png) {
  const { width, height, data } = png
  let minX = width, maxX = -1, minY = height, maxY = -1
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4
      if (isBoardColor(data[i], data[i + 1], data[i + 2])) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) throw new Error('Board not found')
  const w = maxX - minX + 1
  const h = maxY - minY + 1
  const size = Math.max(w, h)
  const sx = Math.max(0, Math.round(minX + w / 2 - size / 2))
  const sy = Math.max(0, Math.round(minY + h / 2 - size / 2))
  return { sx, sy, size, w, h }
}

// Bilinear sample
function sampleAt(png, fx, fy) {
  const { width, height, data } = png
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(fx)))
  const x1 = Math.max(0, Math.min(width - 1, x0 + 1))
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(fy)))
  const y1 = Math.max(0, Math.min(height - 1, y0 + 1))
  const dx = fx - x0
  const dy = fy - y0
  const sample = (x, y) => {
    const i = (y * width + x) * 4
    return [data[i], data[i + 1], data[i + 2], data[i + 3]]
  }
  const p00 = sample(x0, y0)
  const p10 = sample(x1, y0)
  const p01 = sample(x0, y1)
  const p11 = sample(x1, y1)
  const out = [0, 0, 0, 0]
  for (let c = 0; c < 4; c += 1) {
    const top = p00[c] * (1 - dx) + p10[c] * dx
    const bot = p01[c] * (1 - dx) + p11[c] * dx
    out[c] = top * (1 - dy) + bot * dy
  }
  return out
}

function resampleBoard(png, bounds) {
  const { sx, sy, size } = bounds
  const out = new Uint8ClampedArray(BOARD_PX * BOARD_PX * 4)
  const scale = size / BOARD_PX
  for (let y = 0; y < BOARD_PX; y += 1) {
    for (let x = 0; x < BOARD_PX; x += 1) {
      const sxF = sx + (x + 0.5) * scale - 0.5
      const syF = sy + (y + 0.5) * scale - 0.5
      const [r, g, b, a] = sampleAt(png, sxF, syF)
      const o = (y * BOARD_PX + x) * 4
      out[o] = r
      out[o + 1] = g
      out[o + 2] = b
      out[o + 3] = a
    }
  }
  return out
}

function resamplePiece(png) {
  const out = new Uint8ClampedArray(TILE_PX * TILE_PX * 4)
  const scaleX = png.width / TILE_PX
  const scaleY = png.height / TILE_PX
  for (let y = 0; y < TILE_PX; y += 1) {
    for (let x = 0; x < TILE_PX; x += 1) {
      const sxF = (x + 0.5) * scaleX - 0.5
      const syF = (y + 0.5) * scaleY - 0.5
      const [r, g, b, a] = sampleAt(png, sxF, syF)
      const o = (y * TILE_PX + x) * 4
      out[o] = r
      out[o + 1] = g
      out[o + 2] = b
      out[o + 3] = a
    }
  }
  return out
}

function rasterizeSvg(svgPath) {
  const svg = fs.readFileSync(svgPath, 'utf8')
  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: TILE_PX } })
  const png = resvg.render().asPng()
  return PNG.sync.read(png)
}

function loadTemplatesForTheme(root, theme) {
  const set = PIECE_SETS[theme]
  const templates = {}
  for (const [piece, filename] of Object.entries(set.files)) {
    const file = path.join(root, set.dir, filename)
    const png = filename.endsWith('.svg') ? rasterizeSvg(file) : readPng(file)
    const data = resamplePiece(png)
    const mask = new Uint8Array(TILE_PX * TILE_PX)
    let area = 0
    for (let i = 0; i < mask.length; i += 1) {
      if (data[i * 4 + 3] > 64) {
        mask[i] = 1
        area += 1
      }
    }
    templates[piece] = { mask, area }
  }
  return templates
}

function classifyTile(tileData, templates) {
  const mask = new Uint8Array(TILE_PX * TILE_PX)
  let area = 0
  let lightCount = 0
  let darkCount = 0
  let highlightCount = 0
  for (let i = 0; i < mask.length; i += 1) {
    const r = tileData[i * 4]
    const g = tileData[i * 4 + 1]
    const b = tileData[i * 4 + 2]
    if (isHighlightColor(r, g, b)) highlightCount += 1
    if (!isBoardColor(r, g, b)) {
      mask[i] = 1
      area += 1
      const brightness = (r + g + b) / 3
      if (brightness >= LIGHT_PIXEL_BRIGHTNESS) lightCount += 1
      else if (brightness <= DARK_PIXEL_BRIGHTNESS) darkCount += 1
    }
  }

  const highlighted = highlightCount >= TILE_PX * TILE_PX * 0.25

  if (area < TILE_PX * TILE_PX * EMPTY_FOREGROUND_THRESHOLD) return { piece: '1', area, brightness: 0, scores: {}, highlighted }

  const lightRatio = lightCount / (lightCount + darkCount || 1)
  const candidates = lightRatio >= WHITE_LIGHT_RATIO_THRESHOLD ? 'KQRBNP' : 'kqrbnp'
  let best = candidates[0]
  let bestScore = -1
  const scores = {}
  for (const piece of candidates) {
    const tpl = templates[piece]
    let inter = 0, union = 0
    for (let i = 0; i < mask.length; i += 1) {
      if (mask[i] || tpl.mask[i]) union += 1
      if (mask[i] && tpl.mask[i]) inter += 1
    }
    const score = union === 0 ? 0 : inter / union
    scores[piece] = score.toFixed(3)
    if (score > bestScore) {
      bestScore = score
      best = piece
    }
  }
  return { piece: best, area, lightRatio, scores, highlighted }
}

function classifyBoard(boardData, templates) {
  const board = new Array(64).fill('1')
  const debug = []
  for (let rank = 0; rank < 8; rank += 1) {
    for (let file = 0; file < 8; file += 1) {
      const tile = new Uint8ClampedArray(TILE_PX * TILE_PX * 4)
      const startX = file * TILE_PX
      const startY = rank * TILE_PX
      for (let y = 0; y < TILE_PX; y += 1) {
        for (let x = 0; x < TILE_PX; x += 1) {
          const src = ((startY + y) * BOARD_PX + (startX + x)) * 4
          const dst = (y * TILE_PX + x) * 4
          tile[dst] = boardData[src]
          tile[dst + 1] = boardData[src + 1]
          tile[dst + 2] = boardData[src + 2]
          tile[dst + 3] = boardData[src + 3]
        }
      }
      const result = classifyTile(tile, templates)
      board[rank * 8 + file] = result.piece
      debug.push({ rank, file, ...result })
    }
  }
  const ranks = []
  for (let r = 0; r < 8; r += 1) {
    let row = ''
    for (let f = 0; f < 8; f += 1) row += board[r * 8 + f]
    ranks.push(row.replace(/1+/g, (m) => String(m.length)))
  }

  const highlighted = debug.filter((t) => t.highlighted)
  const movers = highlighted.filter((t) => t.piece !== '1')
  let detectedSide = null
  if (highlighted.length > 0 && movers.length === 1) {
    detectedSide = /[KQRBNP]/.test(movers[0].piece) ? 'b' : 'w'
  }

  return { fen: ranks.join('/'), debug, highlighted, detectedSide }
}

function expand(p) {
  return p.split('/').map((r) => r.replace(/[1-8]/g, (d) => '1'.repeat(Number(d))))
}

function compareBoards(actual, expected) {
  const a = expand(actual)
  const e = expand(expected)
  const diffs = []
  for (let r = 0; r < 8; r += 1) {
    for (let f = 0; f < 8; f += 1) {
      if (a[r][f] !== e[r][f]) {
        const sq = 'abcdefgh'[f] + (8 - r)
        diffs.push(`${sq}: got '${a[r][f]}' expected '${e[r][f]}'`)
      }
    }
  }
  return diffs
}

const root = path.resolve(import.meta.dirname, '..')
const templatesByTheme = {
  chesscom: loadTemplatesForTheme(root, 'chesscom'),
  lichess: loadTemplatesForTheme(root, 'lichess'),
}

function runCase(name, file, expected, expectFlipped) {
  const png = readPng(path.join(root, file))
  const bounds = detectBoardBounds(png)
  const boardData = resampleBoard(png, bounds)
  const theme = detectTheme(boardData)
  const { fen, highlighted, detectedSide } = classifyBoard(boardData, templatesByTheme[theme])
  const adjusted = expectFlipped ? rotate180(fen) : fen
  console.log(`\n${name}`)
  console.log('  bounds:', bounds, 'theme:', theme)
  console.log('  raw   :', fen)
  if (expectFlipped) console.log('  rot180:', adjusted)
  console.log('  expect:', expected)
  console.log('  highlighted tiles:', highlighted.map((t) => `${'abcdefgh'[t.file]}${8 - t.rank}=${t.piece}`).join(', ') || '(none)')
  console.log('  side to move:', detectedSide || '(undetermined)')
  if (expected === null) {
    console.log('  (no expected provided — verify by eye)')
    return
  }
  const diffs = compareBoards(adjusted, expected)
  if (diffs.length === 0) {
    console.log('  SUCCESS: all 64 squares match')
  } else {
    console.log(`  FAILED: ${diffs.length} mismatches`)
    for (const d of diffs) console.log('    ' + d)
  }
}

runCase('ss1.png (chess.com, white at bottom)', 'images/ss1.png', EXPECTED_SS1, false)
runCase('ss2.png (chess.com, flipped)', 'images/ss2.png', EXPECTED_SS2, true)
runCase('ss3.png (lichess, flipped)', 'images/ss3.png', EXPECTED_SS3, true)
runCase('ss4.png (lichess, normal)', 'images/ss4.png', null, false)