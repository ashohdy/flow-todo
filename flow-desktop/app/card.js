'use strict';
// The card beside the pin: today's peek, a reminder, the daily wrap-up, or a short toast.
// The main process sends what to show; buttons send actions back.
const card = document.getElementById('card');
const CHECK = '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="#34D399" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9.2l2.8 2.8L13 6.4"/></svg>';

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'html') e.innerHTML = v;   // only for our own fixed SVG
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const k of kids) if (k) e.append(k);
  return e;
}
const act = (a, id) => () => flow.send('act', { act: a, id });
const button = (label, cls, a, id) => el('button', { class: `btn ${cls}`, type: 'button', text: label, onclick: act(a, id) });

function peek(d) {
  card.style.width = '300px';
  const nodes = [el('div', { class: 'head' },
    el('b', { text: 'Today' }), el('span', { text: d.date }),
    el('span', { class: `count${d.overdueAny ? ' overdue' : ''}`, text: d.left ? `${d.left} left` : 'All clear' }))];
  if (!d.tasks.length && !d.adds.length) nodes.push(el('div', { class: 'muted', text: 'Nothing left for today. Enjoy it.' }));
  for (const t of d.tasks) {
    const row = el('div', { class: 'row' });
    row.append(
      el('button', { class: `check p${t.prio}`, type: 'button', title: 'Mark done', 'aria-label': `Mark “${t.title}” done`, html: CHECK,
        onclick: () => { row.classList.add('ticked'); flow.send('act', { act: 'complete', id: t.id }); } }),
      el('span', { class: 'name ellipsis', dir: 'auto', text: t.title, title: t.title }),
      el('span', { class: `when${t.overdue ? ' overdue' : ''}`, text: t.meta }));
    nodes.push(row);
  }
  for (const a of d.adds) nodes.push(el('div', { class: 'row pending', title: 'Added on the pin. Flow is filing it now.' },
    el('span', { class: 'dot', text: '•' }), el('span', { class: 'name ellipsis', dir: 'auto', text: a }), el('span', { class: 'when', text: 'adding…' })));
  if (d.more) nodes.push(el('div', { class: 'more', text: `+ ${d.more} more in Flow` }));
  nodes.push(el('div', { class: 'btns' }, button('+  Add task', '', 'quickadd'), button('Open Flow', 'primary', 'open')));
  return nodes;
}
function reminder(d) {
  card.style.width = '300px';
  return [
    el('div', { class: 'kicker', style: 'color:var(--med)' }, el('i'), document.createTextNode(d.kicker)),
    el('div', { class: 'title', dir: 'auto', text: d.title }),
    d.more ? el('div', { class: 'muted', style: 'margin-top:4px;font-size:12px', text: `+ ${d.more} more` }) : null,
    d.routine
      ? el('div', { class: 'btns' }, button('Dismiss', 'primary', 'done'), button('Snooze 10 min', '', 'snooze'))
      : el('div', { class: 'btns' }, button('Done', 'primary', 'done'), button('Snooze 10 min', '', 'snooze'), button('Open', 'plain', 'show')),
  ].filter(Boolean);
}
function wrap(d) {
  card.style.width = '348px';
  const nodes = [
    el('div', { class: 'kicker', style: 'color:var(--accent)', text: `Wrap-up · ${d.day}` }),
    el('div', { class: 'big', text: d.done === 1 ? '1 task done today' : `${d.done} tasks done today` }),
  ];
  if (d.left) {
    nodes.push(el('div', { class: 'sub', dir: 'auto', text: `${d.left} left: ${d.names}` }),
      el('div', { class: 'btns' }, ...(d.movable ? [button(`Move ${d.movable} to tomorrow`, 'primary', 'rollover')] : []), button('Open Flow', '', 'open'), button('Later', 'plain', 'close')));
  } else {
    nodes.push(el('div', { class: 'sub', text: 'Nothing left for today. Nice work.' }), el('div', { class: 'btns' }, button('Close', '', 'close')));
  }
  return nodes;
}
function toast(d) { card.style.width = '260px'; card.classList.add('toast'); return [el('div', { dir: 'auto', text: d.msg })]; }

flow.on('show', d => {
  card.classList.remove('toast', 'in');
  card.replaceChildren(...({ peek, reminder, wrap, toast }[d.mode])(d));
  // Measure now (a hidden window gets no animation frames), fade in once it's on screen.
  const r = card.getBoundingClientRect();
  flow.send('size', { w: Math.ceil(r.width) + 28, h: Math.ceil(r.height) + 28, mode: d.mode });
  setTimeout(() => card.classList.add('in'), 30);
});
flow.on('hide', () => card.classList.remove('in'));
document.addEventListener('mouseenter', () => flow.send('hover', true));
document.addEventListener('mouseleave', () => flow.send('hover', false));
document.addEventListener('keydown', e => { if (e.key === 'Escape') flow.send('act', { act: 'close' }); });
