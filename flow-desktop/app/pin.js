'use strict';
// The floating bubble. The main process moves the window, decides what to show and owns all state;
// this page draws the bubble and reports press, release and right-click. (Hover is tracked by the
// main process, which also makes the window click-through everywhere but the bubble.)
const bubble = document.getElementById('bubble');
const badge = document.getElementById('badge');
let pressed = false;

bubble.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  pressed = true;
  bubble.setPointerCapture(e.pointerId);
  flow.send('down');
});
const release = e => { if (!pressed) return; pressed = false; flow.send('up', e.type === 'pointerup'); };
bubble.addEventListener('pointerup', release);
bubble.addEventListener('pointercancel', release);
bubble.addEventListener('contextmenu', e => { e.preventDefault(); flow.send('menu'); });

flow.on('state', s => {
  document.body.className = `side-${s.side}`;
  bubble.className = s.tucked ? `tuck-${s.side}` : '';
  bubble.classList.toggle('alert', !!s.alert);
  badge.textContent = s.count;
  badge.classList.toggle('show', s.showBadge && s.count > 0);
  badge.classList.toggle('overdue', !!s.overdue);
  bubble.title = s.count ? `Flow: ${s.count} left today${s.overdue ? ', some overdue' : ''}` : 'Flow: all clear today';
});
flow.send('ready');
