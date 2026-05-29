---
sessionId: session-260519-121410-1rlx
---

# Requirements

### Overview & Goals
Build a browser-based chess analysis tool in the existing React + Vite app, replacing the starter screen with a chess.com-like PGN analysis workflow.

### In Scope
- Import a chess game from PGN via paste and/or file upload.
- Parse the PGN into replayable moves and board positions.
- Render an 8x8 board with simple text piece letters/symbols instead of image assets.
- Provide a move browser with direct move selection and previous/next navigation.
- Integrate Stockfish analysis in the browser.
- For each move, compare the played move against Stockfish’s top 3 candidate moves.
- Compute overall accuracy separately for White and Black.
- Mark particularly bad moves in red in the move browser.
- Show analysis progress and validation errors for invalid PGNs.

### Out of Scope
- User accounts, saved games, cloud sync, or server-side analysis.
- Full chess.com feature parity such as coach explanations, opening explorer, arrows, or piece-image themes.
- Interactive move entry on the board; the first version focuses on imported PGN playback and analysis.

### Functional Requirements
- A user can paste or upload PGN and start analysis without leaving the page.
- The board updates to the selected position as the user browses moves.
- The move browser shows move numbers, SAN moves, selected move state, and red styling for mistakes/blunders.
- The analysis panel shows:
  - White and Black overall accuracy.
  - The move actually played.
  - Stockfish’s best 3 moves for the pre-move position.
  - Evaluation and centipawn-loss-style comparison for the selected move.
- The UI remains responsive while Stockfish runs by using a Web Worker or static worker asset.
- Invalid PGN input displays a clear error instead of crashing the React app.

# Technical Design

### Current Implementation
- The project is a minimal React 19 + Vite app.
- `src/main.jsx` mounts `App` inside `StrictMode` and imports `src/index.css`.
- `src/App.jsx` currently contains the Vite starter UI with local counter state and starter assets.
- `src/App.css` and `src/index.css` contain starter styles and CSS variables.
- `package.json` currently has only `react` and `react-dom` as runtime dependencies; there are no chess-specific libraries, services, or tests.

### Key Decisions
- **Client-only app:** keep all parsing, board reconstruction, and analysis in the browser to fit the current Vite project and avoid introducing a backend.
- **Use `chess.js`:** rely on a proven library for PGN parsing, legal move application, FEN snapshots, SAN handling, and board reconstruction instead of implementing chess rules manually.
- **Run Stockfish off the UI thread:** add a browser-compatible Stockfish package or static worker asset and wrap it behind `src/lib/stockfishClient.js`.
- **Depth-limited `MultiPV 3` analysis:** set Stockfish `MultiPV` to `3` and analyze each pre-move position to a fixed depth for predictable browser performance.
- **Heuristic accuracy scoring:** compute a practical chess.com-style approximation from centipawn loss rather than trying to exactly reproduce chess.com’s private accuracy algorithm.
- **Simple board rendering:** use an 8x8 CSS grid and text letters/symbols (`P`, `N`, `B`, `R`, `Q`, `K` / lowercase for black) as requested.

### Proposed File Changes
- Modify `package.json` / `package-lock.json`
  - Add `chess.js`.
  - Add or vendor a browser-compatible Stockfish worker asset/package.
- Replace `src/App.jsx`
  - Remove starter content and own top-level state for PGN input, parsed game, selected ply, analysis status, analysis results, and errors.
  - Compose the page from dedicated importer, board, move browser, and analysis panel components.
- Replace `src/App.css`
  - Add analyzer layout, board grid, move list, quality colors, panels, progress indicators, and responsive styling.
- Update `src/index.css` only where global app sizing/theme cleanup is needed.
- Add `src/lib/chessGame.js`
  - PGN parsing, move extraction, FEN-before/FEN-after generation, UCI/SAN helpers, and board-array conversion.
- Add `src/lib/stockfishClient.js`
  - Stockfish worker lifecycle, UCI initialization, command handling, `MultiPV` output parsing, cancellation/reset support, and normalized analysis results.
- Add `src/lib/analysis.js`
  - Sequential game analysis, score normalization, centipawn loss, move classification, bad-move thresholds, and White/Black accuracy aggregation.
- Add `src/components/PgnImporter.jsx`
  - Textarea/file input, analyze button, and validation/error display.
- Add `src/components/ChessBoard.jsx`
  - Letter-based board rendering for the selected position.
- Add `src/components/MoveBrowser.jsx`
  - Move list, selected-ply navigation, previous/next controls, and quality color styling.
- Add `src/components/AnalysisPanel.jsx`
  - Accuracy summary, top 3 engine moves, played move comparison, and selected move details.

### Data Contracts
```js
// Parsed move generated from PGN + chess.js
{
  ply: 1,
  moveNumber: 1,
  color: 'w',
  san: 'e4',
  uci: 'e2e4',
  fenBefore: '...',
  fenAfter: '...'
}

// Stockfish result for a pre-move position
{
  fen: '...',
  depth: 12,
  lines: [
    { rank: 1, moveUci: 'e2e4', moveSan: 'e4', scoreCp: 32, mate: null, pv: ['e2e4', 'e7e5'] },
    { rank: 2, moveUci: 'd2d4', moveSan: 'd4', scoreCp: 25, mate: null, pv: ['d2d4'] },
    { rank: 3, moveUci: 'g1f3', moveSan: 'Nf3', scoreCp: 18, mate: null, pv: ['g1f3'] }
  ]
}

// UI-ready move analysis
{
  ply: 1,
  playedSan: 'e4',
  bestMoves: [],
  evalBeforeCp: 32,
  evalAfterCp: 25,
  centipawnLoss: 7,
  classification: 'best' // best | good | inaccuracy | mistake | blunder
}
```

### Analysis Flow
```mermaid
graph TD
  App[App.jsx] --> Importer[PgnImporter]
  Importer --> Game[chessGame.js]
  App --> Analyzer[analysis.js]
  Analyzer --> Engine[stockfishClient.js]
  Engine --> Worker[Stockfish Web Worker]
  Analyzer --> App
  App --> Board[ChessBoard]
  App --> Browser[MoveBrowser]
  App --> Panel[AnalysisPanel]
  Browser --> App
```

### Risks & Mitigations
- **Stockfish packaging differs across browser builds:** isolate Worker creation inside `stockfishClient.js`, with the option to serve a static worker from `public/` if the package cannot be imported directly by Vite.
- **Long games can be slow:** analyze sequentially, show progress, and support cancellation/reset by terminating the current worker.
- **Score orientation and mate scores are easy to mishandle:** normalize all scores from the moving side’s perspective in `analysis.js` and treat mate values as bounded high-impact scores for classification.
- **PGNs may contain comments, metadata, or variations:** rely on `chess.js` where supported and surface validation errors for unsupported/invalid input.

# Testing

### Validation Approach
Use automated project checks plus manual browser validation with representative PGNs. The current project has no test runner configured, so validation will focus on `npm run lint`, `npm run build`, and browser smoke tests unless a lightweight test setup is introduced during implementation.

### Key Scenarios
- Import a valid short PGN and verify all moves appear in the move browser.
- Select moves and use previous/next controls; verify the board updates to the correct position.
- Run Stockfish analysis and verify progress updates, top 3 candidate moves, played move comparison, and White/Black accuracy values.
- Verify mistakes/blunders receive red styling in the move browser.
- Paste an invalid PGN and verify a clear error is displayed without crashing the app.

### Edge Cases
- Games ending in checkmate or resignation.
- Promotions, castling, en passant, checks, and captures.
- PGNs with headers, comments, or line breaks.
- Long games where analysis should remain cancellable/resettable.

# Delivery Steps

###   Step 1: Build PGN parsing and game-state model
The app can parse a PGN into replayable moves and board positions.

- Add `chess.js` as the chess rules and PGN parsing dependency.
- Create `src/lib/chessGame.js` for PGN loading, move extraction, FEN snapshots, SAN/UCI conversion, and board-array conversion.
- Replace starter-only state in `src/App.jsx` with state for PGN text, parsed game data, selected ply, and validation errors.
- Add invalid-PGN handling so parsing failures are shown to the user instead of throwing uncaught errors.

###   Step 2: Create the chess analyzer UI shell
The Vite starter screen is replaced by a responsive chess-analysis interface.

- Replace the current `src/App.jsx` starter markup with the analyzer layout.
- Add `src/components/PgnImporter.jsx` for PGN paste/upload and analysis controls.
- Add `src/components/ChessBoard.jsx` to render an 8x8 board using piece letters/symbols from the selected position.
- Update `src/App.css` and, where needed, `src/index.css` for the board grid, app layout, controls, and responsive behavior.

###   Step 3: Implement move browsing and board synchronization
Users can navigate through the imported game and see each move reflected on the board.

- Add `src/components/MoveBrowser.jsx` for the move list, current selection, and previous/next controls.
- Wire move selection in `App.jsx` so selecting a ply updates the displayed board position.
- Display basic move metadata such as move number, side, SAN, and current position.
- Reserve quality CSS classes so later analysis results can decorate the same move list.

###   Step 4: Integrate Stockfish analysis pipeline
The app can evaluate each move with Stockfish and collect the top 3 candidate moves.

- Add a browser-compatible Stockfish Worker asset/package and isolate it behind `src/lib/stockfishClient.js`.
- Implement UCI initialization, `MultiPV 3`, position analysis by FEN, depth-limited `go`, and best-line parsing.
- Add `src/lib/analysis.js` to orchestrate sequential move analysis and report progress back to `App.jsx`.
- Add cancellation/reset handling by terminating or recreating the worker when a new PGN analysis starts.

###   Step 5: Add accuracy scoring and analysis presentation
Analysis results show accuracy, best moves, played move comparison, and red-highlighted bad moves.

- Implement centipawn-loss calculation, score normalization, mate-score handling, and move classification in `src/lib/analysis.js`.
- Compute separate overall accuracy values for White and Black.
- Add `src/components/AnalysisPanel.jsx` to show accuracy totals, the selected move’s top 3 engine choices, and the played move evaluation.
- Apply red styling in `MoveBrowser.jsx` / `src/App.css` for mistakes and blunders.
- Validate the feature with representative valid/invalid PGNs and run `npm run lint` plus `npm run build`.