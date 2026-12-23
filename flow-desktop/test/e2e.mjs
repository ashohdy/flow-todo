// End-to-end check of the desktop program: node test/e2e.mjs [path/to/tasks.json]
// Starts Flow with a throwaway data folder, drives the board, pin cards and quick add,
// and saves screenshots to test/shots/.
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const root = fileURLToPath(new URL('..', import.meta.url));
const shots = path.join(root, 'test', 'shots');
fs.mkdirSync(shots, { recursive: true });
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-e2e-'));
if (process.argv[2]) fs.copyFileSync(process.argv[2], path.join(data, 'tasks.json'));
const pad = n => String(n).padStart(2, '0');

const app = await electron.launch({ args: ['.'], cwd: root, env: { ...process.env, FLOW_USER_DATA: data } });
const errors = [];
const step = async (name, fn) => { process.stdout.write(`- ${name} … `); await fn(); console.log('ok'); };
const pageFor = async file => {
  for (let i = 0; i < 100; i++) {
    const p = app.windows().find(w => w.url().endsWith(file));
    if (p) return p;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error(`no window for ${file}`);
};
const main = (fn, arg) => app.evaluate(fn, arg);
// What's really on screen around the pin and its card (transparency included).
async function grab(name) {
  await new Promise(r => setTimeout(r, 350));
  const r = await main(({ screen }) => {
    const { pin, card } = global.flowTest.windows();
    const bs = [pin.getBounds(), ...(card.isVisible() ? [card.getBounds()] : [])];
    const x = Math.min(...bs.map(b => b.x)) - 20, y = Math.min(...bs.map(b => b.y)) - 20;
    const x2 = Math.max(...bs.map(b => b.x + b.width)) + 20, y2 = Math.max(...bs.map(b => b.y + b.height)) + 20;
    const d = screen.getDisplayMatching(bs[0]), s = d.scaleFactor;
    const clampX = v => Math.max(d.bounds.x, Math.min(d.bounds.x + d.bounds.width, v));
    const tl = screen.dipToScreenPoint({ x: clampX(x), y }), br = screen.dipToScreenPoint({ x: clampX(x2), y: y2 });
    return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y, s };
  });
  const out = path.join(shots, name).split(path.sep).join('/');
  const ps = `Add-Type -AssemblyName System.Drawing; $b = New-Object Drawing.Bitmap ${r.w}, ${r.h}; $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen(${r.x}, ${r.y}, 0, 0, $b.Size); $b.Save('${out}')`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', ps]);
}
// Chromium puts a child window over each page to take its mouse input. Reads whether a Flow window's
// is showing, after hiding it first if asked, as Windows leaves it after the PC sleeps.
async function inputWindow(name, hide = false) {
  const hwnd = await main(({}, n) => global.flowTest.windows()[n].getNativeWindowHandle().readUInt32LE(0), name);
  const ps = `Add-Type -Namespace T -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);'
$h = [T.U]::FindWindowEx([IntPtr]${hwnd}, [IntPtr]::Zero, 'Chrome_RenderWidgetHostHWND', [NullString]::Value)
if ($h -eq [IntPtr]::Zero) { 'missing' } else { ${hide ? '[void][T.U]::ShowWindow($h, 0);' : ''} if ([T.U]::GetWindowLong($h, -16) -band 0x10000000) { 'showing' } else { 'hidden' } }`;
  return execFileSync('powershell.exe', ['-NoProfile', '-Command', ps]).toString().trim();
}
const tasksJson = () => JSON.parse(fs.readFileSync(path.join(data, 'tasks.json'), 'utf8'));
async function until(fn, what, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 150))) { try { if (await fn()) return; } catch {} }
  throw new Error(`timed out: ${what}`);
}

try {
  const board = await pageFor('Flow.html');
  board.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  board.on('pageerror', e => errors.push(String(e)));

  await step('board loads in desktop mode and saves to the data folder', async () => {
    await board.waitForSelector('.card', { timeout: 15000 });
    assert.equal(await board.evaluate(() => window.FLOW_PIN && window.FLOW_PIN.desktop), true);
    await board.waitForFunction(() => !!document.querySelector('.card'));
    for (let i = 0; i < 50 && !fs.existsSync(path.join(data, 'tasks.json')); i++) await new Promise(r => setTimeout(r, 100));
    assert.ok(tasksJson().settings.boardIntro, 'tasks.json written with the board layout');
    await board.screenshot({ path: path.join(shots, 'board.png') });
  });

  await step('pin quick add files a parsed card on the board', async () => {
    const qa = await pageFor('quickadd.html');
    await main(() => global.flowTest.openQuickAdd());
    await qa.waitForFunction(() => document.activeElement && document.activeElement.id === 'box');
    await qa.keyboard.type('Lunch with Omar tomorrow 1pm #work !1');
    await qa.waitForFunction(() => document.querySelectorAll('.chip').length === 4);
    await qa.screenshot({ path: path.join(shots, 'quickadd.png') });
    await qa.keyboard.press('Enter');
    await board.waitForFunction(() => [...document.querySelectorAll('.card')].some(c => c.textContent.includes('Lunch with Omar')), null, { timeout: 8000 });
    await new Promise(r => setTimeout(r, 800));
    const t = tasksJson().tasks.find(x => x.title === 'Lunch with Omar');
    assert.ok(t, 'saved to tasks.json');
    assert.equal(t.time, '13:00'); assert.equal(t.prio, 1);
    assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'pending-ops.json'), 'utf8')).ops.length, 0, 'op queue cleared');
  });

  await step('peek card lists today and ticks a card done', async () => {
    const card = await pageFor('card.html');
    await main(({}, text) => global.flowTest.store.addOp({ op: 'add', text }), 'Send the report today');
    await board.waitForFunction(() => [...document.querySelectorAll('.card')].some(c => c.textContent.includes('Send the report')), null, { timeout: 8000 });
    await new Promise(r => setTimeout(r, 600));
    await main(() => global.flowTest.showCard('peek'));
    await card.waitForSelector('#card.in .row');
    await card.screenshot({ path: path.join(shots, 'peek.png') });
    const row = card.locator('.row', { hasText: 'Send the report' });
    await row.locator('.check').click();
    for (let i = 0; i < 60 && !tasksJson().tasks.find(x => x.title === 'Send the report')?.done; i++) await new Promise(r => setTimeout(r, 150));
    assert.equal(tasksJson().tasks.find(x => x.title === 'Send the report').done, true, 'ticked on the pin, done in tasks.json');
    await grab('screen-peek.png');
    await main(() => global.flowTest.hideCard());
  });

  await step('a reminder pops on the pin and Done completes the card', async () => {
    const card = await pageFor('card.html');
    const at = new Date();   // this minute: already due, and never yesterday
    await main(({}, text) => global.flowTest.store.addOp({ op: 'add', text }), `Call Sara today ${pad(at.getHours())}:${pad(at.getMinutes())}`);
    await card.waitForFunction(() => document.querySelector('.title')?.textContent === 'Call Sara', null, { timeout: 10000 });
    assert.equal(await main(() => global.flowTest.cardMode), 'reminder');
    await card.screenshot({ path: path.join(shots, 'reminder.png') });
    await grab('screen-reminder.png');
    await card.getByRole('button', { name: 'Done' }).click();
    for (let i = 0; i < 60; i++) {
      const t = tasksJson().tasks.find(x => x.title === 'Call Sara');
      if (t && t.done) break;
      await new Promise(r => setTimeout(r, 150));
    }
    assert.equal(tasksJson().tasks.find(x => x.title === 'Call Sara').done, true);
  });

  await step('wrap-up card', async () => {
    const card = await pageFor('card.html');
    await main(() => global.flowTest.showCard('wrap'));
    await card.waitForSelector('#card.in .big');
    await card.screenshot({ path: path.join(shots, 'wrapup.png') });
    await grab('screen-wrapup.png');
    await main(() => global.flowTest.hideCard());
  });

  await step('pin bubble shows the count', async () => {
    const pin = await pageFor('pin.html');
    await main(({}, text) => global.flowTest.store.addOp({ op: 'add', text }), 'Water the plants today');
    await pin.waitForFunction(() => document.getElementById('badge').classList.contains('show') && document.getElementById('badge').textContent === '1', null, { timeout: 8000 });
    await main(() => global.flowTest.showCard('toast', { msg: 'Moved to tomorrow' }));
    await pin.screenshot({ path: path.join(shots, 'pin.png') });
    await main(() => global.flowTest.hideCard());
    await grab('screen-pin-tucked.png');
  });

  await step('the pin and its card take clicks again after Windows hid their input windows', async () => {
    assert.equal(await inputWindow('pin', true), 'hidden');
    await main(() => global.flowTest.setHover(true));   // the mouse reaches the bubble
    assert.equal(await inputWindow('pin'), 'showing');
    assert.equal(await inputWindow('card', true), 'hidden');
    await main(() => global.flowTest.showCard('peek'));
    await until(() => main(() => global.flowTest.windows().card.isVisible()), 'card on screen');
    assert.equal(await inputWindow('card'), 'showing');
    await main(() => { global.flowTest.setHover(false); global.flowTest.hideCard(); });
  });

  const localNow = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const waitFor = async (check, what) => { for (let i = 0; i < 80; i++) { if (check()) return; await new Promise(r => setTimeout(r, 150)); } assert.fail(what); };

  await step('card reminders: remind-before toggle and a custom alarm that rings', async () => {
    const card = await pageFor('card.html');
    await board.click('.card:has-text("Lunch with Omar")');
    await board.waitForSelector('#panel [data-alert="15"]');
    await board.click('#panel [data-alert="15"]');
    await waitFor(() => tasksJson().tasks.find(x => x.title === 'Lunch with Omar')?.alerts?.includes(15), 'alert saved');
    await board.fill('#panel [data-f="alarmnew"]', localNow());
    await board.click('#panel [data-pact="addalarm"]');
    await waitFor(() => tasksJson().tasks.find(x => x.title === 'Lunch with Omar')?.alarms?.length === 1, 'alarm saved');
    await board.waitForSelector('.card:has-text("Lunch with Omar") .bellp');
    await board.screenshot({ path: path.join(shots, 'card-reminders.png') });
    await card.waitForFunction(() => document.querySelector('.title')?.textContent === 'Lunch with Omar', null, { timeout: 10000 });
    assert.match(await card.textContent('.kicker'), /^Alarm · /);
    await card.screenshot({ path: path.join(shots, 'alarm.png') });
    await card.getByRole('button', { name: 'Snooze 10 min' }).click();
    await waitFor(() => true, '');
    assert.equal(tasksJson().tasks.find(x => x.title === 'Lunch with Omar').done, false, 'snooze leaves the card open');
    await board.keyboard.press('Escape');
  });

  await step('routine alarms: added in the Alarms dialog, listed and ringing', async () => {
    const card = await pageFor('card.html');
    await board.click('#alarmsBtn');
    await board.click('[data-radd]');
    await waitFor(() => tasksJson().routines?.length === 1, 'routine saved');
    await board.waitForSelector('.soon li:has-text("Daily stand-up")', { timeout: 8000 });
    // Make it ring now: today's day on, time = this minute.
    const day = new Date().getDay();
    if (!(await board.getAttribute(`[data-rday="${day}"]`, 'aria-pressed') === 'true')) await board.click(`[data-rday="${day}"]`);
    await board.fill('.routine [data-rf="label"]', 'Stand-up');
    await board.press('.routine [data-rf="label"]', 'Tab');
    await board.fill('.routine [data-rf="time"]', localNow().slice(11));
    await board.dispatchEvent('.routine [data-rf="time"]', 'change');
    await board.screenshot({ path: path.join(shots, 'alarms.png') });
    await card.waitForFunction(() => document.querySelector('.title')?.textContent === 'Stand-up', null, { timeout: 10000 });
    assert.ok(await card.getByRole('button', { name: 'Dismiss' }).isVisible());
    await card.getByRole('button', { name: 'Dismiss' }).click();
    await board.keyboard.press('Escape');
  });

  await step('settings show the data folder and shortcut', async () => {
    await board.click('#settingsBtn');
    await board.waitForSelector('[data-backup="move"]');
    const txt = await board.textContent('#settingsBody');
    assert.ok(txt.includes(data), 'shows the data folder');
    const version = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
    await board.waitForSelector(`#settingsBody:has-text("Version ${version}")`, { timeout: 5000 });
    assert.ok((await board.textContent('#settingsBody')).includes('installed Flow'), 'run from source: no update checks');
    await board.screenshot({ path: path.join(shots, 'settings.png') });
    await board.keyboard.press('Escape');
  });

  await step('profile: a name and photo, and your stats', async () => {
    await board.click('#profileBtn');
    await board.waitForSelector('#profileBody:has-text("Add your name")');
    assert.ok(await board.locator('#profileBody .metric:has-text("Cards finished")').count(), 'stats shown');
    await board.click('[data-pf="edit"]');
    await board.fill('#pfName', 'Sara Ali');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
    await board.setInputFiles('#pfFile', { name: 'me.png', mimeType: 'image/png', buffer: png });
    await board.waitForSelector('#profileBody .pf-head .has-photo img');
    assert.equal(await board.inputValue('#pfName'), 'Sara Ali', 'the name survives picking a photo');
    await board.click('#pfForm [type=submit]');
    await board.waitForSelector('#profileBody .pf-head:has-text("Sara Ali")');
    await board.waitForSelector('#profileBtn .has-photo img');
    await until(() => tasksJson().profile && tasksJson().profile.name === 'Sara Ali' && /^data:image\/jpeg;base64,/.test(tasksJson().profile.photo), 'saved in tasks.json');
    await board.screenshot({ path: path.join(shots, 'profile.png') });
    await board.keyboard.press('Escape');
  });

  await step('closing the board hides it, Flow keeps running', async () => {
    await main(() => global.flowTest.windows().board.close());
    await new Promise(r => setTimeout(r, 300));
    assert.equal(await main(() => global.flowTest.windows().board.isVisible()), false);
    assert.equal(await main(() => !global.flowTest.windows().board.isDestroyed()), true);
    // Alt+F4 on the quick-add box, the pin or the card only hides it.
    await main(() => { const w = global.flowTest.windows(); for (const k of ['qa', 'pin', 'card']) w[k].close(); });
    await new Promise(r => setTimeout(r, 300));
    assert.deepEqual(await main(() => { const w = global.flowTest.windows(); return ['qa', 'pin', 'card'].filter(k => w[k].isDestroyed()); }), []);
  });

  assert.deepEqual(errors, [], 'no errors in the board console');
  const log = fs.readFileSync(path.join(data, 'flow.log'), 'utf8');
  assert.ok(!/tick:|crashed|unreadable/.test(log), 'no errors in flow.log:\n' + log);
  console.log(`\nAll good. Screenshots in ${shots}`);
} catch (e) {
  console.log('FAILED\n', e.message);
  if (errors.length) console.log('board console errors:', errors);
  try { console.log('alarms state:', await main(() => { const s = global.flowTest.store, now = Date.now(); return { mode: global.flowTest.cardMode, events: s.alarmEvents(now - 3600000, now).map(e => e.key), routines: s.view && s.view.routines, now: new Date().toString() }; })); } catch {}
  try { console.log(fs.readFileSync(path.join(data, 'flow.log'), 'utf8')); } catch {}
  process.exitCode = 1;
} finally {
  await Promise.race([app.evaluate(({ app }) => { app.exit(0); }), new Promise(r => setTimeout(r, 3000))]).catch(() => {});
  process.exit(process.exitCode || 0);   // don't wait on Playwright's pipe after Electron has gone
}
