'use strict';
// Automatic updates from the project's GitHub releases (electron-updater). Flow checks at start and
// every few hours, downloads a new version in the background, and installs it when Flow quits, or
// at once from Settings → Restart to update. The release must carry latest.yml next to the installer.

const friendlyError = m => /INTERNET|ENOTFOUND|ECONN|ETIMEDOUT|network|net::/i.test(m) ? 'No internet connection.' : 'Couldn’t check for updates.';

class Updater {
  /**
   * @param {object} o
   * @param {import('electron-updater').AppUpdater} o.autoUpdater
   * @param {boolean} o.packaged  false when run from source: then it never checks
   * @param {string} o.version    this Flow's version
   * @param {(msg: string) => void} [o.log]  @param {(status: object) => void} [o.notify]
   */
  constructor({ autoUpdater, packaged, version, log, notify }) {
    Object.assign(this, { u: autoUpdater, packaged, version, log: log || (() => {}), notify: notify || (() => {}) });
    this.s = { state: packaged ? 'idle' : 'off' };
    const u = autoUpdater;
    u.autoDownload = true;
    u.autoInstallOnAppQuit = true;
    u.logger = null;
    const set = s => { this.s = s; this.notify(this.status()); };
    u.on('checking-for-update', () => { if (this.s.state !== 'ready') set({ state: 'checking' }); });
    u.on('update-not-available', () => { if (this.s.state !== 'ready') set({ state: 'current' }); });
    u.on('update-available', i => set({ state: 'downloading', next: i.version, percent: 0 }));
    u.on('download-progress', p => { if (this.s.state === 'downloading') this.s.percent = Math.round(p.percent || 0); });
    u.on('update-downloaded', i => { this.log(`update ${i.version} downloaded`); set({ state: 'ready', next: i.version }); });
    u.on('error', e => {
      const m = String((e && e.message) || e);
      this.log(`update check: ${m.split('\n')[0]}`);
      if (this.s.state !== 'ready') set({ state: 'error', error: friendlyError(m) });
    });
  }

  status() { return { ...this.s, version: this.version }; }

  async check() {
    if (!this.packaged || this.s.state === 'ready') return this.status();
    // electron-updater usually reports a failed check as an 'error' event too: don't log it twice.
    try { await this.u.checkForUpdates(); } catch (e) { if (this.s.state !== 'error') this.u.emit('error', e); }
    return this.status();
  }

  /** Quit and install the downloaded update, then open Flow again. */
  install(beforeQuit = () => {}) {
    if (this.s.state !== 'ready') throw new Error('No update is ready yet');
    beforeQuit();
    this.u.quitAndInstall(true, true);
  }
}

module.exports = { Updater };
