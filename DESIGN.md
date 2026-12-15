# Flow — to-do app design spec (v2, kanban board)

A personal to-do app that runs on your laptop: one HTML file for the app, plus a small floating pin that stays on your screen for quick access. The app is a kanban board (the first design you picked) in dark glass with a soft glow and a light-mode toggle. It is built for daily use: fast to capture, clear about what's due, easy to reorganize.

## 1. Design principles

1. **Capture in 2 seconds.** One input at the top, always one key away (`N`). Type naturally and the app fills in the date, time, project, priority and repeat.
2. **The board is home.** Everything lives on one board of columns. The other views (Week, Focus, Stats, Archive) are other ways of looking at the same cards.
3. **Drag anything anywhere.** Move between columns, swimlanes and days, and reorder cards and subtasks, all by dragging. Every drag also has a keyboard path.
4. **Forgiving.** Every destructive action has Undo (toast + `Ctrl+Z`). Nothing asks "are you sure?". Clearing finished cards archives them; it never deletes them.
5. **Glow is a signal, not decoration.** On the work surface, glow only marks column colours, priority, drop targets and the running timer. Card text always sits on a solid-enough surface to read easily.

## 2. Layout

```
+--------------------------------------------------------------------------+
| (logo) Good afternoon            [● timer 12:04 ‖] [Search /] (◔ 2/5) ⌨ ⚙ ☾ |
|        Tuesday 8 December · 3 cards left for today                        |
| [+ Add a card… “Call Sara tomorrow 5pm #work !1”] [Low|Med|High] [date] [Add] |
|   chips: Tomorrow ×  17:00 ×  Work ×  High priority ×                     |
| [● All projects ▾] [Board|Week|Focus|Stats|Archive]   All High Today Overdue [Lanes ▾] |
| (wrap-up banner after your wrap-up time)                                  |
| +-----------+ +-------------+ +-----------+ +---+                         |
| | ● To Do 3 | | ● In Prog 2 | | ● Done  4 | | + |  ← add column           |
| | card      | | card        | | card      | |   |                         |
| | + Add card| | + Add card  | | + Add card| |   |                         |
| +-----------+ +-------------+ +-----------+ +---+                         |
+--------------------------------------------------------------------------+
                                     card detail panel slides in on the right →
```

- **Header:** greeting, date and what's left today, the running timer (click it to open that card), search, today's progress ring (finished today out of finished plus still due), shortcuts, settings, light/dark.
- **Project switcher:** All projects, each project, No project. The menu also creates, renames, recolours and deletes projects (deleting keeps the cards, with no project).
- **Narrow window (< 1000px):** header and toolbar wrap; the board scrolls sideways.

### Views

| View | Shows |
|---|---|
| Board | Your columns. Optional swimlanes by **Project** or **Priority**: each lane is a row, and dropping a card in a lane sets its project or priority. |
| Week | "No date" plus 7 day columns from your week start, with ‹ › to change weeks. Overdue cards sit in today's column. Drop a card on a day to schedule it. |
| Focus | A big timer for the card you're timing, then today's work: **In progress** (cards past the first column) and **Up next today** (first-column cards due today or overdue). |
| Stats | Done today, done this week, current and best streak, focus time this week, overdue; a 14-day chart of finished cards; open cards by project and cards by column. |
| Profile (1.2) | The round button at the top right. Your name and photo (`db.profile` in `tasks.json`: a 128 px JPEG; from 1.3 a 64 px copy goes to the team as `members.avatar`, at most 20 000 characters, read again only when `avatar_v` changes; a server without those columns just doesn't share photos), team and role, cards finished, this week, streak, focus this month, the last 7 days, busiest weekday, top project, on-time rate. Renaming yourself in a team renames you on the server too (`members rename themselves`). Code: `board/profile.js`. |
| Member card (1.2, leader) | Click a name in the Team view: their To do / In progress / Done, overdue cards, on-time rate (dated cards finished by their date), finished per week for four weeks, when they joined and the last card change; Assign a card and Remove. Opening one loads every finished card (as **Show cards finished earlier** does). |
| Archive | Cleared and archived cards, grouped by day, searchable. Restore or delete forever. |

Search and the project switcher apply to every view. The filter chips (All, High priority, Today, Overdue) apply to Board and Week.

## 3. Columns

- Start with **To Do**, **In Progress**, **Done**. Add columns with the **+** at the end (new ones go before Done).
- Each column's ••• menu: Rename (or double-click the name), Colour, **Card limit** (the count turns red past it, and moving a card in warns you), Move left / right, Delete. Deleting moves its cards to the column on its left.
- **Done** is special: dropping a card there completes it (confetti, and the next copy of a repeating card appears in the first column). It can't be deleted. **Clear** files its finished cards into the Archive.

## 4. Card anatomy

`(check) Title` then pills: `Priority · Due date and time · Project · repeat icon · notes icon · subtasks 2/5 with a mini bar · ▶ time spent / estimate`

- The coloured stripe on the left is the priority (High red, Medium amber, Low green, none faint).
- Pills are buttons: click priority to cycle it, click the date to pick one, click ▶ to start the focus timer. Empty pills (Priority, Date, ▶) appear on hover.
- Click a card to open the panel; double-click the title to rename it inline; the trash icon deletes with Undo.

**Detail panel:** title; Column, Project (with "+ New project"), Due date and time, Priority, Repeat, Estimate (15m to 4h); the focus timer with Start / Pause / Reset; Subtasks with a progress bar (Enter adds, drag the handle to reorder, Backspace on an empty one deletes it; ticking the last one offers to finish the card); Notes, whose links show as clickable chips; Archive and Delete. Esc or × closes it; clicking empty board space closes it too.

## 5. Focus timer

- One timer runs at a time. Starting one pauses the other; starting it on a card in the first column moves the card to the next column.
- The time is added to the card's "spent" when you pause, finish or archive it, and each session is logged for Stats.
- When the estimate is reached you get a toast and a notification. The timer keeps running across reloads, because it is saved with your cards.

## 6. Smart quick-add grammar

Type, and recognized parts turn into chips under the input as you go. Click a chip's × to keep the words as plain text instead. New cards go to the top of the first column (or the bottom of a column when added from its "+ Add a card").

| You type | Becomes |
|---|---|
| `today`, `tomorrow`, `mon`…`sun`, `next week`, `dec 12`, `12/12`, Arabic `بكرة`, `اليوم` | Due date |
| `10am`, `6:30pm`, `18:00`, `الساعة ٥` | Due time + reminder at that time |
| `#work` | Project (created if new) |
| `!1` `!2` `!3`, or `!high` `!med` `!low` | Priority (otherwise the Low / Medium / High picker, default Medium) |
| `every day`, `every week`, `every monday`, `every month`, `weekdays` | Repeat |

The date picker next to the input is used when the text has no date. With a project selected in the switcher, new cards go into that project.

## 7. Drag and drop rules

| Drag a card onto… | Result |
|---|---|
| Another spot in its column | Reorder |
| Another column (anywhere on it, header and footer included) | Move; Done completes it, leaving Done reopens it |
| A swimlane cell | Move column and set that lane's project or priority |
| A day in Week | Reschedule (keeps the time); "No date" removes the date |
| A subtask's handle (in the panel) | Reorder subtasks |

Feedback while dragging: the card lifts and tilts with movement, a dashed slot opens where it will land, other cards slide out of the way, the target column glows. Edges auto-scroll both ways. `Esc` cancels. Works with mouse, touchpad and touch (long-press on touch).

## 8. Keyboard

| Key | Action |
|---|---|
| `N` | New card (focus quick-add) |
| `/` | Search |
| `↑ ↓ ← →` | Move between cards |
| `Enter` | Open the card · `Space` complete or reopen |
| `Alt+← →` | Move the card to the previous / next column |
| `Alt+↑ ↓` | Move the card up / down |
| `1` `2` `3` `0` | High / medium / low / no priority |
| `T` | Start or pause the focus timer |
| `Delete` | Delete the card (Undo in the toast) |
| `Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z` | Undo / redo |
| `Esc` | Close menu, then panel |
| `?` | Shortcut cheat sheet |

## 9. Daily wrap-up

After the wrap-up time (Settings, default 17:30; clear it to turn it off) a banner shows how many cards you finished today and offers **Move N to tomorrow** for open cards due today or earlier. Dismissing it hides it until tomorrow. The pin shows the same wrap-up, even when Flow is closed.

## 10. Visual system

| Token | Dark | Light |
|---|---|---|
| Background | `#0A0B12` with 3 slow blurred glows (violet, blue, pink) and a fading dot grid | `#EEF0F8`, same glows softer |
| Column | white 3.5% glass, 20px blur, glow of the column colour at the top | white 55% glass |
| Card | `#1A1C2C` at 78%, priority stripe | white 95% |
| Text / muted / faint | `#ECEDF7` / `#9195B4` / `#5E6283` | `#161933` / `#5F6589` / `#9BA0BF` |
| Accent | `#8B7BFF` → `#38BDF8` gradient | `#6A57FF` → `#0EA5E9` |
| Priority | High `#FF5D7D`, Medium `#FFB340`, Low `#34D399` | same |
| Font | Segoe UI Variable, system fallback | |
| Radius | 12 controls · 15 cards · 22 columns | |
| Motion | 200ms UI, 220ms FLIP slides, card enter/leave; all off with "reduce motion" | |

Dark is the default. The light/dark choice is saved with your cards, so it follows you between windows.

## 11. Data

- Saved automatically on every change, to `tasks.json` next to the app (through the pin helper). Opening `Flow.html` straight from disk (no pin) uses that browser's own storage; move cards between the two with Export / Import in Settings.
- `tasks.json` holds `tasks`, `columns`, `projects`, `settings`, `timer`, `focusLog` and `opSeq`. Each task has `col` (its column) and still has `done`, kept equal to "is in the Done column", so the pin keeps working.
- Older Flow data upgrades itself on first open: finished tasks go to Done, the rest to To Do; the old intro tasks are replaced by board example cards.
- If the pin stops while Flow is open, changes are kept in the browser and written to `tasks.json` as soon as the pin is back.
- The pin never edits tasks itself. A tick, quick-add or "move to tomorrow" on the pin is queued in `pending-ops.json`; Flow applies it with its own rules, saves, and the queue clears. Two Flow windows stay in sync live; replacing `tasks.json` on disk (e.g. restoring a backup) shows up in Flow right away.
- The pin keeps a copy of `tasks.json` for each of the last 14 days in `backups/`, plus `tasks.json.bak`.
- The local server only answers `localhost` and needs a per-install token that only the served page gets, so other websites can't read or change your tasks.
- Out of scope: sync between devices, sharing, attachments.

## 12. Floating pin

A small always-on-top bubble on your screen edge: the fastest way into Flow from whatever you're doing.

| Action | Result |
|---|---|
| Click | Open Flow in its own window (no tabs or address bar), or bring it to the front. Click again to hide it. |
| Hover (0.4s) | Slides out and peeks at Today: next 3 cards, tick them done right there, + Add, Open Flow |
| `Ctrl+Alt+Space` (anywhere) or + | One-line quick-add with the same smart parsing. If another app owns that shortcut, the pin uses `Ctrl+Alt+N`, then `Ctrl+Shift+Space` (the menu shows which). |
| Drag | Move it; snaps to the nearest screen edge and remembers the spot |
| Right-click | Open Flow, Quick add, Hide for 1 hour, Start with Windows, Show badge, Quit |
| Reminder due | Pin pulses amber and shows a card: Done / Snooze / Open |

- **Resting look:** 54px gradient bubble, half tucked into the edge, badge with cards left today (red if anything is overdue). Archived cards never show on the pin.
- **How it runs:** a small PowerShell + WPF helper, so nothing to install. It draws the pin, keeps `tasks.json`, serves the app locally to Edge in app-window mode, and fires reminders.
- Starting it: double-click `Start Flow.cmd`. **Start with Windows** is off until you turn it on from the right-click menu.

## 13. Files you get (PowerShell version; the desktop program is section 14)

```
Flow/
  Flow.html          the app
  Flow Pin.ps1       the pin helper
  Start Flow.cmd     double-click to start the pin (and open Flow)
  tasks.json         your cards (created on first run)
  pending-ops.json   things done on the pin that Flow hasn't applied yet
  pin.json           pin position, settings, reminder marks, access token
  backups/           tasks-YYYY-MM-DD.json, last 14 days
  tests/             node tests for the quick-add parser
```
Flow opens in its own Edge (or Chrome) app window with a separate profile in `%LOCALAPPDATA%\FlowPin`, which is how the pin finds, shows and hides it. The pin's log is there too.

## 14. Desktop program (Windows)

Flow as a real program you install on any Windows 10 or 11 PC: `Flow-Setup-1.0.0.exe`. It replaces the PowerShell pin and Edge window, and needs nothing else installed.

**Install.** A normal setup wizard that installs for the current user (no admin). You can change the install folder. It adds Start menu and desktop shortcuts and offers to start Flow when it finishes. You uninstall it from Windows Settings → Apps, and your cards stay. The installer isn't code-signed, so on a new PC Windows SmartScreen says "Windows protected your PC": click **More info → Run anyway**.

**One program, several windows.**

| Part | What it is |
|---|---|
| Board | The Flow board (sections 1 to 11) in its own window, which remembers its size and position. Closing it hides it: Flow keeps running in the tray and on the pin. |
| Pin | The floating bubble (section 12), drawn by the program itself. It has the same peek, reminder, wrap-up and toast cards, and the same drag-to-edge. |
| Quick add | The same one-line box, with live chips for date, time, #project and priority as you type. |
| Tray icon | Click to show or hide the board. Its menu has Open Flow, Quick add, Show pin, Start with Windows and Quit. |

- **Opening Flow again** (shortcut, Start menu) brings the running board to the front; there is only ever one copy running.
- **Start with Windows**: off until you turn it on (pin or tray menu). When it's on, Flow starts quietly at sign-in with just the pin and tray; the board opens on first click.
- **Quick-add shortcut** from anywhere: `Ctrl+Alt+Space`, or `Ctrl+Alt+N` / `Ctrl+Shift+Space` if another app owns it. Settings shows which one is in use.

**Data.**
- Cards are kept in `%APPDATA%\Flow\` by default: `tasks.json`, `pending-ops.json` and `backups/` (14 days). The file formats are the same as section 11, so a `tasks.json` from the PowerShell version can be copied straight in.
- **Settings → Data folder → Change…** points Flow at another folder, such as OneDrive, to use the same cards on several PCs (one PC at a time). If the folder already holds Flow cards, Flow asks whether to use those or replace them with yours. Otherwise it copies yours there.
- Window size, pin position and reminder marks live in `%APPDATA%\Flow\config.json` and are never synced.
- The board reaches its data through a private `flow://` address inside the program. No network port is opened.

**Out of scope for 1.0:** auto-update (added in 1.2), code signing, Mac and Linux, ARM64 builds (x64 runs on ARM PCs through Windows emulation).

**Updates (1.2).** `src/updater.js` wraps electron-updater with the GitHub releases of `ashohdy/flow-todo` as the source. The installed Flow checks 15 seconds after start and every 6 hours, downloads in the background, and installs when Flow quits; Settings → Updates shows the state and offers **Restart to update**. A copy run from source never checks (`FLOW_NO_UPDATES` turns it off in an installed one). Each release must carry `latest.yml` and the `.blockmap` next to the installer, all three from `dist/`.

## 15. Alarms (1.1)

Three kinds of alarm. All of them go off on the pin (or as a Windows notification when the pin is off), with a sound, while Flow is running.

| Kind | Where you set it | Goes off |
|---|---|---|
| **Before the due time** | Card panel → Reminders: chips for *At due time*, *5 min*, *15 min*, *1 hour* and *1 day before*. Any mix. | At each chosen offset before the card's due date and time. A card needs a time first. A new card with a time gets *At due time* (as before). |
| **Custom alarm times** | Card panel → Reminders → *+ Add alarm*: any date and time, as many as you like. | At each exact time, even if the card has no due date. |
| **Routine alarms** | Header bell → Alarms → *Routine alarms*: a label, a time and the days (e.g. "Stand-up", 09:00, Sun–Thu). Each one can be switched off. | On those days at that time. Not tied to a card. |

- No card alarm goes off for a finished or archived card.
- An alarm missed by more than an hour (because Flow wasn't running) doesn't pop up later. The red overdue badge already shows the card.
- The pin card says what the alarm is: *Reminder · 17:00*, *In 15 min · 17:00*, *Alarm · Tue 09:00*, or the routine's label. Card alarms offer Done / Snooze 10 min / Open, and routine alarms offer Dismiss / Snooze 10 min.
- Cards with alarms beyond *At due time* show a bell pill. Hover it to see the next alarm.
- The header bell opens the **Alarms** dialog: *Coming up* (the next alarms in the coming 7 days, from cards and routines) and *Routine alarms*.
- Data: `task.alerts` (minutes before: 0, 5, 15, 60, 1440), `task.alarms` (`[{id, at: "YYYY-MM-DDTHH:MM"}]`), `db.routines` (`[{id, label, time, days: [0–6], on}]`). Older cards get `alerts: [0]` if they have a time.

## 16. Team (1.1)

A team leader assigns cards to team members, and each member's cards appear on their own board.

**Server.** The team's cards live in a free Supabase project (a hosted database with logins at supabase.com). Nothing is installed on anyone's PC. The leader creates the project once in the browser and pastes `supabase/schema.sql` into its SQL editor; [docs/TEAM-SETUP.md](docs/TEAM-SETUP.md) walks through it. The server itself enforces who may do what (row-level security), not just the app.

**Joining.**
- The leader opens Settings → Team → **Create a team** and enters the project's URL and public key, a team name, their name, email and a password. Flow then shows a **team code** to share.
- Members choose Settings → Team → **Join a team**, then paste the team code and enter their name, email and a password.
- One team per Flow install. Signing in again on another PC uses the same email and password.

| | Leader | Member |
|---|---|---|
| See cards | All the team's cards, in the **Team** view | Only cards assigned to them, on their board |
| Create, edit, reassign, delete | Yes | No: title, notes, date and priority are read-only for them |
| Move between columns, finish | Their own cards | Their own cards. The leader sees the status change live. |
| Remove members, new team code | Yes | No. A member can leave. |

**On a member's board.**
- An assigned card arrives in the first column, in a project named after the team, with an "From ‹leader›" pill.
- Moving it updates its status for the leader: the first column means *To do*, Done means *Done*, and any other column means *In progress*.
- Alarms, subtasks and the focus timer on it are the member's own and stay on their PC.
- If the leader deletes or reassigns the card, it leaves the member's board.
- Assigned cards are saved in `tasks.json` like any card, so they show offline and on the pin. Status changes made offline are sent when Flow is back online.

**Team view (leader).**
- One row per member with their cards, shown as *To do / In progress / Done*.
- An **Assign** box at the top: quick-add text plus a member picker. `@name` in the text also picks the member, e.g. `Prepare report friday @omar !1`.
- Click a card to edit, reassign or delete it.

**Security.**
- The team code holds the project URL, the public key (safe to share by design) and an invite code. The leader can replace the invite code at any time.
- Each person's login session is stored encrypted with Windows' own data protection.
- Flow never sees or stores the project's secret (service) key.

**How it stays in step.** Flow compares instead of replaying a log, so being offline, an undo on the board or a missed live update all fix themselves:
- **Server to board:** when the member's assigned cards differ from the team cards in `tasks.json`, the app queues one `{op:'team'}` for the board to apply (add, update, remove).
- **Board to server:** when a team card's column means a different status than the server has, the app sends it.
- **When it checks:** on live updates from the server (new and changed rows only), every 30 seconds, and when a team card changes column or the board falls out of step. Supabase can't filter or RLS-check live DELETE events, so Flow doesn't listen for them; instead the leader's Delete marks the card (`deleted_at`, an UPDATE that arrives live) and the leader's next delete erases cards marked over a day before.
- **Sign in and sign out:** *Sign out* forgets the team on this PC and takes its cards off the board (an op with `why:'signedout'`), but keeps the membership on the server. *Sign in* takes a team code (only its server address is used, so an old code works) or the project URL and key, signs in without ever creating an account, and finds the account's team with `members` (one team per project).
- **Signed out by the server:** only when the server refuses the saved sign-in. Starting offline is not signed out. The state lasts for the run and is never saved. Signing in again must use the account that joined.
- **Reading:** a member's cards are read in pages with no cap, because a card missing from the list would be taken off their board. The leader's Team view reads open cards plus those done in the last 14 days, and shows a week of them; **Show cards finished earlier** reads and shows all of them for the rest of the run.
- **Locked cards:** a team card is read-only only while this PC is in that card's team.
- **One team per project,** enforced by `create_team`. The Join form shows the server a team code points to, with a warning when it isn't `*.supabase.co`.
- **Finish notices (1.3):** the leader's Flow keeps `seenDone` (the latest `done_at` it has seen) in its team settings; each check reports members' cards finished after it as a Windows notification, once, including those finished while Flow was closed. The first look only sets the mark. `notify: false` turns it off.
- **Leaving:** the leader can't leave their own team. A member who can't reach the server stays in the team. Removing a member, or a member leaving, keeps their cards on the server with no assignee (`on delete set null (assignee)`); the Team view lists them under **Unassigned** for the leader to hand on. Running `schema.sql` again brings a 1.1 project up to date in place.
- **Code:** `src/team.js`, `src/team-supabase.js`, `supabase/schema.sql`, with tests in `test/team.test.mjs`, `test/schema.test.mjs` and `test/e2e-team.mjs`.
