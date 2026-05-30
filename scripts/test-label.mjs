// Standalone tester for orientation-from-file-label detection.
// Looks at the file label rendered in the bottom-leftmost square: "a" means
// white at the bottom (normal view), "h" means flipped (black at bottom).
// chess.com paints the label at the bottom-right of the corner square; lichess
// paints it at the bottom-left.

import fs from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'

const TILE_PX = 64
const BOARD_PX = TILE_PX * 8

function readPng(file) { return PNG.sync.read(fs.readFileSync(file)) }

function isBoardColor(r, g, b) {
  if (r >= 215 && r <= 250 && g >= 200 && g <= 250 && b >= 170 && b <= 220 && r - b >= 18 && r >= g - 5) return true
  if (r >= 90 && r <= 150 && g >= 130 && g <= 180 && b >= 60 && b <= 120 && g > r && g > b) return true
  if (r >= 150 && r <= 215 && g >= 110 && g <= 170 && b >= 70 && b <= 135 && r > g && g > b && r - b >= 45) return true
  if (r >= 220 && g >= 200 && b >= 60 && b <= 175 && (r + g) / 2 - b >= 55) return true
  if (r >= 165 && r <= 215 && g >= 180 && g <= 220 && b >= 60 && b <= 115 && g >= r - 5) return true
  if (r >= 180 && r <= 230 && g >= 180 && g <= 230 && b >= 60 && b <= 150 && Math.abs(r - g) < 25 && (r + g) / 2 - b >= 55) return true
  if (r >= 145 && r <= 200 && g >= 140 && g <= 195 && b >= 25 && b <= 100 && Math.abs(r - g) < 25 && (r + g) / 2 - b >= 65) return true
  return false
}

function detectBoardBounds(png) {
  const { width, height, data } = png
  let minX = width, maxX = -1, minY = height, maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      if (isBoardColor(data[i], data[i + 1], data[i + 2])) {
        if (x < minX) minX = x; if (x > maxX) maxX = x
        if (y < minY) minY = y; if (y > maxY) maxY = y
      }
    }
  }
  const w = maxX - minX + 1, h = maxY - minY + 1
  const size = Math.max(w, h)
  return { sx: Math.max(0, Math.round(minX + w/2 - size/2)), sy: Math.max(0, Math.round(minY + h/2 - size/2)), size }
}

function sample(png, fx, fy) {
  const x = Math.max(0, Math.min(png.width - 1, Math.round(fx)))
  const y = Math.max(0, Math.min(png.height - 1, Math.round(fy)))
  const i = (y * png.width + x) * 4
  return [png.data[i], png.data[i + 1], png.data[i + 2]]
}

function resampleBoard(png, bounds) {
  const { sx, sy, size } = bounds
  const out = new Uint8ClampedArray(BOARD_PX * BOARD_PX * 4)
  const scale = size / BOARD_PX
  for (let y = 0; y < BOARD_PX; y++) {
    for (let x = 0; x < BOARD_PX; x++) {
      const [r, g, b] = sample(png, sx + (x + 0.5) * scale - 0.5, sy + (y + 0.5) * scale - 0.5)
      const o = (y * BOARD_PX + x) * 4
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255
    }
  }
  return out
}

function detectTheme(boardData) {
  let green = 0, brown = 0
  for (let i = 0; i < boardData.length; i += 4) {
    const r = boardData[i], g = boardData[i+1], b = boardData[i+2]
    if (r >= 90 && r <= 150 && g >= 130 && g <= 180 && b >= 60 && b <= 120 && g > r && g > b) green++
    else if (r >= 150 && r <= 215 && g >= 110 && g <= 170 && b >= 70 && b <= 135 && r > g && g > b && r - b >= 45) brown++
  }
  return brown > green ? 'lichess' : 'chesscom'
}

// Reads the bottom-leftmost tile of the cropped board and decides whether the
// file label there is "a" (normal) or "h" (flipped).
function readOrientationLabel(boardData) {
  // The label is light-colored on a dark (a1 / h8) square. Find pixels that
  // are noticeably brighter than the dark square and aren't part of a piece.
  const tile = TILE_PX
  const tileX = 0
  const tileY = 7 * tile

  // Scan the bottom 30% of the tile for cream-ish (label) pixels. We don't
  // know which side of the tile (chess.com: right, lichess: left), so scan
  // the whole bottom strip. We then take the LARGEST connected blob that is
  // small enough to be a label and not a piece's bottom edge.
  const stripTop = Math.round(tile * 0.68)
  const stripH = tile - stripTop
  const stripW = tile

  // Build a binary "label-candidate" mask: bright cream-like pixels.
  const mask = new Uint8Array(stripW * stripH)
  for (let y = 0; y < stripH; y++) {
    for (let x = 0; x < stripW; x++) {
      const px = tileX + x
      const py = tileY + stripTop + y
      const o = (py * BOARD_PX + px) * 4
      const r = boardData[o], g = boardData[o+1], b = boardData[o+2]
      const br = (r + g + b) / 3
      // Cream-ish label: bright + clearly warm tint (b notably lower than r,g).
      // Tight enough to exclude white-on-green anti-alias edges.
      const isCreamLabel = r >= 205 && g >= 195 && b <= 225 && r - b >= 18 && g - b >= 10
      if (isCreamLabel) mask[y * stripW + x] = 1
    }
  }

  // Connected components, find the most "label-like" blob (small, isolated).
  const visited = new Uint8Array(stripW * stripH)
  const blobs = []
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] && !visited[i]) {
      // BFS
      const queue = [i]; visited[i] = 1
      let minX = stripW, maxX = -1, minY = stripH, maxY = -1, count = 0
      while (queue.length) {
        const p = queue.shift()
        const px = p % stripW, py = Math.floor(p / stripW)
        if (px < minX) minX = px; if (px > maxX) maxX = px
        if (py < minY) minY = py; if (py > maxY) maxY = py
        count++
        for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
          const nx = px + dx, ny = py + dy
          if (nx < 0 || ny < 0 || nx >= stripW || ny >= stripH) continue
          const np = ny * stripW + nx
          if (mask[np] && !visited[np]) { visited[np] = 1; queue.push(np) }
        }
      }
      blobs.push({ minX, maxX, minY, maxY, count, w: maxX - minX + 1, h: maxY - minY + 1 })
    }
  }

  // Filter to plausible label blobs: not huge (would be piece edge), tall-ish.
  // Label is typically 4-12% of tile width and 8-20% of tile height.
  const candidates = blobs.filter((b) =>
    b.w >= 3 && b.w <= Math.round(tile * 0.25) &&
    b.h >= 5 && b.h <= Math.round(tile * 0.30) &&
    b.count >= 8 && b.count <= 200,
  )
  if (candidates.length === 0) return null

  // Pick the densest one (most contiguous "ink").
  candidates.sort((a, b) => (b.count / (b.w * b.h)) - (a.count / (a.w * a.h)))
  const best = candidates[0]

  // Width of ink in the TOP rows of the bbox vs full bbox width:
  // 'a' has its bowl curving across the top → top width ≈ full bbox width.
  // 'h' has only the ascender at the top → top width is much narrower.
  const topRowsCount = Math.max(1, Math.round(best.h * 0.25))
  let topMinX = stripW, topMaxX = -1
  for (let y = best.minY; y < best.minY + topRowsCount; y++) {
    for (let x = best.minX; x <= best.maxX; x++) {
      if (mask[y * stripW + x]) {
        if (x < topMinX) topMinX = x
        if (x > topMaxX) topMaxX = x
      }
    }
  }
  if (topMaxX < 0) return null
  const topRatio = (topMaxX - topMinX + 1) / best.w

  return { letter: topRatio < 0.55 ? 'h' : 'a', topRatio, bbox: best }
}

const root = path.resolve(import.meta.dirname, '..')
const cases = [
  { file: 'images/ss1.png', expectedLetter: 'a' },
  { file: 'images/ss2.png', expectedLetter: 'h' },
  { file: 'images/ss3.png', expectedLetter: 'h' },
]
for (const c of cases) {
  const png = readPng(path.join(root, c.file))
  const bounds = detectBoardBounds(png)
  const boardData = resampleBoard(png, bounds)
  const theme = detectTheme(boardData)
  const result = readOrientationLabel(boardData)
  console.log(c.file, 'theme=', theme, 'expected=', c.expectedLetter, '→', result)
}
