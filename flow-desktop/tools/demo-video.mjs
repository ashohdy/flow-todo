// Records a demonstration video of Flow: node tools/demo-video.mjs [out.mp4]
// Starts Flow with a fresh data folder and a fake team server, drives it like a person would
// (visible cursor, typing), shows captions in English and Arabic, records the board window's frames
// through the Chrome DevTools screencast, and encodes them with ffmpeg (which must be on PATH).
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('..', import.meta.url));
const out = path.resolve(process.argv[2] || path.join(root, '..', 'docs', 'demo', 'flow-demo.mp4'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-demo-'));
const frames = path.join(work, 'frames'); fs.mkdirSync(frames);
const server = path.join(work, 'team-server.json');
const W = 1280, H = 720;
const wait = ms => new Promise(r => setTimeout(r, ms));

async function launch(name) {
  const data = path.join(work, name); fs.mkdirSync(data);
  const app = await electron.launch({ args: ['.'], cwd: root, env: { ...process.env, FLOW_USER_DATA: data, FLOW_FAKE_TEAM: server } });
  let page;
  for (let i = 0; i < 100 && !page; i++) { page = app.windows().find(w => w.url().endsWith('Flow.html')); if (!page) await wait(100); }
  await page.waitForSelector('.card', { timeout: 15000 });
  const find = async file => { for (let i = 0; i < 100; i++) { const p = app.windows().find(w => w.url().endsWith(file)); if (p) return p; await wait(100); } };
  return { app, page, find, main: (fn, arg) => app.evaluate(fn, arg) };
}

const L = await launch('mona');
const page = L.page;
let M = null;
process.on('uncaughtException', async e => {
  console.error('demo failed:', e.message);
  try { await page.screenshot({ path: path.join(work, 'failed.png') }); console.error('screen saved to', path.join(work, 'failed.png'), '| toast:', await page.textContent('#toast')); } catch {}
  for (const x of [L, M]) if (x) await Promise.race([x.app.evaluate(({ app }) => app.exit(0)), wait(2000)]).catch(() => {});
  process.exit(1);
});
await L.main(({}, s) => { const b = global.flowTest.windows().board; b.unmaximize(); b.setContentSize(s.W, s.H); b.center(); b.show(); b.focus(); }, { W, H });
await wait(800);

// ---------------------------------------------------------------- stage: cursor, captions, picture cards
await page.addStyleTag({ content: `
  #demoCap,#demoCur,#demoShow,#demoTitle{position:fixed;inset:auto;margin:0;border:0;padding:0;background:none;overflow:visible;pointer-events:none}
  #demoCap{left:50%;bottom:26px;transform:translateX(-50%);max-width:1040px;padding:14px 26px;border-radius:16px;background:rgba(10,11,20,.88);color:#fff;text-align:center;
    box-shadow:0 18px 50px -10px rgba(0,0,0,.7);border:1px solid rgba(255,255,255,.12);backdrop-filter:blur(8px);transition:opacity .35s}
  #demoCap b{display:block;font-size:21px;font-weight:650;letter-spacing:-.01em}
  #demoCap span{display:block;font-size:18px;margin-top:5px;color:#c9cbe8;font-family:"Segoe UI",Tahoma,sans-serif}
  #demoCap small{display:inline-block;margin-bottom:6px;font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#a78bfa}
  #demoCur{left:0;top:0;width:26px;height:26px;transition:none;filter:drop-shadow(0 2px 4px rgba(0,0,0,.6))}
  #demoCur i{position:absolute;left:-14px;top:-14px;width:28px;height:28px;border-radius:50%;background:rgba(167,139,250,.55);transform:scale(0);opacity:0}
  #demoCur i.go{animation:demoRing .45s ease-out}
  @keyframes demoRing{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}
  #demoShow{inset:0;width:100vw;height:100vh;place-items:center;background:radial-gradient(circle at 50% 40%,rgba(40,30,80,.92),rgba(6,7,14,.97));transition:opacity .4s}
  #demoShow:popover-open,#demoTitle:popover-open{display:grid}
  #demoShow .row{display:flex;gap:34px;align-items:center;justify-content:center;margin-top:-70px}
  #demoShow img{max-width:1180px;max-height:560px;border-radius:14px;box-shadow:0 30px 80px -20px rgba(0,0,0,.8)}
  #demoShow img.small{max-width:400px}
  #demoTitle{inset:0;width:100vw;height:100vh;place-items:center;text-align:center;color:#fff;background:radial-gradient(circle at 30% 20%,#3b2a7a,#0a0b12 70%);transition:opacity .5s}
  #demoTitle .logo{width:96px;height:96px;margin:0 auto 22px;border-radius:26px;display:grid;place-items:center;background:linear-gradient(135deg,#8b5cf6,#38bdf8);box-shadow:0 20px 60px -10px rgba(139,92,246,.7)}
  #demoTitle h1{font-size:58px;letter-spacing:-.03em;margin:0}
  #demoTitle p{font-size:22px;color:#c9cbe8;margin:12px 0 0}
  #demoTitle p.ar{font-family:"Segoe UI",Tahoma,sans-serif;direction:rtl}
  #demoTitle code{display:inline-block;margin-top:26px;padding:8px 16px;border-radius:10px;background:rgba(255,255,255,.08);font-size:18px;color:#e0e0ff}
` });
await page.evaluate(() => {
  const mk = (id, html) => { const e = document.createElement('div'); e.id = id; e.popover = 'manual'; e.innerHTML = html; document.body.append(e); return e; };
  mk('demoCur', '<i></i><svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2l15 11.5-6.6 1.2 3.9 7.3-3 1.6-3.9-7.4L4 21z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>');
  const cur = document.getElementById('demoCur');
  const move = e => { cur.style.transform = `translate(${e.clientX - 4}px, ${e.clientY - 2}px)`; };
  addEventListener('mousemove', move, true); addEventListener('pointermove', move, true);
  addEventListener('mousedown', () => { const i = cur.querySelector('i'); i.classList.remove('go'); void i.offsetWidth; i.classList.add('go'); }, true);
  cur.style.transform = 'translate(640px, 420px)';
  // Keep the demo layers above dialogs (both live in the browser's top layer: last shown wins).
  window.demoRaise = () => { for (const id of ['demoShow', 'demoTitle', 'demoCap', 'demoCur']) { const e = document.getElementById(id); if (e && e.matches(':popover-open')) { e.hidePopover(); e.showPopover(); } } };
  new MutationObserver(() => window.demoRaise()).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
  cur.showPopover();
});
const raise = () => page.evaluate(() => window.demoRaise());
let mouse = { x: 640, y: 420 };
async function glide(x, y, steps = 22) { await page.mouse.move(x, y, { steps }); mouse = { x, y }; }
async function at(sel, i = 0) {
  const el = page.locator(sel).nth(i);
  await el.waitFor({ state: 'visible', timeout: 10000 });
  await el.scrollIntoViewIfNeeded();
  const b = await el.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
}
async function click(sel, { i = 0, pause = 350 } = {}) {
  const p = await at(sel, i);
  await glide(p.x, p.y);
  await wait(180);
  await page.mouse.down(); await wait(70); await page.mouse.up();
  await wait(pause);
}
async function type(sel, text, delay = 55) { await click(sel, { pause: 150 }); await page.locator(sel).pressSequentially(text, { delay }); }
async function caption(en, ar, step = '') {
  await page.evaluate(([en, ar, step]) => {
    let c = document.getElementById('demoCap');
    if (!c) { c = document.createElement('div'); c.id = 'demoCap'; c.popover = 'manual'; document.body.append(c); }
    const esc = s => s.replace(/[&<>]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
    c.innerHTML = `${step ? `<small>${esc(step)}</small>` : ''}<b>${esc(en)}</b>${ar ? `<span dir="rtl">${esc(ar)}</span>` : ''}`;
    if (!c.matches(':popover-open')) c.showPopover();
    window.demoRaise();
  }, [en, ar, step]);
}
const noCaption = () => page.evaluate(() => document.getElementById('demoCap')?.hidePopover());
async function show(images, small = false) {
  await page.evaluate(([imgs, small]) => {
    let s = document.getElementById('demoShow');
    if (!s) { s = document.createElement('div'); s.id = 'demoShow'; s.popover = 'manual'; document.body.append(s); }
    s.innerHTML = `<div class="row">${imgs.map(src => `<img class="${small ? 'small' : ''}" src="${src}">`).join('')}</div>`;
    s.showPopover(); window.demoRaise();
  }, [images, small]);
}
const hideShow = () => page.evaluate(() => document.getElementById('demoShow')?.hidePopover());
async function title(html, ms) {
  await page.evaluate(h => {
    let t = document.getElementById('demoTitle');
    if (!t) { t = document.createElement('div'); t.id = 'demoTitle'; t.popover = 'manual'; document.body.append(t); }
    t.innerHTML = h; t.showPopover(); document.getElementById('demoCur').style.visibility = 'hidden'; window.demoRaise();
  }, html);
  await wait(ms);
}
const hideTitle = () => page.evaluate(() => { document.getElementById('demoTitle')?.hidePopover(); document.getElementById('demoCur').style.visibility = ''; });
const shot = async p => 'data:image/png;base64,' + (await p.screenshot()).toString('base64');

// ---------------------------------------------------------------- recording (DevTools screencast)
const cdp = await page.context().newCDPSession(page);
const list = [];
let n = 0;
cdp.on('Page.screencastFrame', async f => {
  const file = path.join(frames, `f${String(n++).padStart(6, '0')}.jpg`);
  fs.writeFileSync(file, Buffer.from(f.data, 'base64'));
  list.push({ file, t: f.metadata.timestamp });
  try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch {}
});
const LOGO = '<svg viewBox="0 0 24 24" width="52" height="52" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="4.5"/><path d="M8.5 12.2l2.4 2.4 4.8-5"/></svg>';
await title(`<div><div class="logo">${LOGO}</div><h1>Flow</h1><p>A to-do board for Windows, with a floating pin, alarms and teams</p><p class="ar">لوحة مهام لويندوز، فيها زرار عائم ومنبهات وفرق</p></div>`, 0);
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
await wait(4200);
await hideTitle();
await wait(600);

// 1. Quick add
await caption('Add a card by typing naturally', 'اكتب المهمة بكلامك العادي، وFlow هيفهم التاريخ والوقت والأولوية', '1 · Add a card');
await wait(1800);
await type('#qa', 'Call Sara tomorrow 5pm #work !1', 75);
await wait(1600);
await caption('Flow picks out the date, time, project and priority', 'بكرة، الساعة ٥، مشروع work، أولوية عالية: كلها اتفهمت لوحدها', '1 · Add a card');
await wait(2600);
await page.keyboard.press('Enter');
await wait(2200);

// 2. Drag
await caption('Drag cards between columns as you work', 'اسحب الكارت من عمود لعمود وانت شغال', '2 · The board');
await wait(1000);
{
  const from = await at('.card:has-text("Drag me to In Progress") .title');
  const cols = page.locator('.column');
  const target = await cols.nth(1).boundingBox();
  await glide(from.x, from.y);
  await wait(250);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + 10, { steps: 8 });
  await page.mouse.move(target.x + target.width / 2, target.y + 200, { steps: 45 });
  await wait(350);
  await page.mouse.up();
  mouse = { x: target.x + target.width / 2, y: target.y + 200 };
}
await wait(1800);
await caption('Tick the circle to finish a card', 'دوس على الدايرة عشان تعلّم إن المهمة خلصت', '2 · The board');
await wait(900);
await click('.card:has-text("Type") .check', { pause: 2200 });

// 3. Card details + reminders
await caption('Click a card for its details: subtasks, notes and a focus timer', 'دوس على أي كارت: مهام فرعية، ملاحظات، وتايمر تركيز', '3 · Card details');
await click('.card:has-text("Call Sara") .title', { pause: 1500 });
await type('#panel .sadd', 'Prepare the numbers', 60);
await page.keyboard.press('Enter');
await wait(1200);
await caption('Reminders: get a heads-up before it’s due', 'المنبهات: Flow يفكّرك قبل الميعاد', '4 · Alarms');
await page.locator('#panel .p-scroll').evaluate(e => e.scrollTo({ top: 260, behavior: 'smooth' }));
await wait(1000);
await click('#panel [data-alert="15"]', { pause: 900 });
await click('#panel [data-alert="1440"]', { pause: 1200 });
await caption('…or set an alarm for any exact time', '…أو حط منبه في أي وقت تحدده', '4 · Alarms');
await click('#panel [data-pact="addalarm"]', { pause: 2200 });
await page.keyboard.press('Escape');
await wait(900);

// 4. Routine alarms
await caption('Daily alarms ring on the days you pick', 'منبهات يومية بترن في الأيام اللي تختارها', '4 · Alarms');
await click('#alarmsBtn', { pause: 900 });
await raise();
await click('[data-radd]', { pause: 1400 });
await page.locator('.soon').waitFor({ timeout: 8000 }).catch(() => {});
await wait(1600);
await caption('The bell shows everything coming up this week', 'الجرس بيوريك كل المنبهات الجاية الأسبوع ده', '4 · Alarms');
await wait(2600);
await page.keyboard.press('Escape');
await wait(700);

// 5. Views
await caption('More views: your week, focus mode and stats', 'طرق عرض تانية: الأسبوع، التركيز، والإحصائيات', '5 · Views');
await click('[data-view="week"]', { pause: 2200 });
await click('[data-view="focus"]', { pause: 2000 });
await click('[data-view="stats"]', { pause: 2200 });
await click('[data-view="board"]', { pause: 1000 });

// 6. The pin (pictures of the real pin windows)
{
  const pin = await L.find('pin.html'), card = await L.find('card.html'), qa = await L.find('quickadd.html');
  await L.main(() => global.flowTest.showCard('peek'));
  await card.waitForSelector('#card.in .row');
  await wait(400);
  const peek = await shot(card);
  await L.main(() => global.flowTest.hideCard());
  const pinImg = await shot(pin);
  const t = new Date(); const hm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  await L.main(({}, text) => global.flowTest.store.addOp({ op: 'add', text }), `Team meeting today ${hm}`);
  await card.waitForFunction(() => document.querySelector('.title')?.textContent === 'Team meeting', null, { timeout: 10000 });
  await wait(500);
  const rem = await shot(card);
  await card.getByRole('button', { name: 'Done' }).click();
  await L.main(() => global.flowTest.openQuickAdd());
  await qa.waitForFunction(() => document.activeElement && document.activeElement.id === 'box');
  await qa.keyboard.type('Pay the internet bill friday !2');
  await qa.waitForFunction(() => document.querySelectorAll('.chip').length >= 2);
  const quick = await shot(qa);
  await L.main(() => global.flowTest.windows().qa.hide());

  await show([pinImg, peek], true);
  await caption('The pin sits on your screen edge. Hover it to see today and tick cards off', 'الزرار العائم على طرف الشاشة: وقّف الماوس عليه تشوف مهام النهارده وتعلّم عليها', '6 · The pin');
  await wait(4800);
  await show([rem], true);
  await caption('When something is due, the pin pops a reminder: Done, Snooze or Open', 'لما ييجي الميعاد، الزرار يطلعلك تنبيه: تمّت، أجّل، أو افتح', '6 · The pin');
  await wait(4300);
  await show([quick]);
  await caption('Ctrl + Alt + Space adds a card from anywhere, even with Flow closed', 'Ctrl + Alt + Space تضيف مهمة من أي مكان، حتى لو Flow مقفول', '6 · Quick add');
  await wait(4300);
  await hideShow();
  await wait(500);
}

// 7. Team
await caption('Teams: the leader creates a team once', 'الفريق: القائد بيعمل الفريق مرة واحدة', '7 · Teams');
await click('#settingsBtn', { pause: 700 });
await raise();
await click('[data-team="dlg"]', { pause: 800 });
await raise();
await click('[data-tmode="create"]', { pause: 600 });
await page.fill('#tUrl', 'https://your-project.supabase.co');
await page.fill('#tKey', 'sb_publishable_…');
await type('#tTeam', 'Ops team', 45);
await type('#tName', 'Mona', 60);
await page.fill('#tEmail', 'mona@example.com');
await page.fill('#tPass', 'demo-password');
await wait(500);
await click('#teamForm [type=submit]', { pause: 300 });
await page.waitForFunction(() => (document.getElementById('tCodeOut')?.value || '').startsWith('FLOW-'), null, { timeout: 10000 });
await caption('…and sends this team code to the team', '…وبيبعت كود الفريق ده للأعضاء', '7 · Teams');
await wait(1400);
await click('[data-tact="copy"]', { pause: 1800 });
const code = await page.inputValue('#tCodeOut');

// Omar joins on his own PC (a second copy of Flow, not recorded).
M = await launch('omar');
await M.main(({}, c) => global.flowTest.team.join({ code: c, name: 'Omar', email: 'omar@example.com', password: 'demo-password' }), code);
await caption('Members paste the code in Settings → Team → Join', 'العضو يلصق الكود من Settings ← Team ← Join a team', '7 · Teams');
await page.waitForSelector('#teamBody:has-text("Omar")', { timeout: 10000 });
await wait(2200);
await click('[data-tact="view"]', { pause: 1200 });
await page.waitForSelector('.trow:has-text("Omar")', { timeout: 10000 });
await caption('The leader assigns cards from the Team tab. @name picks the person', 'القائد يوزّع المهام من تبويب Team، و@الاسم بيحدد مين', '7 · Teams');
await wait(1200);
await type('#assignText', 'Prepare the monthly report friday 10am !1 @omar', 60);
await wait(1500);
await page.keyboard.press('Enter');
await page.waitForSelector('.tcard:has-text("monthly report")', { timeout: 10000 });
await wait(1800);

// What Omar sees.
await M.page.waitForSelector('.card:has-text("monthly report") .pill.from', { timeout: 15000 });
await M.main(({}, s) => { const b = global.flowTest.windows().board; b.unmaximize(); b.setContentSize(s.W, s.H); }, { W, H });
await wait(500);
const omarBoard = await shot(M.page);
await show([omarBoard]);
await caption('On Omar’s PC, the card arrives on his board, marked “From Mona”', 'على جهاز عمر: الكارت بيظهر في لوحته ومكتوب عليه From Mona', '7 · Teams');
await wait(4300);
await hideShow();
const second = await M.page.evaluate(() => {
  const t = [...document.querySelectorAll('.card')].find(c => c.textContent.includes('monthly report'));
  return t && t.dataset.id;
});
await M.page.click(`.card[data-id="${second}"] .body`);
await M.page.selectOption('#pf-col', { index: 1 });
await caption('When Omar moves it, Mona sees it right away', 'لما عمر يحرّكه، منى بتشوف التقدم على طول', '7 · Teams');
await page.waitForSelector('.tcol.doing .tcard:has-text("monthly report")', { timeout: 15000 });
await wait(3500);

// Outro
await noCaption();
await title(`<div><div class="logo">${LOGO}</div><h1>Get Flow</h1><p>Free for Windows 10 and 11</p><p class="ar">مجاني لويندوز ١٠ و١١</p><code>github.com/ashohdy/flow-todo</code></div>`, 4500);
await cdp.send('Page.stopScreencast');
await wait(300);
for (const x of [L, M]) await Promise.race([x.app.evaluate(({ app }) => app.exit(0)), wait(3000)]).catch(() => {});

// ---------------------------------------------------------------- encode
const lines = ['ffconcat version 1.0'];
for (let i = 0; i < list.length; i++) {
  const d = i + 1 < list.length ? Math.max(0.001, list[i + 1].t - list[i].t) : 1.5;
  lines.push(`file '${list[i].file.replace(/\\/g, '/')}'`, `duration ${d.toFixed(4)}`);
}
lines.push(`file '${list[list.length - 1].file.replace(/\\/g, '/')}'`);
const concat = path.join(work, 'frames.txt');
fs.writeFileSync(concat, lines.join('\n'));
fs.mkdirSync(path.dirname(out), { recursive: true });
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', concat,
  '-vf', 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x0a0b12,fps=30,format=yuv420p',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-movflags', '+faststart', out], { stdio: 'inherit' });
console.log(`${list.length} frames → ${out}`);
try { fs.rmSync(work, { recursive: true, force: true }); } catch {}   // Electron may still hold a file for a moment
process.exit(0);
