'use strict';
// Flow desktop: the board window, the floating pin with its cards, quick add, the tray icon,
// reminders, wrap-up and daily backups, in one program. The board page is the same Flow.html as
// before; it reaches its data through flow://app/api/..., answered here by the Store.
const { app, BrowserWindow, protocol, net, Tray, Menu, globalShortcut, ipcMain, screen, shell, dialog, nativeImage, Notification, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { Store, pruneMarks } = require('./store');
const { Team } = require('./team');
const { Updater } = require('./updater');

const APP_ID = 'com.flow.desktop';
const APP_DIR = path.join(__dirname, '..', 'app');
const PRELOAD = path.join(__dirname, 'preload.js');
const ORIGIN = 'flow://app';
// A real file (outside app.asar) so Windows notifications and the tray can read it.
const ICON = path.join(APP_DIR, 'icon.ico').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

if (process.env.FLOW_USER_DATA) app.setPath('userData', process.env.FLOW_USER_DATA);   // tests
protocol.registerSchemesAsPrivileged([{ scheme: 'flow', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
if (!app.requestSingleInstanceLock()) { app.quit(); return; }
// Windows names notifications after the Start Menu shortcut with this id. Development and test runs
// (plain electron.exe) get their own id: Electron adds an "Electron" shortcut for the program that
// sends a notification, and with the real id Windows would then label Flow's notifications "Electron".
app.setAppUserModelId(app.isPackaged ? APP_ID : `${APP_ID}.dev`);

// ---------------------------------------------------------------- config (this PC only, never synced)
const CONFIG = path.join(app.getPath('userData'), 'config.json');
const DEFAULT_DATA = app.getPath('userData');
const cfg = Object.assign({
  dataDir: '', side: 'right', y: 0.62, showBadge: true, pinOn: true, bounds: null, maximized: false, closeHint: false,
  marks: { fired: {}, snoozed: {}, wrapDay: '', backupDay: '' },
}, readJson(CONFIG));
cfg.marks = Object.assign({ fired: {}, snoozed: {}, wrapDay: '', backupDay: '' }, cfg.marks);
function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } }
let cfgTimer = 0;
function saveCfg(now = false) {
  clearTimeout(cfgTimer);
  const write = () => { try { fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 1)); } catch (e) { log(`config: ${e.message}`); } };
  if (now) write(); else cfgTimer = setTimeout(write, 500);
}
const LOG = path.join(app.getPath('userData'), 'flow.log');
function log(msg) {
  try {
    if (fs.existsSync(LOG) && fs.statSync(LOG).size > 512 * 1024) fs.renameSync(LOG, LOG + '.old');
    fs.appendFileSync(LOG, `${new Date().toISOString()}  ${msg}\n`);
  } catch {}
}

let store, team, board, pin, card, qa, tray;
let quitting = false, shortcut = '';
const TOKEN = crypto.randomBytes(24).toString('hex');
const startHidden = process.argv.includes('--hidden');

function openStore() {
  let dir = cfg.dataDir || DEFAULT_DATA;
  if (cfg.dataDir && !fs.existsSync(cfg.dataDir)) {
    // e.g. a OneDrive folder that isn't there yet: don't start an empty board in its place.
    log(`data folder missing: ${cfg.dataDir}`);
    dialog.showMessageBoxSync({ type: 'warning', title: 'Flow', message: 'Flow can’t find your data folder',
      detail: `${cfg.dataDir}\n\nFlow is using its own folder for now. When that folder is back, choose it again in Settings → Your cards → Change folder.`, noLink: true });
    dir = DEFAULT_DATA;
  }
  store = new Store(dir, { token: TOKEN });
  store.log = log;
  store.onChange(() => { updatePin(); if (cardMode === 'peek') showCard('peek'); });
}

// ---------------------------------------------------------------- team (team.js; the server is a Supabase project)
// The login session is kept encrypted with Windows' data protection (safeStorage), in userData.
const SESSION = path.join(app.getPath('userData'), 'team-session.json');
const sessionStorage = {
  mem: null,   // used instead of the file when Windows can't encrypt: the sign-in then lasts for this run only
  read() {
    if (this.mem) return this.mem;
    try {
      const o = JSON.parse(fs.readFileSync(SESSION, 'utf8'));
      return safeStorage.isEncryptionAvailable() ? JSON.parse(safeStorage.decryptString(Buffer.from(o.v, 'base64'))) : {};
    } catch { return {}; }
  },
  write(all) {
    if (!safeStorage.isEncryptionAvailable()) {
      if (!this.mem) log('team: Windows encryption unavailable, the sign-in is kept for this run only');
      this.mem = all; return;
    }
    try { fs.writeFileSync(SESSION, JSON.stringify({ v: safeStorage.encryptString(JSON.stringify(all)).toString('base64') })); } catch (e) { log(`team session: ${e.message}`); }
  },
  getItem(k) { return this.read()[k] ?? null; },
  setItem(k, v) { const a = this.read(); a[k] = v; this.write(a); },
  removeItem(k) { const a = this.read(); delete a[k]; this.write(a); },
};
function openTeam() {
  let connect;
  if (process.env.FLOW_FAKE_TEAM) { const { fakeBackend } = require('./team-fake'); connect = () => fakeBackend(process.env.FLOW_FAKE_TEAM); }
  else { const { supabaseBackend } = require('./team-supabase'); connect = server => supabaseBackend(server, sessionStorage); }
  team = new Team({
    store, connect, log,
    load: () => cfg.team || null,
    save: t => { if (t) cfg.team = t; else delete cfg.team; saveCfg(true); },
    onFinished: teamFinished,
  });
  team.start();
}
// Leader: a Windows notification when members finish cards (one for a few, a summary for many).
const finishedLog = [];   // for the tests
function teamFinished(list) {
  finishedLog.push(...list);
  const names = [...new Set(list.map(x => x.name))];
  const body = list.length === 1 ? `${list[0].name} finished “${list[0].title}”`
    : `${list.length} cards finished by ${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''}`;
  log(`team: ${list.length} finished`);
  notify('Team card done', body, () => { store.addOp({ op: 'team-view' }); showBoard(); });
}
// A Windows notification. Kept referenced until it closes, so a click still works later from the
// notification centre; and Windows' answer is logged, so flow.log says whether it really showed.
const notes = new Set();
function notify(title, body, onClick) {
  if (!Notification.isSupported()) { log(`notification not supported: ${title}`); return; }
  const n = new Notification({ title, body, icon: ICON });
  notes.add(n);
  n.on('show', () => log(`notification shown: ${title}`));
  n.on('failed', (_e, err) => { log(`notification failed: ${title}: ${err}`); notes.delete(n); });
  n.on('close', () => notes.delete(n));
  n.on('click', () => { notes.delete(n); if (onClick) onClick(); });
  n.show();
}
const TEAM_ROUTES = {
  'POST /api/team/create': b => team.create(b),
  'POST /api/team/join': b => team.join(b),
  'POST /api/team/signin': b => team.signInAgain(b),      // the saved sign-in expired
  'POST /api/team/login': b => team.signIn(b),             // a team this account is already in
  'POST /api/team/logout': () => team.signOut(),
  'POST /api/team/leave': () => team.leave(),
  'POST /api/team/assign': b => team.assign(b),
  'POST /api/team/update': b => team.update(b),
  'POST /api/team/delete': b => team.remove(String(b.id || '')),
  'POST /api/team/remove-member': b => team.removeMember(String(b.userId || '')),
  'POST /api/team/new-code': () => team.newCode(),
  'POST /api/team/older': () => team.showOlder(),
  'POST /api/team/rename': b => team.rename(b.name),
  'POST /api/team/photo': b => team.setPhoto(b.photo),
  'POST /api/team/notify': b => team.setNotify(!!b.on),
  'POST /api/team/sync': async () => { await team.sync(); return team.status(); },
};

// ---------------------------------------------------------------- flow:// (the board's files and API)
function registerProtocol() {
  protocol.handle('flow', async req => {
    const url = new URL(req.url);
    if (url.host !== 'app') return new Response('not found', { status: 404 });
    const p = decodeURIComponent(url.pathname);
    if (p.startsWith('/api/')) return api(req, url);
    if (p === '/' || p === '/Flow.html') {
      const info = JSON.stringify({ token: TOKEN, desktop: true, dataDir: store.dir, shortcut, version: app.getVersion() }).replace(/</g, '\\u003c');
      const html = fs.readFileSync(path.join(APP_DIR, 'Flow.html'), 'utf8').replace('<head>', `<head><script>window.FLOW_PIN=${info};</script>`);
      return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }
    const file = path.resolve(APP_DIR, '.' + p);
    if (!file.startsWith(APP_DIR + path.sep) || !fs.existsSync(file)) return new Response('not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}
async function api(req, url) {
  const headers = {};
  req.headers.forEach((v, k) => { headers[k] = v; });
  const body = req.method === 'PUT' || req.method === 'POST' ? await req.text() : '';
  const json = (status, b) => new Response(typeof b === 'string' ? b : JSON.stringify(b), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  const r = await store.handle(req.method, url.pathname, url.searchParams, headers, body);
  if (r) return json(r.status, r.body);
  const route = `${req.method} ${url.pathname}`;
  if (route === 'POST /api/open-backups') { fs.mkdirSync(store.backupDir, { recursive: true }); shell.openPath(store.backupDir); return json(200, {}); }
  if (route === 'GET /api/alarms') {
    return json(200, store.upcomingAlarms(7 * 86400000).slice(0, 30).map(e => ({ kind: e.kind, id: e.id, title: e.title, at: e.at, mins: e.mins })));
  }
  if (route === 'GET /api/team') return json(200, await team.status());
  if (route === 'GET /api/update') return json(200, updater.status());
  if (route === 'POST /api/update/check') return json(200, await updater.check());
  if (route === 'POST /api/update/install') {
    try { updater.install(() => { stopTimers(); saveCfg(true); }); return json(200, {}); } catch (e) { return json(400, { error: e.message }); }
  }
  if (TEAM_ROUTES[route]) {
    let b = {}; try { b = JSON.parse(body || '{}') || {}; } catch {}
    try { return json(200, await TEAM_ROUTES[route](b)); } catch (e) { return json(400, { error: e.message }); }
  }
  if (route === 'POST /api/open-folder') { shell.openPath(store.dir); return json(200, {}); }
  if (route === 'POST /api/data-folder') return json(200, await chooseDataFolder());
  return json(404, { error: 'not found' });
}

async function chooseDataFolder() {
  const r = await dialog.showOpenDialog(board, { title: 'Choose where Flow keeps your cards', defaultPath: store.dir, buttonLabel: 'Use this folder', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { cancelled: true };
  const dir = r.filePaths[0];
  if (path.resolve(dir) === path.resolve(store.dir)) return { dir, mode: 'same' };
  let mode = 'copy';
  if (fs.existsSync(path.join(dir, 'tasks.json'))) {
    const { response } = await dialog.showMessageBox(board, {
      type: 'question', title: 'Flow', noLink: true, defaultId: 0, cancelId: 2,
      message: 'That folder already has Flow cards',
      detail: 'Use the cards in that folder (for example, the ones from your other PC), or replace them with the cards you have now? Replaced cards are kept there as tasks.json.bak.',
      buttons: ['Use the cards there', 'Replace with mine', 'Cancel'],
    });
    if (response === 2) return { cancelled: true };
    if (response === 0) mode = 'adopt';
    else fs.copyFileSync(path.join(dir, 'tasks.json'), path.join(dir, 'tasks.json.bak'));
  }
  try { store.switchDir(dir, mode); } catch (e) { log(`switch folder: ${e.message}`); return { error: `Couldn’t use that folder: ${e.message}` }; }
  cfg.dataDir = path.resolve(dir) === path.resolve(DEFAULT_DATA) ? '' : dir;
  saveCfg(true);
  updatePin();
  return { dir, mode };
}

// ---------------------------------------------------------------- the board window
function createBoard() {
  const b = validBounds(cfg.bounds);
  board = new BrowserWindow({
    ...(b || { width: 1360, height: 860 }), minWidth: 720, minHeight: 520, show: false, title: 'Flow',
    backgroundColor: '#0A0B12', icon: ICON, autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: true },
  });
  board.setMenu(null);
  if (cfg.maximized) board.maximize();
  board.loadURL(`${ORIGIN}/Flow.html`);
  board.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  board.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN)) { e.preventDefault(); openExternal(url); } });
  board.webContents.on('before-input-event', (e, i) => {
    // Ctrl+R / F5 reload, Ctrl+Shift+I devtools, Ctrl+= / Ctrl+- / Ctrl+0 zoom
    if (i.type !== 'keyDown') return;
    const k = i.key.toLowerCase(), wc = board.webContents;
    if (i.key === 'F5' || (i.control && k === 'r')) { wc.reload(); e.preventDefault(); }
    else if (i.control && i.shift && k === 'i') { wc.toggleDevTools(); e.preventDefault(); }
    else if (i.control && (k === '=' || k === '+')) { wc.setZoomLevel(Math.min(wc.getZoomLevel() + 0.5, 3)); e.preventDefault(); }
    else if (i.control && k === '-') { wc.setZoomLevel(Math.max(wc.getZoomLevel() - 0.5, -3)); e.preventDefault(); }
    else if (i.control && k === '0') { wc.setZoomLevel(0); e.preventDefault(); }
  });
  board.webContents.on('render-process-gone', (_e, d) => { log(`board crashed: ${d.reason}`); if (!quitting) setTimeout(() => board && board.reload(), 1000); });
  board.once('ready-to-show', () => { if (!startHidden) showBoard(); });
  const keep = () => { if (!board.isMaximized() && !board.isMinimized() && !board.isFullScreen()) cfg.bounds = board.getBounds(); cfg.maximized = board.isMaximized(); saveCfg(); };
  board.on('resize', keep); board.on('move', keep);
  board.on('close', e => {
    if (quitting) return;
    e.preventDefault();
    board.hide();
    if (!cfg.closeHint) {
      cfg.closeHint = true; saveCfg();
      showToast(cfg.pinOn ? 'Flow is still here. Click me to open it again.' : 'Flow is still running in the tray.');
      if (!cfg.pinOn && tray) tray.displayBalloon({ title: 'Flow is still running', content: 'Click the Flow icon to open it again. Quit from its menu.', iconType: 'info' });
    }
  });
}
function validBounds(b) {
  if (!b || !b.width) return null;
  const d = screen.getDisplayMatching(b).workArea;
  const visible = b.x < d.x + d.width - 80 && b.x + b.width > d.x + 80 && b.y >= d.y - 10 && b.y < d.y + d.height - 60;
  return visible ? { x: b.x, y: b.y, width: Math.min(b.width, d.width), height: Math.min(b.height, d.height) } : null;
}
function openExternal(url) { if (/^(https?|mailto):/i.test(url)) shell.openExternal(url); }
function showBoard() {
  if (!board) return;
  board.show();
  if (board.isMinimized()) board.restore();
  // Windows only lets the active app take focus; briefly topmost brings the board forward anyway.
  board.setAlwaysOnTop(true); board.focus(); board.setAlwaysOnTop(false);
}
function toggleBoard() {
  if (board && board.isVisible() && !board.isMinimized() && board.isFocused()) board.hide();
  else showBoard();
}

// ---------------------------------------------------------------- the pin
const PIN_W = 84, PIN_H = 80;
let tucked = true, hover = false, cardHover = false, alert = false;
let peekTimer = 0, leaveTimer = 0, toastTimer = 0, hideTimer = 0, drag = null;
let cardMode = '';            // '', 'peek', 'reminder', 'wrap', 'toast'
const reminders = [];

function smallWindow(opts) {
  return new BrowserWindow({
    frame: false, transparent: true, resizable: false, skipTaskbar: true, alwaysOnTop: true, show: false,
    hasShadow: false, minimizable: false, maximizable: false, fullscreenable: false, backgroundColor: '#00000000',
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, spellcheck: false, backgroundThrottling: false },
    ...opts,
  });
}
function createPin() {
  pin = smallWindow({ width: PIN_W, height: PIN_H, focusable: false, title: 'Flow pin' });
  pin.setAlwaysOnTop(true, 'screen-saver');
  pin.setIgnoreMouseEvents(true, { forward: true });
  pin.loadURL(`${ORIGIN}/pin.html`);
  card = smallWindow({ width: 376, height: 200, focusable: false, title: 'Flow' });
  card.setAlwaysOnTop(true, 'screen-saver');
  card.loadURL(`${ORIGIN}/card.html`);
  qa = smallWindow({ width: 448, height: 120, title: 'Flow quick add' });
  qa.setAlwaysOnTop(true, 'screen-saver');
  qa.loadURL(`${ORIGIN}/quickadd.html`);
  qa.on('blur', () => { if (qa.isVisible()) closeQuickAdd(); });
  for (const w of [pin, card, qa]) w.webContents.on('will-navigate', e => e.preventDefault());
  // These live as long as Flow: Alt+F4 only hides them, so the alarms keep ticking (see windowsAlive).
  for (const w of [pin, card, qa]) w.on('close', e => { if (quitting) return; e.preventDefault(); if (w === qa) closeQuickAdd(); else w.hide(); });
}
// Chromium takes a page's mouse input through a child window, and can leave it hidden after the PC
// sleeps. The pin and card can't take focus, so Windows then drops every press on them while hover and
// right-click still work. A change of size makes Chromium show the child window again.
function placeForInput(w, b) { w.setBounds({ ...b, width: b.width + 1 }); w.setBounds(b); }
const workArea = () => screen.getDisplayNearestPoint(pin ? centerOf(pin.getBounds()) : screen.getCursorScreenPoint()).workArea;
const centerOf = b => ({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) });
function placePin() {
  const wa = workArea();
  const y = Math.max(0, Math.min(1, +cfg.y || 0));
  const x = cfg.side === 'left' ? wa.x - 5 : wa.x + wa.width - PIN_W + 5;
  pin.setBounds({ x, y: Math.round(wa.y + 8 + y * (wa.height - 96)), width: PIN_W, height: PIN_H });
}
function pinVisible() { return cfg.pinOn && !hideTimer; }
function updatePin() {
  if (!pin) return;
  const today = store.todayTasks();
  pin.webContents.send('flow:state', {
    side: cfg.side, tucked: tucked && !drag, alert, showBadge: cfg.showBadge,
    count: today.length, overdue: today.some(t => t.overdue),
  });
  if (tray) tray.setToolTip(today.length ? `Flow: ${today.length} left today` : 'Flow: all clear today');
}
function setTucked(on) { if (tucked !== on) { tucked = on; updatePin(); } }
function showPin() {
  if (pin.isVisible()) return;
  hover = false; pin.setIgnoreMouseEvents(true, { forward: true });
  placePin(); pin.showInactive();
}

function fmtTime(hm) {
  if (!hm || store.setting('timeFmt', '24') !== '12') return hm || '';
  let [h, m] = hm.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ap}`;
}
function cardData(mode, extra) {
  const now = new Date();
  if (mode === 'peek') {
    const today = store.todayTasks(), adds = store.pendingAdds();
    return {
      date: now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', ''),
      left: today.length, overdueAny: today.some(t => t.overdue), more: Math.max(0, today.length - 4), adds: adds.slice(0, 2),
      tasks: today.slice(0, 4).map(t => ({ id: t.id, title: t.title, prio: t.prio, overdue: t.overdue, meta: t.overdue ? t.due.slice(5).replace('-', '/') : fmtTime(t.time) })),
    };
  }
  if (mode === 'reminder') { const r = reminders[0]; return { title: r.title, kicker: alarmKicker(r), routine: r.kind === 'routine', more: reminders.length - 1 }; }
  if (mode === 'wrap') {
    const today = store.todayTasks();
    return { day: now.toLocaleDateString('en-GB', { weekday: 'long' }), done: store.doneTodayCount(), left: today.length, movable: store.movableCount(),
      names: today.slice(0, 3).map(t => t.title).join(', ') + (today.length > 3 ? '…' : '') };
  }
  return extra;
}
function showCard(mode, extra) {
  if (!card) return;
  cardMode = mode;
  if (mode !== 'toast') clearTimeout(toastTimer);
  card.webContents.send('flow:show', { mode, ...cardData(mode, extra) });
  setTucked(false);
}
function hideCard() {
  cardMode = ''; cardHover = false;
  if (card.isVisible()) card.hide();
  if (alert) { alert = false; updatePin(); }
  if (!hover && !qa.isVisible()) setTucked(true);
  if (!cfg.pinOn && pin.isVisible() && !reminders.length) pin.hide();
  if (reminders.length) setTimeout(showNextReminder, 250);
}
// The card sizes itself; put it beside the pin, on the screen side.
function placeCard(w, h) {
  const pb = pin.getBounds(), wa = workArea(), mid = pb.y + PIN_H / 2;
  const y = Math.max(wa.y + 4, Math.min(wa.y + wa.height - h - 4, Math.round(mid - h / 2)));
  const x = cfg.side === 'left' ? pb.x + 42 + 27 - 4 : pb.x + 42 - 27 + 4 - w;
  placeForInput(card, { x: Math.round(x), y, width: w, height: h });
}
function showToast(msg) {
  if (cardMode === 'reminder' || cardMode === 'wrap' || !pinVisible()) return;
  showCard('toast', { msg });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { if (cardMode === 'toast') hideCard(); }, 2200);
}
// What the alarm is, for the top line of its card: "Reminder · 17:00", "Due in 15 min · 17:00"…
function alarmKicker(r) {
  const t = fmtTime(r.time);
  if (r.kind === 'before') return r.mins >= 1440 ? `Due tomorrow · ${t}` : r.mins >= 60 ? `Due in ${r.mins / 60} hour${r.mins > 60 ? 's' : ''} · ${t}` : `Due in ${r.mins} min · ${t}`;
  if (r.kind === 'alarm') {
    const d = new Date(r.at), hm = fmtTime(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    return `Alarm · ${hm}`;
  }
  if (r.kind === 'routine') return `Alarm · ${t}`;
  return `Reminder · ${t}`;
}
function showNextReminder() {
  if (!reminders.length || cardMode === 'reminder' || cardMode === 'wrap') return;
  if (!cfg.pinOn) {   // no pin: a Windows notification instead
    const r = reminders.shift();
    notify(alarmKicker(r), r.title, () => { if (r.kind !== 'routine') store.addOp({ op: 'show', id: r.id }); showBoard(); });
    return showNextReminder();
  }
  if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0; }
  showPin();
  alert = true;
  showCard('reminder');
  shell.beep();
}
function closeReminder(how) {
  const r = reminders.shift();
  if (r) {
    if (how === 'done') { if (r.kind !== 'routine') store.addOp({ op: 'complete', id: r.id }); }
    else if (how === 'snooze') { delete cfg.marks.fired[r.key]; cfg.marks.snoozed[r.key] = Date.now() + 10 * 60000; saveCfg(); }
    else if (how === 'show') { if (r.kind !== 'routine') store.addOp({ op: 'show', id: r.id }); showBoard(); }
  }
  cardMode = '';
  hideCard();
}

// ---------------------------------------------------------------- quick add
function openQuickAdd() {
  if (cardMode === 'peek' || cardMode === 'toast') hideCard();
  const W = 448;
  let x, y;
  if (pinVisible() && pin.isVisible()) {
    const pb = pin.getBounds(), wa = workArea();
    x = cfg.side === 'left' ? pb.x + 65 : pb.x + 19 - W;
    y = Math.max(wa.y + 4, Math.min(wa.y + wa.height - 160, pb.y + PIN_H / 2 - 60));
    setTucked(false);
  } else {
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    x = wa.x + (wa.width - W) / 2; y = wa.y + wa.height * 0.28;
  }
  qa.setBounds({ x: Math.round(x), y: Math.round(y), width: W, height: qa.getBounds().height });
  qa.webContents.send('flow:open', { weekStart: store.setting('weekStart', 6), timeFmt: store.setting('timeFmt', '24') });
  qa.show(); qa.focus(); qa.webContents.focus();
}
function closeQuickAdd() {
  if (qa.isVisible()) qa.hide();
  if (!hover && !cardMode) setTucked(true);
}

// ---------------------------------------------------------------- messages from the pin windows
function wire() {
  const from = w => e => w && e.sender === w.webContents;
  const on = (ch, w, fn) => ipcMain.on(`flow:${ch}`, (e, d) => { if (from(w())(e)) fn(d); });
  const P = () => pin, C = () => card, Q = () => qa;

  on('ready', P, () => updatePin());
  on('down', P, () => {
    const start = screen.getCursorScreenPoint(), b = pin.getBounds();
    drag = { start, b, moved: false, timer: setInterval(() => {
      const p = screen.getCursorScreenPoint(), dx = p.x - start.x, dy = p.y - start.y;
      if (!drag.moved && Math.hypot(dx, dy) > 5) { drag.moved = true; if (cardMode === 'peek' || cardMode === 'toast') hideCard(); updatePin(); }
      if (drag.moved) pin.setBounds({ x: b.x + dx, y: b.y + dy, width: PIN_W, height: PIN_H });
    }, 16) };
  });
  on('up', P, () => {
    if (!drag) return;
    clearInterval(drag.timer);
    const moved = drag.moved; drag = null;
    if (moved) {
      // Snap to the nearest side and remember the spot.
      const wa = workArea(), c = centerOf(pin.getBounds());
      cfg.side = c.x < wa.x + wa.width / 2 ? 'left' : 'right';
      cfg.y = Math.max(0, Math.min(1, (pin.getBounds().y - wa.y - 8) / Math.max(1, wa.height - 96)));
      saveCfg(); placePin(); updatePin();
      return;
    }
    if (cardMode === 'peek') hideCard();
    toggleBoard();
  });
  on('menu', P, () => { if (cardMode === 'peek') hideCard(); pinMenu().popup({ window: pin }); });

  on('size', C, ({ w, h }) => {
    if (!cardMode) return;
    placeCard(w, h);
    if (!card.isVisible()) card.showInactive();
  });
  on('hover', C, h => {
    cardHover = h;
    if (h) clearTimeout(leaveTimer);
    else if (cardMode === 'peek') { clearTimeout(leaveTimer); leaveTimer = setTimeout(leave, 320); }
  });
  on('act', C, ({ act, id }) => {
    if (act === 'complete') { store.addOp({ op: 'complete', id, due: (store.todayTasks().find(t => t.id === id) || {}).due }); }
    else if (act === 'quickadd') openQuickAdd();
    else if (act === 'open') { hideCard(); showBoard(); }
    else if (act === 'rollover') { store.addOp({ op: 'rollover' }); hideCard(); showToast('Moved to tomorrow'); }
    else if (cardMode === 'reminder' && ['done', 'snooze', 'show', 'close'].includes(act)) closeReminder(act);
    else if (act === 'close') hideCard();
  });

  on('size', Q, ({ h }) => { const b = qa.getBounds(); if (h && h !== b.height) qa.setBounds({ ...b, height: h }); });
  on('add', Q, text => { if (typeof text === 'string' && text.trim()) store.addOp({ op: 'add', text: text.trim().slice(0, 2000) }); });
  on('close', Q, () => closeQuickAdd());
}
// The pin window is click-through except over the bubble. Windows doesn't report the mouse to a
// click-through window, so watch the cursor here and make the pin clickable while it's over the bubble.
function setHover(h) {
  if (h === hover) return;
  hover = h;
  pin.setIgnoreMouseEvents(!h, { forward: true });
  clearTimeout(peekTimer); clearTimeout(leaveTimer);
  if (h) {
    placeForInput(pin, pin.getBounds());
    setTucked(false);
    peekTimer = setTimeout(() => { if (hover && !drag && !cardMode && !qa.isVisible()) showCard('peek'); }, 400);
  } else leaveTimer = setTimeout(leave, 320);
}
function overBubble(p) {
  const b = pin.getBounds(), cy = b.y + 13 + 27;
  if (p.y < cy - 30 || p.y > cy + 30) return false;
  const cx = b.x + 42;   // untucked centre
  // Out from the edge: the tucked half-bubble. Once hovering: the whole bubble and the strip to the edge.
  if (cfg.side === 'right') return hover ? p.x >= cx - 30 : p.x >= cx + 37 - 27;
  return hover ? p.x <= cx + 30 : p.x <= cx - 37 + 27;
}
// While Flow quits, its windows are destroyed before the timers stop: touch them only while all are alive.
const windowsAlive = () => !quitting && [board, pin, card, qa].every(w => w && !w.isDestroyed());
function watchCursor() {
  if (!windowsAlive() || !pin.isVisible() || drag) return;
  setHover(overBubble(screen.getCursorScreenPoint()));
}
function leave() {
  if (hover || cardHover) return;
  if (cardMode === 'peek') hideCard();
  else if (!cardMode && !qa.isVisible()) setTucked(true);
}

// ---------------------------------------------------------------- menus, tray, shortcut, start with Windows
const LOGIN_ARGS = ['--hidden'];
const startsWithWindows = () => app.getLoginItemSettings({ args: LOGIN_ARGS }).openAtLogin;
function setStartWithWindows(on) { app.setLoginItemSettings({ openAtLogin: on, args: LOGIN_ARGS }); }
function hideForAnHour() {
  hideCard(); pin.hide();
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => { hideTimer = 0; if (cfg.pinOn) showPin(); }, 3600000);
}
function quit() { quitting = true; app.quit(); }
function pinMenu() {
  return Menu.buildFromTemplate([
    { label: 'Open Flow', click: showBoard },
    { label: 'Quick add', accelerator: shortcut ? shortcut.replace('Ctrl', 'CmdOrCtrl') : undefined, registerAccelerator: false, click: openQuickAdd },
    { type: 'separator' },
    { label: 'Hide for 1 hour', click: hideForAnHour },
    { label: 'Show badge', type: 'checkbox', checked: cfg.showBadge, click: m => { cfg.showBadge = m.checked; saveCfg(); updatePin(); } },
    { label: 'Start with Windows', type: 'checkbox', checked: startsWithWindows(), click: m => setStartWithWindows(m.checked) },
    { type: 'separator' },
    { label: 'Quit Flow', click: quit },
  ]);
}
function trayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Open Flow', click: showBoard },
    { label: 'Quick add', accelerator: shortcut ? shortcut.replace('Ctrl', 'CmdOrCtrl') : undefined, registerAccelerator: false, click: openQuickAdd },
    { type: 'separator' },
    { label: 'Show floating pin', type: 'checkbox', checked: cfg.pinOn, click: m => {
      cfg.pinOn = m.checked; saveCfg();
      clearTimeout(hideTimer); hideTimer = 0;
      if (m.checked) showPin(); else { hideCard(); pin.hide(); }
    } },
    { label: 'Start with Windows', type: 'checkbox', checked: startsWithWindows(), click: m => setStartWithWindows(m.checked) },
    { type: 'separator' },
    { label: 'Quit Flow', click: quit },
  ]);
}
function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON));
  tray.setToolTip('Flow');
  tray.on('click', toggleBoard);
  tray.on('right-click', () => tray.popUpContextMenu(trayMenu()));
}
function registerShortcut() {
  for (const [accel, name] of [['Control+Alt+Space', 'Ctrl+Alt+Space'], ['Control+Alt+N', 'Ctrl+Alt+N'], ['Control+Shift+Space', 'Ctrl+Shift+Space']]) {
    try {
      if (globalShortcut.register(accel, () => (qa.isVisible() ? closeQuickAdd() : openQuickAdd()))) { shortcut = name; log(`quick add shortcut: ${name}`); return; }
    } catch {}
  }
  log('all quick-add shortcuts are taken by other apps');
}

// ---------------------------------------------------------------- once a second: reminders, wrap-up, backups
let tickN = 0;
function tick() {
  if (!windowsAlive()) return;
  try {
    store.expireWaiters();
    store.checkFile();
    for (const r of store.dueAlarms(cfg.marks)) if (!reminders.some(x => x.key === r.key)) reminders.push(r);
    if (store.wrapUpDue(cfg.marks) && cardMode !== 'reminder') {
      if (cfg.pinOn) { if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0; } showPin(); showCard('wrap'); }
      else notify('Flow wrap-up', `${store.doneTodayCount()} done today, ${store.todayTasks().length} left. Open Flow to move them to tomorrow.`, showBoard);
    }
    if (store.dailyBackup(cfg.marks)) saveCfg();
    if (reminders.length) showNextReminder();
    if (++tickN % 30 === 0) { pruneMarks(cfg.marks, Date.now()); saveCfg(); updatePin(); }   // day change, overdue colour
  } catch (e) { log(`tick: ${e.stack || e.message}`); }
}

// ---------------------------------------------------------------- start
app.whenReady().then(() => {
  openStore();
  openTeam();
  openUpdater();
  registerProtocol();
  wire();
  createPin();
  createBoard();
  createTray();
  registerShortcut();
  pin.webContents.once('did-finish-load', () => { if (cfg.pinOn) showPin(); updatePin(); });
  screen.on('display-metrics-changed', () => pin.isVisible() && placePin());
  screen.on('display-removed', () => pin.isVisible() && placePin());
  timers.push(setInterval(tick, 1000), setInterval(watchCursor, 50));
  log(`started ${app.getVersion()}, data in ${store.dir}`);
  global.flowTest = { store, team, cfg, finishedLog, notes, showCard, openQuickAdd, hideCard, setHover, reminders, tick, get cardMode() { return cardMode; }, windows: () => ({ board, pin, card, qa }) };
});
app.on('second-instance', () => showBoard());

// New versions from the GitHub releases: downloaded in the background, installed when Flow quits.
let updater;
const UPDATE_EVERY = 6 * 3600 * 1000;
function openUpdater() {
  const { autoUpdater } = require('electron-updater');
  updater = new Updater({ autoUpdater, packaged: app.isPackaged && !process.env.FLOW_NO_UPDATES, version: app.getVersion(), log,
    notify: s => { if (s.state === 'ready') showToast(`Flow ${s.next} is ready. It installs when you quit Flow, or now from Settings.`); } });
  timers.push(setTimeout(() => updater.check(), 15000), setInterval(() => updater.check(), UPDATE_EVERY));
}
const timers = [];
function stopTimers() { quitting = true; timers.forEach(clearInterval); timers.length = 0; if (team) team.stop(); }
app.on('before-quit', () => { stopTimers(); saveCfg(true); });
app.on('will-quit', stopTimers);
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => {});   // keep running in the tray
