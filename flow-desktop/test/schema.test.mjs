// Checks supabase/schema.sql in an in-memory Postgres (PGlite), with small stand-ins for the parts
// Supabase provides: auth.users, auth.uid(), the anon/authenticated roles and the realtime publication.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const schema = fs.readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8');
const oldSchema = fs.readFileSync(new URL('./fixtures/schema-1.1.sql', import.meta.url), 'utf8');   // what 1.1 projects run
const db = new PGlite();
const LEAD = '00000000-0000-0000-0000-00000000000a', OMAR = '00000000-0000-0000-0000-00000000000b',
  SARA = '00000000-0000-0000-0000-00000000000c', EVE = '00000000-0000-0000-0000-00000000000e';

// Run SQL as a signed-in user (or as the admin with uid null).
async function as(uid, sql, params, d = db) {
  await d.exec(uid ? `set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);` : 'reset role;');
  try { return (await d.query(sql, params)).rows; } finally { await d.exec('reset role;'); }
}
const fails = async (p, re) => { await assert.rejects(p, re); };

const SUPABASE = `
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create role anon; create role authenticated;
    grant usage on schema public, auth to anon, authenticated;
    -- No default table grants: like a project made with "Grant API access to new tables automatically" off.
    alter default privileges in schema public grant all on functions to anon, authenticated;
    create publication supabase_realtime;
    insert into auth.users values ('${LEAD}'), ('${OMAR}'), ('${SARA}'), ('${EVE}');
`;
let team, code;
before(async () => {
  await db.exec(SUPABASE);
  await db.exec(schema);
  await db.exec(schema);   // running it twice is fine
  const [r] = await as(LEAD, `select create_team('Ops team', 'Mona') as r`);
  team = r.r.team_id; code = r.r.invite_code;
  assert.match(code, /^[0-9A-F]{12}$/);
  await as(OMAR, `select join_team($1, 'Omar')`, [code.toLowerCase()]);
  await as(SARA, `select join_team($1, 'Sara')`, [code]);
  await assert.rejects(as(EVE, `select create_team('Mine', 'Eve')`), /already has a team/, 'one team per project');
});

test('leader assigns; each member sees only their own cards', async () => {
  await as(LEAD, `insert into team_tasks (team_id, assignee, title, due, time, prio) values ($1, $2, 'Prepare report', '2026-12-11', '10:00', 1), ($1, $3, 'Call supplier', null, null, 2)`, [team, OMAR, SARA]);
  assert.deepEqual((await as(OMAR, 'select title from team_tasks')).map(r => r.title), ['Prepare report']);
  assert.deepEqual((await as(SARA, 'select title from team_tasks')).map(r => r.title), ['Call supplier']);
  assert.equal((await as(LEAD, 'select title from team_tasks')).length, 2);
  assert.equal((await as(EVE, 'select title from team_tasks')).length, 0, 'outsiders see nothing');
  assert.equal((await as(EVE, 'select * from members')).length, 0);
});

test('members can only move their own cards, through set_task_status', async () => {
  const [t] = await as(OMAR, `select id from team_tasks`);
  await as(OMAR, `select set_task_status($1, 'done')`, [t.id]);
  const [row] = await as(LEAD, `select status, done_at from team_tasks where id = $1`, [t.id]);
  assert.equal(row.status, 'done'); assert.ok(row.done_at);
  await fails(as(SARA, `select set_task_status($1, 'todo')`, [t.id]), /assigned to you/);
  await fails(as(OMAR, `select set_task_status($1, 'lost')`, [t.id]), /Unknown status/);
  // A direct edit by a member changes nothing (the rows are hidden from their update).
  await as(OMAR, `update team_tasks set title = 'hacked', assignee = $1`, [SARA]);
  assert.equal((await as(LEAD, `select title from team_tasks where id = $1`, [t.id]))[0].title, 'Prepare report');
  await fails(as(OMAR, `insert into team_tasks (team_id, assignee, title) values ($1, $2, 'self-made')`, [team, OMAR]), /row-level security/);
  await as(OMAR, `delete from team_tasks`);
  assert.equal((await as(LEAD, 'select 1 from team_tasks')).length, 2, 'member delete does nothing');
});

test('leader edits, reassigns and deletes', async () => {
  const [t] = await as(LEAD, `select id from team_tasks where title = 'Call supplier'`);
  await as(LEAD, `update team_tasks set assignee = $1, title = 'Call the supplier' where id = $2`, [OMAR, t.id]);
  assert.deepEqual((await as(OMAR, 'select title from team_tasks order by title')).map(r => r.title), ['Call the supplier', 'Prepare report']);
  assert.equal((await as(SARA, 'select 1 from team_tasks')).length, 0);
  await fails(as(LEAD, `update team_tasks set assignee = $1 where id = $2`, [EVE, t.id]), /foreign key/, 'only members can be assigned');
  await as(LEAD, `delete from team_tasks where id = $1`, [t.id]);
  assert.equal((await as(OMAR, 'select 1 from team_tasks')).length, 1);
});

test('a deleted card is marked, so members hear of it at once, and can no longer be moved', async () => {
  const [t] = await as(LEAD, `insert into team_tasks (team_id, assignee, title) values ($1, $2, 'Old job') returning id`, [team, OMAR]);
  await as(LEAD, `update team_tasks set deleted_at = now() where id = $1`, [t.id]);
  assert.ok((await as(OMAR, `select deleted_at from team_tasks where id = $1`, [t.id]))[0].deleted_at);
  await fails(as(OMAR, `select set_task_status($1, 'done')`, [t.id]), /assigned to you/);
  await as(OMAR, `update team_tasks set deleted_at = null where id = $1`, [t.id]);   // a member can't bring it back
  assert.ok((await as(LEAD, `select deleted_at from team_tasks where id = $1`, [t.id]))[0].deleted_at);
  await as(LEAD, `delete from team_tasks where id = $1`, [t.id]);
});

test('roles and invite codes are protected', async () => {
  await fails(as(OMAR, `update members set role = 'leader' where user_id = $1`, [OMAR]), /permission denied/);
  await fails(as(EVE, `insert into members (team_id, user_id, name) values ($1, $2, 'Eve')`, [team, EVE]), /permission denied/);
  await fails(as(OMAR, `select invite_code from teams`), /permission denied/);
  assert.equal((await as(OMAR, `select invite_code($1) as c`, [team]))[0].c, null);
  assert.equal((await as(OMAR, `select name from teams`))[0].name, 'Ops team');
  await fails(as(OMAR, `select new_invite_code($1)`, [team]), /Only the team leader/);
  const [n] = await as(LEAD, `select new_invite_code($1) as c`, [team]);
  assert.notEqual(n.c, code);
  await fails(as(EVE, `select join_team($1, 'Eve')`, [code]), /isn't valid/);
  await as(EVE, `select join_team($1, 'Eve')`, [n.c]);
  assert.equal((await as(LEAD, 'select 1 from members')).length, 4);
});

test('leaving and removing members', async () => {
  await fails(as(OMAR, `delete from members where user_id = $1`, [LEAD]).then(async () => {
    if ((await as(LEAD, `select 1 from members where user_id = $1`, [LEAD])).length) throw new Error('blocked');
  }), /blocked/);
  await as(LEAD, `insert into team_tasks (team_id, assignee, title, status) values ($1, $2, 'Sara’s open job', 'doing'), ($1, $2, 'Sara’s done job', 'done'), ($1, $3, 'Eve’s job', 'todo')`, [team, SARA, EVE]);
  await as(EVE, `delete from members where user_id = $1`, [EVE]);           // Eve leaves
  await as(LEAD, `delete from members where user_id = $1`, [SARA]);         // the leader removes Sara
  assert.deepEqual((await as(LEAD, 'select name from members order by name')).map(r => r.name), ['Mona', 'Omar']);
  // Their cards stay with the team, unassigned and as they were.
  const kept = await as(LEAD, `select title, status, assignee from team_tasks where title like 'Sara%' or title like 'Eve%' order by title`);
  assert.deepEqual(kept.map(r => [r.title, r.status, r.assignee]), [['Eve’s job', 'todo', null], ['Sara’s done job', 'done', null], ['Sara’s open job', 'doing', null]]);
  assert.equal((await as(SARA, 'select 1 from team_tasks')).length, 0, 'gone from Sara');
  const [k] = await as(LEAD, `select id from team_tasks where title = 'Eve’s job'`);
  await as(LEAD, `update team_tasks set assignee = $1 where id = $2`, [OMAR, k.id]);   // reassign
  assert.ok((await as(OMAR, `select 1 from team_tasks where id = $1`, [k.id])).length);
  await as(OMAR, `update members set name = 'Omar K' where user_id = $1`, [OMAR]);
  assert.equal((await as(LEAD, `select name from members where user_id = $1`, [OMAR]))[0].name, 'Omar K');
});

const PHOTO = 'data:image/jpeg;base64,' + 'A'.repeat(2000);
test('members share a small photo: only their own, only a JPEG, at most 20 000 characters', async () => {
  await as(OMAR, `update members set avatar = $1, avatar_v = 'v1' where user_id = $2`, [PHOTO, OMAR]);
  const [o] = await as(LEAD, `select avatar, avatar_v from members where user_id = $1`, [OMAR]);
  assert.equal(o.avatar, PHOTO); assert.equal(o.avatar_v, 'v1', 'the team sees it');
  await as(OMAR, `update members set avatar = $1 where user_id = $2`, [PHOTO, LEAD]);
  assert.equal((await as(LEAD, `select avatar from members where user_id = $1`, [LEAD]))[0].avatar, null, 'not someone else’s');
  await fails(as(OMAR, `update members set avatar = 'javascript:alert(1)' where user_id = $1`, [OMAR]), /check constraint/);
  await fails(as(OMAR, `update members set avatar = $1 where user_id = $2`, ['data:image/jpeg;base64,' + 'A'.repeat(20001), OMAR]), /check constraint/);
  await as(OMAR, `update members set avatar = null, avatar_v = 'v2' where user_id = $1`, [OMAR]);   // remove it
  assert.equal((await as(LEAD, `select avatar from members where user_id = $1`, [OMAR]))[0].avatar, null);
});

test('signed-out visitors get nothing', async () => {
  await db.exec('set role anon;');
  try {
    await assert.rejects(db.query('select * from team_tasks'), /permission denied/);
    await assert.rejects(db.query(`select join_team('X', 'x')`), /permission denied/);
    assert.equal((await db.query('select ping() as p')).rows[0].p, 1, 'the keep-awake job may ping, and learns nothing');
  } finally { await db.exec('reset role;'); }
});

test('a 1.1 project updates in place: running the new script over it keeps its data and the new rules', async () => {
  const old = new PGlite();
  await old.exec(SUPABASE);
  await old.exec(oldSchema);
  const [r] = await as(LEAD, `select create_team('Ops', 'Mona') as r`, [], old);
  await as(SARA, `select join_team($1, 'Sara')`, [r.r.invite_code], old);
  await as(LEAD, `insert into team_tasks (team_id, assignee, title) values ($1, $2, 'Before the update')`, [r.r.team_id, SARA], old);
  await old.exec(schema);
  await old.exec(schema);
  await as(LEAD, `delete from members where user_id = $1`, [SARA], old);
  const rows = await as(LEAD, `select title, assignee, deleted_at from team_tasks`, [], old);
  assert.deepEqual(rows, [{ title: 'Before the update', assignee: null, deleted_at: null }], 'kept, unassigned');
  assert.equal((await as(LEAD, `select 1 from members`, [], old)).length, 1);
  await as(LEAD, `update members set avatar = $1, avatar_v = 'v1' where user_id = $2`, [PHOTO, LEAD], old);   // photos work after the update
  assert.equal((await as(LEAD, `select avatar_v from members`, [], old))[0].avatar_v, 'v1');
});
