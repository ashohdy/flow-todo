// Checks supabase/schema.sql in an in-memory Postgres (PGlite), with small stand-ins for the parts
// Supabase provides: auth.users, auth.uid(), the anon/authenticated roles and the realtime publication.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const schema = fs.readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8');
const db = new PGlite();
const LEAD = '00000000-0000-0000-0000-00000000000a', OMAR = '00000000-0000-0000-0000-00000000000b',
  SARA = '00000000-0000-0000-0000-00000000000c', EVE = '00000000-0000-0000-0000-00000000000e';

// Run SQL as a signed-in user (or as the admin with uid null).
async function as(uid, sql, params) {
  await db.exec(uid ? `set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);` : 'reset role;');
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('reset role;'); }
}
const fails = async (p, re) => { await assert.rejects(p, re); };

let team, code;
before(async () => {
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create role anon; create role authenticated;
    grant usage on schema public, auth to anon, authenticated;
    -- No default table grants: like a project made with "Grant API access to new tables automatically" off.
    alter default privileges in schema public grant all on functions to anon, authenticated;
    create publication supabase_realtime;
    insert into auth.users values ('${LEAD}'), ('${OMAR}'), ('${SARA}'), ('${EVE}');
  `);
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
  await as(EVE, `delete from members where user_id = $1`, [EVE]);           // Eve leaves
  await as(LEAD, `delete from members where user_id = $1`, [SARA]);         // the leader removes Sara
  assert.deepEqual((await as(LEAD, 'select name from members order by name')).map(r => r.name), ['Mona', 'Omar']);
  await as(OMAR, `update members set name = 'Omar K' where user_id = $1`, [OMAR]);
  assert.equal((await as(LEAD, `select name from members where user_id = $1`, [OMAR]))[0].name, 'Omar K');
});

test('signed-out visitors get nothing', async () => {
  await db.exec('set role anon;');
  try {
    await assert.rejects(db.query('select * from team_tasks'), /permission denied/);
    await assert.rejects(db.query(`select join_team('X', 'x')`), /permission denied/);
  } finally { await db.exec('reset role;'); }
});
