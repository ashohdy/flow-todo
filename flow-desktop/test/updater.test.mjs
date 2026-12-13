// Automatic updates: what Flow does with electron-updater's events (a stand-in updater here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Updater } = require('../src/updater.js');

function fake() {
  const u = new EventEmitter();
  u.checks = 0; u.installed = null;
  u.checkForUpdates = async () => { u.checks++; };
  u.quitAndInstall = (silent, run) => { u.installed = { silent, run }; };
  return u;
}
const setup = (o = {}) => {
  const u = fake(), seen = [], logs = [];
  const up = new Updater({ autoUpdater: u, packaged: true, version: '1.2.0', log: m => logs.push(m), notify: s => seen.push(s), ...o });
  return { u, up, seen, logs };
};

test('checks at start and downloads in the background; ready to install on restart', async () => {
  const { u, up, seen } = setup();
  assert.equal(u.autoDownload, true);
  assert.equal(u.autoInstallOnAppQuit, true, 'quitting Flow installs a downloaded update');
  await up.check();
  assert.equal(u.checks, 1);
  u.emit('checking-for-update');
  assert.equal(up.status().state, 'checking');
  u.emit('update-available', { version: '1.2.1' });
  assert.deepEqual(up.status(), { state: 'downloading', version: '1.2.0', next: '1.2.1', percent: 0 });
  u.emit('download-progress', { percent: 41.6 });
  assert.equal(up.status().percent, 42);
  u.emit('update-downloaded', { version: '1.2.1' });
  assert.deepEqual(up.status(), { state: 'ready', version: '1.2.0', next: '1.2.1' });
  assert.ok(seen.some(s => s.state === 'ready'), 'the board hears of it');
  let before = 0;
  up.install(() => before++);
  assert.equal(before, 1, 'Flow gets ready to quit first');
  assert.deepEqual(u.installed, { silent: true, run: true }, 'installs quietly and opens Flow again');
});

test('up to date, and errors stay quiet', async () => {
  const { u, up, logs } = setup();
  u.emit('update-not-available', { version: '1.2.0' });
  assert.equal(up.status().state, 'current');
  u.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'));
  assert.equal(up.status().state, 'error');
  assert.match(up.status().error, /internet/i);
  assert.ok(logs.some(l => /ERR_INTERNET_DISCONNECTED/.test(l)));
  u.checkForUpdates = async () => { u.emit('checking-for-update'); u.emit('error', new Error('boom')); throw new Error('boom'); };
  const before = logs.length;
  await up.check();   // never throws
  assert.equal(up.status().state, 'error');
  assert.equal(logs.length, before + 1, 'logged once');
  u.checkForUpdates = async () => { throw new Error('quiet'); };
  u.emit('update-not-available', {});
  await up.check();
  assert.equal(up.status().state, 'error', 'a throw with no event still shows');
  assert.throws(() => up.install(), /No update is ready/);
});

test('a copy run from source never checks', async () => {
  const { u, up } = setup({ packaged: false });
  await up.check();
  assert.equal(u.checks, 0);
  assert.equal(up.status().state, 'off');
});
