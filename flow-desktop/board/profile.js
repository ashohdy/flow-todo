/* =================== profile =================== */
// Your name and photo (kept in tasks.json) and what you've done in Flow. In a team, your team sees the
// name, and a smaller copy of the photo (64 px) on the team server.
const pfui = { edit: false, photo: null, err: '' };
// Declarations, not consts: the header draws the profile button before this part of the script has run.
function myName() { return db.profile.name || (teamS && teamS.joined ? teamS.name : ''); }
function initials(n) { return String(n || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => [...w][0].toUpperCase()).join(''); }
// A round picture: the photo when there is one, else initials, else a person outline.
function avatarHTML(name, photo, cls = '') {
  if (photo) return `<span class="avatar has-photo ${cls}"><img src="${esc(photo)}" alt=""></span>`;
  const i = initials(name);
  return `<span class="avatar ${cls}">${i ? esc(i) : ICON.user}</span>`;
}
function renderProfileBtn() {
  const b = $('#profileBtn'); if (!b) return;
  const n = myName();
  b.innerHTML = avatarHTML(n, db.profile.photo, 'sm');
  b.title = n ? `Profile · ${n}` : 'Profile';
}

/** Cards finished per day, and the streaks they make (shared with the Stats view). */
function doneByDay() {
  const m = new Map();
  db.tasks.forEach(t => { if (t.done && t.doneAt) { const k = isoOf(t.doneAt); m.set(k, (m.get(k) || 0) + 1); } });
  return m;
}
function streaks(days, td = todayIso()) {
  let cur = 0, d = days.has(td) ? td : shiftIso(td, -1);
  while (days.has(d)) { cur++; d = shiftIso(d, -1); }
  let best = 0, run = 0, prev = null;
  [...days.keys()].sort().forEach(k => { run = prev && shiftIso(prev, 1) === k ? run + 1 : 1; best = Math.max(best, run); prev = k; });
  return { cur, best };
}

// "today" mid-sentence, a date otherwise.
function dayInText(k) { const l = dayLabel(k); return /^(Today|Yesterday|Tomorrow)$/.test(l) ? l.toLowerCase() : l; }
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function profileHTML() {
  const td = todayIso(), days = doneByDay(), { cur, best } = streaks(days, td);
  const doneAll = db.tasks.filter(t => t.done).length;
  const weekStartIso = weekDays(0)[0];
  let doneWeek = 0; days.forEach((n, k) => { if (k >= weekStartIso && k <= td) doneWeek += n; });
  const monthIso = td.slice(0, 8) + '01';
  const running = db.timer ? Math.max(0, Date.now() - db.timer.start) : 0;
  const focusMonth = db.focusLog.filter(f => isoOf(f.start) >= monthIso).reduce((a, f) => a + f.ms, 0) + running;
  const metric = (label, val, note) => `<div class="metric"><small>${label}</small><b>${val}</b><span>${note}</span></div>`;

  const week = Array.from({ length: 7 }, (_, i) => shiftIso(td, i - 6));
  const max = Math.max(1, ...week.map(k => days.get(k) || 0));
  const bars = week.map(k => { const n = days.get(k) || 0, dd = parseIso(k);
    return `<div class="bcol" title="${dayLabel(k)}: ${plural(n, 'card')} done"><em>${n || ''}</em><div class="bar ${n ? '' : 'zero'} ${k === td ? 'now' : ''}" style="height:${n ? Math.max(8, (n / max) * 100) : 3}%"></div><small>${k === td ? 'Today' : dd.toLocaleDateString('en-GB', { weekday: 'short' })}</small></div>`; }).join('');

  // Facts, each shown only once there is something to say.
  const facts = [];
  const perDay = [0, 0, 0, 0, 0, 0, 0];
  days.forEach((n, k) => { perDay[parseIso(k).getDay()] += n; });
  if (doneAll >= 3) facts.push(['Busiest day', WEEKDAY[perDay.indexOf(Math.max(...perDay))]]);
  const byProject = db.projects.map(p => ({ p, n: db.tasks.filter(t => t.done && t.project === p.id).length })).sort((a, b) => b.n - a.n);
  if (byProject[0] && byProject[0].n) facts.push(['Top project', `${esc(byProject[0].p.name)} · ${Math.round((byProject[0].n / doneAll) * 100)}% of finished cards`]);
  const dated = db.tasks.filter(t => t.done && t.doneAt && t.due);
  if (dated.length >= 3) facts.push(['On time', `${Math.round((dated.filter(t => isoOf(t.doneAt) <= t.due).length / dated.length) * 100)}% of cards with a date were finished by it`]);
  const first = Math.min(...db.tasks.map(t => +t.createdAt || Date.now()), Date.now());
  facts.push(['Using Flow since', esc(dayLabel(isoOf(first)))]);

  const st = teamS && teamS.joined ? teamS : null;
  const n = myName(), photo = pfui.edit && pfui.photo !== null ? pfui.photo : db.profile.photo;
  const head = `<div class="pf-head">${avatarHTML(n, photo, 'lg')}
      <div class="grow"><b dir="auto">${n ? esc(n) : 'Add your name'}</b>
        <small>${st ? `${ICON.team}${esc(st.teamName)} · ${st.role === 'leader' ? 'Team leader' : 'Member'}` : 'Not in a team'}</small></div>
      ${pfui.edit ? '' : `<button type="button" class="btn" data-pf="edit">Edit</button>`}</div>`;
  const edit = !pfui.edit ? '' : `<form class="pf-edit" id="pfForm" autocomplete="off">
      <label class="tf"><span>Your name</span><input class="field" id="pfName" maxlength="60" dir="auto" value="${esc(n)}" placeholder="e.g. Sara Ali"></label>
      <p class="hint">${st ? 'Your team sees this name.' : 'Shown on your board, and used when you join a team.'}</p>
      <div class="btn-row"><button type="button" class="btn" data-pf="photo">${photo ? 'Change photo' : 'Add a photo'}</button>${photo ? '<button type="button" class="btn plain" data-pf="nophoto">Remove photo</button>' : ''}
        <input type="file" id="pfFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden></div>
      <p class="hint">${st ? 'Your team sees this photo too.' : 'Your photo stays on this PC until you join a team.'}</p>
      <p class="t-err" role="alert">${esc(pfui.err)}</p>
      <div class="btn-row"><span class="spacer"></span><button type="button" class="btn plain" data-pf="cancel">Cancel</button><button type="submit" class="btn primary">Save</button></div></form>`;
  return `${head}${edit}
    <div class="metrics pf-metrics">
      ${metric('Cards finished', doneAll, 'since you started')}
      ${metric('This week', doneWeek, 'since ' + dayInText(weekStartIso))}
      ${metric('Streak', plural(cur, 'day'), `best ${plural(best, 'day')}`)}
      ${metric('Focus this month', fmtMin(focusMonth), `${db.focusLog.filter(f => isoOf(f.start) >= monthIso).length} sessions`)}
    </div>
    <div class="panelbox pf-week"><h3>Last 7 days</h3><div class="bars">${bars}</div></div>
    <dl class="pf-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
}
function renderProfile() { $('#profileBody').innerHTML = profileHTML(); }
function openProfile() { Object.assign(pfui, { edit: false, photo: null, err: '' }); renderProfile(); $('#profileDlg').showModal(); }
$('#profileBtn').addEventListener('click', openProfile);

// A small square JPEG: 128 px for this PC, so tasks.json stays light; 64 px for the team, a few KB.
async function squareJpeg(src, S, q) {
  const img = new Image(); img.src = src; await img.decode();
  const c = document.createElement('canvas'), k = Math.min(img.naturalWidth, img.naturalHeight);
  c.width = c.height = S;
  c.getContext('2d').drawImage(img, (img.naturalWidth - k) / 2, (img.naturalHeight - k) / 2, k, k, 0, 0, S, S);
  return c.toDataURL('image/jpeg', q);
}
async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try { return await squareJpeg(url, 128, 0.85); } finally { URL.revokeObjectURL(url); }
}
/** Send your photo (or its removal) to the team. Returns an error message, or ''. */
async function sharePhoto(photo) {
  try { setTeam(await teamCall('/api/team/photo', { photo: photo ? await squareJpeg(photo, 64, 0.8) : '' })); return ''; }
  catch (err) { return err.message; }
}
$('#profileBody').addEventListener('click', e => {
  const b = e.target.closest('[data-pf]'); if (!b) return;
  const a = b.dataset.pf, keep = $('#pfName')?.value;
  if (a === 'edit') Object.assign(pfui, { edit: true, photo: null, err: '' });
  else if (a === 'cancel') Object.assign(pfui, { edit: false, photo: null, err: '' });
  else if (a === 'photo') return $('#pfFile').click();
  else if (a === 'nophoto') pfui.photo = '';
  renderProfile();
  if (keep != null && $('#pfName')) $('#pfName').value = keep;
  if (a === 'edit') $('#pfName')?.focus();
});
$('#profileBody').addEventListener('change', async e => {
  if (e.target.id !== 'pfFile' || !e.target.files[0]) return;
  const keep = $('#pfName').value;
  try { pfui.photo = await shrinkPhoto(e.target.files[0]); pfui.err = ''; } catch { pfui.err = 'That picture couldn’t be read. Try a JPG or PNG.'; }
  renderProfile(); $('#pfName').value = keep;
});
$('#profileBody').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#pfName').value.trim().slice(0, 60), photo = pfui.photo !== null ? pfui.photo : db.profile.photo;
  const st = teamS && teamS.joined ? teamS : null;
  if (st && !name) { pfui.err = 'Your team needs a name for you.'; return renderProfile(); }
  if (st && name !== st.name) {
    try { setTeam(await teamCall('/api/team/rename', { name })); } catch (err) { pfui.err = err.message; renderProfile(); $('#pfName').value = name; return; }
  }
  const photoChanged = photo !== db.profile.photo;
  commit(() => { db.profile.name = name; db.profile.photo = photo; }, { toast: 'Profile saved' });
  Object.assign(pfui, { edit: false, photo: null, err: '' });
  renderProfile();
  if (st && photoChanged) { const m = await sharePhoto(photo); if (m) toast(m); }
});
