// Manual check that Windows really shows the leader's "Team card done" notification.
// Run after `npm run dist`:  node test/notify-check.mjs
// The built Flow (dist/win-unpacked) runs as the leader with an empty data folder and a stand-in
// team server; a member in Node finishes a card; the screen is captured while the notification
// is up (test/shots/notification.png) and the result written to test/shots/notification.json.
// Your own cards and settings are not touched.
import { _electron } from 'playwright-core';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));
const { Store } = require('./src/store.js'); const { Team } = require('./src/team.js'); const { fakeBackend } = require('./src/team-fake.js');
const shots = path.join(root, 'test', 'shots'); fs.mkdirSync(shots, { recursive: true });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'flownote-'));
const server = path.join(tmp(), 'server.json'), data = tmp();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logLines = () => { try { return fs.readFileSync(path.join(data, 'flow.log'), 'utf8').split('\n'); } catch { return []; } };
const capture = file => execFileSync('powershell', ['-NoProfile', '-Command', `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type 'using System.Runtime.InteropServices; public class D { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
[D]::SetProcessDPIAware() | Out-Null
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($bmp).CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
$bmp.Save('${file}', [System.Drawing.Imaging.ImageFormat]::Png)`]);

const result = {};
const app = await _electron.launch({ executablePath: path.join(root, 'dist', 'win-unpacked', 'Flow.exe'), timeout: 30000,
  env: { ...process.env, FLOW_USER_DATA: data, FLOW_FAKE_TEAM: server, FLOW_NO_UPDATES: '1' } });
try {
  const { code } = await app.evaluate(async () => {
    for (let i = 0; i < 100 && !global.flowTest?.team; i++) await new Promise(r => setTimeout(r, 100));
    return global.flowTest.team.create({ url: 'https://x.supabase.co', key: 'k', teamName: 'Notification check', name: 'Leader', email: 'lead@example.com', password: 'secret123' });
  });
  const store = new Store(tmp(), { token: 't' });
  store.view = { columns: [{ id: 'todo', name: 'To Do' }, { id: 'done', name: 'Done', done: true }], tasks: [], projects: [] };
  let saved = null;
  const M = new Team({ store, connect: () => fakeBackend(server), load: () => saved, save: c => { saved = c; } });
  await M.join({ code, name: 'Omar', email: 'omar@example.com', password: 'secret123' });
  await app.evaluate(async () => global.flowTest.team.sync());
  await app.evaluate(async (_, a) => global.flowTest.team.assign({ title: 'Prepare the monthly report', assignee: a }), saved.userId);
  await app.evaluate(async () => global.flowTest.team.sync());   // the leader's first look only sets the mark

  const [card] = await M.backend.myTasks(saved.teamId);
  await M.backend.setStatus(card.id, 'done');
  await app.evaluate(async () => global.flowTest.team.sync());
  let said; for (let i = 0; i < 50 && !said; i++) { said = logLines().find(l => /notification (shown|failed|not supported)/.test(l)); if (!said) await sleep(100); }
  await sleep(1500);   // let it slide in
  capture(path.join(shots, 'notification.png'));
  Object.assign(result, { windows: said ? said.replace(/^\S+\s+/, '') : 'nothing logged', finished: await app.evaluate(() => global.flowTest.finishedLog) });
  // What a click on it does: Flow's board opens on the Team view.
  await app.evaluate(() => { for (const n of global.flowTest.notes) n.emit('click'); });
  await sleep(1500);
  result.afterClick = { boardShown: await app.evaluate(() => global.flowTest.windows().board.isVisible()),
    view: await app.evaluate(() => global.flowTest.windows().board.webContents.executeJavaScript("localStorage.getItem('flow.view')")) };
} catch (e) { result.error = String(e && e.stack || e); }
finally {
  fs.writeFileSync(path.join(shots, 'notification.json'), JSON.stringify(result, null, 1));
  console.log(JSON.stringify(result, null, 1));
  await Promise.race([app.close(), sleep(8000)]);
  try { app.process().kill(); } catch {}
  process.exit(result.error ? 1 : 0);
}
