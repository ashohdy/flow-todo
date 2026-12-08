// Draws Flow's icon (the board's logo: violet-to-blue tile with a white check) at every Windows size
// and writes build/icon.ico (installer, exe), build/icon.png and app/icon.ico (window and tray).
// Run: npm run icon
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

// Runs in the page: returns {png, rgba} for an n×n icon.
function draw(n) {
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), s = n / 256;
  const tile = (x, y, w, r) => { g.beginPath(); g.roundRect(x, y, w, w, r); };
  const m = (n <= 24 ? 4 : 10) * s;
  const grad = g.createLinearGradient(0, 0, n, n);
  grad.addColorStop(0, '#8B7BFF'); grad.addColorStop(1, '#38BDF8');
  g.fillStyle = grad; tile(m, m, n - 2 * m, (n <= 24 ? 56 : 64) * s); g.fill();
  if (n >= 40) {   // the faint inner frame from the logo, only where it stays crisp
    g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 12 * s;
    tile(52 * s, 52 * s, 152 * s, 40 * s); g.stroke();
  }
  g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
  g.lineWidth = (n <= 24 ? 34 : n < 40 ? 28 : 22) * s;
  const k = n < 40 ? 1.18 : 1;   // a bigger check at small sizes
  const p = [[88, 132], [116, 160], [170, 100]].map(([x, y]) => [128 * s + (x - 128) * k * s, 128 * s + (y - 128) * k * s]);
  g.beginPath(); g.moveTo(...p[0]); g.lineTo(...p[1]); g.lineTo(...p[2]); g.stroke();
  const rgba = Array.from(g.getImageData(0, 0, n, n).data);
  return { png: c.toDataURL('image/png').split(',')[1], rgba };
}

// Classic 32-bit DIB entry (what NSIS and old shells expect for small sizes).
function dib(n, rgba) {
  const head = Buffer.alloc(40);
  head.writeUInt32LE(40, 0); head.writeInt32LE(n, 4); head.writeInt32LE(n * 2, 8);
  head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14);
  const px = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4, o = ((n - 1 - y) * n + x) * 4;   // bottom-up, BGRA
    px[o] = rgba[i + 2]; px[o + 1] = rgba[i + 1]; px[o + 2] = rgba[i]; px[o + 3] = rgba[i + 3];
  }
  const mask = Buffer.alloc(Math.ceil(n / 32) * 4 * n);   // all zero: alpha does the work
  return Buffer.concat([head, px, mask]);
}

function ico(entries) {
  const head = Buffer.alloc(6 + 16 * entries.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(entries.length, 4);
  let off = head.length;
  entries.forEach(({ n, data }, i) => {
    const e = 6 + 16 * i;
    head[e] = n >= 256 ? 0 : n; head[e + 1] = n >= 256 ? 0 : n;
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8); head.writeUInt32LE(off, e + 12);
    off += data.length;
  });
  return Buffer.concat([head, ...entries.map(e => e.data)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<meta charset=utf-8>');
  const out = [];
  for (const n of [16, 20, 24, 32, 40, 48, 64, 256]) {
    const { png, rgba } = await win.webContents.executeJavaScript(`(${draw})(${n})`);
    out.push({ n, data: n >= 256 ? Buffer.from(png, 'base64') : dib(n, rgba), png: Buffer.from(png, 'base64') });
  }
  const root = path.join(__dirname, '..');
  const file = ico(out);
  fs.mkdirSync(path.join(root, 'build'), { recursive: true });
  fs.writeFileSync(path.join(root, 'build', 'icon.ico'), file);
  fs.writeFileSync(path.join(root, 'app', 'icon.ico'), file);
  fs.writeFileSync(path.join(root, 'build', 'icon.png'), out.at(-1).png);
  for (const { n, png } of out) if (n === 32 || n === 64) fs.writeFileSync(path.join(root, 'build', `preview-${n}.png`), png);
  console.log(`icon.ico (${out.map(o => o.n).join(', ')}) written`);
  app.quit();
});
