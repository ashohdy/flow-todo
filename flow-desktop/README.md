# Flow desktop

Flow (the kanban board with the floating pin) as an installable Windows program. The design is in `../DESIGN.md`, and section 14 covers the desktop program.

## Install on a PC

Run `dist/Flow-Setup-1.0.0.exe`. The installer isn't code-signed, so the first time Windows SmartScreen shows "Windows protected your PC". Click **More info**, then **Run anyway**.

Your cards are kept in `%APPDATA%\Flow\`. You can change the folder in Flow under Settings → Your cards → Change folder.

## Work on it

Needs Node.js 20 or newer.

```powershell
npm install
npm start          # build the board and run Flow from source
npm test           # quick-add parser and data tests
npm run e2e        # drives the real program; screenshots go to test/shots/
npm run dist       # build dist/Flow-Setup-<version>.exe
```

| Path | What it is |
|---|---|
| `board/` | The board's source: `head.html` (styles), `body.html` (markup and script), `parse.html` (quick-add parser). Edit these files. |
| `app/Flow.html`, `app/parse.js` | Built from `board/` by `npm run board`. Don't edit them by hand. |
| `app/pin.*`, `app/card.*`, `app/quickadd.*`, `app/ui.css` | The pin, the card beside it, and the quick-add box |
| `src/main.js` | The program: windows, tray, shortcut, reminders, the `flow://` address the board talks to |
| `src/store.js` | The data: `tasks.json`, the pin's action queue, today's list, reminders, backups. Plain Node, tested in `test/store.test.mjs`. |
| `tools/make-icon.js` | Draws `build/icon.ico` and `app/icon.ico` (`npm run icon`) |

To release a new version, raise `version` in `package.json` and run `npm run dist`.
