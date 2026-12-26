'use strict';
// A stand-in team server kept in one JSON file, for tests (FLOW_FAKE_TEAM=path/to/server.json).
// Follows the same rules as supabase/schema.sql. Several Flow instances can share one file.
const fs = require('node:fs');
const crypto = require('node:crypto');

/** @param {{noPhotos?: boolean}} [opts] noPhotos: act like a team server set up before Flow 1.3 */
function fakeBackend(file, { noPhotos = false } = {}) {
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { users: [], teams: [], members: [], tasks: [] }; } };
  const write = s => fs.writeFileSync(file, JSON.stringify(s, null, 1));
  const id = () => crypto.randomUUID();
  const code = () => crypto.randomBytes(6).toString('hex').toUpperCase();
  // Postgres times have microseconds, so two finishes never share one. Here they'd share a millisecond.
  const doneNow = s => new Date(Math.max(Date.now(), ...s.tasks.map(x => (Date.parse(x.done_at) || 0) + 1))).toISOString();
  let uid = null;
  const me = () => { if (!uid) throw new Error('Sign in first'); return uid; };
  const leaderOf = (s, t) => s.teams.some(x => x.id === t && x.leader === uid);
  const memberOf = (s, t) => s.members.some(m => m.team_id === t && m.user_id === uid);
  const change = fn => { const s = read(); const r = fn(s); write(s); return r; };
  const live = x => !x.deleted_at;
  const DAY = 86400000, LEADER_DONE_DAYS = 14;

  return {
    async signIn(email, password, { create = true } = {}) {
      return change(s => {
        let u = s.users.find(x => x.email === email.toLowerCase());
        if (u && u.password !== password) throw new Error('Invalid login credentials');
        if (!u && !create) throw new Error('Invalid login credentials');
        if (!u) s.users.push(u = { id: id(), email: email.toLowerCase(), password });
        return (uid = u.id);
      });
    },
    async restore() { return uid; },
    async membership() {
      const s = read(), m = s.members.find(x => x.user_id === me());
      return m ? { team_id: m.team_id, team_name: s.teams.find(t => t.id === m.team_id).name, role: m.role, name: m.name } : null;
    },
    async signOut() { uid = null; },
    async createTeam(team, name) {
      return change(s => {
        if (s.teams.length) throw new Error('This team server already has a team. Ask its leader for the team code.');
        const t = { id: id(), name: team, leader: me(), invite_code: code() };
        s.teams.push(t); s.members.push({ team_id: t.id, user_id: uid, name, role: 'leader', joined_at: new Date().toISOString() });
        return { team_id: t.id, team_name: t.name, invite_code: t.invite_code, role: 'leader' };
      });
    },
    async joinTeam(c, name) {
      return change(s => {
        const t = s.teams.find(x => x.invite_code === c.toUpperCase());
        if (!t) throw new Error('That team code isn\'t valid any more. Ask your team leader for the new one.');
        let m = s.members.find(x => x.team_id === t.id && x.user_id === me());
        if (m) m.name = name; else s.members.push(m = { team_id: t.id, user_id: uid, name, role: 'member', joined_at: new Date().toISOString() });
        return { team_id: t.id, team_name: t.name, role: m.role };
      });
    },
    async inviteCode(t) { const s = read(); return leaderOf(s, t) ? s.teams.find(x => x.id === t).invite_code : null; },
    async newInviteCode(t) { return change(s => { if (!leaderOf(s, t)) throw new Error('Only the team leader can do that'); const x = s.teams.find(y => y.id === t); x.invite_code = code(); return x.invite_code; }); },
    async members(t) {
      me(); const s = read();
      if (!memberOf(s, t)) return [];
      return s.members.filter(m => m.team_id === t).map(({ user_id, name, role, joined_at, avatar_v }) => ({ user_id, name, role, joined_at: joined_at || null, ...(noPhotos ? {} : { avatar_v: avatar_v || null }) }));
    },
    async avatars(t, ids) { me(); const s = read(); return memberOf(s, t) ? s.members.filter(m => m.team_id === t && ids.includes(m.user_id)).map(m => ({ user_id: m.user_id, avatar: m.avatar || null })) : []; },
    async setAvatar(t, avatar, v) {
      if (noPhotos) throw new Error('column "avatar" of relation "members" does not exist');
      if (avatar && (avatar.length > 20000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(avatar))) throw new Error('violates check constraint "members_avatar_check"');
      change(s => { const m = s.members.find(x => x.team_id === t && x.user_id === me()); if (m) Object.assign(m, { avatar, avatar_v: v }); });
    },
    async rename(t, name) { change(s => { const m = s.members.find(x => x.team_id === t && x.user_id === me()); if (m) m.name = name; }); },
    async myTasks(t) { me(); return read().tasks.filter(x => x.team_id === t && x.assignee === uid && live(x)); },
    async teamTasks(t, { older = false } = {}) {
      const s = read(), since = Date.now() - LEADER_DONE_DAYS * DAY;
      return leaderOf(s, t) ? s.tasks.filter(x => x.team_id === t && live(x) && (older || x.status !== 'done' || Date.parse(x.done_at) >= since)) : [];
    },
    async insertTask(row) {
      change(s => {
        if (!leaderOf(s, row.team_id)) throw new Error('new row violates row-level security policy');
        if (!s.members.some(m => m.team_id === row.team_id && m.user_id === row.assignee)) throw new Error('violates foreign key constraint');
        const now = new Date().toISOString();
        s.tasks.unshift({ id: id(), status: 'todo', notes: '', created_by: uid, created_at: now, updated_at: now, done_at: null, ...row });
      });
    },
    async updateTask(tid, f) {
      change(s => {
        const x = s.tasks.find(y => y.id === tid);
        if (!x || !leaderOf(s, x.team_id)) return;
        if (f.assignee && !s.members.some(m => m.team_id === x.team_id && m.user_id === f.assignee)) throw new Error('violates foreign key constraint');
        Object.assign(x, f, { updated_at: new Date().toISOString() });
      });
    },
    async deleteTask(tid) {
      change(s => {
        const x = s.tasks.find(y => y.id === tid && leaderOf(s, y.team_id));
        if (x) x.deleted_at = new Date().toISOString();
        s.tasks = s.tasks.filter(y => !(y.deleted_at && Date.parse(y.deleted_at) < Date.now() - DAY && leaderOf(s, y.team_id)));
      });
    },
    async setStatus(tid, status) {
      change(s => {
        const x = s.tasks.find(y => y.id === tid && y.assignee === me() && live(y));
        if (!x) throw new Error('That card isn\'t assigned to you');
        x.status = status; x.done_at = status === 'done' ? doneNow(s) : null;
      });
    },
    async leave(t, u) {
      change(s => {
        const m = s.members.find(x => x.team_id === t && x.user_id === u);
        if (!m || m.role !== 'member' || !(u === uid || leaderOf(s, t))) return;
        s.members = s.members.filter(x => x !== m);
        for (const x of s.tasks) if (x.team_id === t && x.assignee === u) x.assignee = null;   // kept, unassigned
      });
    },
    subscribe(t, cb) {
      const f = () => cb();
      fs.watchFile(file, { interval: 250 }, f);
      return () => fs.unwatchFile(file, f);
    },
  };
}

module.exports = { fakeBackend };
