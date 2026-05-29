---
sessionId: session-260519-120832-370z
---

# Requirements

### Overview & Goals
Create a browser-based chess analysis tool in the existing React + Vite app that can import a PGN, replay the game on an 8x8 board, evaluate every move with Stockfish, and summarize move quality in a chess.com-like way.

### In Scope
- Replace the current Vite starter UI in `src/App.jsx` / `src/App.css` with a chess analyzer interface.
- Add PGN import via a textarea and/or file upload.
- Parse the PGN into a move list and replayable board positions.
- Show an 8x8 board using text piece symbols/letters rather than piece images.
- Add a move browser with previous/next navigation and direct move selection.
- Integrate Stockfish in the browser through a Web Worker/UCI adapter.
- For each move, show:
  - the move played,
  - Stockfish’s top 3 candidate moves for the position before the move,
  - evaluation before/after the move,
  - estimated centipawn loss,
  - a move-quality label,
  - red highlighting for particularly bad moves.
- Calculate overall accuracy for White and Black across the game.

### Out of Scope
- User accounts, saved games, cloud storage, or server-side analysis.
- Full chess.com feature parity such as opening explorer, coach explanations, engine lines beyond top 3, arrows, or graphical piece sets.
- Interactive move entry on the board; the initial workflow is PGN import and analysis playback.

### Functional Requirements
- A user can paste or upload a PGN and start analysis.
- The app displays progress while Stockfish analyzes positions.
- The board updates when the selected move changes.
- The move browser marks blunders/mistakes using red styling, with the worst category emphasized most strongly.
- Top 3 best moves are shown for the currently selected position, alongside the move actually played.
- Accuracy is shown separately for both sides after analysis completes.
- Invalid PGNs produce a clear validation message without crashing the app.

# Technical Design

### Current Implementation
- The project is a minimal React 19 + Vite app.
- `src/main.jsx` mounts `App` inside `StrictMode` and imports global styles from `src/index.css`.
- `src/App.jsx` currently contains only the Vite starter screen and a local counter state.
- `src/App.css` and `src/index.css` contain starter styles and CSS variables; there are no existing chess-specific modules, services, tests, or dependencies.
- `package.json` currently includes only `react` and `react-dom` as runtime dependencies, so chess parsing and engine integration must be added.

### Key Decisions
- **Client-only architecture:** run PGN parsing, board rendering, and engine communication in the browser to match the current Vite app and avoid adding a backend.
- **Use `chess.js` for chess rules and PGN parsing:** this avoids hand-implementing legal move generation, FEN transitions, SAN parsing, check/mate handling, and board state reconstruction.
- **Use a Stockfish Web Worker adapter:** keep engine analysis off the React UI thread and communicate using UCI commands such as `uci`, `position fen ...`, `setoption name MultiPV value 3`, and `go depth ...`.
- **Depth-limited analysis:** analyze each pre-move position at a fixed depth by default, which is predictable for a browser prototype. The implementation can expose depth as a small UI setting later if needed.
- **Text board rendering:** render pieces as letters/symbols in a CSS grid, matching the requested simple visualization without image assets.

### Proposed File Structure
- Modify `package.json` / `package-lock.json`
  - Add `chess.js`.
  - Add or vendor a browser-compatible Stockfish package/asset for Web Worker execution.
- Replace `src/App.jsx`
  - Own top-level state for imported PGN, parsed game, analysis status, selected ply, and errors.
  - Compose the analyzer UI from smaller components.
- Replace `src/App.css`
  - Add responsive layout, board grid, move browser, analysis panel, progress, and quality colors.
- Keep `src/main.jsx`
  - No expected functional changes beyond continuing to mount `App`.
- Add `src/lib/chessGame.js`
  - PGN parsing, move extraction, position reconstruction, SAN/UCI helpers, and board conversion.
- Add `src/lib/stockfishClient.js`
  - Stockfish Worker lifecycle, UCI command queueing, MultiPV parsing, and analysis result normalization.
- Add `src/lib/analysis.js`
  - Move-by-move analysis orchestration, centipawn loss calculation, move classification, and accuracy aggregation.
- Add `src/components/ChessBoard.jsx`
  - 8x8 letter-based board rendering.
- Add `src/components/PgnImporter.jsx`
  - Textarea/file input and analyze action.
- Add `src/components/MoveBrowser.jsx`
  - Move list, selected move handling, and bad-move red highlights.
- Add `src/components/AnalysisPanel.jsx`
  - Accuracy summary, best 3 moves, played move comparison, and current move details.

### Data Models / Contracts
```js
// Parsed move data generated from PGN + chess.js
{
  ply: 1,
  moveNumber: 1,
  color: 'w',
  san: 'e4',
  uci: 'e2e4',
  fenBefore: '...',
  fenAfter: '...'
}

// Engine result for the position before a played move
{
  fen: '...',
  depth: 12,
  lines: [
    { rank: 1, moveUci: 'e2e4', moveSan: 'e4', scoreCp: 32, mate: null, pv: ['e2e4', 'e7e5'] },
    { rank: 2, moveUci: 'd2d4', moveSan: 'd4', scoreCp: 25, mate: null, pv: ['d2d4'] },
    { rank: 3, moveUci: 'g1f3', moveSan: 'Nf3', scoreCp: 18, mate: null, pv: ['g1f3'] }
  ]
}

// Final per-move analysis shown in the UI
{
  ply: 1,
  playedSan: 'e4',
  bestMoves: [...],
  evalBeforeCp: 32,
  evalAfterCp: 25,
  centipawnLoss: 7,
  classification: 'best' // best | good | inaccuracy | mistake | blunder
}
```

### Analysis Approach
- Parse the PGN into ordered moves and collect `fenBefore` / `fenAfter` for each move.
- For each move:
  - ask Stockfish for `MultiPV 3` on `fenBefore`,
  - evaluate or infer the played move’s resulting score from `fenAfter`,
  - normalize scores from the side-to-move perspective,
  - calculate centipawn loss as the difference between the best engine line and the played move outcome,
  - classify large losses as red-highlighted bad moves.
- Compute side accuracy by averaging a bounded accuracy score per move, using centipawn loss to map each move to a `0–100` contribution.

### UI Layout
```mermaid
graph TD
  App[App.jsx]
  Importer[PgnImporter]
  Analyzer[analysis.js]
  Engine[stockfishClient.js Web Worker]
  Game[chessGame.js]
  Board[ChessBoard]
  Browser[MoveBrowser]
  Panel[AnalysisPanel]

  App --> Importer
  Importer --> Game
  App --> Analyzer
  Analyzer --> Engine
  Analyzer --> Game
  App --> Board
  App --> Browser
  App --> Panel
  Browser --> App
```

### Risks & Mitigations
- **Stockfish browser packaging can vary by package:** isolate it behind `stockfishClient.js` so Worker creation details do not leak into UI code.
- **Long games may take time to analyze:** show progress and analyze sequentially to keep implementation reliable; cancellation can terminate/recreate the Worker.
- **Mate scores and side-to-move score orientation are easy to mishandle:** normalize all scores in `analysis.js` and add targeted validation with known sample PGNs.
- **PGN formats may include comments, variations, or metadata:** rely on `chess.js` parsing support and surface clear errors for unsupported/invalid input.

# Testing

### Validation Approach
Validation will use automated checks where practical plus manual browser verification through Vite.

### Key Scenarios
- Import a short valid PGN and verify that all moves appear in the move browser.
- Select previous/next moves and verify the board position changes correctly.
- Run analysis and verify that:
  - progress updates,
  - each analyzed move gets top 3 candidate moves,
  - White and Black accuracy values appear,
  - bad moves receive red styling.
- Paste an invalid PGN and verify that an error message appears without breaking the app.

### Test Changes
- Add focused unit tests if a test runner is introduced during implementation, especially for pure logic in `src/lib/chessGame.js` and `src/lib/analysis.js`.
- If no test runner is added, validate with `npm run lint` and `npm run build`, plus manual PGN scenarios in the browser.

# Delivery Steps

###   Step 1: Build PGN parsing and game-state model
The app can parse a PGN into replayable moves and board positions.

- Add `chess.js` as the chess rules/parsing dependency.
- Create `src/lib/chessGame.js` for PGN loading, move extraction, FEN snapshots, SAN/UCI conversion, and board-array conversion.
- Replace starter-only state in `src/App.jsx` with state for PGN text, parsed game data, selected ply, and validation errors.
- Add invalid-PGN handling so parsing failures are shown to the user instead of throwing uncaught errors.

###   Step 2: Create the chess analyzer UI shell
The Vite starter screen is replaced by a responsive chess-analysis interface.

- Replace the current `src/App.jsx` starter markup with the analyzer layout.
- Add `src/components/PgnImporter.jsx` for PGN paste/upload and analysis controls.
- Add `src/components/ChessBoard.jsx` to render an 8x8 board using text piece letters/symbols from the selected position.
- Update `src/App.css` and, where needed, `src/index.css` for the board grid, app layout, controls, and responsive behavior.

###   Step 3: Implement move browsing and board synchronization
Users can navigate through the imported game and see each move reflected on the board.

- Add `src/components/MoveBrowser.jsx` for the move list, current selection, and previous/next controls.
- Wire move selection in `App.jsx` so selecting a ply updates the displayed board position.
- Display basic move metadata such as move number, side, SAN, and current position.
- Reserve CSS classes for later move-quality colors so analysis results can decorate the same move list.

###   Step 4: Integrate Stockfish analysis pipeline
The app can evaluate each move with Stockfish and collect top 3 candidate moves.

- Add a browser-compatible Stockfish Worker asset/package and isolate it behind `src/lib/stockfishClient.js`.
- Implement UCI initialization, `MultiPV 3`, position analysis by FEN, depth-limited `go`, and best-line parsing.
- Add `src/lib/analysis.js` to orchestrate sequential move analysis and report progress back to `App.jsx`.
- Add cancellation/reset handling by terminating or recreating the Worker when a new PGN analysis starts.

###   Step 5: Add accuracy scoring and analysis presentation
Analysis results show accuracy, best moves, played move comparison, and red-highlighted bad moves.

- Implement centipawn-loss calculation, score normalization, mate-score handling, and move classification in `src/lib/analysis.js`.
- Compute separate overall accuracy values for White and Black.
- Add `src/components/AnalysisPanel.jsx` to show accuracy totals, the selected move’s top 3 engine choices, and the played move evaluation.
- Apply red styling in `MoveBrowser.jsx` / `App.css` for mistakes and blunders.
- Validate the feature with representative valid/invalid PGNs and run `npm run lint` plus `npm run build`.