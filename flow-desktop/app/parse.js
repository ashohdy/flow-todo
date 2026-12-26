// Generated from board/parse.html by tools/build-board.mjs. Do not edit.
/*PARSE-START*/
// Smart quick-add parser: turns "Call mom tomorrow 6pm #home !1 every week" into fields.
// Pure function, no DOM. Arabic-Indic digits and a few Arabic words are understood.
const FlowParse = (() => {
  const DOW = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const DOW_RE = '(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)';
  const MON_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  // Arabic weekdays, for "كل يوم أحد". The short ones are also numbers or words ("كل يوم تلات مرات" is three times
  // a day, "كل يوم أحد الموظفين" is one of the staff), so they only count where a weekday makes sense.
  const AR_PART = '(?:الساع[ةه]|الصبح|الظهر|العصر|المغرب|العشا|بالليل)';
  const AR_ALONE = `(?=\\s*(?:$|[^\\p{L}\\s]|(?:${AR_PART}|مع|في|من)(?!\\p{L})))`;
  const AR_DOW = [
    `ال[أا]?حد|[أا]حد(?!\\s+(?!${AR_PART})ال)|حد${AR_ALONE}`,
    `ال[إا][ثت]نين|[إا]?[ثت]نين${AR_ALONE}`,
    `(?:ال)?ثلاثاء|ال[ثت]لا?ت|[ثت]لا?ت${AR_ALONE}`,
    `(?:ال)?[أا]ربعاء|ال[أا]ربع|[أا]ربع${AR_ALONE}`,
    '(?:ال)?خميس', '(?:ال)?جمع[ةه]', '(?:ال)?سبت',
  ];
  const B = '(?<![\\p{L}\\p{N}#!@])';       // start boundary
  const E = '(?![\\p{L}\\p{N}])';           // end boundary
  const re = s => new RegExp(B + s + E, 'giu');

  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const day0 = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const nextDow = (from, dow, allowToday) => {
    let diff = (dow - from.getDay() + 7) % 7;
    if (diff === 0 && !allowToday) diff = 7;
    return addDays(from, diff);
  };
  const dowOf = w => DOW.indexOf(w.toLowerCase().slice(0, 3));
  const monOf = w => MON.indexOf(w.toLowerCase().slice(0, 3));
  const dateOrNextYear = (today, m, d) => {
    let dt = new Date(today.getFullYear(), m, d);
    if (dt.getMonth() !== m) return null;           // e.g. Feb 31
    if (dt < today) dt = new Date(today.getFullYear() + 1, m, d);
    return dt;
  };
  // Bare hour without am/pm: 1–7 means afternoon/evening (nobody schedules 5 am by default).
  const bareHour = h => (h >= 1 && h <= 7 ? h + 12 : h);
  const normDigits = s => s.replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x0660))
                           .replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x06F0));

  // Each rule: kind, regex, fn(match, ctx) -> value object (or null to skip)
  const rules = [
    // ---- repeat ----
    { kind: 'repeat', rx: re('every\\s+' + DOW_RE), fn: (m, c) => ({ repeat: 'weekly:' + dowOf(m[1]), dueIfNone: nextDow(c.today, dowOf(m[1]), true) }) },
    { kind: 'repeat', rx: re('(?:every\\s+weekday|weekdays)'), fn: () => ({ repeat: 'weekdays' }) },
    { kind: 'repeat', rx: re('(?:every\\s+day|daily)'), fn: () => ({ repeat: 'daily' }) },
    { kind: 'repeat', rx: re('(?:every\\s+week|weekly)'), fn: () => ({ repeat: 'weekly' }) },
    { kind: 'repeat', rx: re('(?:every\\s+month|monthly)'), fn: () => ({ repeat: 'monthly' }) },
    { kind: 'repeat', rx: re('(?:every\\s+year|yearly)'), fn: () => ({ repeat: 'yearly' }) },
    ...AR_DOW.map((day, i) => ({ kind: 'repeat', rx: re(`كل\\s+يوم\\s+(?:${day})`), fn: (m, c) => ({ repeat: 'weekly:' + i, dueIfNone: nextDow(c.today, i, true) }) })),
    { kind: 'repeat', rx: re('كل\\s+يوم'), fn: () => ({ repeat: 'daily' }) },
    { kind: 'repeat', rx: re('كل\\s+[اأ]سبوع'), fn: () => ({ repeat: 'weekly' }) },
    { kind: 'repeat', rx: re('كل\\s+شهر'), fn: () => ({ repeat: 'monthly' }) },
    // ---- dates ----
    { kind: 'date', rx: re('بعد\\s+بكر[ةه]'), fn: (m, c) => ({ due: addDays(c.today, 2) }) },
    { kind: 'date', rx: re('(?:on\\s+)?(?:today|tod)'), fn: (m, c) => ({ due: c.today, explicit: true }) },
    { kind: 'date', rx: re('(?:اليوم|النهارد[هة])'), fn: (m, c) => ({ due: c.today, explicit: true }) },
    { kind: 'date', rx: re('(?:on\\s+)?(?:tomorrow|tmrw|tmr)'), fn: (m, c) => ({ due: addDays(c.today, 1) }) },
    { kind: 'date', rx: re('(?:بكر[ةه]|غدا|غداً)'), fn: (m, c) => ({ due: addDays(c.today, 1) }) },
    { kind: 'date', rx: re('next\\s+week'), fn: (m, c) => ({ due: nextDow(c.today, c.weekStart, false) }) },
    { kind: 'date', rx: re('next\\s+month'), fn: (m, c) => ({ due: new Date(c.today.getFullYear(), c.today.getMonth() + 1, 1) }) },
    { kind: 'date', rx: re('in\\s+(\\d{1,3})\\s+(days?|weeks?)'), fn: (m, c) => ({ due: addDays(c.today, +m[1] * (m[2][0].toLowerCase() === 'w' ? 7 : 1)) }) },
    { kind: 'date', rx: re('(?:on\\s+)?' + MON_RE + '\\s+(\\d{1,2})(?:st|nd|rd|th)?'), fn: (m, c) => { const d = dateOrNextYear(c.today, monOf(m[1]), +m[2]); return d && { due: d }; } },
    { kind: 'date', rx: re('(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+' + MON_RE), fn: (m, c) => { const d = dateOrNextYear(c.today, monOf(m[2]), +m[1]); return d && { due: d }; } },
    { kind: 'date', rx: re('(\\d{1,2})/(\\d{1,2})(?:/(\\d{2}|\\d{4}))?'), fn: (m, c) => {
        const d = +m[1], mo = +m[2] - 1;
        if (m[3]) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; const dt = new Date(y, mo, d); return dt.getMonth() === mo ? { due: dt } : null; }
        const dt = dateOrNextYear(c.today, mo, d); return dt && { due: dt };
      } },
    { kind: 'date', rx: re('(?:on\\s+)?(next\\s+)?' + DOW_RE), fn: (m, c) => ({ due: nextDow(c.today, dowOf(m[2]), !m[1]) }) },
    // ---- time ----
    // First, so the plain 18:30 rule below doesn't take the digits and leave the Arabic words behind.
    { kind: 'time', rx: re('الساع[ةه]\\s*(\\d{1,2})(?::(\\d{2}))?(?:\\s*(صباح[اً]*|الصبح|ص|مساء[ًا]*|بالليل|م))?(?!\\s*[ap]\\.?m)'), fn: m => {
        let h = +m[1]; const mi = +(m[2] || 0); const tag = m[3] || '';
        if (h > 23 || mi > 59) return null;
        if (/^(ص|صباح|الصبح)/.test(tag)) { if (h === 12) h = 0; }
        // 12 to 4 at night is after midnight, so it belongs to the night of the day before.
        else if (tag === 'بالليل' && (h === 12 || h <= 4)) return { time: `${pad(h % 12)}:${pad(mi)}`, night: true };
        else if (/^(م|مساء|بالليل)/.test(tag)) { if (h < 12) h += 12; }
        else if (!(m[2] && m[1][0] === '0')) h = bareHour(h);   // "05:30" is a 24-hour time
        return { time: `${pad(h)}:${pad(mi)}` };
      } },
    { kind: 'time', rx: re('(?:at\\s+|@\\s*)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)'), fn: m => {
        let h = +m[1]; const mi = +(m[2] || 0); const pm = m[3][0].toLowerCase() === 'p';
        if (h < 1 || h > 12 || mi > 59) return null;
        if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0;
        return { time: `${pad(h)}:${pad(mi)}` };
      } },
    { kind: 'time', rx: re('(?:at\\s+|@\\s*)?([01]?\\d|2[0-3]):([0-5]\\d)'), fn: m => ({ time: `${pad(+m[1])}:${m[2]}` }) },
    { kind: 'time', rx: re('(?:at|@)\\s*(\\d{1,2})'), fn: m => { const h = +m[1]; return h <= 23 ? { time: `${pad(bareHour(h))}:00` } : null; } },
    { kind: 'time', rx: re('noon'), fn: () => ({ time: '12:00' }) },
    // ---- project and priority ----
    { kind: 'project', rx: new RegExp('(?<![\\p{L}\\p{N}])#([\\p{L}\\p{N}_-]+)', 'giu'), fn: m => ({ project: m[1] }) },
    { kind: 'prio', rx: new RegExp('(?<![\\p{L}\\p{N}])!(1|2|3|high|hi|med|medium|low)' + E, 'giu'), fn: m => {
        const v = m[1].toLowerCase();
        return { prio: v === '1' || v.startsWith('hi') ? 1 : v === '2' || v.startsWith('med') ? 2 : 3 };
      } },
  ];

  function parse(text, opts = {}) {
    const now = opts.now ? new Date(opts.now) : new Date();
    const ctx = { today: day0(now), weekStart: opts.weekStart ?? 6 };
    const s = normDigits(text);
    const taken = [];
    const tokens = [];
    const out = { title: '', due: '', time: '', project: '', prio: 0, repeat: '' };
    let dueDate = null, dueIfNone = null, night = false;
    const seen = new Set();
    const free = (a, b) => taken.every(([x, y]) => b <= x || a >= y);

    for (const r of rules) {
      if (seen.has(r.kind) || opts.skip?.has(r.kind)) continue;
      r.rx.lastIndex = 0;
      for (const m of s.matchAll(r.rx)) {
        const start = m.index, end = m.index + m[0].length;
        if (!free(start, end)) continue;
        const v = r.fn(m, ctx);
        if (!v) continue;
        taken.push([start, end]);
        tokens.push({ kind: r.kind, start, end, text: text.slice(start, end) });
        seen.add(r.kind);
        if (v.repeat) out.repeat = v.repeat;
        if (v.dueIfNone) dueIfNone = v.dueIfNone;
        if (v.due) dueDate = v.due;
        if (v.time) out.time = v.time;
        if (v.night) night = true;
        if (v.project) out.project = v.project;
        if (v.prio) out.prio = v.prio;
        break;
      }
    }

    if (dueDate && night && !out.repeat) dueDate = addDays(dueDate, 1);   // tonight at 12 is tomorrow 00:00
    if (!dueDate && dueIfNone) dueDate = dueIfNone;
    if (!dueDate && out.repeat) dueDate = ctx.today;
    if (!dueDate && out.time) {
      // A time with no day: today if it's still ahead, otherwise tomorrow.
      const [h, mi] = out.time.split(':').map(Number);
      const at = new Date(ctx.today); at.setHours(h, mi);
      dueDate = at > now ? ctx.today : addDays(ctx.today, 1);
    }
    if (dueDate) out.due = iso(dueDate);

    // Title = original text minus recognized parts.
    let title = '', last = 0;
    for (const [a, b] of [...taken].sort((x, y) => x[0] - y[0])) { title += text.slice(last, a) + ' '; last = b; }
    title += text.slice(last);
    out.title = title.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
    out.tokens = tokens.sort((a, b) => a.start - b.start);
    return out;
  }

  // Next date for a repeating task, from the date it was due (or today).
  function nextRepeat(repeat, fromIso, opts = {}) {
    const [y, m, d] = fromIso.split('-').map(Number);
    const from = new Date(y, m - 1, d);
    const weekStart = opts.weekStart ?? 6;
    if (repeat === 'daily') return iso(addDays(from, 1));
    if (repeat === 'weekly') return iso(addDays(from, 7));
    if (repeat.startsWith('weekly:')) return iso(nextDow(from, +repeat.slice(7), false));
    if (repeat === 'monthly' || repeat === 'yearly') {
      const add = repeat === 'monthly' ? 1 : 12;
      const target = new Date(y, m - 1 + add, 1);
      const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
      return iso(new Date(target.getFullYear(), target.getMonth(), Math.min(d, last)));
    }
    if (repeat === 'weekdays') {
      // Saturday-start weeks work Sun–Thu; otherwise Mon–Fri.
      const work = weekStart === 6 ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5];
      let x = addDays(from, 1);
      while (!work.includes(x.getDay())) x = addDays(x, 1);
      return iso(x);
    }
    return '';
  }

  return { parse, nextRepeat, iso, day0, addDays };
})();
/*PARSE-END*/
window.FlowParse = FlowParse;
