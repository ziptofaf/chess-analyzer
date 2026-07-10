import bishopMarkup from '../assets/pieces/custom/bishop.svg?raw'
import kingMarkup from '../assets/pieces/custom/king.svg?raw'
import knightMarkup from '../assets/pieces/custom/knight.svg?raw'
import pawnMarkup from '../assets/pieces/custom/pawn.svg?raw'
import queenMarkup from '../assets/pieces/custom/queen.svg?raw'
import rookMarkup from '../assets/pieces/custom/rook.svg?raw'

const PIECE_NAMES = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
}

const PIECE_MARKUP = {
  p: pawnMarkup.replace(/^.*?<svg[^>]*>|<\/svg>\s*$/gs, ''),
  n: knightMarkup.replace(/^.*?<svg[^>]*>|<\/svg>\s*$/gs, ''),
  b: bishopMarkup.replace(/^.*?<svg[^>]*>|<\/svg>\s*$/gs, ''),
  r: rookMarkup.replace(/^.*?<svg[^>]*>|<\/svg>\s*$/gs, ''),
  q: queenMarkup.replace(/^.*?<svg[^>]*>|<\/svg>\s*$/gs, ''),
  k: kingMarkup.replace(/^.*?<svg[^>]*>|<\/svg>\s*$/gs, ''),
}

function ChessPiece({ type, color }) {
  const name = PIECE_NAMES[type]
  if (!name) return null

  return (
    <svg
      className={`chess-piece ${color}`}
      viewBox="0 0 100 100"
      role="img"
      aria-label={`${color === 'w' ? 'White' : 'Black'} ${name}`}
      dangerouslySetInnerHTML={{ __html: PIECE_MARKUP[type] }}
    />
  )
}

export default ChessPiece