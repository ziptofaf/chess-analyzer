// Chess board screenshot recognizer for chess.com Neo theme (green + cream).
//
// Pipeline:
//   1. Detect the board by color-segmenting the chess.com square palette
//      (cream / green / yellow-highlight) and taking the bounding box.
//   2. Crop and resize the board to BOARD_PX x BOARD_PX, slice into 64 tiles.
//   3. For each tile, build a foreground mask of "non-board" pixels.
//      - Empty if foreground area is below a threshold.
//      - Otherwise, average foreground brightness picks white vs black.
//      - The mask is matched against bundled chess.com Neo piece silhouettes
//        with IoU; best match wins.
//   4. Detect orientation by king positions; rotate placement 180° if flipped.

const TILE_PX = 64
const BOARD_PX = TILE_PX * 8
const EMPTY_FOREGROUND_THRESHOLD = 0.04
const WHITE_BRIGHTNESS_THRESHOLD = 150

const PIECE_FILES = {
  K: 'wk.png', Q: 'wq.png', R: 'wr.png', B: 'wb.png', N: 'wn.png', P: 'wp.png',
  k: 'bk.png', q: 'bq.png', r: 'br.png', b: 'bb.png', n: 'bn.png', p: 'bp.png',
}

let templatesPromise = null

export async function recognizeChessPosition(file, { sideToMove = 'w' } = {}) {
  const image = await loadImage(file)
  const board = detectBoard(image)
  const templates = await loadTemplates()
  const tiles = sliceTiles(board.canvas)
  const rawPlacement = classifyBoard(tiles, templates)
  const orientation = detectOrientation(rawPlacement)
  const placement = orientation === 'black' ? rotatePlacement(rawPlacement) : rawPlacement

  return {
    placement,
    fen: `${placement} ${sideToMove} - - 0 1`,
    cropUrl: board.canvas.toDataURL('image/png'),
    bounds: board.bounds,
    orientation,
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

// Tight per-color tests for the chess.com green theme.
//   Cream (light square)         ≈ #EBECD0  -> r,g 220-250, b 180-220
//   Green (dark square)          ≈ #739552  -> g dominant, mid-bright
//   Yellow highlight on cream    ≈ #F5F691  -> r,g high, b moderate
//   Yellow highlight on green    ≈ #BCC959  -> olive, g≈r, b low
// Pure-white piece fills (~#F0F0F0) and dark outlines must NOT pass.
function isBoardColor(r, g, b) {
  if (r >= 215 && r <= 250 && g >= 215 && g <= 250 && b >= 180 && b <= 220 && r - b >= 18) return true
  if (r >= 90 && r <= 150 && g >= 130 && g <= 180 && b >= 60 && b <= 120 && g > r && g > b) return true
  if (r >= 220 && g >= 200 && b >= 60 && b <= 175 && (r + g) / 2 - b >= 55) return true
  if (r >= 165 && r <= 215 && g >= 180 && g <= 220 && b >= 60 && b <= 115 && g >= r - 5) return true
  return false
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

function loadTemplates() {
  if (!templatesPromise) {
    templatesPromise = Promise.all(
      Object.entries(PIECE_FILES).map(async ([piece, filename]) => {
        const image = await loadImageFromUrl(`/pieces/${filename}`)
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

  return templatesPromise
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

function classifyBoard(tiles, templates) {
  const board = new Array(64).fill('1')
  for (const tile of tiles) {
    board[tile.rank * 8 + tile.file] = classifyTile(tile, templates)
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
  let area = 0
  let brightnessSum = 0

  for (let i = 0; i < mask.length; i += 1) {
    const r = tile.data[i * 4]
    const g = tile.data[i * 4 + 1]
    const b = tile.data[i * 4 + 2]
    if (!isBoardColor(r, g, b)) {
      mask[i] = 1
      area += 1
      brightnessSum += (r + g + b) / 3
    }
  }

  if (area < TILE_PX * TILE_PX * EMPTY_FOREGROUND_THRESHOLD) return '1'

  const averageBrightness = brightnessSum / area
  const candidates = averageBrightness > WHITE_BRIGHTNESS_THRESHOLD ? 'KQRBNP' : 'kqrbnp'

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

  return bestPiece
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

// --- Orientation -----------------------------------------------------------

function detectOrientation(placement) {
  const ranks = expandPlacement(placement)
  let whiteKingRank = -1
  let blackKingRank = -1
  let whiteTopCount = 0
  let blackTopCount = 0

  for (let r = 0; r < 8; r += 1) {
    for (const piece of ranks[r]) {
      if (piece === 'K') whiteKingRank = r
      if (piece === 'k') blackKingRank = r
      if (r < 4) {
        if (/[KQRBNP]/.test(piece)) whiteTopCount += 1
        if (/[kqrbnp]/.test(piece)) blackTopCount += 1
      }
    }
  }

  if (whiteKingRank !== -1 && blackKingRank !== -1) {
    return whiteKingRank < blackKingRank ? 'black' : 'white'
  }
  return whiteTopCount > blackTopCount ? 'black' : 'white'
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