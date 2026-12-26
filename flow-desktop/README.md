# Flow desktop

Flow (the kanban board with the floating pin) as an installable Windows program. The design is in `../DESIGN.md`, and section 14 covers the desktop program.

## Install on a PC

Run `dist/Flow-Setup-<version>.exe`. The installer isn't code-signed, so the first time Windows SmartScreen shows "Windows protected your PC". Click **More info**, then **Run anyway**.

Your cards are kept in `%APPDATA%\Flow\`. You can change the folder in Flow under Settings → Your cards → Change folder.

## Work on it

Needs Node.js 20 or newer.

```powershell
npm install
npm start          # build the board and run Flow from source
npm test           # parser, data, team sync and team server rules (in-memory Postgres)
npm run e2e        # drives the real program; screenshots go to test/shots/
npm run e2e:team   # two copies of Flow, leader and member, on a fake team server
npm run check:notify   # after npm run dist: a real "Team card done" notification on screen, captured to test/shots
npm run dist       # build dist/Flow-Setup-<version>.exe
```

| Path | What it is |
|---|---|
| `board/` | The board's source: `head.html` (styles), `body.html` (markup and script), `team.js` (the team UI, inlined into `body.html`'s script), `parse.html` (quick-add parser). Edit these files. |
| `app/Flow.html`, `app/parse.js` | Built from `board/` by `npm run board`. Don't edit them by hand. |
| `app/pin.*`, `app/card.*`, `app/quickadd.*`, `app/ui.css` | The pin, the card beside it, and the quick-add box |
| `src/main.js` | The program: windows, tray, shortcut, reminders, the `flow://` address the board talks to |
| `src/store.js` | The data: `tasks.json`, the pin's action queue, today's list, reminders, backups. Plain Node, tested in `test/store.test.mjs`. |
| `src/team.js` | Team sync: compares the member's team cards with the server and sends column changes as status. Tested in `test/team.test.mjs`. |
| `src/team-supabase.js`, `src/team-fake.js` | The team server: Supabase, or a JSON-file stand-in for tests (`FLOW_FAKE_TEAM=path`) |
| `../supabase/schema.sql` | The server's tables and row-level security, tested in `test/schema.test.mjs` |
| `tools/make-icon.js` | Draws `build/icon.ico` and `app/icon.ico` (`npm run icon`) |

To release a new version:

1. Raise `version` in `package.json` and `package-lock.json`, and add the changes to `../CHANGELOG.md`.
2. Push a tag with the same number, like `v1.3.1`. The **Release** workflow tests Flow, builds the installer on Windows and attaches it to a draft release.
3. Download the draft's installer, try it, then publish the draft. Installed copies of Flow update themselves from it.
