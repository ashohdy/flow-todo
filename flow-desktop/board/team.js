// The board's team UI: the Team dialog (join, create, members, invite code), the leader's Team view
// and assign box. tools/build-board.mjs inlines this file where board/body.html has /*FLOW-TEAM*/,
// inside the board's main script, so it shares that script's state and helpers.
/* =================== team =================== */
// The desktop app talks to the team server (src/team.js); this page shows it and sends the leader's actions.
let teamS = null;   // GET /api/team, null in a browser
const TEAM_GUIDE = 'https://github.com/ashohdy/flow-todo/blob/main/docs/TEAM-SETUP.md';
const isLeader = () => !!(teamS && teamS.joined && teamS.role === 'leader');
const tui = { mode: 'join', busy: false, err: '', copied: false, delArm: '' };
async function teamCall(path, body) {
  const r = await api(path, { method: 'POST', body: JSON.stringify(body || {}) });
  if (r.status !== 200) throw new Error((r.body && r.body.error) || 'Something went wrong');
  return r.body;
}
async function loadTeam() {
  if (!PIN || !PIN.desktop || !sync.online) return;
  try { const r = await api('/api/team'); if (r.status === 200) setTeam(r.body); } catch {}
}
function setTeam(st) {
  const before = JSON.stringify(teamS);
  teamS = st;
  if (ui.view === 'team' && !isLeader()) leaveTeamView();
  if (before === JSON.stringify(st)) return;
  renderToolbar();
  if (ui.view === 'team') renderMain();
  if ($('#teamDlg').open && !tui.busy) renderTeamDlg();
  if ($('#settingsDlg').open) renderSettings();
  if ($('#memberDlg').open) renderMember();
}
// Only leaders have the Team view: anyone else who had it saved gets the board back.
function leaveTeamView() { ui.view = 'board'; lsSet('flow.view', 'board'); render(); }
function openTeamDlg() { tui.err = ''; tui.copied = false; renderTeamDlg(); $('#teamDlg').showModal(); loadTeam(); }
document.addEventListener('click', e => { if (e.target.closest('[data-team="dlg"]')) { $('#settingsDlg').close(); openTeamDlg(); } });

function renderTeamDlg() {
  const st = teamS || { joined: false };
  const fld = (id, label, attrs = '') => `<label class="tf"><span>${label}</span><input class="field" id="${id}" ${attrs}></label>`;
  const err = `<p class="t-err" role="alert">${esc(tui.err)}</p>`;
  const go = label => `<div class="btn-row"><button type="submit" class="btn primary"${tui.busy ? ' disabled' : ''}>${tui.busy ? 'Please wait…' : label}</button></div>`;
  let h;
  if (!st.joined) {
    h = `<p class="hint">${st.error ? esc(st.error) + ' ' : ''}Your team leader assigns cards and they appear on your board. Your own cards stay private on this PC.</p>
      <div class="seg" role="group" aria-label="Sign in, join or create" style="margin:12px 0 14px">${[['signin', 'Sign in'], ['join', 'Join a team'], ['create', 'Create a team']].map(([k, l]) => `<button type="button" data-tmode="${k}" aria-pressed="${tui.mode === k}">${l}</button>`).join('')}</div>
      <form id="teamForm" autocomplete="off">` + (tui.mode === 'signin'
      ? `<p class="hint">Already in a team? Sign in with the email and password you joined with, and any team code from your leader.</p>
        <label class="tf"><span>Team code</span><textarea class="field" id="tCode" rows="3" placeholder="FLOW-…" spellcheck="false"></textarea></label><div id="tCodeHost"></div>
        <details class="t-alt"><summary>No code? Use the project URL and key (team leaders)</summary>
          ${fld('tUrl', 'Project URL', 'placeholder="https://xxxx.supabase.co" spellcheck="false"')}${fld('tKey', 'Public (anon) key', 'spellcheck="false"')}</details>`
      : tui.mode === 'join'
      ? `<label class="tf"><span>Team code</span><textarea class="field" id="tCode" rows="3" placeholder="FLOW-… (your team leader sends it)" spellcheck="false" required></textarea></label><div id="tCodeHost"></div>`
      : `<p class="hint">First set up the team server once (free, in your browser, about 5 minutes): <a href="${TEAM_GUIDE}" target="_blank" rel="noopener">step-by-step guide</a>.</p>
        ${fld('tUrl', 'Project URL', 'placeholder="https://xxxx.supabase.co" required spellcheck="false"')}
        ${fld('tKey', 'Public (anon) key', 'placeholder="From Project Settings → API" required spellcheck="false"')}
        ${fld('tTeam', 'Team name', 'placeholder="e.g. Ops team" required maxlength="80" dir="auto"')}`) +
      `${tui.mode === 'signin' ? '' : fld('tName', 'Your name', `required maxlength="60" dir="auto" placeholder="As your team will see it" value="${esc(db.profile.name)}"`)}
      ${fld('tEmail', 'Email', 'type="email" required autocomplete="username"')}
      ${fld('tPass', 'Password', `type="password" required minlength="8" autocomplete="current-password"${tui.mode === 'signin' ? '' : ' placeholder="New here? Choose one, 8+ characters"'}`)}
      ${err}${go(tui.mode === 'signin' ? 'Sign in' : tui.mode === 'join' ? 'Join team' : 'Create team')}</form>`;
  } else {
    const dot = `<span class="sync-dot${st.online ? '' : ' off'}"></span>`;
    h = `<div class="t-head">${ICON.team}<div><b dir="auto">${esc(st.teamName)}</b><small>${st.role === 'leader' ? 'You’re the team leader' : 'You’re a member'} · ${esc(st.name)}</small></div></div>
      <p class="hint">${dot}${st.error ? esc(st.error) : st.online ? 'Connected. Changes show up within seconds.' : 'Connecting…'}</p>`;
    if (st.signedOut) {
      h += `<form id="teamForm" autocomplete="off"><h3>Sign in again</h3>${fld('tEmail', 'Email', 'type="email" required autocomplete="username"')}${fld('tPass', 'Password', 'type="password" required autocomplete="current-password"')}${err}${go('Sign in')}</form>`;
    } else if (st.role === 'leader') {
      h += `<h3>Team code</h3><p class="hint">Send this to the people you want in the team. They paste it in Flow → Settings → Team → Join a team.</p>
        <textarea class="field t-code" id="tCodeOut" rows="3" readonly spellcheck="false">${esc(st.code || 'Loading…')}</textarea>
        <div class="btn-row"><button type="button" class="btn" data-tact="copy"${st.code ? '' : ' disabled'}>${tui.copied ? 'Copied' : 'Copy code'}</button><button type="button" class="btn plain" data-tact="newcode" title="The old code stops working. People already in the team stay.">New code</button>
        <button type="button" class="btn primary" data-tact="view">${ICON.team}Open the Team view</button></div>
        <label class="tf-check"><input type="checkbox" data-tact="notify"${st.notify ? ' checked' : ''}> Tell me when someone finishes a card</label>`;
    }
    const ms = st.members || [];
    h += `<h3>Members <span class="hint">${ms.length}</span></h3><ul class="mlist">${ms.map(m => `<li>${avatarHTML(m.name, memberPhoto(m))}<span dir="auto">${esc(m.name)}</span>${m.role === 'leader' ? '<small>leader</small>' : ''}${m.id === st.userId ? '<small>you</small>' : ''}
        ${st.role === 'leader' && m.role !== 'leader' ? `<button type="button" class="btn plain danger" data-tact="kick" data-uid="${esc(m.id)}">${tui.delArm === m.id ? 'Click again to remove' : 'Remove'}</button>` : ''}</li>`).join('')}</ul>
      ${st.role === 'leader' && tui.delArm && tui.delArm !== 'leave' ? `<p class="hint">Their cards stay in the Team view under <b>Unassigned</b>, for you to give to someone else.</p>` : ''}
      ${err}<div class="btn-row"><button type="button" class="btn" data-tact="logout">Sign out</button>${st.role === 'member' ? `<button type="button" class="btn danger" data-tact="leave">${tui.delArm === 'leave' ? 'Click again to leave' : 'Leave team'}</button>` : ''}</div>
      <p class="hint">Signing out takes the team’s cards off this PC; you stay in the team, and they come back when you sign in.${st.role === 'member' ? ' Leaving hands your cards back to your team leader.' : ''}</p>`;
  }
  $('#teamBody').innerHTML = h;
}
$('#teamBody').addEventListener('click', async e => {
  const m = e.target.closest('[data-tmode]');
  if (m) { tui.mode = m.dataset.tmode; tui.err = ''; return renderTeamDlg(); }
  const b = e.target.closest('[data-tact]'); if (!b) return;
  const a = b.dataset.tact;
  if (a === 'notify') { try { setTeam(await teamCall('/api/team/notify', { on: b.checked })); } catch (err) { tui.err = err.message; renderTeamDlg(); } return; }
  if (a === 'copy') { navigator.clipboard.writeText(teamS.code).then(() => { tui.copied = true; renderTeamDlg(); }); return; }
  if (a === 'view') { $('#teamDlg').close(); ui.view = 'team'; lsSet('flow.view', 'team'); return render(); }
  if ((a === 'kick' && tui.delArm !== b.dataset.uid) || (a === 'leave' && tui.delArm !== 'leave')) { tui.delArm = a === 'kick' ? b.dataset.uid : 'leave'; return renderTeamDlg(); }
  tui.delArm = ''; tui.err = '';
  try {
    if (a === 'newcode') { setTeam(await teamCall('/api/team/new-code')); tui.copied = false; toast('New team code made. The old one no longer works.'); }
    else if (a === 'kick') setTeam(await teamCall('/api/team/remove-member', { userId: b.dataset.uid }));
    else if (a === 'leave') { setTeam(await teamCall('/api/team/leave')); }
    else if (a === 'logout') { setTeam(await teamCall('/api/team/logout')); tui.mode = 'signin'; }
  } catch (err) { tui.err = err.message; }
  renderTeamDlg();
});
$('#teamBody').addEventListener('submit', async e => {
  e.preventDefault();
  if (tui.busy) return;
  const v = id => ($('#' + id)?.value || '').trim();
  const st = teamS || {};
  let path, body;
  if (st.joined) { path = '/api/team/signin'; body = { email: v('tEmail'), password: $('#tPass').value }; }
  else if (tui.mode === 'signin') { path = '/api/team/login'; body = v('tCode') ? { code: v('tCode') } : { url: v('tUrl'), key: v('tKey') }; Object.assign(body, { email: v('tEmail'), password: $('#tPass').value }); }
  else if (tui.mode === 'join') { path = '/api/team/join'; body = { code: v('tCode'), name: v('tName'), email: v('tEmail'), password: $('#tPass').value }; }
  else { path = '/api/team/create'; body = { url: v('tUrl'), key: v('tKey'), teamName: v('tTeam'), name: v('tName'), email: v('tEmail'), password: $('#tPass').value }; }
  tui.busy = true; tui.err = '';
  const keep = [...$('#teamBody').querySelectorAll('input, textarea')].map(x => [x.id, x.value]);
  renderTeamDlg(); for (const [id, val] of keep) { const x = $('#' + id); if (x) x.value = val; }
  try {
    const r = await teamCall(path, body);
    tui.busy = false; setTeam(r); renderTeamDlg();
    if (!db.profile.name && r.name) commit(() => { db.profile.name = r.name; });   // the profile starts with the name you joined as
    if (db.profile.photo && !st.joined && r.joined) sharePhoto(db.profile.photo);  // and the team gets your photo
    toast(st.joined ? 'Signed in' : tui.mode === 'signin' ? `Signed in to ${r.teamName}` : tui.mode === 'join' ? `You joined ${r.teamName}` : `Team “${r.teamName}” created. Send the team code to your team.`);
  } catch (err) {
    tui.busy = false; tui.err = err.message; renderTeamDlg();
    for (const [id, val] of keep) { const x = $('#' + id); if (x && id !== 'tPass') x.value = val; }
  }
});

// Which server a team code sends your email and password to. Shown before joining, so a code
// from someone pretending to be your leader can't quietly collect them.
function codeHost(code) {
  const t = String(code || '').replace(/\s+/g, '');
  if (!/^FLOW-/i.test(t)) return null;
  try { return new URL(JSON.parse(atob(t.slice(5).replace(/-/g, '+').replace(/_/g, '/'))).u).host; } catch { return null; }
}
const supabaseHost = h => /\.supabase\.co$/i.test(h);
$('#teamBody').addEventListener('input', e => {
  if (e.target.id !== 'tCode') return;
  const h = codeHost(e.target.value), box = $('#tCodeHost');
  box.innerHTML = !h ? '' : supabaseHost(h)
    ? `<p class="hint">Team server: <b>${esc(h)}</b></p>`
    : `<p class="t-err" role="alert">This code points to <b>${esc(h)}</b>, which isn’t a Supabase address. Your email and password would be sent there.</p>
       <label class="tf-check"><input type="checkbox" id="tTrust" required> I trust this server (my team leader runs it)</label>`;
});

/* ---- Team view (leader) ---- */
const TSTAT = [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']];
// Your own photo from your profile (sharper), anyone else's from the team server.
const memberPhoto = m => (m.id === teamS.userId && db.profile.photo) || m.photo || '';
const memberName = id => (teamS.members.find(m => m.id === id) || {}).name || 'Nobody';
// Cards whose person left or was removed: the server keeps them with no one assigned.
const unassigned = st => st.tasks.filter(t => !st.members.some(m => m.id === t.assignee));
function teamHTML() {
  return `<div class="team-view" data-skey="team">
    <form class="assign" id="assignForm" autocomplete="off">
      <span class="plus-badge" aria-hidden="true">${ICON.plus}</span>
      <input id="assignText" placeholder="${esc(assignHint())}" aria-label="New team card" dir="auto" maxlength="500">
      <select class="sel" id="assignWho" aria-label="Assign to">${memberOptions('')}</select>
      <button class="add-btn" type="submit">Assign</button>
      <div class="chips" id="assignChips" aria-live="polite"></div>
    </form>
    <div id="teamRows">${teamRowsHTML()}</div></div>`;
}
function assignHint() {
  const m = teamS.members.find(x => x.role !== 'leader') || teamS.members[0] || { name: 'name' };
  return `Assign a card… try “Prepare report friday 10am !1 @${m.name.split(' ')[0].toLowerCase()}”`;
}
function memberOptions(sel) {
  return `<option value="">Who?</option>` + teamS.members.map(m => `<option value="${esc(m.id)}"${m.id === sel ? ' selected' : ''}>${esc(m.name)}${m.id === teamS.userId ? ' (me)' : ''}</option>`).join('');
}
function teamRowsHTML() {
  const weekAgo = st => st.older ? 0 : Date.now() - 7 * 864e5;
  const st = teamS, td = todayIso(), loose = unassigned(st);
  const alone = st.members.length < 2 ? `<div class="t-empty">${ICON.team}<b>Nobody else is in the team yet</b><span>Send them the team code from <button type="button" class="link" data-team="dlg">Team settings</button>.</span></div>` : '';
  if (alone && !st.tasks.length) return alone;
  const tcard = t => { const over = t.status !== 'done' && t.due && t.due < td;
    return `<button type="button" class="tcard p${t.prio}" data-tid="${esc(t.id)}" title="Edit"><span class="tt" dir="auto">${esc(t.title)}</span>${t.due ? `<small class="${over ? 'overdue' : ''}">${esc(dayLabel(t.due, { short: true }))}${t.time ? ' · ' + fmtTime(t.time) : ''}</small>` : ''}</button>`; };
  const members = [...st.members].sort((a, b) => (a.role === 'leader') - (b.role === 'leader'));
  const recent = t => t.status !== 'done' || !t.doneAt || Date.parse(t.doneAt) > weekAgo(st);
  const row = (head, cards, cls = '') => {
    const by = s => cards.filter(t => t.status === s);
    return `<section class="trow${cls}">${head(cards.filter(t => t.status !== 'done').length, by('done').length)}
      <div class="tcols">${TSTAT.map(([s, label]) => `<div class="tcol ${s}"><h4>${label} <span>${by(s).length || ''}</span></h4>${by(s).map(tcard).join('') || '<div class="tnone">—</div>'}</div>`).join('')}</div></section>`;
  };
  const doneWord = st.older ? 'done' : 'done this week';
  const looseRows = loose.filter(recent);
  return alone + (looseRows.length ? row(open => `<div class="trow-h"><span class="avatar loose">?</span><b>Unassigned</b>
      <small>${open ? plural(open, 'open card') : 'Nothing open'} · from people who left. Click a card to give it to someone.</small></div>`, looseRows, ' unassigned') : '') +
    members.map(m => row((open, done) => `<div class="trow-h"><button type="button" class="tmember" data-member="${esc(m.id)}" title="${esc(m.name)}: open their card">${avatarHTML(m.name, memberPhoto(m))}<b dir="auto">${esc(m.name)}</b></button>${m.id === st.userId ? '<small>you</small>' : ''}
        <small>${open ? `${plural(open, 'open card')}` : 'Nothing open'}${done ? ` · ${done} ${doneWord}` : ''}</small>
        <button type="button" class="btn plain" data-assign-to="${esc(m.id)}">${ICON.plus}Assign</button></div>`, st.tasks.filter(t => t.assignee === m.id && recent(t)))).join('') +
    `<div class="t-older">${st.older ? '<small>Showing every finished card.</small>' : '<button type="button" class="btn plain" data-team-older>Show cards finished earlier</button>'}</div>` +
    (st.error ? `<p class="hint"><span class="sync-dot off"></span>${esc(st.error)}</p>` : '');
}
function renderTeamRows() {
  const rows = $('#teamRows'); if (!rows) return;
  rows.innerHTML = teamRowsHTML();
  const who = $('#assignWho'); if (who && who.options.length !== teamS.members.length + 1) { const v = who.value; who.innerHTML = memberOptions(v); $('#assignText').placeholder = assignHint(); }
}
// "@omar" in the text picks the member; the rest is read like quick add (dates, times, !1).
function readAssign() {
  const raw = $('#assignText').value;
  let who = $('#assignWho').value, text = raw;
  const at = raw.match(/(^|\s)@([^\s@]+)/);
  if (at) {
    const q = at[2].toLowerCase();
    const m = teamS.members.find(x => x.name.toLowerCase() === q) || teamS.members.find(x => x.name.toLowerCase().split(/\s+/).some(w => w.startsWith(q)));
    if (m) { who = m.id; text = raw.replace(at[0], ' '); }
  }
  // Team cards don't repeat, so words like "monthly" or "every friday" stay in the title.
  const opts = { weekStart: db.settings.weekStart };
  const first = P.parse(text, opts);
  const reps = (first.tokens || []).filter(t => t.kind === 'repeat');
  if (!reps.length) return { r: first, who, text };
  let masked = text;
  for (const t of reps) masked = masked.slice(0, t.start) + ' '.repeat(t.end - t.start) + masked.slice(t.end);
  const r = P.parse(masked, opts);
  let title = '', last = 0;
  for (const t of [...(r.tokens || [])].sort((a, b) => a.start - b.start)) { title += text.slice(last, t.start) + ' '; last = t.end; }
  r.title = (title + text.slice(last)).replace(/\s+/g, ' ').trim();
  return { r, who, text };
}
main.addEventListener('input', e => {
  if (e.target.id !== 'assignText') return;
  const { r, who } = readAssign();
  const chips = [];
  if (who) chips.push(`${ICON.team}${esc(memberName(who))}`);
  if (r.due) chips.push(`${ICON.cal}${esc(dayLabel(r.due, { short: true }))}${r.time ? ' · ' + fmtTime(r.time) : ''}`);
  if (r.prio) chips.push(esc(PRIO_NAME[r.prio]));
  $('#assignChips').innerHTML = e.target.value.trim() ? chips.map(c => `<span class="tok ctx">${c}</span>`).join('') : '';
});
main.addEventListener('submit', async e => {
  if (e.target.id !== 'assignForm') return;
  e.preventDefault();
  const { r, who, text } = readAssign();
  const title = (r.title || text).trim();
  if (!title) return $('#assignText').focus();
  if (!who) { toast('Pick who the card is for, or type @name'); $('#assignWho').focus(); return; }
  try {
    setTeam(await teamCall('/api/team/assign', { title, due: r.due || '', time: r.time || '', prio: r.prio || 0, assignee: who }));
    $('#assignText').value = ''; $('#assignChips').innerHTML = '';
    toast(`Assigned to ${memberName(who)}`);
  } catch (err) { toast(err.message); }
  $('#assignText').focus();
});
main.addEventListener('click', async e => {
  const mb = e.target.closest('[data-member]');
  if (mb) return openMember(mb.dataset.member);
  if (e.target.closest('[data-team-older]')) { try { setTeam(await teamCall('/api/team/older')); } catch (err) { toast(err.message); } return; }
  const a = e.target.closest('[data-assign-to]');
  if (a) { $('#assignWho').value = a.dataset.assignTo; $('#assignText').focus(); $('#assignForm').scrollIntoView({ block: 'nearest' }); return; }
  const c = e.target.closest('[data-tid]');
  if (c) openTeamCard(c.dataset.tid);
});
function openTeamCard(id) {
  const t = teamS.tasks.find(x => x.id === id); if (!t) return;
  tui.delArm = '';
  $('#tcardBody').innerHTML = `<input type="hidden" id="tcId" value="${esc(t.id)}">
    <label class="tf"><span>Title</span><input class="field" id="tcTitle" value="${esc(t.title)}" required maxlength="500" dir="auto"></label>
    <label class="tf"><span>Assigned to</span><select class="field" id="tcWho">${teamS.members.some(m => m.id === t.assignee) ? '' : '<option value="" selected>Nobody (unassigned)</option>'}${teamS.members.map(m => `<option value="${esc(m.id)}"${m.id === t.assignee ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
    <div class="tf"><span>Due</span><div class="row2"><input type="date" class="field" id="tcDue" value="${esc(t.due)}"><input type="time" class="field" id="tcTime" value="${esc(t.time)}" style="width:130px" aria-label="Time"></div></div>
    <div class="tf"><span>Priority</span><div class="seg" role="group" aria-label="Priority" id="tcPrio">${[1, 2, 3, 0].map(p => `<button type="button" data-p="${p}" aria-pressed="${t.prio === p}">${PRIO_NAME[p]}</button>`).join('')}</div></div>
    <label class="tf"><span>Notes</span><textarea class="field" id="tcNotes" rows="4" dir="auto">${esc(t.notes)}</textarea></label>
    <p class="hint">Status: <b>${esc(TSTAT.find(s => s[0] === t.status)[1])}</b>. ${teamS.members.some(m => m.id === t.assignee) ? `${esc(memberName(t.assignee))} moves it on their board.` : 'Nobody has it: pick someone above to hand it on.'}</p>
    <div class="btn-row" style="margin-top:14px"><button type="button" class="btn danger" id="tcDel">${ICON.trash}Delete</button><span class="spacer"></span><button type="submit" class="btn primary">Save</button></div>`;
  $('#tcardDlg').showModal();
}
$('#tcardBody').addEventListener('click', async e => {
  const p = e.target.closest('#tcPrio [data-p]');
  if (p) { $$('#tcPrio [data-p]').forEach(b => b.setAttribute('aria-pressed', String(b === p))); return; }
  if (e.target.closest('#tcDel')) {
    const b = $('#tcDel');
    if (tui.delArm !== 'card') { tui.delArm = 'card'; b.textContent = 'Click again to delete'; return; }
    try { setTeam(await teamCall('/api/team/delete', { id: $('#tcId').value })); $('#tcardDlg').close(); toast('Team card deleted'); } catch (err) { toast(err.message); }
  }
});
$('#tcardForm').addEventListener('submit', async e => {
  e.preventDefault();
  const prio = +($('#tcPrio [aria-pressed="true"]')?.dataset.p || 0);
  try {
    setTeam(await teamCall('/api/team/update', { id: $('#tcId').value, title: $('#tcTitle').value, assignee: $('#tcWho').value, due: $('#tcDue').value, time: $('#tcTime').value, prio, notes: $('#tcNotes').value }));
    $('#tcardDlg').close(); toast('Saved');
  } catch (err) { toast(err.message); }
});
// The leader's view and the dialog refresh every few seconds; the app gets live updates from the server.
setInterval(() => { if (ui.view === 'team' || $('#teamDlg').open) loadTeam(); }, 4000);
setInterval(loadTeam, 30000);

/* ---- Member card (leader): one person's cards and how they're going ---- */
let memberOpen = '';
async function openMember(id) {
  memberOpen = id; tui.delArm = '';
  renderMember(); $('#memberDlg').showModal();
  // The totals need every finished card, not just the last two weeks.
  if (!teamS.older) { try { setTeam(await teamCall('/api/team/older')); } catch {} }
}
function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : dayLabel(isoOf(ms));
}
function renderMember() {
  const st = teamS, m = st && st.members.find(x => x.id === memberOpen);
  if (!m) { if ($('#memberDlg').open) $('#memberDlg').close(); return; }
  const td = todayIso(), mine = st.tasks.filter(t => t.assignee === m.id), me = m.id === st.userId;
  const n = s => mine.filter(t => t.status === s).length;
  const done = mine.filter(t => t.status === 'done' && t.doneAt);
  const dated = done.filter(t => t.due);
  const onTime = dated.length ? Math.round((dated.filter(t => isoOf(Date.parse(t.doneAt)) <= t.due).length / dated.length) * 100) : null;
  const overdue = mine.filter(t => t.status !== 'done' && t.due && t.due < td);
  const last = Math.max(0, ...mine.map(t => Date.parse(t.updatedAt) || 0));
  // The last four 7-day spans, oldest first.
  const weeks = ['3 weeks ago', '2 weeks ago', 'Last week', 'This week'].map((label, j) => { const i = 3 - j, from = shiftIso(td, -7 * i - 6), to = shiftIso(td, -7 * i);
    return { label, n: done.filter(t => { const k = isoOf(Date.parse(t.doneAt)); return k >= from && k <= to; }).length }; });
  const max = Math.max(1, ...weeks.map(w => w.n));
  const metric = (label, val, note) => `<div class="metric"><small>${label}</small><b>${val}</b><span>${note}</span></div>`;
  $('#memberBody').innerHTML = `<div class="pf-head">${avatarHTML(m.name, memberPhoto(m), 'lg')}
      <div class="grow"><b dir="auto">${esc(m.name)}</b><small>${m.role === 'leader' ? 'Team leader' : 'Member'}${me ? ' · you' : ''}${m.joinedAt ? ` · joined ${esc(dayInText(isoOf(Date.parse(m.joinedAt))))}` : ''}</small></div></div>
    <div class="metrics pf-metrics">
      ${metric('To do', n('todo'), overdue.length ? `<span class="overdue">${overdue.length} overdue</span>` : 'nothing overdue')}
      ${metric('In progress', n('doing'), 'being worked on')}
      ${metric('Done', n('done'), st.older ? 'all time' : 'last 2 weeks')}
      ${metric('On time', onTime === null ? '—' : onTime + '%', onTime === null ? 'no dated cards done yet' : `of ${plural(dated.length, 'dated card')}`)}
    </div>
    <div class="panelbox pf-week"><h3>Finished per week</h3><div class="bars">${weeks.map(w => `<div class="bcol" title="${w.label}: ${plural(w.n, 'card')}"><em>${w.n || ''}</em><div class="bar ${w.n ? '' : 'zero'} ${w.label === 'This week' ? 'now' : ''}" style="height:${w.n ? Math.max(8, (w.n / max) * 100) : 3}%"></div><small>${w.label}</small></div>`).join('')}</div></div>
    ${overdue.length ? `<h3>Overdue</h3><div class="m-list">${overdue.map(t => `<button type="button" class="tcard p${t.prio}" data-mtid="${esc(t.id)}"><span class="tt" dir="auto">${esc(t.title)}</span><small class="overdue">${esc(dayLabel(t.due, { short: true }))}</small></button>`).join('')}</div>` : ''}
    <p class="hint">${last ? `Last card change ${esc(ago(last))}.` : 'No cards yet.'}</p>
    <div class="btn-row"><button type="button" class="btn primary" data-mact="assign">${ICON.plus}Assign a card</button>
      ${m.role === 'member' ? `<span class="spacer"></span><button type="button" class="btn plain danger" data-mact="remove">${tui.delArm === 'm:' + m.id ? 'Click again to remove' : 'Remove from team'}</button>` : ''}</div>
    ${tui.delArm === 'm:' + m.id ? '<p class="hint">Their cards stay in the Team view under <b>Unassigned</b>.</p>' : ''}`;
}
$('#memberBody').addEventListener('click', async e => {
  const c = e.target.closest('[data-mtid]');
  if (c) { $('#memberDlg').close(); return openTeamCard(c.dataset.mtid); }
  const b = e.target.closest('[data-mact]'); if (!b) return;
  if (b.dataset.mact === 'assign') {
    $('#memberDlg').close();
    if (ui.view !== 'team') { ui.view = 'team'; lsSet('flow.view', 'team'); render(); }
    $('#assignWho').value = memberOpen; $('#assignText').focus();
    return;
  }
  if (tui.delArm !== 'm:' + memberOpen) { tui.delArm = 'm:' + memberOpen; return renderMember(); }
  tui.delArm = '';
  const name = memberName(memberOpen);
  try { setTeam(await teamCall('/api/team/remove-member', { userId: memberOpen })); $('#memberDlg').close(); toast(`${name} was removed from the team`); }
  catch (err) { toast(err.message); renderMember(); }
});
