-- Flow team server. Paste all of this into Supabase → SQL Editor → New query, then press Run.
-- Safe to run again: it creates what is missing and replaces the functions.
--
-- Who may do what is enforced here (row-level security), not only in the app:
--   leader: sees and changes every card of the team, removes members, makes new invite codes
--   member: sees only the cards assigned to them and may change only their status
-- When someone leaves or is removed, their cards stay with the team, unassigned, for the leader to hand on.

create table if not exists public.teams (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 80),
  leader      uuid not null references auth.users (id) on delete cascade,
  invite_code text not null unique,
  created_at  timestamptz not null default now()
);

create table if not exists public.members (
  team_id   uuid not null references public.teams (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  name      text not null check (length(name) between 1 and 60),
  role      text not null default 'member' check (role in ('leader', 'member')),
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

-- Profile photos (Flow 1.3): a small JPEG each member may set on their own row. avatar_v changes with
-- it, so Flow reads the photos only when one changed, not on every check.
alter table public.members add column if not exists avatar text;
alter table public.members add column if not exists avatar_v text;
alter table public.members drop constraint if exists members_avatar_check;
alter table public.members add constraint members_avatar_check
  check (avatar is null or (length(avatar) <= 20000 and avatar ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$'));
alter table public.members drop constraint if exists members_avatar_v_check;
alter table public.members add constraint members_avatar_v_check check (avatar_v is null or length(avatar_v) <= 40);

create table if not exists public.team_tasks (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.teams (id) on delete cascade,
  assignee   uuid,                       -- null: unassigned (its person left the team)
  title      text not null check (length(title) between 1 and 500),
  notes      text not null default '' check (length(notes) <= 20000),
  due        date,
  time       text check (time is null or time ~ '^\d\d:\d\d$'),
  prio       int  not null default 0 check (prio between 0 and 3),
  status     text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done_at    timestamptz,
  deleted_at timestamptz                  -- set when the leader deletes it, so members hear at once; purged later
);
-- Projects set up with 1.1: bring the table up to date. (On a new project these change nothing.)
alter table public.team_tasks alter column assignee drop not null;
alter table public.team_tasks add column if not exists deleted_at timestamptz;
alter table public.team_tasks drop constraint if exists team_tasks_team_id_assignee_fkey;
alter table public.team_tasks add constraint team_tasks_team_id_assignee_fkey
  foreign key (team_id, assignee) references public.members (team_id, user_id) on delete set null (assignee);
create index if not exists team_tasks_assignee on public.team_tasks (assignee);
create index if not exists team_tasks_team on public.team_tasks (team_id);

-- Helpers. "security definer" lets the policies ask about membership without looking through
-- their own rules again.
create or replace function public.is_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where team_id = t and user_id = auth.uid())
$$;
create or replace function public.is_leader(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from teams where id = t and leader = auth.uid())
$$;

alter table public.teams      enable row level security;
alter table public.members    enable row level security;
alter table public.team_tasks enable row level security;

drop policy if exists "members see their team" on public.teams;
create policy "members see their team" on public.teams for select to authenticated using (public.is_member(id));

drop policy if exists "members see each other" on public.members;
create policy "members see each other" on public.members for select to authenticated using (public.is_member(team_id));
drop policy if exists "leader removes members, members leave" on public.members;
create policy "leader removes members, members leave" on public.members for delete to authenticated
  using ((public.is_leader(team_id) and role = 'member') or (user_id = auth.uid() and role = 'member'));
drop policy if exists "members rename themselves" on public.members;
create policy "members rename themselves" on public.members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "leader sees all, members see their own" on public.team_tasks;
create policy "leader sees all, members see their own" on public.team_tasks for select to authenticated
  using (public.is_leader(team_id) or assignee = auth.uid());
drop policy if exists "leader adds" on public.team_tasks;
create policy "leader adds" on public.team_tasks for insert to authenticated with check (public.is_leader(team_id));
drop policy if exists "leader edits" on public.team_tasks;
create policy "leader edits" on public.team_tasks for update to authenticated
  using (public.is_leader(team_id)) with check (public.is_leader(team_id));
drop policy if exists "leader deletes" on public.team_tasks;
create policy "leader deletes" on public.team_tasks for delete to authenticated using (public.is_leader(team_id));

-- Table access for signed-in people, spelled out: a project made with "Grant API access to new tables
-- automatically" turned off grants nothing by itself. The row rules above still decide which rows.
grant usage on schema public to authenticated;
grant select, delete on public.members to authenticated;
grant select, insert, update, delete on public.team_tasks to authenticated;

-- Members can't change a role or join another team by writing rows: only through these functions.
revoke insert, update on public.members from authenticated, anon;
grant update (name, avatar, avatar_v) on public.members to authenticated;
revoke all on public.teams from anon;
revoke all on public.members from anon;
revoke all on public.team_tasks from anon;

create or replace function public.touch_task() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then new.done_at := now(); end if;
  if new.status <> 'done' then new.done_at := null; end if;
  return new;
end $$;
drop trigger if exists team_tasks_touch on public.team_tasks;
create trigger team_tasks_touch before insert or update on public.team_tasks for each row execute function public.touch_task();

create or replace function public.new_code() returns text language sql volatile as $$
  select upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
$$;

-- Leader: make a team. Returns its id, name and invite code.
-- One team per project: every team code carries the project's address, so without this anyone who
-- has seen one could make teams of their own on the leader's project.
create or replace function public.create_team(p_team text, p_name text) returns json
language plpgsql security definer set search_path = public as $$
declare t teams;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from teams) then raise exception 'This team server already has a team. Ask its leader for the team code.'; end if;
  insert into teams (name, leader, invite_code) values (trim(p_team), auth.uid(), new_code()) returning * into t;
  insert into members (team_id, user_id, name, role) values (t.id, auth.uid(), trim(p_name), 'leader');
  return json_build_object('team_id', t.id, 'team_name', t.name, 'invite_code', t.invite_code, 'role', 'leader');
end $$;

-- Member: join with an invite code. Joining again just updates the name.
create or replace function public.join_team(p_code text, p_name text) returns json
language plpgsql security definer set search_path = public as $$
declare t teams; r text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into t from teams where invite_code = upper(trim(p_code));
  if not found then raise exception 'That team code isn''t valid any more. Ask your team leader for the new one.'; end if;
  insert into members (team_id, user_id, name, role) values (t.id, auth.uid(), trim(p_name), 'member')
    on conflict (team_id, user_id) do update set name = excluded.name
    returning role into r;
  return json_build_object('team_id', t.id, 'team_name', t.name, 'role', r,
    'invite_code', case when t.leader = auth.uid() then t.invite_code end);
end $$;

-- Leader: replace the invite code (the old team code stops working; members already in stay).
create or replace function public.new_invite_code(p_team uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_leader(p_team) then raise exception 'Only the team leader can do that'; end if;
  update teams set invite_code = new_code() where id = p_team returning invite_code into c;
  return c;
end $$;

-- Assignee: move their own card. Nothing else about the card can be changed this way.
create or replace function public.set_task_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('todo', 'doing', 'done') then raise exception 'Unknown status'; end if;
  update team_tasks set status = p_status where id = p_id and assignee = auth.uid() and deleted_at is null;
  if not found then raise exception 'That card isn''t assigned to you'; end if;
end $$;

-- Invite codes are only for the leader to read.
create or replace function public.invite_code(p_team uuid) returns text
language sql stable security definer set search_path = public as $$
  select invite_code from teams where id = p_team and leader = auth.uid()
$$;

revoke execute on function public.create_team(text, text), public.join_team(text, text), public.new_invite_code(uuid),
  public.set_task_status(uuid, text), public.invite_code(uuid) from public, anon;
grant execute on function public.create_team(text, text), public.join_team(text, text), public.new_invite_code(uuid),
  public.set_task_status(uuid, text), public.invite_code(uuid) to authenticated;

-- For the keep-awake job (.github/workflows/keep-team-server-awake.yml): free projects pause after
-- a week with no use. It answers 1 to anyone and reads nothing.
create or replace function public.ping() returns int language sql stable as $$ select 1 $$;
revoke execute on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;

-- The teams table holds the invite code: members read the team's name through this view instead.
revoke select on public.teams from authenticated;
grant select (id, name, leader, created_at) on public.teams to authenticated;

-- Live updates in Flow.
do $$ begin
  begin alter publication supabase_realtime add table public.team_tasks; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.members; exception when duplicate_object then null; end;
end $$;
