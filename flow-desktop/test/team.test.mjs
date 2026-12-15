// Team sync logic, with two Flow installs (leader and member) sharing the fake team server.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Team, encodeCode, decodeCode, statusOf, needsApply, statusChanges } = require('../src/team.js');
const { fakeBackend } = require('../src/team-fake.js');
const { Store } = require('../src/store.js');

const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-team-')); dirs.push(d); return d; };
const teams = [];
after(() => { for (const t of teams) t.stop(); for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

const COLS = [{ id: 'todo', name: 'To Do' }, { id: 'doing', name: 'In Progress' }, { id: 'review', name: 'Review' }, { id: 'done', name: 'Done', done: true }];

test('team codes round-trip and reject junk', () => {
  const c = encodeCode({ url: 'https://abc.supabase.co', key: 'sb_publishable_x', code: 'A1B2C3D4E5F6' });
  assert.match(c, /^FLOW-[\w-]+$/);
  assert.deepEqual(decodeCode(`  ${c}\n`), { url: 'https://abc.supabase.co', key: 'sb_publishable_x', code: 'A1B2C3D4E5F6' });
  assert.throws(() => decodeCode('hello'), /starts with FLOW-/);
  assert.throws(() => decodeCode(c.slice(0, 20)), /incomplete/);
  assert.throws(() => decodeCode('FLOW-' + Buffer.from(JSON.stringify({ u: 'http://x', k: 'k', c: 'c' })).toString('base64url')), /incomplete/);
});

test('a card’s column means a status', () => {
  assert.equal(statusOf({ col: 'todo' }, COLS), 'todo');
  assert.equal(statusOf({ col: 'doing' }, COLS), 'doing');
  assert.equal(statusOf({ col: 'review' }, COLS), 'doing');
  assert.equal(statusOf({ col: 'done' }, COLS), 'done');
  assert.equal(statusOf({ col: 'todo', done: true }, COLS), 'done');
  assert.equal(statusOf({ col: 'gone' }, COLS), 'todo');
});

test('board vs server comparison', () => {
  const server = [{ id: 's1', title: 'Report', notes: '', due: '2026-12-11', time: '10:00', prio: 1, status: 'todo', created_by: 'L' }];
  const names = { L: 'Mona' };
  const card = { id: 'x', col: 'todo', title: 'Report', notes: '', due: '2026-12-11', time: '10:00', prio: 1, team: { id: 's1', team: 'T', by: 'Mona' } };
  const view = t => ({ columns: COLS, tasks: [t] });
  assert.equal(needsApply(view(card), 'T', server, names), false);
  assert.equal(needsApply(view({ ...card, title: 'Old' }), 'T', server, names), true, 'leader renamed it');
  assert.equal(needsApply({ columns: COLS, tasks: [] }, 'T', server, names), true, 'new card');
  assert.equal(needsApply(view(card), 'T', [], names), true, 'card removed');
  assert.equal(needsApply(view({ ...card, team: { ...card.team, team: 'other' } }), 'T', server, names), true);
  assert.deepEqual(statusChanges(view(card), 'T', server), []);
  assert.deepEqual(statusChanges(view({ ...card, col: 'review' }), 'T', server), [{ id: 's1', status: 'doing' }]);
  assert.deepEqual(statusChanges(view({ ...card, col: 'done', done: true }), 'T', server), [{ id: 's1', status: 'done' }]);
});

// One Flow install: a store with a board-like apply step, and a Team on a shared fake server.
function install(serverFile, opts = {}) {
  const store = new Store(tmp(), { token: 't' });
  store.view = { columns: COLS, tasks: [], projects: [] };
  let saved = null;
  const finished = [];
  const team = new Team({ store, connect: () => fakeBackend(serverFile, opts), load: () => saved, save: c => { saved = c; }, onFinished: list => finished.push(...list) });
  teams.push(team);
  // What the board does with {op:'team'}: add, update and remove the team's cards.
  const applyBoard = () => {
    for (const o of store.ops.filter(x => x.op === 'team')) {
      const keep = new Set(o.tasks.map(t => t.id));
      store.view.tasks = store.view.tasks.filter(t => !(t.team && t.team.team === o.team.id && !keep.has(t.team.id)));
      for (const r of o.tasks) {
        let t = store.view.tasks.find(x => x.team && x.team.id === r.id);
        if (!t) store.view.tasks.push(t = { id: 'local-' + r.id, col: r.status === 'done' ? 'done' : 'todo', done: r.status === 'done' });
        Object.assign(t, { title: r.title, notes: r.notes, due: r.due, time: r.time, prio: r.prio, team: { id: r.id, team: o.team.id, by: r.by } });
      }
    }
    store.ops = store.ops.filter(x => x.op !== 'team');
  };
  return { store, team, applyBoard, cfg: () => saved, finished };
}

test('leader assigns, member gets it, moves it, leader sees the status', async () => {
  const server = path.join(tmp(), 'server.json');
  const L = install(server), M = install(server);
  const ls = await L.team.create({ url: 'https://x.supabase.co', key: 'k', teamName: 'Ops', name: 'Mona', email: 'mona@example.com', password: 'secret123' });
  assert.equal(ls.role, 'leader');
  const code = ls.code;
  assert.match(code, /^FLOW-/);
  await assert.rejects(M.team.join({ code, name: 'Omar', email: 'omar@example.com', password: 'short' }), /at least 8/);
  const ms = await M.team.join({ code, name: 'Omar', email: 'omar@example.com', password: 'secret123' });
  assert.equal(ms.role, 'member'); assert.equal(ms.teamName, 'Ops'); assert.equal(ms.code, undefined, 'members don’t get the code');

  await L.team.sync();
  const omar = (await L.team.status()).members.find(m => m.name === 'Omar');
  await L.team.assign({ title: 'Prepare report', due: '2026-12-11', time: '10:00', prio: 1, assignee: omar.id });
  await assert.rejects(L.team.assign({ title: 'x', assignee: 'nobody' }), /Pick who/);
  await assert.rejects(M.team.assign({ title: 'x', assignee: omar.id }), /Only the team leader/);

  await M.team.sync();
  const op = M.store.ops.find(o => o.op === 'team');
  assert.equal(op.tasks.length, 1);
  assert.deepEqual({ ...op.tasks[0], id: undefined }, { id: undefined, status: 'todo', title: 'Prepare report', notes: '', due: '2026-12-11', time: '10:00', prio: 1, by: 'Mona' });
  M.applyBoard();
  await M.team.sync();
  assert.equal(M.store.ops.length, 0, 'in step: nothing more to apply');

  // Omar moves it to Review, then Done.
  M.store.view.tasks[0].col = 'review';
  await M.team.sync();
  await L.team.sync();
  assert.equal((await L.team.status()).tasks[0].status, 'doing');
  Object.assign(M.store.view.tasks[0], { col: 'done', done: true });
  await M.team.sync(); await L.team.sync();
  assert.equal((await L.team.status()).tasks[0].status, 'done');

  // The leader renames it: Omar's card follows. Then deletes it: it leaves Omar's board.
  const id = (await L.team.status()).tasks[0].id;
  await L.team.update({ id, title: 'Prepare the report', due: '2026-12-11', time: '10:00', prio: 2 });
  await M.team.sync(); M.applyBoard();
  assert.equal(M.store.view.tasks[0].title, 'Prepare the report');
  assert.equal(M.store.view.tasks[0].prio, 2);
  assert.equal(M.store.view.tasks[0].col, 'done', 'Omar’s column is kept');
  await L.team.remove(id);
  await M.team.sync(); M.applyBoard();
  assert.equal(M.store.view.tasks.length, 0);
});

test('offline status changes are sent once the server is back', async () => {
  const server = path.join(tmp(), 'server.json');
  const L = install(server), M = install(server);
  const { code } = await L.team.create({ url: 'https://x.supabase.co', key: 'k', teamName: 'Ops', name: 'Mona', email: 'm@example.com', password: 'secret123' });
  await M.team.join({ code, name: 'Omar', email: 'o@example.com', password: 'secret123' });
  await L.team.sync();
  await L.team.assign({ title: 'Call supplier', assignee: M.cfg().userId });
  await M.team.sync(); M.applyBoard();
  const real = M.team.backend.setStatus;
  M.team.backend.setStatus = async () => { throw new Error('fetch failed'); };
  Object.assign(M.store.view.tasks[0], { col: 'done', done: true });
  await M.team.sync();
  const st = await M.team.status();
  assert.equal(st.online, false); assert.match(st.error, /Can’t reach the team server/);
  M.team.backend.setStatus = real;
  await M.team.sync();
  await L.team.sync();
  assert.equal((await L.team.status()).tasks[0].status, 'done');
  assert.equal((await M.team.status()).online, true);
});

test('removed by the leader: the team cards leave the board and Flow leaves the team', async () => {
  const server = path.join(tmp(), 'server.json');
  const L = install(server), M = install(server);
  const { code } = await L.team.create({ url: 'https://x.supabase.co', key: 'k', teamName: 'Ops', name: 'Mona', email: 'm@example.com', password: 'secret123' });
  await M.team.join({ code, name: 'Omar', email: 'o@example.com', password: 'secret123' });
  await L.team.sync();
  await L.team.assign({ title: 'Call supplier', assignee: M.cfg().userId });
  await M.team.sync(); M.applyBoard();
  await assert.rejects(L.team.leave(), /can’t leave/);
  await L.team.removeMember(M.cfg().userId);
  await M.team.sync();
  M.applyBoard();
  assert.equal(M.store.view.tasks.length, 0);
  assert.equal(M.cfg(), null);
  assert.equal((await M.team.status()).joined, false);
  // An old code no longer works after the leader makes a new one.
  await L.team.newCode();
  await assert.rejects(M.team.join({ code, name: 'Omar', email: 'o@example.com', password: 'secret123' }), /isn't valid/);
  await assert.rejects(M.team.join({ code, name: 'Omar', email: 'o@example.com', password: 'wrongpass1' }), /don’t match/);
});

// A fresh Flow start on the same PC: a new Team over the saved settings, with the given server.
function restart(x, backend) {
  const saved = x.cfg();
  const team = new Team({ store: x.store, connect: () => backend, load: () => saved, save: () => assert.fail('nothing to save') });
  teams.push(team);
  return team;
}
async function pair() {
  const server = path.join(tmp(), 'server.json');
  const L = install(server), M = install(server);
  const { code } = await L.team.create({ url: 'https://x.supabase.co', key: 'k', teamName: 'Ops', name: 'Mona', email: 'm@example.com', password: 'secret123' });
  await M.team.join({ code, name: 'Omar', email: 'o@example.com', password: 'secret123' });
  await L.team.sync();
  return { server, L, M, code };
}

test('starting offline keeps the sign-in; a refused sign-in asks for it again, this run only', async () => {
  const { server, M } = await pair();
  const offline = { ...fakeBackend(server), restore: async () => { throw new Error('fetch failed'); }, subscribe: () => () => {} };
  const t1 = restart(M, offline);
  await t1.start(); t1.stop();
  let st = await t1.status();
  assert.equal(st.signedOut, false, 'offline is not signed out');
  assert.match(st.error, /Can’t reach the team server/);

  const expired = { ...fakeBackend(server), myTasks: async () => { throw new Error('JWT expired'); } };
  await expired.signIn('o@example.com', 'secret123');
  const t2 = restart(M, expired);
  await t2.start(); t2.stop();
  await t2.sync();
  st = await t2.status();
  assert.equal(st.signedOut, true);
  assert.match(st.error, /Sign in again/);
  assert.equal(M.cfg().signedOut, undefined, 'never saved in the settings');
});

test('signing in again must use the account that joined', async () => {
  const { server, M } = await pair();
  const t = restart(M, fakeBackend(server));
  await t.start(); t.stop();
  assert.equal((await t.status()).signedOut, true, 'no saved sign-in');
  t.connect = () => fakeBackend(server);
  await assert.rejects(t.signInAgain({ email: 'someone@example.com', password: 'secret123' }), /different account/);
  assert.equal((await t.status()).joined, true, 'still in the team');
  const st = await t.signInAgain({ email: 'o@example.com', password: 'secret123' });
  t.stop();
  assert.equal(st.signedOut, false);
  assert.equal(st.error, '');
});

test('a board with one working column doesn’t undo the server’s “in progress”', () => {
  const cols = [{ id: 'todo', name: 'To Do' }, { id: 'done', name: 'Done', done: true }];
  const card = { id: 'x', col: 'todo', team: { id: 's1', team: 'T' } };
  const view = { columns: cols, tasks: [card] };
  assert.deepEqual(statusChanges(view, 'T', [{ id: 's1', status: 'doing' }]), []);
  assert.deepEqual(statusChanges(view, 'T', [{ id: 's1', status: 'done' }]), [{ id: 's1', status: 'todo' }], 'moved back out of Done');
  assert.deepEqual(statusChanges({ columns: COLS, tasks: [card] }, 'T', [{ id: 's1', status: 'doing' }]), [{ id: 's1', status: 'todo' }], 'two work columns: it was moved back');
});

test('the leader’s invite code is fetched once, and follows a new code', async () => {
  const { L } = await pair();
  let calls = 0;
  const real = L.team.backend.inviteCode;
  L.team.backend.inviteCode = async t => { calls++; return real(t); };
  const a = (await L.team.status()).code;
  await L.team.status();
  assert.equal(calls, 0, 'known since the team was made');
  await L.team.newCode();
  const b = (await L.team.status()).code;
  assert.notEqual(a, b);
  assert.equal(calls, 0);
  L.team.code = '';
  assert.equal((await L.team.status()).code, b);
  assert.equal(calls, 1);
});

test('leaving while offline keeps you in the team, on both sides', async () => {
  const { L, M } = await pair();
  const real = M.team.backend.leave;
  M.team.backend.leave = async () => { throw new Error('fetch failed'); };
  await assert.rejects(M.team.leave(), /Can’t reach the team server.*still in the team/s);
  assert.equal((await M.team.status()).joined, true);
  M.team.backend.leave = real;
  await M.team.leave();
  await L.team.sync();
  assert.deepEqual((await L.team.status()).members.map(m => m.name), ['Mona']);
});

test('signing out keeps you in the team; signing in brings your cards back', async () => {
  const { L, M, code } = await pair();
  await L.team.assign({ title: 'Call supplier', assignee: M.cfg().userId });
  await M.team.sync(); M.applyBoard();
  assert.equal(M.store.view.tasks.length, 1);

  const out = await M.team.signOut();
  assert.equal(out.joined, false);
  assert.equal(M.cfg(), null, 'this PC forgets the team');
  const op = M.store.ops.find(o => o.op === 'team');
  assert.equal(op.left, true); assert.equal(op.why, 'signedout', 'the board says signed out, not left');
  M.applyBoard();
  assert.equal(M.store.view.tasks.length, 0, 'team cards leave this PC');
  await L.team.sync();
  assert.deepEqual((await L.team.status()).members.map(m => m.name).sort(), ['Mona', 'Omar'], 'still in the team');

  const st = await M.team.signIn({ code, email: 'o@example.com', password: 'secret123' });
  assert.equal(st.joined, true); assert.equal(st.role, 'member'); assert.equal(st.teamName, 'Ops'); assert.equal(st.name, 'Omar');
  M.applyBoard();
  assert.deepEqual(M.store.view.tasks.map(t => t.title), ['Call supplier']);
});

test('signing in needs the right password and an account in the team', async () => {
  const { server, L, M, code } = await pair();
  await M.team.signOut();
  const users = () => JSON.parse(fs.readFileSync(server, 'utf8')).users.length;
  const before = users();
  await assert.rejects(M.team.signIn({ code, email: 'o@example.com', password: 'wrongpass1' }), /don’t match/);
  await assert.rejects(M.team.signIn({ code, email: 'new@example.com', password: 'secret123' }), /don’t match/);
  assert.equal(users(), before, 'signing in never makes an account');
  await fakeBackend(server).signIn('outsider@example.com', 'secret123');   // an account with no team
  await assert.rejects(M.team.signIn({ code, email: 'outsider@example.com', password: 'secret123' }), /isn’t in a team/);
  assert.equal((await M.team.status()).joined, false);

  // The leader can sign in with the project address instead of a code.
  const { url, key } = L.cfg();
  await L.team.signOut();
  const st = await L.team.signIn({ url, key, email: 'm@example.com', password: 'secret123' });
  assert.equal(st.role, 'leader');
  assert.match(st.code, /^FLOW-/);
  await assert.rejects(L.team.signIn({ code, email: 'm@example.com', password: 'secret123' }), /already in a team/);
});

test('a removed member’s cards stay with the team, unassigned, for the leader to hand on', async () => {
  const { server, L, M } = await pair();
  const S = install(server);
  await S.team.join({ code: (await L.team.status()).code, name: 'Sara', email: 's@example.com', password: 'secret123' });
  await L.team.sync();
  await L.team.assign({ title: 'Call supplier', assignee: M.cfg().userId });
  await L.team.assign({ title: 'Book the room', assignee: M.cfg().userId });
  await M.team.sync(); M.applyBoard();
  const card = M.store.view.tasks.find(t => t.title === 'Call supplier');
  card.col = 'doing'; await M.team.sync();                       // Omar started it

  await L.team.removeMember(M.cfg().userId);
  const kept = (await L.team.status()).tasks.sort((a, b) => a.title.localeCompare(b.title));
  assert.deepEqual(kept.map(t => [t.title, t.assignee, t.status]), [['Book the room', null, 'todo'], ['Call supplier', null, 'doing']]);

  await M.team.sync(); M.applyBoard();
  assert.equal(M.store.view.tasks.length, 0, 'gone from Omar’s board');

  const t = kept.find(x => x.title === 'Call supplier');
  await L.team.update({ ...t, assignee: S.cfg().userId });       // hand it to Sara
  await S.team.sync(); S.applyBoard();
  assert.deepEqual(S.store.view.tasks.map(x => x.title), ['Call supplier']);
  await assert.rejects(L.team.update({ ...t, assignee: M.cfg() ? M.cfg().userId : 'gone' }), /./, 'only members can be given cards');
});

test('a deleted card is marked, leaves the member’s board, and is cleared from the server a day later', async () => {
  const { server, L, M } = await pair();
  await L.team.assign({ title: 'Old job', assignee: M.cfg().userId });
  await L.team.assign({ title: 'Older job', assignee: M.cfg().userId });
  await M.team.sync(); M.applyBoard();
  const rows = () => JSON.parse(fs.readFileSync(server, 'utf8')).tasks;
  const id = title => rows().find(r => r.title === title).id;

  await L.team.remove(id('Old job'));
  assert.ok(rows().find(r => r.title === 'Old job').deleted_at, 'marked, not erased: members hear of it at once');
  assert.deepEqual((await L.team.status()).tasks.map(t => t.title), ['Older job']);
  await M.team.sync(); M.applyBoard();
  assert.deepEqual(M.store.view.tasks.map(t => t.title), ['Older job']);

  const s = JSON.parse(fs.readFileSync(server, 'utf8'));
  s.tasks.find(r => r.title === 'Old job').deleted_at = new Date(Date.now() - 2 * 86400000).toISOString();
  fs.writeFileSync(server, JSON.stringify(s));
  await L.team.remove(id('Older job'));
  assert.deepEqual(rows().map(r => r.title), ['Older job'], 'the day-old one is cleared');
});

test('the leader can show cards finished more than 14 days ago', async () => {
  const { server, L, M } = await pair();
  await L.team.assign({ title: 'Last month', assignee: M.cfg().userId });
  await L.team.assign({ title: 'Yesterday', assignee: M.cfg().userId });
  const s = JSON.parse(fs.readFileSync(server, 'utf8'));
  for (const r of s.tasks) { r.status = 'done'; r.done_at = new Date(Date.now() - (r.title === 'Last month' ? 30 : 1) * 86400000).toISOString(); }
  fs.writeFileSync(server, JSON.stringify(s));
  await L.team.sync();
  let st = await L.team.status();
  assert.deepEqual(st.tasks.map(t => t.title), ['Yesterday']);
  assert.equal(st.older, false);
  st = await L.team.showOlder();
  assert.deepEqual(st.tasks.map(t => t.title).sort(), ['Last month', 'Yesterday']);
  assert.equal(st.older, true);
  await M.team.sync(); M.applyBoard();
  assert.equal(M.store.view.tasks.length, 2, 'members always get all of theirs');
});

test('renaming yourself shows the new name to the team, and on the cards you assign', async () => {
  const { L, M } = await pair();
  await L.team.assign({ title: 'Call supplier', assignee: M.cfg().userId });
  await M.team.sync(); M.applyBoard();
  assert.equal(M.store.view.tasks[0].team.by, 'Mona');

  let st = await M.team.rename('Omar Khaled');
  assert.equal(st.name, 'Omar Khaled'); assert.equal(M.cfg().name, 'Omar Khaled', 'saved on this PC');
  await L.team.rename('Mona S');
  await L.team.sync();
  st = await L.team.status();
  assert.deepEqual(st.members.map(m => m.name).sort(), ['Mona S', 'Omar Khaled']);
  assert.ok(st.members.every(m => 'joinedAt' in m), 'when each joined, for the member card');
  assert.ok(st.tasks.every(t => t.updatedAt), 'when each card last changed');
  await M.team.sync(); M.applyBoard();
  assert.equal(M.store.view.tasks[0].team.by, 'Mona S', 'the card follows the leader’s new name');
  await assert.rejects(M.team.rename('  '), /Enter your name/);
});

test('the leader hears when a member finishes a card: once, and not for old ones', async () => {
  const { server, L, M } = await pair();
  await L.team.assign({ title: 'Done before', assignee: M.cfg().userId });
  await M.team.sync(); M.applyBoard();
  M.store.view.tasks[0].col = 'done'; M.store.view.tasks[0].done = true; await M.team.sync();
  // A leader whose Flow first looks now (e.g. just updated to 1.3) isn't told about what was finished before.
  delete L.cfg().seenDone;
  await L.team.sync();
  assert.deepEqual(L.finished, [], 'cards finished before the first look are not news');

  await L.team.assign({ title: 'Prepare report', assignee: M.cfg().userId });
  await L.team.assign({ title: 'My own job', assignee: L.cfg().userId });
  await M.team.sync(); M.applyBoard();
  M.store.view.tasks.find(t => t.title === 'Prepare report').col = 'done';
  await M.team.sync();
  await L.team.sync(); await L.team.sync();
  assert.deepEqual(L.finished.map(x => [x.name, x.title]), [['Omar', 'Prepare report']], 'once');

  // Finished while the leader's Flow was closed: told on the next start.
  await L.team.assign({ title: 'Call supplier', assignee: M.cfg().userId });
  await M.team.sync(); M.applyBoard();
  const saved = L.cfg();
  M.store.view.tasks.find(t => t.title === 'Call supplier').col = 'done'; await M.team.sync();
  const told = [];
  const again = new Team({ store: L.store, connect: () => fakeBackend(server), load: () => ({ ...saved }), save: () => {}, onFinished: l => told.push(...l) });
  teams.push(again);
  again.backend = fakeBackend(server); await again.backend.signIn('m@example.com', 'secret123');
  await again.sync();
  assert.deepEqual(told.map(x => x.title), ['Call supplier']);

  // Off in Team settings: no more news.
  await L.team.setNotify(false);
  assert.equal((await L.team.status()).notify, false);
  await L.team.assign({ title: 'Quiet one', assignee: M.cfg().userId });
  await M.team.sync(); M.applyBoard();
  M.store.view.tasks.find(t => t.title === 'Quiet one').col = 'done'; await M.team.sync();
  await L.team.sync();
  assert.ok(!L.finished.some(x => x.title === 'Quiet one'));
});

test('a member’s photo reaches the team, and is read again only when it changes', async () => {
  const { server, L, M } = await pair();
  const photo = 'data:image/jpeg;base64,' + 'B'.repeat(800);
  await M.team.setPhoto(photo);
  await L.team.sync();
  let st = await L.team.status();
  assert.equal(st.members.find(m => m.name === 'Omar').photo, photo);
  assert.equal(st.members.find(m => m.name === 'Mona').photo, '');
  let reads = 0;
  const b = L.team.backend, orig = b.avatars.bind(b);
  b.avatars = async (...a) => { reads++; return orig(...a); };
  await L.team.sync(); await L.team.sync();
  assert.equal(reads, 0, 'unchanged photos aren’t fetched again');
  await M.team.setPhoto('');
  await L.team.sync();
  assert.equal((await L.team.status()).members.find(m => m.name === 'Omar').photo, '', 'removed');
  await assert.rejects(M.team.setPhoto('javascript:alert(1)'), /JPEG/);
  await assert.rejects(M.team.setPhoto('data:image/jpeg;base64,' + 'A'.repeat(20001)), /too big/);
});

test('a team server not yet updated for photos: Flow works, and says what to do', async () => {
  const server = path.join(tmp(), 'server.json');
  const L = install(server, { noPhotos: true }), M = install(server, { noPhotos: true });
  const { code } = await L.team.create({ url: 'https://x.supabase.co', key: 'k', teamName: 'Ops', name: 'Mona', email: 'm@example.com', password: 'secret123' });
  await M.team.join({ code, name: 'Omar', email: 'o@example.com', password: 'secret123' });
  await L.team.sync();
  assert.deepEqual((await L.team.status()).members.map(m => m.photo), ['', '']);
  await assert.rejects(M.team.setPhoto('data:image/jpeg;base64,AAAA'), /run supabase\/schema\.sql again/);
});
