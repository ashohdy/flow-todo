'use strict';
// One-line quick add. Shows what the smart parser understood as chips; Enter hands the text to Flow,
// which files it with the same rules as the board's own box.
const box = document.getElementById('box'), chips = document.getElementById('chips'), hint = document.getElementById('hint');
const HINT = hint.textContent;
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
let opts = { weekStart: 6, timeFmt: '24' }, closing = 0;

function dayLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number), when = new Date(y, m - 1, d), t = new Date();
  const days = Math.round((when - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days > 1 && days < 7) return DOW[when.getDay()];
  return `${MON[m - 1]} ${d}`;
}
function timeLabel(hm) {
  if (opts.timeFmt !== '12') return hm;
  let [h, mi] = hm.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return `${h}:${String(mi).padStart(2, '0')} ${ap}`;
}
function repeatLabel(r) {
  if (r === 'daily') return 'Every day';
  if (r === 'weekdays') return 'Every workday';
  if (r === 'weekly') return 'Every week';
  if (r.startsWith('weekly:')) return `Every ${DOW[+r.slice(7)]}`;
  if (r === 'monthly') return 'Every month';
  if (r === 'yearly') return 'Every year';
  return r;
}
function renderChips() {
  const text = box.value.trim();
  const r = text ? window.FlowParse.parse(text, { weekStart: opts.weekStart }) : {};
  const list = [];
  if (r.due) list.push([dayLabel(r.due), '']);
  if (r.time) list.push([timeLabel(r.time), '']);
  if (r.project) list.push(['#' + r.project, '']);
  if (r.prio) list.push([['', 'High', 'Medium', 'Low'][r.prio] + ' priority', 'p' + r.prio]);
  if (r.repeat) list.push([repeatLabel(r.repeat), '']);
  chips.replaceChildren(...list.map(([t, c]) => Object.assign(document.createElement('span'), { className: `chip ${c}`, textContent: t })));
  sendSize();
}
function sendSize() { flow.send('size', { h: Math.ceil(document.body.getBoundingClientRect().height) }); }

box.addEventListener('input', () => { if (!closing) { hint.textContent = HINT; hint.className = 'hint'; } renderChips(); });
box.addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.preventDefault(); flow.send('close'); }
  else if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault();
    const text = box.value.trim();
    if (!text) return;
    flow.send('add', text);
    box.value = ''; renderChips();
    hint.textContent = 'Added to Flow'; hint.className = 'hint ok';
    clearTimeout(closing); closing = setTimeout(() => { closing = 0; flow.send('close'); }, 700);
  }
});
flow.on('open', o => {
  opts = { ...opts, ...o };
  clearTimeout(closing); closing = 0;
  box.value = ''; hint.textContent = HINT; hint.className = 'hint';
  renderChips();
  box.focus();
});
