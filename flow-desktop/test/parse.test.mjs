// Run: node test/parse.test.mjs
// Loads the parser straight out of Flow.html so the test always checks the shipped code.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const html = readFileSync(fileURLToPath(new URL('../app/Flow.html', import.meta.url)), 'utf8');
const src = html.slice(html.indexOf('/*PARSE-START*/'), html.indexOf('/*PARSE-END*/'));
const FlowParse = new Function(src + '; return FlowParse;')();

// "Now" is Thursday, Dec 3 2026, 15:00 local time.
const NOW = new Date(2026, 11, 3, 15, 0);
const p = (text, opts = {}) => FlowParse.parse(text, { now: NOW, weekStart: 6, ...opts });

let pass = 0, fail = 0;
function check(name, text, expected, opts) {
  const got = p(text, opts);
  try {
    for (const [k, v] of Object.entries(expected)) assert.deepEqual(got[k], v, `${k}`);
    pass++;
  } catch (e) {
    fail++;
    console.log(`FAIL ${name}\n  input:    ${text}\n  ${e.message}\n  got:      ${JSON.stringify({ ...got, tokens: undefined })}`);
  }
}

check('full example', 'Call the dentist tomorrow 10am #home !2 every month',
  { title: 'Call the dentist', due: '2026-12-04', time: '10:00', project: 'home', prio: 2, repeat: 'monthly' });
check('plain text', 'Buy milk', { title: 'Buy milk', due: '', time: '', project: '', prio: 0, repeat: '' });
check('every monday with time', 'Gym every monday 6:30pm', { title: 'Gym', due: '2026-12-07', time: '18:30', repeat: 'weekly:1' });
check('weekday name', 'Report fri', { title: 'Report', due: '2026-12-04' });
check('weekday today means today', 'Review thu', { due: '2026-12-03' });
check('next weekday skips today', 'Review next thursday', { due: '2026-12-10' });
check('month day', 'Pay rent dec 12', { title: 'Pay rent', due: '2026-12-12' });
check('day month words', 'Trip 5 jan', { due: '2027-01-05' });
check('numeric d/m past rolls to next year', 'Dentist 12/1', { due: '2027-01-12' });
check('numeric d/m future', 'Party 25/12', { title: 'Party', due: '2026-12-25' });
check('invalid date stays text', 'Code 31/2', { title: 'Code 31/2', due: '' });
check('bare "at 5" is evening, today', 'Meeting at 5', { title: 'Meeting', time: '17:00', due: '2026-12-03' });
check('past time today moves to tomorrow', 'Call 9am', { title: 'Call', time: '09:00', due: '2026-12-04' });
check('explicit today keeps today', 'Standup 14:30 today', { title: 'Standup', time: '14:30', due: '2026-12-03' });
check('24h time', 'Flight at 18:45', { title: 'Flight', time: '18:45', due: '2026-12-03' });
check('noon', 'Lunch noon tomorrow', { title: 'Lunch', time: '12:00', due: '2026-12-04' });
check('12am is midnight', 'Backup 12am fri', { time: '00:00', due: '2026-12-04' });
check('in N days', 'Read in 3 days', { title: 'Read', due: '2026-12-06' });
check('in N weeks', 'Checkup in 2 weeks', { due: '2026-12-17' });
check('next week, Saturday start', 'next week review', { title: 'review', due: '2026-12-05' });
check('next week, Monday start', 'next week review', { due: '2026-12-07' }, { weekStart: 1 });
check('priority word', 'Fix bug !high', { title: 'Fix bug', prio: 1 });
check('priority low', 'Tidy desk !low', { prio: 3 });
check('exclamation in text is not priority', 'Wow!', { title: 'Wow!', prio: 0 });
check('C# is not a project', 'Learn C# basics', { title: 'Learn C# basics', project: '' });
check('email is not a project', 'Mail a@b.com', { title: 'Mail a@b.com', project: '' });
check('"sat" inside a word is not a date', 'Saturn notes', { title: 'Saturn notes', due: '' });
check('"may" without number is not a date', 'I may call', { title: 'I may call', due: '' });
check('daily repeat sets today', 'Water plants daily', { title: 'Water plants', repeat: 'daily', due: '2026-12-03' });
check('weekdays repeat', 'Standup weekdays 9:30', { repeat: 'weekdays', time: '09:30' });
check('4pm', '4pm call', { title: 'call', time: '16:00', due: '2026-12-03' });
check('only first date wins', 'Move tomorrow fri', { title: 'Move fri', due: '2026-12-04' });
check('punctuation is tidied', 'Call Sam tomorrow, then email', { title: 'Call Sam, then email', due: '2026-12-04' });
// Arabic
check('arabic tomorrow + hour + project', 'اتصل بسارة بكرة الساعة ٥ #شغل',
  { title: 'اتصل بسارة', due: '2026-12-04', time: '17:00', project: 'شغل' });
check('arabic today', 'اشتري خبز النهارده', { title: 'اشتري خبز', due: '2026-12-03' });
check('arabic day after tomorrow', 'مراجعة بعد بكره', { title: 'مراجعة', due: '2026-12-05' });
check('arabic morning', 'جري الساعة 7 صباحا بكرة', { title: 'جري', time: '07:00', due: '2026-12-04' });
check('arabic weekly', 'اجتماع كل اسبوع', { title: 'اجتماع', repeat: 'weekly', due: '2026-12-03' });
check('mixed arabic + english', 'مكالمة مع Ali tomorrow 3pm !1', { title: 'مكالمة مع Ali', due: '2026-12-04', time: '15:00', prio: 1 });

check('arabic every Sunday', 'اجتماع كل يوم أحد', { title: 'اجتماع', repeat: 'weekly:0', due: '2026-12-06' });
check('arabic every Friday, with "ال"', 'زيارة كل يوم الجمعة', { title: 'زيارة', repeat: 'weekly:5', due: '2026-12-04' });
check('arabic every Tuesday, short form with a time', 'تمرين كل يوم تلات الساعة ٦', { title: 'تمرين', repeat: 'weekly:2', due: '2026-12-08', time: '18:00' });
check('arabic every Sunday with someone', 'اجتماع كل يوم أحد مع الفريق', { title: 'اجتماع مع الفريق', repeat: 'weekly:0' });
for (const [i, d] of ['حد', 'اتنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعه', 'سبت'].entries()) check('arabic every ' + d, 'مهمة كل يوم ' + d, { title: 'مهمة', repeat: 'weekly:' + i });
check('arabic every day is still daily', 'رياضة كل يوم', { title: 'رياضة', repeat: 'daily' });
check('three times a day is not Tuesday', 'الدوا كل يوم تلات مرات', { title: 'الدوا تلات مرات', repeat: 'daily' });
check('one of the staff is not Sunday', 'اتصل كل يوم أحد الموظفين', { repeat: 'daily' });
check('arabic time with minutes, evening', 'اتصل بسارة بكرة الساعة ٥:٣٠ مساء', { title: 'اتصل بسارة', due: '2026-12-04', time: '17:30' });
check('arabic time with minutes, evening with tanween', 'اتصل بسارة بكرة الساعة ٥:٣٠ مساءً', { title: 'اتصل بسارة', time: '17:30' });
check('arabic time with minutes, morning', 'جري بكرة الساعة ٧:١٥ صباحاً', { title: 'جري', time: '07:15' });
check('arabic time with minutes, bare hour is evening', 'اتصل بسارة بكرة الساعة ٥:٣٠', { title: 'اتصل بسارة', time: '17:30' });
check('arabic time with a leading zero is 24-hour', 'سفر بكرة الساعة ٠٥:٣٠', { title: 'سفر', time: '05:30' });
check('arabic word with an English am', 'سفر بكرة الساعة 5 am', { time: '05:00' });
check('arabic 12 at night is midnight', 'نوم الساعة ١٢ بالليل', { title: 'نوم', due: '2026-12-04', time: '00:00' });
check('arabic tonight at 12 is not already past', 'نوم النهارده الساعة ١٢ بالليل', { title: 'نوم', due: '2026-12-04', time: '00:00' });
check('arabic 1:30 at night', 'مطار بكرة الساعة ١:٣٠ بالليل', { title: 'مطار', due: '2026-12-05', time: '01:30' });
check('arabic 9 at night', 'فيلم النهارده الساعة ٩ بالليل', { due: '2026-12-03', time: '21:00' });
check('arabic 24h time', 'قطر بكرة الساعة ١٨:٤٥', { title: 'قطر', time: '18:45' });

// "keep as text": a skipped kind stays in the title
check('skip date keeps the words', 'Read Tomorrow and Tomorrow tomorrow', { title: 'Read Tomorrow and Tomorrow tomorrow', due: '' }, { skip: new Set(['date']) });
check('skip project keeps #tag', 'Fix #42 bug', { title: 'Fix #42 bug', project: '' }, { skip: new Set(['project']) });

// tokens drive the chips under the input
const t = p('Buy milk tomorrow #home');
assert.deepEqual(t.tokens.map(x => [x.kind, x.text]), [['date', 'tomorrow'], ['project', '#home']]); pass++;

// next occurrence for repeats
const n = FlowParse.nextRepeat;
const rep = [
  ['daily', '2026-12-03', '2026-12-04'],
  ['weekly', '2026-12-03', '2026-12-10'],
  ['weekly:1', '2026-12-07', '2026-12-14'],
  ['monthly', '2026-01-31', '2026-02-28'],
  ['yearly', '2028-02-29', '2029-02-28'],
  ['weekdays', '2026-12-03', '2026-12-06'],      // Thu -> Sun (Sat-start week works Sun–Thu)
];
for (const [r, from, want] of rep) {
  try { assert.equal(n(r, from, { weekStart: 6 }), want); pass++; }
  catch (e) { fail++; console.log(`FAIL nextRepeat ${r} from ${from}: ${e.message}`); }
}
try { assert.equal(n('weekdays', '2026-12-04', { weekStart: 1 }), '2026-12-07'); pass++; }
catch (e) { fail++; console.log(`FAIL nextRepeat weekdays Mon-start: ${e.message}`); }

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
