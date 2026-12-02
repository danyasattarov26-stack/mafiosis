// The launcher window's bridge to main.js (no Node in the page itself).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('db10', {
  catalog: () => ipcRenderer.invoke('catalog'),
  setFlag: f => ipcRenderer.invoke('setFlag', f),
  shots: () => ipcRenderer.invoke('shots'),
  shotData: f => ipcRenderer.invoke('shotData', f),
  openShots: () => ipcRenderer.invoke('openShots'),
  apiGet: params => ipcRenderer.invoke('apiGet', params),
  library: () => ipcRenderer.invoke('library'),
  install: id => ipcRenderer.invoke('install', id),
  uninstall: id => ipcRenderer.invoke('uninstall', id),
  launch: (id, mode) => ipcRenderer.invoke('launch', id, mode),
  setMods: (id, ids) => ipcRenderer.invoke('setMods', id, ids),
  openFolder: id => ipcRenderer.invoke('openFolder', id),
  openExternal: url => ipcRenderer.invoke('openExternal', url),
  account: (op, body) => ipcRenderer.invoke('account', op, body),
  hasToken: () => ipcRenderer.invoke('hasToken'),
  version: () => ipcRenderer.invoke('version'),
  restartToUpdate: () => ipcRenderer.invoke('restartToUpdate'),
  on: (ch, fn) => { if (['library', 'progress', 'playing', 'update', 'cloud', 'shot'].includes(ch)) ipcRenderer.on(ch, (_e, d) => fn(d)); },
});
