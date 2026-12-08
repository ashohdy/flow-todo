// Run: node --test test/store.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const { Store, pruneMarks } = createRequire(import.meta.url)('../src/store.js');

const made = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-store-')); made.push(d); return d; };
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });
// "Now" is Tuesday 8 Dec 2026, 18:00 local time; the clock can be moved.
let NOW = new Date(2026, 11, 8, 18, 0).getTime();
const now = () => NOW;
const H = { 'x-flow-token': 'tok', 'x-flow-client': 'page1' };
const q = s => new URLSearchParams(s);
const mk = (o = {}) => ({ id: 't' + Math.random().toString(36).slice(2, 7), title: 'Card', col: 'todo', due: '', time: '', prio: 0, done: false, archived: false, ...o });
const db = (tasks, extra = {}) => ({ tasks, columns: [], projects: [], settings: { wrapUp: '17:30' }, opSeq: 0, ...extra });

test('rejects pages without the token', () => {
  const s = new Store(tmp(), { now, token: 'tok' });
  assert.equal(s.handle('GET', '/api/state', q(''), {}).status, 403);
  assert.equal(s.handle('GET', '/api/state', q(''), H).status, 200);
});

test('first save creates tasks.json; a stale base gets 409 with the latest', () => {
  const dir = tmp(), s = new Store(dir, { now, token: 'tok' });
  const first = JSON.parse(s.handle('GET', '/api/state', q(''), H).body);
  assert.equal(first.db, null);
  const put = s.handle('PUT', '/api/state', q(`base=${first.rev}&seq=0`), H, JSON.stringify(db([mk({ title: 'A' })])));
  assert.equal(put.status, 200);
  const rev = JSON.parse(put.body).rev;
  assert.ok(rev > first.rev);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'tasks.json'), 'utf8')).tasks[0].title, 'A');
  // another page still on the old version
  const stale = s.handle('PUT', '/api/state', q(`base=${first.rev}&seq=0`), { ...H, 'x-flow-client': 'page2' }, JSON.stringify(db([])));
  assert.equal(stale.status, 409);
  assert.equal(JSON.parse(stale.body).db.tasks[0].title, 'A');
  // force overwrites
  assert.equal(s.handle('PUT', '/api/state', q(`base=1&seq=0&force=1`), H, JSON.stringify(db([]))).status, 200);
  assert.ok(fs.existsSync(path.join(dir, 'tasks.json.bak')));
});

test('rejects bodies that are not a Flow board', () => {
  const s = new Store(tmp(), { now, token: 'tok' });
  assert.equal(s.handle('PUT', '/api/state', q(`base=${s.rev}`), H, 'nope').status, 400);
  assert.equal(s.handle('PUT', '/api/state', q(`base=${s.rev}`), H, '{"x":1}').status, 400);
});

test('version survives a restart (stored as the file write time)', () => {
  const dir = tmp(), s = new Store(dir, { now, token: 'tok' });
  const r = JSON.parse(s.handle('PUT', '/api/state', q(`base=${s.rev}`), H, JSON.stringify(db([]))).body).rev;
  const again = new Store(dir, { now, token: 'tok' });
  assert.equal(again.rev, r);
});

test('pin ops reach a waiting page and are dropped once the page saved them', async () => {
  const dir = tmp(), s = new Store(dir, { now, token: 'tok' });
  s.handle('PUT', '/api/state', q(`base=${s.rev}`), H, JSON.stringify(db([])));
  const wait = s.handle('GET', '/api/wait', q(`rev=${s.rev}&seq=0`), H);
  assert.ok(wait instanceof Promise);
  s.addOp({ op: 'add', text: 'Buy milk tomorrow' });
  const got = JSON.parse((await wait).body);
  assert.equal(got.ops.length, 1);
  assert.equal(got.ops[0].text, 'Buy milk tomorrow');
  assert.equal(got.db, null, 'tasks unchanged, so no db in the reply');
  assert.deepEqual(s.pendingAdds(), ['Buy milk tomorrow']);
  // the page applies it and saves with opSeq = 1
  s.handle('PUT', '/api/state', q(`base=${s.rev}&seq=1`), H, JSON.stringify(db([mk({ title: 'Buy milk' })], { opSeq: 1 })));
  assert.equal(s.ops.length, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'pending-ops.json'), 'utf8')).ops, []);
});

test('a page is not sent its own save back, other pages are', async () => {
  const s = new Store(tmp(), { now, token: 'tok' });
  const base = s.rev;
  const mine = s.handle('GET', '/api/wait', q(`rev=${base}&seq=0`), H);
  const other = s.handle('GET', '/api/wait', q(`rev=${base}&seq=0`), { ...H, 'x-flow-client': 'page2' });
  s.handle('PUT', '/api/state', q(`base=${base}`), H, JSON.stringify(db([mk()])));
  assert.equal(JSON.parse((await mine).body).db, null);
  assert.equal(JSON.parse((await other).body).db.tasks.length, 1);
});

test('idle waiters are answered after 25 seconds', async () => {
  const s = new Store(tmp(), { now, token: 'tok' });
  const w = s.handle('GET', '/api/wait', q(`rev=${s.rev}&seq=0`), H);
  NOW += 26000; s.expireWaiters(); NOW -= 26000;
  assert.equal((await w).status, 200);
});

test('an edit on disk is picked up and sent as by "file"', async () => {
  const dir = tmp(), s = new Store(dir, { now, token: 'tok' });
  s.handle('PUT', '/api/state', q(`base=${s.rev}`), H, JSON.stringify(db([])));
  const w = s.handle('GET', '/api/wait', q(`rev=${s.rev}&seq=0`), H);
  fs.writeFileSync(path.join(dir, 'tasks.json'), JSON.stringify(db([mk({ title: 'From OneDrive' })])));
  fs.utimesSync(path.join(dir, 'tasks.json'), new Date(), new Date(NOW + 5000));
  assert.equal(s.checkFile(), true);
  const got = JSON.parse((await w).body);
  assert.equal(got.by, 'file');
  assert.equal(got.db.tasks[0].title, 'From OneDrive');
});

test('today list: due today or earlier, open, not archived, overdue first then by time', () => {
  const s = new Store(tmp(), { now, token: 'tok' });
  s.handle('PUT', '/api/state', q(`base=${s.rev}`), H, JSON.stringify(db([
    mk({ id: 'a', title: 'Later today', due: '2026-12-08', time: '20:00' }),
    mk({ id: 'b', title: 'No time', due: '2026-12-08' }),
    mk({ id: 'c', title: 'Overdue', due: '2026-12-01' }),
    mk({ id: 'd', title: 'Tomorrow', due: '2026-12-09' }),
    mk({ id: 'e', title: 'Done', due: '2026-12-08', done: true, doneAt: NOW }),
    mk({ id: 'f', title: 'Archived', due: '2026-12-08', archived: true }),
    mk({ id: 'g', title: 'Morning', due: '2026-12-08', time: '09:00' }),
  ])));
  assert.deepEqual(s.todayTasks().map(t => t.title), ['Overdue', 'Morning', 'Later today', 'No time']);
  assert.equal(s.todayTasks()[0].overdue, true);
  assert.equal(s.doneTodayCount(), 1);
  s.addOp({ op: 'complete', id: 'g', due: '2026-12-08' });
  assert.deepEqual(s.todayTasks().map(t => t.title), ['Overdue', 'Later today', 'No time']);
  assert.equal(s.doneTodayCount(), 2);
});

test('reminders fire once, can be snoozed, and old misses stay quiet', () => {
  const s = new Store(tmp(), { now, token: 'tok' });
  s.handle('PUT', '/api/state', q(`base=${s.rev}`), H, JSON.stringify(db([
    mk({ id: 'now', title: 'Call Sara', due: '2026-12-08', time: '17:55' }),
    mk({ id: 'old', title: 'This morning', due: '2026-12-08', time: '09:00' }),
    mk({ id: 'soon', title: 'Later', due: '2026-12-08', time: '19:00' }),
  ])));
  const marks = { fired: {}, snoozed: {} };
  assert.deepEqual(s.dueReminders(marks).map(r => r.title), ['Call Sara']);
  assert.deepEqual(s.dueReminders(marks), [], 'fires once');
  assert.ok(marks.fired['old|2026-12-08|09:00'], 'missed one is marked so it never pops up');
  // snooze 10 minutes
  const key = 'now|2026-12-08|17:55';
  delete marks.fired[key]; marks.snoozed[key] = NOW + 10 * 60000;
  assert.deepEqual(s.dueReminders(marks), []);
  NOW += 11 * 60000;
  assert.deepEqual(s.dueReminders(marks).map(r => r.title), ['Call Sara']);
  NOW -= 11 * 60000;
  pruneMarks(marks, NOW + 4 * 86400000);
  assert.deepEqual(marks.fired, {});
});

test('wrap-up shows once a day after its time, not when started hours late', () => {
  const s = new Store(tmp(), { now, token: 'tok' });
  s.handle('PUT', '/api/state', q(`base=${s.rev}`), H, JSON.stringify(db([])));
  const marks = {};
  assert.equal(s.wrapUpDue(marks), true);      // 18:00, wrap-up 17:30
  assert.equal(s.wrapUpDue(marks), false);
  const late = {}; NOW += 3 * 3600000;
  assert.equal(s.wrapUpDue(late), false);       // 21:00: skipped, but marked done for today
  assert.equal(late.wrapDay, '2026-12-08');
  NOW -= 3 * 3600000;
});

test('daily backups keep the last 14 days', () => {
  const dir = tmp(), s = new Store(dir, { now, token: 'tok' });
  s.handle('PUT', '/api/state', q(`base=${s.rev}`), H, JSON.stringify(db([])));
  fs.mkdirSync(path.join(dir, 'backups'));
  for (let d = 1; d <= 16; d++) fs.writeFileSync(path.join(dir, 'backups', `tasks-2026-11-${String(d).padStart(2, '0')}.json`), '{}');
  const marks = {};
  assert.equal(s.dailyBackup(marks), true);
  const files = fs.readdirSync(path.join(dir, 'backups')).sort();
  assert.equal(files.length, 14);
  assert.equal(files.at(-1), 'tasks-2026-12-08.json');
  assert.equal(s.dailyBackup(marks), false, 'once a day');
});

test('switching data folder: copy brings the cards, adopt takes the ones there', async () => {
  const a = tmp(), b = tmp(), c = tmp();
  const s = new Store(a, { now, token: 'tok' });
  s.handle('PUT', '/api/state', q(`base=${s.rev}`), H, JSON.stringify(db([mk({ title: 'Mine' })])));
  s.switchDir(b, 'copy');
  assert.equal(JSON.parse(fs.readFileSync(path.join(b, 'tasks.json'), 'utf8')).tasks[0].title, 'Mine');
  fs.writeFileSync(path.join(c, 'tasks.json'), JSON.stringify(db([mk({ title: 'Theirs' })])));
  const w = s.handle('GET', '/api/wait', q(`rev=${s.rev}&seq=0`), H);
  s.switchDir(c, 'adopt');
  const got = JSON.parse((await w).body);
  assert.equal(got.by, 'folder');
  assert.equal(got.db.tasks[0].title, 'Theirs');
  assert.equal(JSON.parse(fs.readFileSync(path.join(b, 'tasks.json'), 'utf8')).tasks[0].title, 'Mine', 'old folder left alone');
});

test('reads tasks.json written by the PowerShell pin (UTF-8 with BOM)', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'tasks.json'), '﻿' + JSON.stringify(db([mk({ title: 'بكرة', due: '2026-12-08' })], { opSeq: 7 })));
  const s = new Store(dir, { now, token: 'tok' });
  assert.equal(s.todayTasks()[0].title, 'بكرة');
  assert.equal(s.nextSeq, 8);
});
