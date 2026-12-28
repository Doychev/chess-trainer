# Chess trainer

Practise chess with the positions from your own games. Works in the browser, on a phone or a computer, with nothing to install.

- Import games from Lichess or Chess.com
- See your ten most played openings, with scores
- Practise them against the replies you really face, with Stockfish checking every move
- Tap ? to see the idea behind a move, and add your own note
- Ask "what if" to try other replies
- See how your training goes and whether your openings improve in real games
- Save lines and repeat them until you know them by heart
- Replay endgames you spoiled, with the time you had left on your clock

## Files

There is no build step: it is a static site.

| File | What it is |
| --- | --- |
| `index.html` | Screens and styles |
| `app.js` | The trainer |
| `explain.js` | Works out the idea behind a move |
| `endgame.js` | The endgame trainer. Positions with seven pieces or fewer are checked with the [Lichess tablebase](https://tablebase.lichess.ovh) |
| `progress.js` | Training log and opening progress |
| `starter.js` | Openings shown before any games are imported |
| `chess.js` | [chess.js](https://github.com/jhlywa/chess.js) 1.4.0 (BSD-2-Clause) |
| `chessground.js`, `board.css` | [Chessground](https://github.com/lichess-org/chessground) 9.2.1 (GPL-3.0-or-later) |
| `sf.js`, `sf.wasm` | [Stockfish.js](https://github.com/nmrugg/stockfish.js) 18.0.8, lite single-threaded build (GPL-3.0). `sf.js` has a short loader added at the top |

To run it locally: `python3 -m http.server`, then open http://localhost:8000.

Games, saved lines and progress are kept in the browser's local storage. Nothing is sent to a server of its own. Endgame positions are looked up at Lichess.

Licence texts of the libraries are in `licenses/`. Not affiliated with Lichess or Chess.com.
