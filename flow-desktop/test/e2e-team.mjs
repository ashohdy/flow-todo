// End-to-end check of teams: node test/e2e-team.mjs
// Runs two copies of Flow (a leader and a member), each with its own data folder, sharing a fake
// team server file (src/team-fake.js) in place of Supabase. Screenshots go to test/shots/.
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('..', import.meta.url));
const shots = path.join(root, 'test', 'shots');
fs.mkdirSync(shots, { recursive: true });
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-team-e2e-'));
const server = path.join(base, 'server.json');
const errors = [];
const step = async (name, fn) => { process.stdout.write(`- ${name} … `); await fn(); console.log('ok'); };

async function launch(who) {
  const data = path.join(base, who); fs.mkdirSync(data);
  const app = await electron.launch({ args: ['.'], cwd: root, env: { ...process.env, FLOW_USER_DATA: data, FLOW_FAKE_TEAM: server } });
  let board;
  for (let i = 0; i < 100 && !board; i++) { board = app.windows().find(w => w.url().endsWith('Flow.html')); if (!board) await new Promise(r => setTimeout(r, 100)); }
  board.on('pageerror', e => errors.push(`${who}: ${e}`));
  board.on('console', m => { if (m.type() === 'error') errors.push(`${who}: ${m.text()}`); });
  await board.waitForSelector('.card', { timeout: 15000 });
  await app.evaluate(({}) => global.flowTest.windows().board.show());
  return { app, board, data };
}
const L = await launch('leader'), M = await launch('member');
const tasksOf = x => JSON.parse(fs.readFileSync(path.join(x.data, 'tasks.json'), 'utf8')).tasks;
const until = async (check, what, ms = 12000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await check()) return; await new Promise(r => setTimeout(r, 200)); } assert.fail(`timed out: ${what}`); };

try {
  await step('leader creates a team and gets a team code', async () => {
    await L.board.click('#settingsBtn');
    await L.board.click('[data-team="dlg"]');
    await L.board.click('[data-tmode="create"]');
    await L.board.fill('#tUrl', 'https://example.supabase.co');
    await L.board.fill('#tKey', 'public-key');
    await L.board.fill('#tTeam', 'Ops team');
    await L.board.fill('#tName', 'Mona');
    await L.board.fill('#tEmail', 'mona@example.com');
    await L.board.fill('#tPass', 'secret123');
    await L.board.click('#teamForm [type=submit]');
    await L.board.waitForFunction(() => (document.getElementById('tCodeOut')?.value || '').startsWith('FLOW-'), null, { timeout: 10000 });
    await L.board.screenshot({ path: path.join(shots, 'team-leader-code.png') });
  });
  const code = await L.board.inputValue('#tCodeOut');

  await step('a member joins with the code', async () => {
    await M.board.click('#settingsBtn');
    await M.board.click('[data-team="dlg"]');
    await M.board.screenshot({ path: path.join(shots, 'team-join.png') });
    await M.board.fill('#tCode', code);
    await M.board.waitForSelector('#tCodeHost:has-text("example.supabase.co")');
    await M.board.fill('#tName', 'Omar');
    await M.board.fill('#tEmail', 'omar@example.com');
    await M.board.fill('#tPass', 'short');
    await M.board.click('#teamForm [type=submit]');
    assert.equal(await M.board.evaluate(() => document.getElementById('tPass').validity.tooShort), true, 'short password stopped');
    await M.board.fill('#tPass', 'secret123');
    await M.board.click('#teamForm [type=submit]');
    await M.board.waitForSelector('#teamBody:has-text("You’re a member")', { timeout: 10000 });
    await M.board.keyboard.press('Escape');
    assert.equal(await M.board.locator('[data-view="team"]').count(), 0, 'members have no Team view');
  });

  await step('leader assigns with @name in the Team view', async () => {
    await L.board.click('[data-tact="view"]');
    await L.board.waitForSelector('.trow:has-text("Omar")', { timeout: 10000 });
    await L.board.fill('#assignText', 'Prepare report tomorrow 10am !1 @omar');
    await L.board.waitForSelector('#assignChips:has-text("Omar")');
    await L.board.press('#assignText', 'Enter');
    await L.board.waitForSelector('.trow:has-text("Omar") .tcol.todo .tcard:has-text("Prepare report")', { timeout: 8000 });
  });

  await step('the card appears on the member’s board, locked except for moving', async () => {
    await M.board.waitForSelector('.card:has-text("Prepare report") .pill.from:has-text("Mona")', { timeout: 10000 });
    await until(() => tasksOf(M).some(x => x.title === 'Prepare report'), 'saved in the member’s tasks.json');
    const t = tasksOf(M).find(x => x.title === 'Prepare report');
    assert.ok(t.team && t.prio === 1 && t.time === '10:00', 'saved with its team, priority and time');
    await M.board.click('.card:has-text("Prepare report") .body');
    await M.board.waitForSelector('#panel .p-team');
    assert.equal(await M.board.getAttribute('#panel [data-f="title"]', 'readonly'), '');
    assert.equal(await M.board.isDisabled('#panel [data-f="due"]'), true);
    await M.board.screenshot({ path: path.join(shots, 'team-member-card.png') });
    const second = await M.board.evaluate(() => [...document.querySelectorAll('#pf-col option')][1].value);
    await M.board.selectOption('#pf-col', second);
    await M.board.keyboard.press('Escape');
  });

  await step('the leader sees it move to In progress', async () => {
    await L.board.waitForSelector('.trow:has-text("Omar") .tcol.doing .tcard:has-text("Prepare report")', { timeout: 12000 });
    await L.board.fill('#assignText', 'Monthly call with the supplier friday');
    await L.board.selectOption('#assignWho', { label: 'Omar' });
    await L.board.press('#assignText', 'Enter');
    await L.board.waitForSelector('.tcard:has-text("Monthly call with the supplier")');
    await L.board.screenshot({ path: path.join(shots, 'team-view.png') });
  });

  await step('the leader opens Omar’s card; Omar renames himself and the leader sees it', async () => {
    await L.board.click('.trow [data-member]:has-text("Omar")');
    await L.board.waitForSelector('#memberBody .metric:has-text("In progress")');
    await L.board.waitForSelector('#memberBody .metric:has-text("Done"):has-text("all time")', { timeout: 8000 });
    assert.match(await L.board.textContent('#memberBody .metric:has-text("In progress") b'), /^1$/);
    assert.match(await L.board.textContent('#memberBody'), /joined today/);
    await L.board.screenshot({ path: path.join(shots, 'team-member-profile.png') });
    await L.board.keyboard.press('Escape');

    await M.board.click('#profileBtn');
    await M.board.waitForSelector('#profileBody .pf-head:has-text("Omar")');   // the name he joined with
    await M.board.waitForSelector('#profileBody:has-text("Ops team · Member")');
    await M.board.click('[data-pf="edit"]');
    await M.board.fill('#pfName', 'Omar Khaled');
    // A 1×1 PNG: the team gets a 64 px JPEG of it.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
    await M.board.setInputFiles('#pfFile', { name: 'me.png', mimeType: 'image/png', buffer: png });
    await M.board.waitForSelector('#profileBody .pf-head .has-photo img');
    await M.board.click('#pfForm [type=submit]');
    await M.board.waitForSelector('#profileBody .pf-head:has-text("Omar Khaled")', { timeout: 8000 });
    await M.board.keyboard.press('Escape');
    await L.board.waitForSelector('.trow [data-member]:has-text("Omar Khaled")', { timeout: 12000 });
    await L.board.waitForSelector('.trow [data-member]:has-text("Omar Khaled") .has-photo img', { timeout: 12000 });
    const shared = await L.board.getAttribute('.trow [data-member]:has-text("Omar Khaled") .has-photo img', 'src');
    assert.match(shared, /^data:image\/jpeg;base64,/);
    assert.ok(shared.length < 20000, 'a small copy');
    await L.board.screenshot({ path: path.join(shots, 'team-photos.png') });
  });

  await step('the leader is told when Omar finishes a card', async () => {
    assert.deepEqual(await L.app.evaluate(() => global.flowTest.finishedLog.map(x => x.title)), [], 'nothing yet');
    await M.board.click('.card:has-text("Monthly call with the supplier") .body');
    const done = await M.board.evaluate(() => [...document.querySelectorAll('#pf-col option')].at(-1).value);
    await M.board.selectOption('#pf-col', done);
    await M.board.keyboard.press('Escape');
    await until(async () => (await L.app.evaluate(() => global.flowTest.finishedLog.map(x => x.title))).includes('Monthly call with the supplier'), 'the leader’s notice');
    const log = await L.app.evaluate(() => global.flowTest.finishedLog);
    assert.equal(log.length, 1); assert.equal(log[0].name, 'Omar Khaled');
    // The switch in Team settings turns it off.
    await L.board.click('#settingsBtn'); await L.board.click('[data-team="dlg"]');
    await L.board.click('[data-tact="notify"]');
    await L.board.waitForFunction(() => !document.querySelector('[data-tact="notify"]').checked);
    await L.board.screenshot({ path: path.join(shots, 'team-leader-settings.png') });
    await until(async () => (await L.app.evaluate(() => global.flowTest.cfg.team.notify)) === false, 'saved off');
    await L.board.click('[data-tact="notify"]');
    await until(async () => (await L.app.evaluate(() => global.flowTest.cfg.team.notify)) === true, 'saved on');
    await L.board.keyboard.press('Escape');
  });

  await step('leader edits and deletes; the member’s board follows', async () => {
    await L.board.click('.tcard:has-text("Prepare report")');
    await L.board.fill('#tcTitle', 'Prepare the report');
    await L.board.click('#tcardForm [type=submit]');
    await M.board.waitForSelector('.card:has-text("Prepare the report")', { timeout: 12000 });
    await until(() => ['Prepare the report', 'Monthly call with the supplier'].every(n => tasksOf(M).some(x => x.title === n)), 'both cards saved');
    assert.equal(tasksOf(M).find(x => x.title === 'Prepare the report').col !== tasksOf(M).find(x => x.title === 'Monthly call with the supplier').col, true, 'member’s column kept');
    await L.board.click('.tcard:has-text("Monthly call with the supplier")');
    await L.board.click('#tcDel'); await L.board.click('#tcDel');
    await until(async () => !(await M.board.locator('.card:has-text("Monthly call with the supplier")').count()), 'card removed from the member’s board');
  });

  await step('the member signs out and back in; their cards follow', async () => {
    await M.board.click('#settingsBtn');
    await M.board.click('[data-team="dlg"]');
    await M.board.click('[data-tact="logout"]');
    await M.board.waitForSelector('#teamBody [data-tmode="signin"][aria-pressed="true"]', { timeout: 8000 });
    await until(() => !tasksOf(M).some(t => t.team), 'team cards off this PC');
    await L.board.waitForSelector('.trow:has-text("Omar")', { timeout: 5000 });   // still in the team
    await M.board.fill('#tCode', code);
    await M.board.fill('#tEmail', 'omar@example.com');
    await M.board.fill('#tPass', 'wrongpass1');
    await M.board.click('#teamForm [type=submit]');
    await M.board.waitForSelector('#teamBody .t-err:has-text("match")', { timeout: 8000 });
    // The browser logs that refused request as a console error: expected here, once.
    const bad = e => /^member: .*status of 400/.test(e);
    await until(() => errors.some(bad), 'the refused sign-in logged');
    errors.splice(errors.findIndex(bad), 1);
    await M.board.fill('#tPass', 'secret123');
    await M.board.click('#teamForm [type=submit]');
    await M.board.waitForSelector('#teamBody:has-text("You’re a member")', { timeout: 10000 });
    await M.board.screenshot({ path: path.join(shots, 'team-signed-in.png') });
    await M.board.keyboard.press('Escape');
    await M.board.waitForSelector('.card:has-text("Prepare the report") .pill.from', { timeout: 12000 });
  });

  await step('the member leaves; their cards go back to the leader, unassigned', async () => {
    await M.board.click('#settingsBtn');
    await M.board.click('[data-team="dlg"]');
    await M.board.click('[data-tact="leave"]'); await M.board.click('[data-tact="leave"]');
    await M.board.waitForSelector('#teamBody:has-text("Join a team")', { timeout: 8000 });
    await until(() => !tasksOf(M).some(t => t.team), 'team cards removed');
    await L.board.waitForSelector('.trow.unassigned .tcard:has-text("Prepare the report")', { timeout: 10000 });
    assert.equal(await L.board.locator('.trow:has-text("Omar")').count(), 0, 'Omar’s row is gone');
    await L.board.screenshot({ path: path.join(shots, 'team-unassigned.png') });
    // Hand it on: here, to the leader herself.
    await L.board.click('.trow.unassigned .tcard:has-text("Prepare the report")');
    await L.board.selectOption('#tcWho', { label: 'Mona' });
    await L.board.click('#tcardForm [type=submit]');
    await L.board.waitForFunction(() => !document.querySelector('.trow.unassigned'), null, { timeout: 10000 });
    await L.board.waitForSelector('.trow:has-text("Mona") .tcard:has-text("Prepare the report")', { timeout: 5000 });
    // Opening Omar's card earlier loaded every finished card, so the Team view says so.
    await L.board.waitForSelector('.t-older:has-text("every finished card")', { timeout: 5000 });
  });

  assert.deepEqual(errors, [], 'no errors in the board consoles');
  for (const x of [L, M]) {
    const log = fs.readFileSync(path.join(x.data, 'flow.log'), 'utf8');
    assert.ok(!/tick:|crashed|unreadable/.test(log), 'no errors in flow.log:\n' + log);
  }
  console.log(`\nAll good. Screenshots in ${shots}`);
} catch (e) {
  console.log('FAILED\n', e.message);
  if (errors.length) console.log('console errors:', errors);
  for (const x of [L, M]) { try { console.log(fs.readFileSync(path.join(x.data, 'flow.log'), 'utf8')); } catch {} }
  process.exitCode = 1;
} finally {
  for (const x of [L, M]) await Promise.race([x.app.evaluate(({ app }) => { app.exit(0); }), new Promise(r => setTimeout(r, 3000))]).catch(() => {});
  process.exit(process.exitCode || 0);
}
