'use strict';
// Bridge for the pin, card and quick-add windows: they send named messages to the main process and
// receive its updates. Nothing else from Node or Electron is exposed to them.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('flow', {
  send: (channel, data) => ipcRenderer.send(`flow:${channel}`, data),
  on: (channel, fn) => { ipcRenderer.on(`flow:${channel}`, (_e, data) => fn(data)); },
});
