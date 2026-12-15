'use strict';
// Team cards: a leader assigns cards on the team server, and they appear on each member's board.
//
// The server is a "backend" (team-supabase.js, or team-fake.js for tests). This file keeps the
// board and the server in step by comparing them, never by replaying a log, so it recovers by
// itself after being offline, an undo on the board or a missed live update:
//   - server → board: when the member's assigned cards differ from their team cards in tasks.json,
//     it queues one {op:'team'} for the board to apply (add, update, remove).
//   - board → server: when a team card's column says a different status from the server's,
//     it sends the new status. A failed send is simply tried again on the next pass.

const FIELDS = ['title', 'notes', 'due', 'time', 'prio'];
const PREFIX = 'FLOW-';

/** The code a leader shares: project address, public key and invite code, in one pasteable string. */
function encodeCode({ url, key, code }) {
  return PREFIX + Buffer.from(JSON.stringify({ u: url, k: key, c: code })).toString('base64url');
}
function decodeCode(s) {
  const t = String(s || '').trim().replace(/\s+/g, '');
  if (!t.toUpperCase().startsWith(PREFIX)) throw new Error('That doesn’t look like a Flow team code. It starts with FLOW-.');
  let o;
  try { o = JSON.parse(Buffer.from(t.slice(PREFIX.length), 'base64url').toString('utf8')); } catch { o = null; }
  if (!o || typeof o.u !== 'string' || typeof o.k !== 'string' || typeof o.c !== 'string' || !/^https:\/\//.test(o.u)) {
    throw new Error('That team code is incomplete. Copy the whole code again.');
  }
  return { url: o.u, key: o.k, code: o.c };
}

/** Status a card's place on the board means: first column = todo, Done = done, anything else = doing. */
function statusOf(t, columns) {
  const cols = Array.isArray(columns) ? columns : [];
  const col = cols.find(c => c.id === t.col);
  if (t.done || (col && col.done)) return 'done';
  const first = cols.find(c => !c.done);
  return !col || (first && col.id === first.id) ? 'todo' : 'doing';
}

/** The server's card as the board stores it. */
function boardFields(r, names) {
  return { title: r.title, notes: r.notes || '', due: r.due || '', time: r.time || '', prio: +r.prio || 0, by: names[r.created_by] || 'Team leader' };
}

/** Does the board need an update to match the server's list? */
function needsApply(view, teamId, server, names) {
  const local = new Map();
  for (const t of (view && view.tasks) || []) if (t.team && t.team.team === teamId) local.set(t.team.id, t);
  if (local.size !== server.length) return true;
  for (const r of server) {
    const t = local.get(r.id);
    if (!t) return true;
    const f = boardFields(r, names);
    if (FIELDS.some(k => (t[k] ?? '') !== f[k]) || t.team.by !== f.by) return true;
  }
  return false;
}

/** Team cards whose column disagrees with the server's status: [{id, status}]. */
function statusChanges(view, teamId, server) {
  const byId = new Map(server.map(r => [r.id, r]));
  const out = [];
  for (const t of (view && view.tasks) || []) {
    if (!t.team || t.team.team !== teamId) continue;
    const r = byId.get(t.team.id);
    const s = statusOf(t, view.columns);
    // With a single working column the board can't show "in progress": don't undo the server's.
    const same = r && (r.status === s || (s === 'todo' && r.status === 'doing' && workColumns(view) < 2));
    if (r && !same) out.push({ id: r.id, status: s });
  }
  return out;
}

// The server no longer accepts this sign-in: the person must sign in again (not a network hiccup).
const isAuthError = e => /JWT expired|Invalid Refresh Token|Refresh Token Not Found|Auth session missing|permission denied|not authenticated/i.test(String((e && e.message) || e));
const workColumns = view => ((view && view.columns) || []).filter(c => !c.done).length;

function projectAddress(url, key) {
  url = String(url || '').trim().replace(/\/+$/, ''); key = String(key || '').trim();
  if (!/^https:\/\/\S+$/.test(url)) throw new Error('The project URL starts with https:// (Supabase → Project Settings → API).');
  if (!key) throw new Error('Paste the project’s public (anon) key.');
  return { url, key };
}
function checkSignIn(team, email, password) {
  if (team.joined) throw new Error('Flow is already in a team. Sign out or leave it first.');
  if (!/^\S+@\S+\.\S+$/.test(String(email || '').trim())) throw new Error('Enter your email address.');
  if (String(password || '').length < 8) throw new Error('Use a password of at least 8 characters.');
}

// The regular check, besides live updates: it catches anything a live update missed.
const POLL_MS = 30000;

const PHOTO = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;
const cleanName = s => String(s || '').trim().slice(0, 60);
const friendly = e => {
  const m = String((e && e.message) || e || 'Something went wrong');
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|network|Failed to fetch|timed? ?out/i.test(m)) return 'Can’t reach the team server. Check your internet connection.';
  if (/Invalid login credentials/i.test(m)) return 'That email and password don’t match. Try again, or use the email you joined with.';
  if (/Email not confirmed/i.test(m)) return 'Confirm your email first: open the link the team server sent you, then try again.';
  if (/Invalid API key|No API key/i.test(m)) return 'The public key isn’t right. Copy it again from Supabase → Project Settings → API.';
  return m.replace(/^Error:\s*/, '');
};

class Team {
  /**
   * @param {object} o
   * @param {import('./store').Store} o.store
   * @param {(cfg: {url: string, key: string}) => object} o.connect makes a backend for a team server
   * @param {() => object|null} o.load  @param {(team: object|null) => void} o.save  where the team settings live (config.json)
   * @param {(msg: string) => void} [o.log]  @param {() => void} [o.notify] called when the team view should redraw
   * @param {(cards: {name: string, title: string}[]) => void} [o.onFinished] leader: members finished these cards
   */
  constructor({ store, connect, load, save, log, notify, onFinished }) {
    Object.assign(this, { store, connect, load, save, log: log || (() => {}), notify: notify || (() => {}), onFinished: onFinished || (() => {}) });
    this.cfg = load() || null;
    this.backend = null;
    this.server = null;          // my assigned cards, as last fetched
    this.names = {};             // user id → name
    this.members = [];
    this.all = [];               // leader: the team's open cards and those done lately
    this.online = false;
    this.error = '';
    this.busy = false; this.again = false; this.timer = 0;
    this.signedOut = false;      // this run only: never saved, so a bad morning doesn't stick
    this.code = '';              // the leader's invite code, fetched once
    this.older = false;          // leader: also show cards finished more than two weeks ago (this run)
    this.photos = {};            // user id → { v, data }: members' photos, read again only when avatar_v changes
    this.unsubscribe = null;
    // A save on the board only needs the server when a team card changed column.
    store.onChange(() => {
      if (!this.joined || !this.server || store.ops.some(o => o.op === 'team')) return;
      const id = this.cfg.teamId;
      if (statusChanges(store.view, id, this.server).length || needsApply(store.view, id, this.server, this.names)) this.soon(400);
    });
  }

  get joined() { return !!(this.cfg && this.cfg.teamId); }

  async start() {
    if (!this.joined) return;
    try {
      this.backend = this.connect(this.cfg);
      const uid = await this.backend.restore();   // throws when offline: the session is kept and retried
      if (!uid) return this.needSignIn();
    } catch (e) { this.fail(e); }
    this.listen();
    this.soon(0);
    this.poll = setInterval(() => this.soon(0), POLL_MS);
  }
  stop() { clearInterval(this.poll); clearTimeout(this.timer); if (this.unsubscribe) this.unsubscribe(); this.unsubscribe = null; }

  listen() {
    if (this.unsubscribe) this.unsubscribe();
    try { this.unsubscribe = this.backend.subscribe(this.cfg.teamId, () => this.soon(300)); } catch (e) { this.log(`team live updates: ${e.message}`); }
  }

  soon(ms) { if (!this.joined || !this.backend || this.signedOut) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.sync(), ms); }

  /** One pass: fetch, update the board if needed, send status changes. */
  async sync() {
    if (!this.joined || !this.backend) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      const teamId = this.cfg.teamId;
      const [mine, members] = await Promise.all([this.backend.myTasks(teamId), this.backend.members(teamId)]);
      if (!this.joined || this.cfg.teamId !== teamId) return;   // left meanwhile
      this.members = members;
      this.names = Object.fromEntries(members.map(m => [m.user_id, m.name]));
      if (!members.some(m => m.user_id === this.cfg.userId)) return this.removed();
      await this.readPhotos(teamId, members);
      this.server = mine;
      if (this.cfg.role === 'leader') { this.all = await this.backend.teamTasks(teamId, { older: this.older }); this.newlyFinished(); }
      const view = this.store.view;
      const pending = this.store.ops.some(o => o.op === 'team');
      if (!pending && needsApply(view, teamId, mine, this.names)) this.queueApply();
      else if (!pending) {
        for (const c of statusChanges(view, teamId, mine)) {
          await this.backend.setStatus(c.id, c.status);
          const r = mine.find(x => x.id === c.id); if (r) r.status = c.status;
          const a = this.all.find(x => x.id === c.id); if (a) a.status = c.status;
        }
      }
      if (!this.online || this.error) { this.online = true; this.error = ''; }
      this.notify();
    } catch (e) { this.fail(e); }
    finally {
      this.busy = false;
      if (this.again) { this.again = false; this.soon(200); }
    }
  }

  async readPhotos(teamId, members) {
    const changed = [];
    for (const m of members) {
      const have = this.photos[m.user_id];
      if (!m.avatar_v) delete this.photos[m.user_id];
      else if (!have || have.v !== m.avatar_v) changed.push(m);
    }
    if (!changed.length) return;
    try {
      const rows = await this.backend.avatars(teamId, changed.map(m => m.user_id));
      for (const m of changed) {
        const r = rows.find(x => x.user_id === m.user_id);
        this.photos[m.user_id] = { v: m.avatar_v, data: r && PHOTO.test(r.avatar || '') ? r.avatar : '' };
      }
    } catch (e) { this.log(`team photos: ${e.message}`); }
  }
  /** Leader: tell about cards members finished since the last look (kept in cfg.seenDone, so news from
   *  while Flow was closed comes on the next start). The first look only sets the mark. */
  newlyFinished() {
    const done = this.all.filter(r => r.status === 'done' && r.done_at && r.assignee && r.assignee !== this.cfg.userId);
    const latest = Math.max(0, ...done.map(r => Date.parse(r.done_at) || 0));
    const seen = this.cfg.seenDone;
    if (seen == null) { this.cfg.seenDone = latest; this.save(this.cfg); return; }
    const news = done.filter(r => Date.parse(r.done_at) > seen);
    if (!news.length) return;
    this.cfg.seenDone = latest; this.save(this.cfg);
    if (this.cfg.notify === false) return;
    try { this.onFinished(news.map(r => ({ id: r.id, name: this.names[r.assignee] || 'Someone', title: r.title }))); } catch (e) { this.log(`team notice: ${e.message}`); }
  }

  /** @param {false|'left'|'removed'|'signedout'} why  set when the team's cards leave this board */
  queueApply(why = false) {
    const team = { id: this.cfg.teamId, name: this.cfg.teamName };
    const tasks = why ? [] : this.server.map(r => ({ id: r.id, status: r.status, ...boardFields(r, this.names) }));
    this.store.addOp({ op: 'team', team, tasks, left: !!why, ...(why ? { why } : {}) });
  }

  needSignIn() {
    this.signedOut = true; this.online = false;
    this.error = 'Your team sign-in has expired. Sign in again in Settings → Team.';
    this.notify();
  }
  fail(e) {
    if (isAuthError(e)) { this.log(`team: ${e && e.message}`); return this.needSignIn(); }
    const msg = friendly(e);
    if (msg !== this.error) this.log(`team: ${e && e.message}`);
    this.online = false; this.error = msg; this.notify();
  }

  // ---------------------------------------------------------------- joining
  async create({ url, key, teamName, name, email, password }) {
    const server = projectAddress(url, key);
    if (!cleanName(teamName)) throw new Error('Give the team a name.');
    return this.enter(server, b => b.createTeam(cleanName(teamName), cleanName(name)), { name, email, password });
  }
  async join({ code, name, email, password }) {
    const c = decodeCode(code);
    return this.enter({ url: c.url, key: c.key }, b => b.joinTeam(c.code, cleanName(name)), { name, email, password });
  }
  async enter(server, act, { name, email, password }) {
    checkSignIn(this, email, password);
    if (!cleanName(name)) throw new Error('Enter your name, as your team will see it.');
    const b = this.connect(server);
    try {
      const userId = await b.signIn(String(email).trim(), String(password));
      const r = { name, ...(await act(b)) };
      return await this.begin(b, server, userId, r);
    } catch (e) {
      throw new Error(friendly(e));
    }
  }
  /** Sign in to the team this account is already in (on a new PC, or after signing out). Needs a team
   *  code (any, even an old one: it only gives the server) or the project's URL and key. */
  async signIn({ code, url, key, email, password }) {
    checkSignIn(this, email, password);
    if (!String(code || '').trim() && !String(url || '').trim()) throw new Error('Paste a team code, or the project URL and key.');
    const server = code ? (({ url, key }) => ({ url, key }))(decodeCode(code)) : projectAddress(url, key);
    const b = this.connect(server);
    let userId;
    try { userId = await b.signIn(String(email).trim(), String(password), { create: false }); } catch (e) { throw new Error(friendly(e)); }
    try {
      const r = await b.membership();
      if (!r) throw Object.assign(new Error('That account isn’t in a team on this server yet. Use Join a team, with the code from your team leader.'), { mine: true });
      return await this.begin(b, server, userId, r);
    } catch (e) {
      try { await b.signOut(); } catch {}
      throw new Error(e.mine ? e.message : friendly(e));
    }
  }
  /** Signed in and in the team: remember it on this PC and start syncing. */
  async begin(b, server, userId, r) {
    this.stop();
    this.backend = b;
    this.cfg = { ...server, teamId: r.team_id, teamName: r.team_name, role: r.role, userId, name: cleanName(r.name || '') };
    this.code = r.invite_code || ''; this.signedOut = false;
    this.save(this.cfg);
    this.online = true; this.error = ''; this.server = []; this.all = [];
    this.listen();
    this.poll = setInterval(() => this.soon(0), POLL_MS);
    await this.sync();
    return this.status();
  }
  /** Sign out on this PC: the team's cards leave this board, but you stay in the team. */
  async signOut() {
    if (!this.joined) return this.status();
    return this.removed('signedout');
  }
  async signInAgain({ email, password }) {
    if (!this.joined) throw new Error('Not in a team');
    const b = this.connect(this.cfg);
    let uid;
    try { uid = await b.signIn(String(email || '').trim(), String(password || '')); } catch (e) { throw new Error(friendly(e)); }
    if (uid !== this.cfg.userId) {
      try { await b.signOut(); } catch {}
      throw new Error('That’s a different account. Use the email you joined the team with.');
    }
    this.stop();
    this.backend = b; this.signedOut = false; this.error = ''; this.code = '';
    this.poll = setInterval(() => this.soon(0), POLL_MS);
    this.listen(); this.soon(0);
    return this.status();
  }
  async leave() {
    if (!this.joined) return this.status();
    const { teamId, userId, role } = this.cfg;
    if (role === 'leader') throw new Error('The team leader can’t leave the team. Remove the members first, or keep the team.');
    // Tell the server, or the leader would go on assigning cards to someone who left. (Signed out and
    // unable to sign in again, the person can still leave this PC's side; the leader can remove them.)
    if (this.backend && !this.signedOut) {
      try { await this.backend.leave(teamId, userId); }
      catch (e) { if (isAuthError(e)) this.needSignIn(); else throw new Error(`${friendly(e)} You’re still in the team.`); }
    }
    return this.removed('left');
  }
  /** Off this PC's board: left, removed by the leader, or signed out. */
  async removed(why = 'removed') {
    if (why === 'removed') this.log('team: no longer a member');
    this.queueApply(why);
    try { if (this.backend) await this.backend.signOut(); } catch {}
    this.stop();
    this.cfg = null; this.save(null); this.backend = null;
    this.server = null; this.all = []; this.members = []; this.code = ''; this.signedOut = false; this.older = false; this.photos = {};
    this.error = why === 'removed' ? 'You’re no longer in the team.' : '';
    this.notify();
    return this.status();
  }

  // ---------------------------------------------------------------- the leader's actions
  leaderOnly() { if (!this.joined || this.cfg.role !== 'leader' || !this.backend) throw new Error('Only the team leader can do that'); }
  row(d) {
    const title = String(d.title || '').trim().slice(0, 500);
    if (!title) throw new Error('The card needs a title');
    const out = { title, notes: String(d.notes || '').slice(0, 20000), due: /^\d{4}-\d\d-\d\d$/.test(d.due || '') ? d.due : null,
      time: /^\d\d:\d\d$/.test(d.time || '') ? d.time : null, prio: Math.max(0, Math.min(3, +d.prio || 0)) };
    if (!out.due) out.time = null;
    return out;
  }
  async assign(d) {
    this.leaderOnly();
    if (!this.members.some(m => m.user_id === d.assignee)) throw new Error('Pick who the card is for');
    try { await this.backend.insertTask({ team_id: this.cfg.teamId, assignee: d.assignee, ...this.row(d) }); } catch (e) { throw new Error(friendly(e)); }
    await this.sync(); return this.status();
  }
  async update(d) {
    this.leaderOnly();
    const fields = this.row(d);
    if (d.assignee) fields.assignee = d.assignee;
    try { await this.backend.updateTask(d.id, fields); } catch (e) { throw new Error(friendly(e)); }
    await this.sync(); return this.status();
  }
  async remove(id) {
    this.leaderOnly();
    try { await this.backend.deleteTask(id); } catch (e) { throw new Error(friendly(e)); }
    await this.sync(); return this.status();
  }
  async removeMember(userId) {
    this.leaderOnly();
    if (userId === this.cfg.userId) throw new Error('You can’t remove yourself');
    try { await this.backend.leave(this.cfg.teamId, userId); } catch (e) { throw new Error(friendly(e)); }
    await this.sync(); return this.status();
  }
  /** Your name as the team sees it (members may change their own, schema "members rename themselves"). */
  async rename(name) {
    const n = cleanName(name);
    if (!n) throw new Error('Enter your name, as your team will see it.');
    if (!this.joined || !this.backend) throw new Error('Flow isn’t in a team');
    if (n === this.cfg.name) return this.status();
    try { await this.backend.rename(this.cfg.teamId, n); } catch (e) { throw new Error(friendly(e)); }
    this.cfg = { ...this.cfg, name: n }; this.save(this.cfg);
    await this.sync(); return this.status();
  }
  /** Your photo for the team: a small JPEG data URL, or '' to remove it. */
  async setPhoto(data) {
    data = String(data || '');
    if (data && !PHOTO.test(data)) throw new Error('The photo must be a JPEG picture.');
    if (data.length > 20000) throw new Error('That photo is too big to share. Pick it again in your profile.');
    if (!this.joined || !this.backend) throw new Error('Flow isn’t in a team');
    const v = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    try { await this.backend.setAvatar(this.cfg.teamId, data || null, data ? v : null); }
    catch (e) {
      if (/avatar/i.test(e.message)) throw new Error('Your team server needs an update to share photos: your team leader should run supabase/schema.sql again, as in the setup guide.');
      throw new Error(friendly(e));
    }
    await this.sync(); return this.status();
  }
  /** Leader: notices when a member finishes a card, on or off (saved with the team settings). */
  async setNotify(on) {
    this.leaderOnly();
    this.cfg = { ...this.cfg, notify: !!on }; this.save(this.cfg);
    return this.status();
  }
  async showOlder() {
    this.leaderOnly();
    this.older = true;
    await this.sync(); return this.status();
  }
  async newCode() {
    this.leaderOnly();
    try { this.code = await this.backend.newInviteCode(this.cfg.teamId) || ''; } catch (e) { throw new Error(friendly(e)); }
    return this.status();
  }

  /** What the board's Settings and Team view show. */
  async status() {
    if (!this.joined) return { joined: false, error: this.error };
    const s = {
      joined: true, teamId: this.cfg.teamId, role: this.cfg.role, teamName: this.cfg.teamName, name: this.cfg.name, userId: this.cfg.userId,
      online: this.online, error: this.error, signedOut: this.signedOut, older: this.older,
      members: this.members.map(m => ({ id: m.user_id, name: m.name, role: m.role, joinedAt: m.joined_at || null, photo: (this.photos[m.user_id] || {}).data || '' })),
    };
    if (this.cfg.role === 'leader') {
      s.notify = this.cfg.notify !== false;
      s.tasks = this.all.map(r => ({ id: r.id, assignee: r.assignee, title: r.title, notes: r.notes || '', due: r.due || '', time: r.time || '', prio: +r.prio || 0, status: r.status, doneAt: r.done_at || null, updatedAt: r.updated_at || null }));
      if (!this.code && this.backend && !this.signedOut) {
        try { this.code = await this.backend.inviteCode(this.cfg.teamId) || ''; } catch {}
      }
      if (this.code) s.code = encodeCode({ url: this.cfg.url, key: this.cfg.key, code: this.code });
    }
    return s;
  }
}

module.exports = { Team, encodeCode, decodeCode, statusOf, needsApply, statusChanges, friendly, isAuthError };
