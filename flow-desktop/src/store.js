'use strict';
// Flow's data, without Electron: tasks.json in a data folder, the queue of things done on the pin
// (pending-ops.json), the sync API the board page talks to, and what the pin shows (today's cards,
// reminders, wrap-up). Same files and rules as the PowerShell pin, so data moves between them as is.
const fs = require('node:fs');
const path = require('node:path');

const pad = n => String(n).padStart(2, '0');
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const MAX_BODY = 64 * 1024 * 1024;

class Store {
  /** @param {string} dir data folder  @param {{now?: () => number}} [opts] */
  constructor(dir, opts = {}) {
    this.now = opts.now || Date.now;
    this.token = opts.token || '';
    this.rev = 0;          // version of tasks.json: its write time in ms
    this.by = '';          // who wrote it: a page id, 'file' (changed on disk) or 'folder' (data folder switched)
    this.raw = '';         // tasks.json text, sent to pages as is
    this.view = null;      // tasks.json parsed, for the pin
    this.ops = [];
    this.nextSeq = 1;
    this.fileMtime = 0;
    this.waiters = new Set();
    this.listeners = new Set();
    this.open(dir, 'file');
  }

  get tasksFile() { return path.join(this.dir, 'tasks.json'); }
  get opsFile() { return path.join(this.dir, 'pending-ops.json'); }
  get backupDir() { return path.join(this.dir, 'backups'); }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) { try { fn(); } catch {} } }

  /** Load a data folder (created if missing). */
  open(dir, by) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.raw = ''; this.view = null; this.ops = []; this.fileMtime = 0;
    if (fs.existsSync(this.tasksFile)) {
      try { this.importTasks(by); } catch (e) { this.log?.(`tasks.json unreadable at start: ${e.message}`); }
    } else { this.rev = Math.max(this.rev + 1, this.now()); this.by = by; }
    try {
      const o = JSON.parse(fs.readFileSync(this.opsFile, 'utf8'));
      this.ops = (o.ops || []).filter(Boolean);
      if (+o.next > this.nextSeq) this.nextSeq = +o.next;
      if (this.view) this.removeApplied(+this.view.opSeq || 0);
    } catch {}
  }

  importTasks(by) {
    const raw = fs.readFileSync(this.tasksFile, 'utf8').replace(/^\uFEFF/, '');
    const obj = JSON.parse(raw);
    if (!obj || !Array.isArray(obj.tasks)) throw new Error('tasks.json has no task list');
    this.raw = raw; this.view = obj;
    this.fileMtime = fs.statSync(this.tasksFile).mtimeMs;
    this.rev = Math.max(Math.floor(this.fileMtime), this.rev + 1);
    this.by = by;
    if ((+obj.opSeq || 0) >= this.nextSeq) this.nextSeq = (+obj.opSeq || 0) + 1;
  }

  saveTasks(raw, obj, by) {
    const rev = Math.max(this.rev + 1, this.now());
    const file = this.tasksFile, tmp = file + '.tmp';
    fs.writeFileSync(tmp, raw, 'utf8');
    try {
      if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
      fs.renameSync(tmp, file);
    } catch (e) {
      // Sync tools and antivirus can hold the file for a moment: write in place instead.
      this.log?.(`replace failed, writing directly: ${e.message}`);
      fs.writeFileSync(file, raw, 'utf8');
      try { fs.unlinkSync(tmp); } catch {}
    }
    // The write time doubles as the version, so it survives restarts.
    try { fs.utimesSync(file, new Date(), new Date(rev)); } catch {}
    this.fileMtime = fs.statSync(file).mtimeMs;
    this.raw = raw; this.view = obj; this.rev = rev; this.by = by;
    if ((+obj.opSeq || 0) >= this.nextSeq) this.nextSeq = (+obj.opSeq || 0) + 1;
  }

  saveOps() {
    try { fs.writeFileSync(this.opsFile, JSON.stringify({ next: this.nextSeq, ops: this.ops }), 'utf8'); }
    catch (e) { this.log?.(`save ops: ${e.message}`); }
  }
  /** Queue something done on the pin, for the board to apply with its own rules. */
  addOp(op) {
    this.ops.push({ ...op, seq: this.nextSeq++, at: this.now() });
    this.saveOps(); this.sendWaiters(); this.emit();
  }
  opsAfter(seq) { return this.ops.filter(o => +o.seq > seq); }
  removeApplied(upto) {
    const keep = this.opsAfter(upto);
    if (keep.length !== this.ops.length) { this.ops = keep; this.saveOps(); }
  }

  syncJson(withDb, ops) {
    return `{"rev":${this.rev},"by":${JSON.stringify(this.by)},"db":${withDb && this.raw ? this.raw : 'null'},"ops":${JSON.stringify(ops)}}`;
  }

  // ---- long-poll: a page waits for news (a newer tasks.json or new ops) for up to 25s
  waiterReady(w) { return this.rev !== w.rev || this.opsAfter(w.seq).length > 0; }
  waiterBody(w) { return this.syncJson(this.rev !== w.rev && this.by !== w.cid, this.opsAfter(w.seq)); }
  sendWaiters() {
    for (const w of [...this.waiters]) if (this.waiterReady(w)) { this.waiters.delete(w); w.resolve(this.waiterBody(w)); }
  }
  expireWaiters() {
    const t = this.now();
    for (const w of [...this.waiters]) if (t > w.until) { this.waiters.delete(w); w.resolve(this.waiterBody(w)); }
  }
  connected() { return this.waiters.size > 0 || this.now() - (this.lastSeen || 0) < 30000; }

  /**
   * The board's API. Returns {status, body} (body is a JSON string), or a promise of it for /api/wait.
   * @param {string} method @param {string} pathname @param {URLSearchParams} q @param {Record<string,string>} h lower-case headers
   */
  handle(method, pathname, q, h, body = '') {
    const res = (status, b) => ({ status, body: typeof b === 'string' ? b : JSON.stringify(b) });
    if (this.token && h['x-flow-token'] !== this.token) return res(403, { error: 'token' });
    this.lastSeen = this.now();
    const cid = h['x-flow-client'] || '';
    const key = `${method} ${pathname}`;
    if (key === 'GET /api/state') return res(200, this.syncJson(true, this.ops));
    if (key === 'GET /api/wait') {
      const w = { rev: +q.get('rev') || 0, seq: +q.get('seq') || 0, cid, until: this.now() + 25000 };
      if (this.waiterReady(w)) return res(200, this.waiterBody(w));
      return new Promise(resolve => { w.resolve = b => resolve(res(200, b)); this.waiters.add(w); });
    }
    if (key === 'PUT /api/state') {
      if (body.length > MAX_BODY) return res(413, { error: 'too large' });
      let obj; try { obj = JSON.parse(body); } catch { return res(400, { error: 'not json' }); }
      if (!obj || !Array.isArray(obj.tasks)) return res(400, { error: 'no tasks' });
      // Someone else saved since this page last loaded: send it the latest instead of overwriting.
      if (q.get('force') !== '1' && +q.get('base') !== this.rev) return res(409, this.syncJson(true, []));
      this.saveTasks(body, obj, cid);
      this.removeApplied(+q.get('seq') || 0);
      this.sendWaiters(); this.emit();
      return res(200, { rev: this.rev });
    }
    return null;   // not ours: main.js handles the desktop-only routes
  }

  /** tasks.json changed on disk (restored backup, synced in from another PC): reload and tell the pages. */
  checkFile() {
    let m; try { m = fs.statSync(this.tasksFile).mtimeMs; } catch { return false; }
    if (m === this.fileMtime) return false;
    try { this.importTasks('file'); this.removeApplied(+this.view.opSeq || 0); this.sendWaiters(); this.emit(); return true; }
    catch (e) { this.fileMtime = m; this.log?.(`tasks.json changed but unreadable: ${e.message}`); return false; }
  }

  /** Use another data folder. mode 'adopt': take the cards already there. 'copy': bring ours along. */
  switchDir(dir, mode) {
    if (path.resolve(dir) === path.resolve(this.dir)) return;
    if (mode === 'copy') {
      fs.mkdirSync(dir, { recursive: true });
      if (this.raw) fs.writeFileSync(path.join(dir, 'tasks.json'), this.raw, 'utf8');
      fs.writeFileSync(path.join(dir, 'pending-ops.json'), JSON.stringify({ next: this.nextSeq, ops: this.ops }), 'utf8');
    }
    this.open(dir, mode === 'copy' ? 'copy' : 'folder');
    this.rev = Math.max(this.rev, this.now());
    this.sendWaiters(); this.emit();
  }

  // ---------------------------------------------------------------- what the pin shows
  setting(k, d) { const v = this.view?.settings?.[k]; return v == null ? d : v; }
  pendingDone() { return new Set(this.ops.filter(o => o.op === 'complete').map(o => String(o.id))); }
  pendingAdds() { return this.ops.filter(o => o.op === 'add').map(o => String(o.text)); }
  today() { return isoDay(new Date(this.now())); }

  /** Open cards due today or earlier (minus ones just ticked on the pin): overdue first, then by time. */
  todayTasks() {
    if (!this.view) return [];
    const td = this.today(), pend = this.pendingDone();
    return (this.view.tasks || [])
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => !t.done && !t.archived && t.due && t.due <= td && !pend.has(String(t.id)))
      .map(({ t, i }) => ({
        id: String(t.id), title: String(t.title || ''), due: t.due, time: t.time || '', prio: +t.prio || 0,
        overdue: t.due < td, team: !!t.team,
        sort: `${t.due < td ? '0' + t.due : '1'}|${t.time || '99:99'}|${String(i).padStart(6, '0')}`,
      }))
      .sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0));
  }
  /** Today's open cards the wrap-up may move to tomorrow: not team cards, whose dates are the leader's. */
  movableCount() { return this.todayTasks().filter(t => !t.team).length; }
  doneTodayCount() {
    if (!this.view) return 0;
    const td = this.today();
    let n = 0;
    for (const t of this.view.tasks || []) if (t.done && t.doneAt && isoDay(new Date(+t.doneAt)) === td) n++;
    return n + this.pendingDone().size;
  }

  /**
   * Every alarm that goes off in (from, to]: a card's due time and the chosen minutes before it
   * (`alerts`), a card's own exact alarm times (`alarms`), and routine alarms (`db.routines`).
   * kind: 'due' | 'before' | 'alarm' | 'routine'. Sorted by time; at equal times cards come first.
   */
  alarmEvents(from, to) {
    if (!this.view) return [];
    const pend = this.pendingDone(), out = [];
    const ms = s => { const t = new Date(s).getTime(); return Number.isFinite(t) ? t : NaN; };
    for (const t of this.view.tasks || []) {
      if (t.done || t.archived || pend.has(String(t.id))) continue;
      const base = { id: String(t.id), title: String(t.title || ''), due: t.due || '', time: t.time || '' };
      if (t.due && t.time) {
        const dueAt = ms(`${t.due}T${t.time}`);
        const alerts = Array.isArray(t.alerts) ? t.alerts : [0];
        for (const m of new Set(alerts.map(Number).filter(n => n >= 0))) {
          const at = dueAt - m * 60000;
          // The at-time key matches 1.0's reminder key, so nothing fires twice after updating.
          if (at > from && at <= to) out.push({ ...base, key: m ? `${t.id}|${t.due}|${t.time}|${m}` : `${t.id}|${t.due}|${t.time}`, kind: m ? 'before' : 'due', mins: m, at });
        }
      }
      for (const a of Array.isArray(t.alarms) ? t.alarms : []) {
        const at = ms(a && a.at);
        if (at > from && at <= to) out.push({ ...base, key: `${t.id}|alarm|${a.at}`, kind: 'alarm', at });
      }
    }
    const routines = Array.isArray(this.view.routines) ? this.view.routines : [];
    if (routines.length) {
      const d = new Date(from); d.setHours(0, 0, 0, 0);
      for (; d.getTime() <= to; d.setDate(d.getDate() + 1)) {
        const day = isoDay(d);
        for (const r of routines) {
          if (!r || !r.on || !/^\d\d:\d\d$/.test(r.time || '') || !(r.days || []).includes(d.getDay())) continue;
          const at = ms(`${day}T${r.time}`);
          if (+r.since && at < Math.floor(r.since / 60000) * 60000) continue;   // before it was added or retimed
          if (at > from && at <= to) out.push({ key: `routine|${r.id}|${day}|${r.time}`, kind: 'routine', id: String(r.id), title: String(r.label || 'Alarm'), due: day, time: r.time, at });
        }
      }
    }
    return out.sort((a, b) => a.at - b.at || (a.kind === 'routine') - (b.kind === 'routine'));
  }
  /**
   * Alarms going off now. `marks` ({fired, snoozed}, kept in config.json) is updated in place.
   * Missed by more than an hour (Flow wasn't running): marked but not shown; the red badge says it's overdue.
   */
  dueAlarms(marks) {
    const now = this.now(), out = [];
    for (const e of this.alarmEvents(now - 36 * 3600000, now)) {
      if (marks.fired[e.key]) continue;
      const snooze = marks.snoozed[e.key];
      if (snooze && now < snooze) continue;
      marks.fired[e.key] = now;
      delete marks.snoozed[e.key];
      if (!snooze && now - e.at > 60 * 60000) continue;
      out.push(e);
    }
    return out;
  }
  /** What's coming up in the next `span` ms, soonest first (for the Alarms dialog). */
  upcomingAlarms(span) { const now = this.now(); return this.alarmEvents(now, now + span); }
  /** True once a day, just after the wrap-up time (not if Flow started 3h+ later). Updates marks.wrapDay. */
  wrapUpDue(marks) {
    const td = this.today();
    if (marks.wrapDay === td || !this.view) return false;
    const hm = this.setting('wrapUp', '17:30');
    if (!/^\d\d:\d\d$/.test(hm)) return false;
    const at = new Date(`${td}T${hm}`).getTime(), now = this.now();
    if (now < at) return false;
    marks.wrapDay = td;
    return now - at < 3 * 3600000;
  }
  /** A copy of tasks.json for each of the last 14 days. Updates marks.backupDay. */
  dailyBackup(marks) {
    const td = this.today();
    if (marks.backupDay === td || !fs.existsSync(this.tasksFile)) return false;
    try {
      fs.mkdirSync(this.backupDir, { recursive: true });
      const dest = path.join(this.backupDir, `tasks-${td}.json`);
      if (!fs.existsSync(dest)) fs.copyFileSync(this.tasksFile, dest);
      const old = fs.readdirSync(this.backupDir).filter(f => /^tasks-\d{4}-\d\d-\d\d\.json$/.test(f)).sort().reverse().slice(14);
      for (const f of old) fs.unlinkSync(path.join(this.backupDir, f));
      marks.backupDay = td;
      return true;
    } catch (e) { this.log?.(`backup: ${e.message}`); return false; }
  }
}

/** Forget reminder marks older than 3 days. */
function pruneMarks(marks, now) {
  const cut = now - 3 * 86400000;
  for (const k of Object.keys(marks.fired)) if (marks.fired[k] < cut) delete marks.fired[k];
  for (const k of Object.keys(marks.snoozed)) if (marks.snoozed[k] < cut) delete marks.snoozed[k];
}

module.exports = { Store, pruneMarks, isoDay };
