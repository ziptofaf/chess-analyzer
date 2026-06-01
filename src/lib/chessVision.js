// Chess board screenshot recognizer for chess.com Neo theme (green + cream).
//
// Pipeline:
//   1. Detect the board by color-segmenting the chess.com square palette
//      (cream / green / yellow-highlight) and taking the bounding box.
//   2. Crop and resize the board to BOARD_PX x BOARD_PX, slice into 64 tiles.
//   3. For each tile, build a foreground mask of "non-board" pixels.
//      - Empty if foreground area is below a threshold.
//      - Otherwise, median foreground brightness picks white vs black.
//      - The mask is matched against bundled chess.com Neo piece silhouettes
//        with IoU; best match wins.
//   4. Detect orientation from the bottom-left file label; rotate 180° if flipped.

const TILE_PX = 64
const BOARD_PX = TILE_PX * 8
// Empty squares carry up to ~7% "foreground" from anti-aliased gridlines on
// lower-resolution screenshots, while the smallest real piece fills ~21%.
// The threshold sits in that gap so gridline noise never reads as a piece.
const EMPTY_FOREGROUND_THRESHOLD = 0.12
// White vs black: the median brightness of a tile's foreground pixels.
// White pieces sit ≥190 across themes/resolutions, black pieces ≤135; the
// median ignores thin anti-aliased outlines that skew the mean.
const WHITE_MEDIAN_BRIGHTNESS = 150

const PIECE_SETS = {
  chesscom: {
    dir: '/pieces',
    files: {
      K: 'wk.png', Q: 'wq.png', R: 'wr.png', B: 'wb.png', N: 'wn.png', P: 'wp.png',
      k: 'bk.png', q: 'bq.png', r: 'br.png', b: 'bb.png', n: 'bn.png', p: 'bp.png',
    },
  },
  lichess: {
    dir: '/pieces/lichess',
    files: {
      K: 'wK.svg', Q: 'wQ.svg', R: 'wR.svg', B: 'wB.svg', N: 'wN.svg', P: 'wP.svg',
      k: 'bK.svg', q: 'bQ.svg', r: 'bR.svg', b: 'bB.svg', n: 'bN.svg', p: 'bP.svg',
    },
  },
}

const templatesPromises = {}

export async function recognizeChessPosition(file, { sideToMove = 'w' } = {}) {
  const image = await loadImage(file)
  const board = detectBoard(image)
  const theme = detectTheme(board.canvas)
  const templates = await loadTemplates(theme)
  const tiles = sliceTiles(board.canvas)
  const tileClassifications = classifyBoardTiles(tiles, templates)
  const rawPlacement = placementFromTiles(tileClassifications)
  const orientation = detectOrientation(board.canvas, rawPlacement)
  const placement = orientation === 'black' ? rotatePlacement(rawPlacement) : rawPlacement
  const detectedSide = detectSideToMove(tileClassifications)
  const resolvedSide = detectedSide || sideToMove

  return {
    placement,
    fen: `${placement} ${resolvedSide} - - 0 1`,
    cropUrl: board.canvas.toDataURL('image/png'),
    bounds: board.bounds,
    orientation,
    theme,
    sideToMove: resolvedSide,
    detectedSide,
    sourceSize: { width: image.naturalWidth, height: image.naturalHeight },
    boardSize: BOARD_PX,
    tileSize: TILE_PX,
  }
}

// --- Board detection -------------------------------------------------------

function detectBoard(image) {
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(image, 0, 0)
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)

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

  if (maxX < 0 || maxY < 0) {
    throw new Error('Could not locate a chess board in this image. Make sure it is a chess.com green-theme screenshot.')
  }

  const boardWidth = maxX - minX + 1
  const boardHeight = maxY - minY + 1
  const size = Math.max(boardWidth, boardHeight)
  const cx = minX + boardWidth / 2
  const cy = minY + boardHeight / 2
  const sx = Math.max(0, Math.round(cx - size / 2))
  const sy = Math.max(0, Math.round(cy - size / 2))

  const out = document.createElement('canvas')
  out.width = BOARD_PX
  out.height = BOARD_PX
  const octx = out.getContext('2d')
  octx.imageSmoothingEnabled = true
  octx.imageSmoothingQuality = 'high'
  octx.drawImage(image, sx, sy, size, size, 0, 0, BOARD_PX, BOARD_PX)

  return { canvas: out, bounds: { x: sx, y: sy, size } }
}

// Per-color tests covering both supported themes.
//   chess.com green theme:
//     Cream  ≈ #EBECD0     Green       ≈ #739552
//     Highlight on cream ≈ #F5F691     Highlight on green ≈ #BCC959
//   lichess brown theme:
//     Cream  ≈ #F0D9B5     Brown       ≈ #B58863
//     Highlight on cream ≈ #CDD26A     Highlight on brown ≈ #ABA23B
// Piece fills (white ~#F0F0F0, dark outline) must NOT pass.
function isBoardColor(r, g, b) {
  // Cream-ish light square (covers both chess.com #EBECD0 and lichess #F0D9B5)
  if (r >= 215 && r <= 250 && g >= 200 && g <= 250 && b >= 170 && b <= 220 && r - b >= 18 && r >= g - 5) return true
  // chess.com green dark square
  if (r >= 90 && r <= 150 && g >= 130 && g <= 180 && b >= 60 && b <= 120 && g > r && g > b) return true
  // lichess brown dark square
  if (r >= 150 && r <= 215 && g >= 110 && g <= 170 && b >= 70 && b <= 135 && r > g && g > b && r - b >= 45) return true
  // chess.com yellow highlight on cream
  if (r >= 220 && g >= 200 && b >= 60 && b <= 175 && (r + g) / 2 - b >= 55) return true
  // chess.com olive highlight on green
  if (r >= 165 && r <= 215 && g >= 180 && g <= 220 && b >= 60 && b <= 115 && g >= r - 5) return true
  // lichess yellow-olive highlight on cream
  if (r >= 180 && r <= 230 && g >= 180 && g <= 230 && b >= 60 && b <= 150 && Math.abs(r - g) < 25 && (r + g) / 2 - b >= 55) return true
  // lichess olive highlight on brown
  if (r >= 145 && r <= 200 && g >= 140 && g <= 195 && b >= 25 && b <= 100 && Math.abs(r - g) < 25 && (r + g) / 2 - b >= 65) return true
  return false
}

// The four highlight tints used to mark the last move's from/to squares.
// (Manual user square-marks on chess.com are red/green, not yellow, so they
// won't be matched.)
function isHighlightColor(r, g, b) {
  if (r >= 220 && g >= 200 && b >= 60 && b <= 175 && (r + g) / 2 - b >= 55) return true
  if (r >= 165 && r <= 215 && g >= 180 && g <= 220 && b >= 60 && b <= 115 && g >= r - 5) return true
  if (r >= 180 && r <= 230 && g >= 180 && g <= 230 && b >= 60 && b <= 150 && Math.abs(r - g) < 25 && (r + g) / 2 - b >= 55) return true
  if (r >= 145 && r <= 200 && g >= 140 && g <= 195 && b >= 25 && b <= 100 && Math.abs(r - g) < 25 && (r + g) / 2 - b >= 65) return true
  return false
}

function detectTheme(boardCanvas) {
  const ctx = boardCanvas.getContext('2d', { willReadFrequently: true })
  const { data } = ctx.getImageData(0, 0, BOARD_PX, BOARD_PX)
  let green = 0
  let brown = 0
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    if (r >= 90 && r <= 150 && g >= 130 && g <= 180 && b >= 60 && b <= 120 && g > r && g > b) green += 1
    else if (r >= 150 && r <= 215 && g >= 110 && g <= 170 && b >= 70 && b <= 135 && r > g && g > b && r - b >= 45) brown += 1
  }
  return brown > green ? 'lichess' : 'chesscom'
}

// --- Tile slicing ----------------------------------------------------------

function sliceTiles(boardCanvas) {
  const ctx = boardCanvas.getContext('2d', { willReadFrequently: true })
  const fullData = ctx.getImageData(0, 0, BOARD_PX, BOARD_PX).data
  const tiles = []

  for (let rank = 0; rank < 8; rank += 1) {
    for (let file = 0; file < 8; file += 1) {
      const tileData = new Uint8ClampedArray(TILE_PX * TILE_PX * 4)
      const startX = file * TILE_PX
      const startY = rank * TILE_PX

      for (let y = 0; y < TILE_PX; y += 1) {
        for (let x = 0; x < TILE_PX; x += 1) {
          const src = ((startY + y) * BOARD_PX + (startX + x)) * 4
          const dst = (y * TILE_PX + x) * 4
          tileData[dst] = fullData[src]
          tileData[dst + 1] = fullData[src + 1]
          tileData[dst + 2] = fullData[src + 2]
          tileData[dst + 3] = fullData[src + 3]
        }
      }

      tiles.push({ rank, file, data: tileData })
    }
  }

  return tiles
}

// --- Template loading -------------------------------------------------------

function loadTemplates(theme) {
  if (!templatesPromises[theme]) {
    const set = PIECE_SETS[theme]
    templatesPromises[theme] = Promise.all(
      Object.entries(set.files).map(async ([piece, filename]) => {
        const image = await loadImageFromUrl(`${set.dir}/${filename}`)
        const canvas = document.createElement('canvas')
        canvas.width = TILE_PX
        canvas.height = TILE_PX
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(image, 0, 0, TILE_PX, TILE_PX)
        const { data } = ctx.getImageData(0, 0, TILE_PX, TILE_PX)

        const mask = new Uint8Array(TILE_PX * TILE_PX)
        let area = 0
        for (let i = 0; i < mask.length; i += 1) {
          if (data[i * 4 + 3] > 64) {
            mask[i] = 1
            area += 1
          }
        }

        return [piece, { piece, mask, area }]
      }),
    ).then((entries) => Object.fromEntries(entries))
  }

  return templatesPromises[theme]
}

function loadImageFromUrl(url) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`Could not load piece template at ${url}`))
    image.src = url
  })
}

// --- Per-tile classification ------------------------------------------------

function classifyBoardTiles(tiles, templates) {
  return tiles.map((tile) => ({ rank: tile.rank, file: tile.file, ...classifyTile(tile, templates) }))
}

function placementFromTiles(classifications) {
  const board = new Array(64).fill('1')
  for (const tile of classifications) {
    board[tile.rank * 8 + tile.file] = tile.piece
  }
  const ranks = []
  for (let r = 0; r < 8; r += 1) {
    let row = ''
    for (let f = 0; f < 8; f += 1) row += board[r * 8 + f]
    ranks.push(row.replace(/1+/g, (m) => String(m.length)))
  }
  return ranks.join('/')
}

function classifyTile(tile, templates) {
  const mask = new Uint8Array(TILE_PX * TILE_PX)
  const foregroundBrightness = []
  let highlightCount = 0

  for (let i = 0; i < mask.length; i += 1) {
    const r = tile.data[i * 4]
    const g = tile.data[i * 4 + 1]
    const b = tile.data[i * 4 + 2]
    if (isHighlightColor(r, g, b)) highlightCount += 1
    if (!isBoardColor(r, g, b)) {
      mask[i] = 1
      foregroundBrightness.push((r + g + b) / 3)
    }
  }

  const highlighted = highlightCount >= TILE_PX * TILE_PX * 0.25

  if (foregroundBrightness.length < TILE_PX * TILE_PX * EMPTY_FOREGROUND_THRESHOLD) {
    return { piece: '1', highlighted }
  }

  const median = medianOf(foregroundBrightness)
  const candidates = median >= WHITE_MEDIAN_BRIGHTNESS ? 'KQRBNP' : 'kqrbnp'

  let bestPiece = candidates[0]
  let bestScore = -1
  for (const piece of candidates) {
    const tpl = templates[piece]
    const score = computeIoU(mask, tpl.mask)
    if (score > bestScore) {
      bestScore = score
      bestPiece = piece
    }
  }

  return { piece: bestPiece, highlighted }
}

function computeIoU(a, b) {
  let inter = 0
  let union = 0
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] || b[i]) union += 1
    if (a[i] && b[i]) inter += 1
  }
  return union === 0 ? 0 : inter / union
}

function medianOf(values) {
  const sorted = values.slice().sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

// --- Orientation -----------------------------------------------------------

// Side to move: chess.com and lichess paint the from/to squares of the last
// move in a yellow tint. The "to" square contains the piece that just moved;
// its color is the side that just moved, so the opposite side is to move.
// If we don't find a clean from/to pair (no highlights, or user-highlighted
// squares confusing things), return null so the caller falls back.
function detectSideToMove(tiles) {
  const highlighted = tiles.filter((t) => t.highlighted)
  if (highlighted.length === 0) return null

  const withPiece = highlighted.filter((t) => t.piece !== '1')
  if (withPiece.length !== 1) return null

  const mover = withPiece[0].piece
  const moverIsWhite = /[KQRBNP]/.test(mover)
  return moverIsWhite ? 'b' : 'w'
}

// Orientation: read the file label rendered in the bottom-leftmost square.
// "a" → white at bottom (normal view), "h" → flipped. The label is the only
// truly deterministic signal — king positions can flip in endgames, but the
// rendered label always agrees with the board's orientation. If we can't read
// the label, fall back to the king heuristic.
function detectOrientation(boardCanvas, placement) {
  const label = readOrientationLabel(boardCanvas)
  if (label === 'a') return 'white'
  if (label === 'h') return 'black'
  return detectOrientationFromKings(placement)
}

function detectOrientationFromKings(placement) {
  const ranks = expandPlacement(placement)
  let whiteKingRank = -1, blackKingRank = -1
  for (let r = 0; r < 8; r += 1) {
    for (let f = 0; f < 8; f += 1) {
      if (ranks[r][f] === 'K') whiteKingRank = r
      if (ranks[r][f] === 'k') blackKingRank = r
    }
  }
  if (whiteKingRank === -1 || blackKingRank === -1) return 'white'
  return whiteKingRank < blackKingRank ? 'black' : 'white'
}

// Look at the bottom-leftmost tile of the cropped board for the file label.
// a1 (normal) and h8 (flipped) are both dark squares, so the label is rendered
// in a cream-ish color in both themes. We isolate that ink, find the largest
// label-sized blob, and decide 'a' vs 'h' by how wide the ink is at the top
// of the blob's bounding box: 'a' has a bowl that spans the full width at the
// top, 'h' has only the ascender (narrow left strip).
function readOrientationLabel(boardCanvas) {
  const ctx = boardCanvas.getContext('2d', { willReadFrequently: true })
  const tileY = 7 * TILE_PX
  const stripTop = Math.round(TILE_PX * 0.68)
  const stripH = TILE_PX - stripTop
  const stripW = TILE_PX
  const { data } = ctx.getImageData(0, tileY + stripTop, stripW, stripH)

  const mask = new Uint8Array(stripW * stripH)
  for (let i = 0; i < mask.length; i += 1) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]
    if (r >= 205 && g >= 195 && b <= 225 && r - b >= 18 && g - b >= 10) mask[i] = 1
  }

  const visited = new Uint8Array(stripW * stripH)
  const blobs = []
  const queue = []
  for (let i = 0; i < mask.length; i += 1) {
    if (!mask[i] || visited[i]) continue
    queue.length = 0
    queue.push(i)
    visited[i] = 1
    let minX = stripW, maxX = -1, minY = stripH, maxY = -1, count = 0
    let head = 0
    while (head < queue.length) {
      const p = queue[head++]
      const px = p % stripW, py = Math.floor(p / stripW)
      if (px < minX) minX = px; if (px > maxX) maxX = px
      if (py < minY) minY = py; if (py > maxY) maxY = py
      count += 1
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = px + dx, ny = py + dy
        if (nx < 0 || ny < 0 || nx >= stripW || ny >= stripH) continue
        const np = ny * stripW + nx
        if (mask[np] && !visited[np]) { visited[np] = 1; queue.push(np) }
      }
    }
    blobs.push({ minX, maxX, minY, maxY, count, w: maxX - minX + 1, h: maxY - minY + 1 })
  }

  const candidates = blobs.filter((b) =>
    b.w >= 3 && b.w <= Math.round(TILE_PX * 0.25) &&
    b.h >= 5 && b.h <= Math.round(TILE_PX * 0.30) &&
    b.count >= 8 && b.count <= 200,
  )
  if (candidates.length === 0) return null

  candidates.sort((a, b) => (b.count / (b.w * b.h)) - (a.count / (a.w * a.h)))
  const best = candidates[0]

  const topRowsCount = Math.max(1, Math.round(best.h * 0.25))
  let topMinX = stripW, topMaxX = -1
  for (let y = best.minY; y < best.minY + topRowsCount; y += 1) {
    for (let x = best.minX; x <= best.maxX; x += 1) {
      if (mask[y * stripW + x]) {
        if (x < topMinX) topMinX = x
        if (x > topMaxX) topMaxX = x
      }
    }
  }
  if (topMaxX < 0) return null
  return (topMaxX - topMinX + 1) / best.w < 0.55 ? 'h' : 'a'
}

function rotatePlacement(placement) {
  const expanded = expandPlacement(placement)
  const rotated = []
  for (let r = 7; r >= 0; r -= 1) {
    let row = ''
    for (let f = 7; f >= 0; f -= 1) row += expanded[r][f]
    rotated.push(row.replace(/1+/g, (m) => String(m.length)))
  }
  return rotated.join('/')
}

function expandPlacement(placement) {
  return placement.split('/').map((rank) => rank.replace(/[1-8]/g, (d) => '1'.repeat(Number(d))))
}

// --- Image loading ----------------------------------------------------------

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    const url = URL.createObjectURL(file)
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not load the screenshot image.'))
    }
    image.src = url
  })
}